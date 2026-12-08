const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { createSecurityMiddleware } = require('./scripts/securityMiddleware.cjs');

const ROOT = __dirname;
const DATA_DIR = path.join(ROOT, 'data');
const DB_FILE = path.join(DATA_DIR, 'facasflow-db.json');
const PORT = Number(process.env.PORT) || 4173;
const securityMiddleware = createSecurityMiddleware({ rootDir: ROOT });

// Ensure bundle is fresh on server startup
try {
  require('./scripts/build.cjs');
} catch (err) {
  console.error('[FacasFlow] Warning during startup build:', err.message);
}

if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

const sseClientsByCompany = new Map();

function broadcastSseToCompany(companyId, payload) {
  const clients = sseClientsByCompany.get(companyId);
  if (!clients) return;
  const dataStr = `data: ${JSON.stringify(payload)}\n\n`;
  for (const clientRes of clients) {
    try {
      clientRes.write(dataStr);
    } catch {
      clients.delete(clientRes);
    }
  }
}

function handleAuthenticatedApi(req, res) {
  const parsedUrl = new URL(req.url || '/', `http://localhost:${PORT}`);
  const rawPathname = parsedUrl.pathname;
  const pathname = rawPathname.startsWith('/qualifacas/')
    ? rawPathname.slice('/qualifacas'.length)
    : rawPathname;

  // Enforce verified server-side session from securityMiddleware (never trust client role headers)
  const verifiedAuth = req.facasAuth;
  if (
    !verifiedAuth ||
    !verifiedAuth.session ||
    !(verifiedAuth.session.role === 'admin' || verifiedAuth.session.role === 'operador')
  ) {
    res.writeHead(401, {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    });
    res.end(JSON.stringify({ error: 'Não autenticado.' }));
    return;
  }

  const reqRole = verifiedAuth.session.role;
  res.setHeader('X-FacasFlow-Server', 'true');

  // Server-Sent Events (SSE) Realtime Stream per Company
  if (pathname === '/api/realtime' && req.method === 'GET') {
    const rawCompanyId =
      parsedUrl.searchParams.get('company_id') ||
      verifiedAuth.session.company_id ||
      'tenant_qualifacas';
    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive',
    });
    res.write(': connected\n\n');

    if (!sseClientsByCompany.has(rawCompanyId)) {
      sseClientsByCompany.set(rawCompanyId, new Set());
    }
    sseClientsByCompany.get(rawCompanyId).add(res);

    const keepAlive = setInterval(() => {
      try {
        res.write(': keepalive\n\n');
      } catch {
        clearInterval(keepAlive);
      }
    }, 25000);

    req.on('close', () => {
      clearInterval(keepAlive);
      const set = sseClientsByCompany.get(rawCompanyId);
      if (set) set.delete(res);
    });
    return;
  }

  // REST API Adapter Endpoint: /api/orders (Authenticated Admin Only)
  if (pathname === '/api/orders') {
    const rawCompanyId =
      parsedUrl.searchParams.get('company_id') ||
      verifiedAuth.session.company_id ||
      'tenant_qualifacas';
    const safeCompanyId = rawCompanyId.replace(/[^a-zA-Z0-9_-]/g, '_');
    const tenantDbFile = path.join(DATA_DIR, `facasflow-db-${safeCompanyId}.json`);

    const enforceNotasIntegrity = (incomingDb, existingDb) => {
      if (!Array.isArray(incomingDb.notas)) return incomingDb;
      let seq = Math.max(
        Number(existingDb?.noteSequence) || 0,
        Number(incomingDb.noteSequence) || 0
      );
      const existingMap = new Map(
        (Array.isArray(existingDb?.notas) ? existingDb.notas : []).map((n) => [n.id, n])
      );

      const normalizedNotas = incomingDb.notas.map((n) => {
        const items = (Array.isArray(n.items) ? n.items : []).map((it) => {
          const qtd = Math.max(0, Number(it.quantidade) || 0);
          const unit = Math.max(0, Number(it.precoUnitario) || 0);
          return {
            ...it,
            quantidade: qtd,
            precoUnitario: unit,
            total: Math.round(qtd * unit * 100) / 100,
          };
        });
        const total = Math.round(items.reduce((s, it) => s + it.total, 0) * 100) / 100;
        const prev = existingMap.get(n.id);
        let numero = prev ? Number(prev.numero) : Number(n.numero) || 0;
        if (!prev && (!numero || numero <= seq)) {
          seq += 1;
          numero = seq;
        } else if (numero > seq) {
          seq = numero;
        }
        return { ...n, numero, items, total };
      });

      return { ...incomingDb, notas: normalizedNotas, noteSequence: seq };
    };

    if (req.method === 'GET') {
      if (fs.existsSync(tenantDbFile)) {
        try {
          const raw = fs.readFileSync(tenantDbFile, 'utf8');
          const parsed = JSON.parse(raw);
          res.writeHead(200, {
            'Content-Type': 'application/json; charset=utf-8',
            'Cache-Control': 'no-store',
          });
          res.end(JSON.stringify(parsed));
          return;
        } catch {
          // fallback
        }
      }
      res.writeHead(200, {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
      });
      res.end(JSON.stringify({ company_id: rawCompanyId, orders: [] }));
      return;
    }

    if (req.method === 'PUT' || req.method === 'POST') {
      let body = '';
      req.on('data', (chunk) => {
        body += chunk;
      });
      req.on('end', () => {
        try {
          const clientId = String(req.headers['x-facasflow-client-id'] || '');
          const parsed = JSON.parse(body);
          const existing = fs.existsSync(tenantDbFile)
            ? JSON.parse(fs.readFileSync(tenantDbFile, 'utf8'))
            : null;
          let payloadToSave = enforceNotasIntegrity(parsed, existing);

          // Server-side monotonic version guard for orders to reject stale overwrites
          if (existing && Array.isArray(existing.orders) && Array.isArray(payloadToSave.orders)) {
            const existingOrderMap = new Map(existing.orders.map((o) => [o.id, o]));
            payloadToSave.orders = payloadToSave.orders.map((inc) => {
              const prev = existingOrderMap.get(inc.id);
              if (prev && (Number(prev.version) || 1) > (Number(inc.version) || 1)) {
                return prev;
              }
              return {
                ...inc,
                version: Number(inc.version) || 1,
                updatedAt: inc.updatedAt || new Date().toISOString(),
              };
            });
          }

          fs.writeFileSync(tenantDbFile, JSON.stringify(payloadToSave, null, 2), 'utf8');
          broadcastSseToCompany(rawCompanyId, {
            eventId: `sse_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
            senderInstanceId: clientId,
            company_id: rawCompanyId,
            section: 'all',
            actionLabel: '',
            actorName: verifiedAuth.session.ownerName || '',
            actorRole: reqRole,
            timestamp: new Date().toISOString(),
            db: payloadToSave,
          });
          res.writeHead(200, {
            'Content-Type': 'application/json; charset=utf-8',
            'Cache-Control': 'no-store',
          });
          res.end(JSON.stringify({ status: 'ok', company_id: rawCompanyId, savedAt: new Date().toISOString() }));
        } catch {
          res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
          res.end(JSON.stringify({ error: 'Invalid JSON payload' }));
        }
      });
      return;
    }
  }

  // Atomic Single-Card Stage Move Endpoint: POST /api/orders/move (mirrors RPC mover_faca)
  if (pathname === '/api/orders/move' && req.method === 'POST') {
    const rawCompanyId =
      parsedUrl.searchParams.get('company_id') ||
      verifiedAuth.session.company_id ||
      'tenant_qualifacas';
    const safeCompanyId = rawCompanyId.replace(/[^a-zA-Z0-9_-]/g, '_');
    const tenantDbFile = path.join(DATA_DIR, `facasflow-db-${safeCompanyId}.json`);
    const clientId = String(req.headers['x-facasflow-client-id'] || '');

    let body = '';
    req.on('data', (chunk) => {
      body += chunk;
    });
    req.on('end', () => {
      try {
        const { orderId, stage, stageUpdatedAt, orderSnapshot } = JSON.parse(body);
        if (!orderId || !stage) {
          res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
          res.end(JSON.stringify({ error: 'orderId and stage required' }));
          return;
        }
        const existing = fs.existsSync(tenantDbFile)
          ? JSON.parse(fs.readFileSync(tenantDbFile, 'utf8'))
          : { company_id: rawCompanyId, companies: [], orders: [] };
        let movedOrder = null;
        const nowIso = new Date().toISOString();
        let nextOrders = (existing.orders || []).map((o) => {
          if (o.id !== orderId) return o;
          const nextVer = (Number(o.version) || 1) + 1;
          movedOrder = {
            ...o,
            stage,
            stageUpdatedAt: stageUpdatedAt || o.stageUpdatedAt,
            stageHistory: [
              ...(o.stageHistory || []),
              { stage, timestamp: stageUpdatedAt || nowIso },
            ],
            version: nextVer,
            updatedAt: nowIso,
          };
          return movedOrder;
        });

        // Recover gracefully if the card was created offline/locally or disk lacked the snapshot
        if (!movedOrder && orderSnapshot && orderSnapshot.id === orderId) {
          const nextVer = Math.max(Number(orderSnapshot.version) || 1, 1) + 1;
          movedOrder = {
            ...orderSnapshot,
            company_id: rawCompanyId,
            stage,
            stageUpdatedAt: stageUpdatedAt || orderSnapshot.stageUpdatedAt,
            stageHistory: [
              ...(Array.isArray(orderSnapshot.stageHistory) ? orderSnapshot.stageHistory : []),
              { stage, timestamp: stageUpdatedAt || nowIso },
            ],
            version: nextVer,
            updatedAt: nowIso,
          };
          nextOrders = [movedOrder, ...nextOrders];
        }

        if (!movedOrder) {
          res.writeHead(404, { 'Content-Type': 'application/json; charset=utf-8' });
          res.end(JSON.stringify({ error: 'Order not found' }));
          return;
        }

        const nextDb = { ...existing, orders: nextOrders };
        fs.writeFileSync(tenantDbFile, JSON.stringify(nextDb, null, 2), 'utf8');
        broadcastSseToCompany(rawCompanyId, {
          eventId: `sse_move_${movedOrder.id}_v${movedOrder.version}_${Date.now()}`,
          senderInstanceId: clientId,
          company_id: rawCompanyId,
          section: 'esteira',
          actionLabel: '',
          actorName: verifiedAuth.session.ownerName || '',
          actorRole: reqRole,
          timestamp: nowIso,
          order: movedOrder,
        });

        res.writeHead(200, {
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': 'no-store',
        });
        res.end(JSON.stringify({ status: 'ok', order: movedOrder }));
      } catch {
        res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ error: 'Invalid JSON payload' }));
      }
    });
    return;
  }

  res.writeHead(404, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(JSON.stringify({ error: 'Not Found' }));
}

const server = http.createServer((req, res) => {
  Promise.resolve(
    securityMiddleware(req, res, () => {
      handleAuthenticatedApi(req, res);
    })
  ).catch((err) => {
    console.error('[FacasFlow] Request error:', err);
    if (!res.headersSent) {
      res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ error: 'Internal Server Error' }));
    }
  });
});

server.listen(PORT, () => {
  console.log(`\n=============================================================`);
  console.log(`  FACASFLOW OS & FINANCE ENGINE (QUALIFACAS EDITION)`);
  console.log(`  Servidor Local Ativo: http://localhost:${PORT}`);
  console.log(`  Banco em Disco (OneDrive): ${DB_FILE}`);
  console.log(`=============================================================\n`);
});
