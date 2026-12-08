const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const DEFAULT_ROOT = path.resolve(__dirname, '..');
const SESSION_COOKIE_NAME = 'ff_session';
const SESSION_MAX_AGE_SEC = 28800; // 8 hours
const SESSION_TTL_MS = SESSION_MAX_AGE_SEC * 1000;
const REFRESH_THRESHOLD_MS = 5 * 60 * 1000; // 5 minutes
const RATE_LIMIT_MAX_FAILURES = 5;
const RATE_LIMIT_WINDOW_MS = 15 * 60 * 1000; // 15 minutes
const RATE_LIMIT_RETRY_AFTER_SEC = 900;
const MAX_JSON_BODY_BYTES = 64 * 1024;

const AUTHENTICATED_SPA_ROUTES = new Set([
  '/',
  '/dashboard',
  '/visao-geral',
  '/esteira',
  '/empresas',
  '/entregas',
  '/retornos',
  '/estoque',
  '/notas',
  '/financeiro',
  '/equipe',
  '/configuracoes',
]);

const BUNDLE_ROUTES = new Set([
  '/dist/facasflow.bundle.js',
  '/facasflow.bundle.js',
  '/qualifacas/dist/facasflow.bundle.js',
  '/qualifacas/facasflow.bundle.js',
]);

const ALWAYS_BLOCKED_EXACT = new Set([
  '/admin',
  '/admin.html',
  '/dist/admin.html',
  '/dist/admin.bundle.js',
  '/admin.bundle.js',
  '/.session.secret',
  '/server.cjs',
  '/package.json',
  '/package-lock.json',
  '/tsconfig.json',
  '/vite.config.ts',
  '/iniciar-facasflow.bat',
]);

const ALWAYS_BLOCKED_PREFIXES = [
  '/admin/',
  '/data/',
  '/src/',
  '/scripts/',
  '/supabase/',
  '/.git/',
];

const ALWAYS_BLOCKED_DIRS = new Set([
  '/data',
  '/src',
  '/scripts',
  '/supabase',
  '/.git',
]);

const NEUTRAL_404_HTML = `<!DOCTYPE html>
<html lang="pt-BR">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <meta name="robots" content="noindex, nofollow" />
    <title>404 — Not Found</title>
    <style>
      * { box-sizing: border-box; margin: 0; padding: 0; }
      body {
        min-height: 100vh;
        display: flex;
        align-items: center;
        justify-content: center;
        font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
        background: #f8fafc;
        color: #0f172a;
        padding: 24px;
      }
      main {
        text-align: center;
        max-width: 420px;
      }
      h1 {
        font-size: 3.25rem;
        font-weight: 800;
        letter-spacing: -0.04em;
        line-height: 1;
        color: #0f172a;
      }
      p {
        margin-top: 10px;
        font-size: 0.95rem;
        color: #64748b;
      }
    </style>
  </head>
  <body>
    <main>
      <h1>404</h1>
      <p>Not Found</p>
    </main>
  </body>
</html>
`;

const SECRET_LOGIN_HTML = `<!DOCTYPE html>
<html lang="pt-BR">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover" />
    <meta name="robots" content="noindex, nofollow, noarchive" />
    <title>Acesso Administrativo Restrito</title>
    <style>
      * { box-sizing: border-box; margin: 0; padding: 0; }
      body {
        min-height: 100vh;
        min-height: 100dvh;
        display: flex;
        align-items: center;
        justify-content: center;
        padding: 24px 16px;
        font-family: "Plus Jakarta Sans", Inter, system-ui, -apple-system, sans-serif;
        color: #0f172a;
        background: radial-gradient(circle at 15% 15%, #dbeafe 0%, #bfdbfe 30%, #c7d2fe 65%, #a5b4fc 100%);
        position: relative;
        overflow: hidden;
      }
      .orb {
        position: fixed;
        border-radius: 50%;
        filter: blur(80px);
        pointer-events: none;
        opacity: 0.65;
        z-index: 0;
      }
      .orb-1 {
        width: 480px;
        height: 480px;
        top: -120px;
        left: -80px;
        background: radial-gradient(circle, #4f46e5 0%, rgba(99, 102, 241, 0) 75%);
      }
      .orb-2 {
        width: 520px;
        height: 520px;
        bottom: -140px;
        right: -100px;
        background: radial-gradient(circle, #06b6d4 0%, rgba(56, 189, 248, 0) 75%);
      }
      .card {
        position: relative;
        z-index: 1;
        width: 100%;
        max-width: 420px;
        border-radius: 32px;
        padding: 36px 28px;
        background: linear-gradient(135deg, rgba(255, 255, 255, 0.44) 0%, rgba(255, 255, 255, 0.22) 100%);
        backdrop-filter: blur(32px) saturate(200%) brightness(1.05);
        -webkit-backdrop-filter: blur(32px) saturate(200%) brightness(1.05);
        border: 1px solid rgba(255, 255, 255, 0.72);
        box-shadow:
          inset 0 1.5px 1px rgba(255, 255, 255, 0.9),
          0 20px 42px -8px rgba(30, 41, 110, 0.18);
      }
      .brand {
        display: flex;
        align-items: center;
        justify-content: center;
        gap: 10px;
        margin-bottom: 10px;
      }
      .brand-badge {
        width: 40px;
        height: 40px;
        border-radius: 12px;
        background: linear-gradient(135deg, #4f46e5, #7c3aed, #38bdf8);
        padding: 2px;
        display: flex;
        align-items: center;
        justify-content: center;
      }
      .brand-inner {
        width: 100%;
        height: 100%;
        border-radius: 10px;
        background: rgba(255, 255, 255, 0.92);
        display: flex;
        align-items: center;
        justify-content: center;
        color: #4f46e5;
        font-weight: 800;
        font-size: 16px;
      }
      h1 {
        font-size: 1.5rem;
        font-weight: 800;
        letter-spacing: -0.02em;
        color: #0f172a;
      }
      h1 span { color: #4f46e5; }
      .subtitle {
        text-align: center;
        font-size: 0.78rem;
        font-weight: 600;
        color: #475569;
        margin-bottom: 24px;
      }
      .alert {
        display: none;
        margin-bottom: 16px;
        padding: 12px 14px;
        border-radius: 16px;
        background: rgba(244, 63, 94, 0.14);
        border: 1px solid rgba(244, 63, 94, 0.45);
        color: #9f1239;
        font-size: 0.8rem;
        font-weight: 600;
        line-height: 1.4;
      }
      .alert.visible { display: block; }
      .field { margin-bottom: 16px; }
      label {
        display: block;
        font-size: 0.75rem;
        font-weight: 700;
        color: #334155;
        margin-bottom: 6px;
      }
      input {
        width: 100%;
        min-height: 46px;
        padding: 12px 16px;
        border-radius: 16px;
        font-size: 16px;
        color: #0f172a;
        background: linear-gradient(135deg, rgba(255, 255, 255, 0.56) 0%, rgba(255, 255, 255, 0.32) 100%);
        border: 1px solid rgba(255, 255, 255, 0.8);
        box-shadow: inset 0 1px 1px rgba(255, 255, 255, 0.9), 0 4px 12px rgba(30, 41, 110, 0.08);
        outline: none;
        transition: border-color 0.2s, box-shadow 0.2s;
      }
      input:focus {
        border-color: #4f46e5;
        box-shadow: 0 0 0 3px rgba(79, 70, 229, 0.22);
      }
      button {
        width: 100%;
        min-height: 48px;
        margin-top: 6px;
        border: 1px solid rgba(255, 255, 255, 0.4);
        border-radius: 9999px;
        background: linear-gradient(90deg, #4f46e5 0%, #4338ca 100%);
        color: #ffffff;
        font-size: 0.9rem;
        font-weight: 700;
        cursor: pointer;
        box-shadow: 0 12px 24px -6px rgba(79, 70, 229, 0.42);
        transition: transform 0.15s, opacity 0.2s;
      }
      button:hover:not(:disabled) { opacity: 0.96; }
      button:active:not(:disabled) { transform: scale(0.98); }
      button:disabled { opacity: 0.65; cursor: not-allowed; }
    </style>
  </head>
  <body>
    <div class="orb orb-1"></div>
    <div class="orb orb-2"></div>
    <main class="card">
      <div class="brand">
        <div class="brand-badge"><div class="brand-inner">FF</div></div>
        <h1>Facas<span>Flow</span></h1>
      </div>
      <p class="subtitle">Portal Administrativo Exclusivo</p>
      <div id="auth-error" class="alert" role="alert"></div>
      <form id="admin-login-form" autocomplete="on">
        <div class="field">
          <label for="email">E-mail administrativo</label>
          <input
            id="email"
            name="email"
            type="email"
            inputmode="email"
            autocomplete="email"
            autocapitalize="none"
            autocorrect="off"
            spellcheck="false"
            required
            placeholder="admin@empresa.com"
          />
        </div>
        <div class="field">
          <label for="password">Senha</label>
          <input
            id="password"
            name="password"
            type="password"
            autocomplete="current-password"
            autocapitalize="none"
            autocorrect="off"
            spellcheck="false"
            required
            placeholder="••••••••"
          />
        </div>
        <button id="submit-btn" type="submit">Entrar no Painel</button>
      </form>
    </main>
    <script>
      (function () {
        var form = document.getElementById('admin-login-form');
        var emailInput = document.getElementById('email');
        var passwordInput = document.getElementById('password');
        var submitBtn = document.getElementById('submit-btn');
        var errBox = document.getElementById('auth-error');

        function showError(msg) {
          errBox.textContent = msg || 'Credenciais inválidas.';
          errBox.classList.add('visible');
        }

        form.addEventListener('submit', function (evt) {
          evt.preventDefault();
          errBox.classList.remove('visible');
          errBox.textContent = '';

          var email = String(emailInput.value || '').trim().toLowerCase();
          var password = String(passwordInput.value || '');
          if (!email || !password) {
            showError('Preencha e-mail e senha.');
            return;
          }

          submitBtn.disabled = true;
          submitBtn.textContent = 'Autenticando...';

          fetch('/api/auth/login', {
            method: 'POST',
            credentials: 'same-origin',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ email: email, password: password })
          })
            .then(function (res) {
              return res.json().catch(function () { return {}; }).then(function (data) {
                return { ok: res.ok, status: res.status, data: data };
              });
            })
            .then(function (result) {
              if (result.ok && result.data && result.data.session) {
                window.location.assign('/dashboard');
                return;
              }
              showError((result.data && result.data.error) || 'Credenciais inválidas.');
              submitBtn.disabled = false;
              submitBtn.textContent = 'Entrar no Painel';
            })
            .catch(function () {
              showError('Falha de conexão com o servidor.');
              submitBtn.disabled = false;
              submitBtn.textContent = 'Entrar no Painel';
            });
        });
      })();
    </script>
  </body>
</html>
`;

function loadEnvFile(rootDir = DEFAULT_ROOT) {
  const envPath = path.join(rootDir, '.env');
  if (!fs.existsSync(envPath)) return;
  try {
    const content = fs.readFileSync(envPath, 'utf8');
    const lines = content.split(/\r?\n/);
    for (const rawLine of lines) {
      const trimmed = rawLine.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const cleaned = trimmed.startsWith('export ') ? trimmed.slice(7).trim() : trimmed;
      const eqIdx = cleaned.indexOf('=');
      if (eqIdx <= 0) continue;
      const key = cleaned.slice(0, eqIdx).trim();
      if (!key) continue;
      let val = cleaned.slice(eqIdx + 1).trim();
      if (
        (val.startsWith('"') && val.endsWith('"') && val.length >= 2) ||
        (val.startsWith("'") && val.endsWith("'") && val.length >= 2)
      ) {
        val = val.slice(1, -1);
      }
      if (process.env[key] === undefined) {
        process.env[key] = val;
      }
    }
  } catch {
    // ignore unreadable .env
  }
}

loadEnvFile(DEFAULT_ROOT);

function getNormalizedSecretPath() {
  const raw = String(process.env.ADMIN_SECRET_PATH || '/acesso-restrito-ff').trim();
  if (!raw) return '/acesso-restrito-ff';
  const withSlash = raw.startsWith('/') ? raw : `/${raw}`;
  const stripped = withSlash.replace(/\/+$/, '');
  return stripped || '/acesso-restrito-ff';
}

const ALLOWED_LOGIN_ROLES = new Set(['admin', 'operador']);

function isSingleAdminStrict() {
  return String(process.env.SINGLE_ADMIN_STRICT ?? 'false').trim().toLowerCase() === 'true';
}

function getSupabaseEnv() {
  const url = String(process.env.SUPABASE_URL || '').trim().replace(/\/+$/, '');
  const publishableKey = String(process.env.SUPABASE_PUBLISHABLE_KEY || '').trim();
  return { url, publishableKey };
}

let cachedSessionKey = null;
let cachedSessionKeySource = null;

function getSessionEncryptionKey(rootDir = DEFAULT_ROOT) {
  const envSecret = String(process.env.SESSION_SECRET || '').trim();
  if (envSecret) {
    if (cachedSessionKey && cachedSessionKeySource === `env:${envSecret}`) {
      return cachedSessionKey;
    }
    const key = /^[0-9a-fA-F]{64}$/.test(envSecret)
      ? Buffer.from(envSecret, 'hex')
      : crypto.createHash('sha256').update(envSecret, 'utf8').digest();
    cachedSessionKey = key;
    cachedSessionKeySource = `env:${envSecret}`;
    return key;
  }

  const secretFile = path.join(rootDir, '.session.secret');
  if (cachedSessionKey && cachedSessionKeySource === `file:${secretFile}`) {
    return cachedSessionKey;
  }

  let hex = '';
  try {
    if (fs.existsSync(secretFile)) {
      hex = fs.readFileSync(secretFile, 'utf8').trim();
    }
  } catch {
    hex = '';
  }

  let key;
  if (/^[0-9a-fA-F]{64}$/.test(hex)) {
    key = Buffer.from(hex, 'hex');
  } else {
    const generated = crypto.randomBytes(32);
    try {
      fs.writeFileSync(secretFile, generated.toString('hex') + '\n', {
        encoding: 'utf8',
        mode: 0o600,
      });
    } catch {
      // fallback to in-memory key if disk is read-only
    }
    key = generated;
  }

  cachedSessionKey = key;
  cachedSessionKeySource = `file:${secretFile}`;
  return key;
}

function encryptSessionToken(payload, rootDir = DEFAULT_ROOT) {
  const key = getSessionEncryptionKey(rootDir);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const plain = Buffer.from(JSON.stringify(payload), 'utf8');
  const encrypted = Buffer.concat([cipher.update(plain), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return `${iv.toString('base64url')}.${authTag.toString('base64url')}.${encrypted.toString('base64url')}`;
}

function decryptSessionToken(token, rootDir = DEFAULT_ROOT) {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  try {
    const iv = Buffer.from(parts[0], 'base64url');
    const authTag = Buffer.from(parts[1], 'base64url');
    const encrypted = Buffer.from(parts[2], 'base64url');
    if (iv.length !== 12 || authTag.length !== 16 || encrypted.length === 0) {
      return null;
    }
    const key = getSessionEncryptionKey(rootDir);
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(authTag);
    const decrypted = Buffer.concat([decipher.update(encrypted), decipher.final()]).toString('utf8');
    const parsed = JSON.parse(decrypted);
    if (!parsed || typeof parsed !== 'object') return null;
    if (typeof parsed.exp !== 'number' || parsed.exp <= Date.now()) return null;
    if (!parsed.session || !ALLOWED_LOGIN_ROLES.has(parsed.session.role)) return null;
    if (
      isSingleAdminStrict() &&
      (parsed.session.role !== 'admin' || parsed.session.isSuperAdmin !== true)
    ) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function parseCookies(cookieHeader) {
  const out = {};
  if (!cookieHeader || typeof cookieHeader !== 'string') return out;
  const pairs = cookieHeader.split(';');
  for (const pair of pairs) {
    const idx = pair.indexOf('=');
    if (idx <= 0) continue;
    const name = pair.slice(0, idx).trim();
    const val = pair.slice(idx + 1).trim();
    if (name) {
      out[name] = val;
    }
  }
  return out;
}

function buildSessionCookieHeader(token) {
  return `${SESSION_COOKIE_NAME}=${token}; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=${SESSION_MAX_AGE_SEC}`;
}

function buildClearSessionCookieHeader() {
  return `${SESSION_COOKIE_NAME}=; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=0`;
}

function sendJson(res, statusCode, data, extraHeaders = {}) {
  const body = JSON.stringify(data);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    ...extraHeaders,
  });
  res.end(body);
}

function sendNeutral404(res, reqMethod = 'GET') {
  res.writeHead(404, {
    'Content-Type': 'text/html; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Robots-Tag': 'noindex, nofollow',
    'X-Content-Type-Options': 'nosniff',
  });
  if (reqMethod === 'HEAD') {
    res.end();
    return;
  }
  res.end(NEUTRAL_404_HTML);
}

function sendSecretLoginPage(res, reqMethod = 'GET') {
  res.writeHead(200, {
    'Content-Type': 'text/html; charset=utf-8',
    'X-Robots-Tag': 'noindex, nofollow, noarchive',
    'Cache-Control': 'no-store',
    Pragma: 'no-cache',
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
  });
  if (reqMethod === 'HEAD') {
    res.end();
    return;
  }
  res.end(SECRET_LOGIN_HTML);
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let total = 0;
    const chunks = [];
    let settled = false;

    req.on('data', (chunk) => {
      if (settled) return;
      total += chunk.length;
      if (total > MAX_JSON_BODY_BYTES) {
        settled = true;
        reject(new Error('PAYLOAD_TOO_LARGE'));
        return;
      }
      chunks.push(chunk);
    });

    req.on('end', () => {
      if (settled) return;
      settled = true;
      const raw = Buffer.concat(chunks).toString('utf8').trim();
      if (!raw) {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(new Error('INVALID_JSON'));
      }
    });

    req.on('error', (err) => {
      if (settled) return;
      settled = true;
      reject(err);
    });
  });
}

function parseTokenExpiresAtMs(authResponseData) {
  if (authResponseData && typeof authResponseData.expires_at === 'number') {
    return authResponseData.expires_at * 1000;
  }
  if (authResponseData && typeof authResponseData.expires_in === 'number') {
    return Date.now() + authResponseData.expires_in * 1000;
  }
  const token = authResponseData && authResponseData.access_token;
  if (typeof token === 'string') {
    try {
      const parts = token.split('.');
      if (parts.length === 3) {
        const payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
        if (typeof payload.exp === 'number') {
          return payload.exp * 1000;
        }
      }
    } catch {
      // ignore malformed JWT
    }
  }
  return Date.now() + 3600 * 1000;
}

async function revokeSupabaseSession(supabaseUrl, publishableKey, accessToken) {
  if (!supabaseUrl || !publishableKey || !accessToken) return;
  try {
    await fetch(`${supabaseUrl}/auth/v1/logout`, {
      method: 'POST',
      headers: {
        apikey: publishableKey,
        Authorization: `Bearer ${accessToken}`,
      },
    });
  } catch {
    // best effort revocation
  }
}

async function fetchProfileAndCompany(supabaseUrl, publishableKey, accessToken, userId, fallbackEmail) {
  const headers = {
    apikey: publishableKey,
    Authorization: `Bearer ${accessToken}`,
    Accept: 'application/json',
  };

  const perfilRes = await fetch(
    `${supabaseUrl}/rest/v1/perfis?id=eq.${encodeURIComponent(userId)}&deleted_at=is.null&ativo=eq.true&select=*`,
    { method: 'GET', headers }
  );

  if (perfilRes.status === 401 || perfilRes.status === 403) {
    return { status: 'unauthorized' };
  }
  if (!perfilRes.ok) {
    return { status: 'error', httpStatus: perfilRes.status };
  }

  const perfilRows = await perfilRes.json().catch(() => []);
  const perfil = Array.isArray(perfilRows) ? perfilRows[0] : null;
  if (!perfil) {
    return { status: 'forbidden' };
  }

  const normalizedRole =
    perfil.role === 'admin'
      ? 'admin'
      : perfil.role === 'operador'
        ? 'operador'
        : null;
  const strict = isSingleAdminStrict();
  if (
    !normalizedRole ||
    (strict && (normalizedRole !== 'admin' || perfil.is_super_admin !== true))
  ) {
    return { status: 'forbidden' };
  }

  let empresa = null;
  try {
    const empRes = await fetch(
      `${supabaseUrl}/rest/v1/empresas?id=eq.${encodeURIComponent(perfil.empresa_id)}&deleted_at=is.null&select=id,nome`,
      { method: 'GET', headers }
    );
    if (empRes.ok) {
      const empRows = await empRes.json().catch(() => []);
      empresa = Array.isArray(empRows) ? empRows[0] : null;
    }
  } catch {
    // non-blocking
  }

  let brandIdentity = {};
  if (normalizedRole === 'admin') {
    try {
      const cfgRes = await fetch(
        `${supabaseUrl}/rest/v1/configuracoes_empresa?empresa_id=eq.${encodeURIComponent(perfil.empresa_id)}&select=preferencias`,
        { method: 'GET', headers }
      );
      if (cfgRes.ok) {
        const cfgRows = await cfgRes.json().catch(() => []);
        const cfg = Array.isArray(cfgRows) ? cfgRows[0] : null;
        const prefs = cfg && cfg.preferencias;
        if (prefs && typeof prefs === 'object' && prefs.brand_identity && typeof prefs.brand_identity === 'object') {
          brandIdentity = prefs.brand_identity;
        }
      }
    } catch {
      // non-blocking
    }
  }

  const email = perfil.email || fallbackEmail || '';
  const session = {
    userId: perfil.id,
    company_id: perfil.empresa_id,
    empresaId: perfil.empresa_id,
    companyName: (empresa && empresa.nome) || 'Facaria',
    companyCnpj: typeof brandIdentity.cnpj === 'string' ? brandIdentity.cnpj : undefined,
    companyPhone: typeof brandIdentity.telefone === 'string' ? brandIdentity.telefone : undefined,
    companyAddress: typeof brandIdentity.endereco === 'string' ? brandIdentity.endereco : undefined,
    ownerName:
      perfil.nome ||
      (email.includes('@')
        ? email.split('@')[0]
        : normalizedRole === 'operador'
          ? 'Operador'
          : 'Administrador'),
    email,
    role: normalizedRole,
    isSuperAdmin: normalizedRole === 'admin' && Boolean(perfil.is_super_admin),
    jobTitle: perfil.cargo || undefined,
    loggedInAt: new Date().toISOString(),
  };

  return { status: 'ok', session };
}

function normalizePathname(rawPathname) {
  if (!rawPathname || typeof rawPathname !== 'string') return null;
  let decoded;
  try {
    decoded = decodeURIComponent(rawPathname);
  } catch {
    return null;
  }
  if (decoded.includes('\0') || decoded.includes('\\') || decoded.includes('..')) {
    return null;
  }
  const normalized = decoded.replace(/\/{2,}/g, '/');
  if (normalized === '/') return '/';
  return normalized.endsWith('/') ? normalized.slice(0, -1) : normalized;
}

function stripQualifacasPrefix(pathname) {
  if (pathname === '/qualifacas') return '/';
  if (pathname.startsWith('/qualifacas/')) {
    return pathname.slice('/qualifacas'.length) || '/';
  }
  return pathname;
}

function isAlwaysBlockedPath(normalizedPath) {
  const candidates = [normalizedPath.toLowerCase()];
  const stripped = stripQualifacasPrefix(normalizedPath).toLowerCase();
  if (stripped !== candidates[0]) {
    candidates.push(stripped);
  }

  for (const p of candidates) {
    if (ALWAYS_BLOCKED_EXACT.has(p) || ALWAYS_BLOCKED_DIRS.has(p)) {
      return true;
    }
    for (const prefix of ALWAYS_BLOCKED_PREFIXES) {
      if (p.startsWith(prefix)) return true;
    }
    const segments = p.split('/').filter(Boolean);
    for (const seg of segments) {
      if (seg === '.env' || seg.startsWith('.env.')) return true;
      if (seg.endsWith('.secret') || seg.endsWith('.key') || seg.endsWith('.pem')) return true;
    }
  }
  return false;
}

function createSecurityMiddleware(options = {}) {
  const rootDir = options.rootDir || DEFAULT_ROOT;
  loadEnvFile(rootDir);

  const loginFailuresByIp = new Map();

  function getClientIp(req) {
    return String((req && req.socket && req.socket.remoteAddress) || 'unknown');
  }

  function pruneFailures(ip, now) {
    const list = loginFailuresByIp.get(ip);
    if (!list || list.length === 0) return [];
    const cutoff = now - RATE_LIMIT_WINDOW_MS;
    const active = list.filter((ts) => ts > cutoff);
    if (active.length === 0) {
      loginFailuresByIp.delete(ip);
    } else {
      loginFailuresByIp.set(ip, active);
    }
    return active;
  }

  function recordLoginFailure(ip) {
    const now = Date.now();
    const active = pruneFailures(ip, now);
    active.push(now);
    loginFailuresByIp.set(ip, active);
  }

  function clearLoginFailures(ip) {
    loginFailuresByIp.delete(ip);
  }

  function getVerifiedSession(req) {
    const cookies = parseCookies(req && req.headers && req.headers.cookie);
    const token = cookies[SESSION_COOKIE_NAME];
    if (!token) return null;
    return decryptSessionToken(token, rootDir);
  }

  return async function facasFlowSecurityMiddleware(req, res, next) {
    const method = String(req.method || 'GET').toUpperCase();
    let rawPathname = '/';
    try {
      const parsedUrl = new URL(req.url || '/', 'http://localhost');
      rawPathname = parsedUrl.pathname || '/';
    } catch {
      sendNeutral404(res, method);
      return;
    }

    const normalizedPath = normalizePathname(rawPathname);
    if (!normalizedPath) {
      sendNeutral404(res, method);
      return;
    }

    const strippedPath = stripQualifacasPrefix(normalizedPath);

    // 1. Always-blocked sensitive / legacy routes (404 even if authenticated)
    if (isAlwaysBlockedPath(normalizedPath)) {
      sendNeutral404(res, method);
      return;
    }

    // 2. Public Sign Up endpoints are permanently blocked with 404
    if (
      strippedPath === '/api/auth/register' ||
      strippedPath === '/api/auth/signup'
    ) {
      sendJson(res, 404, { error: 'Not Found' }, { 'X-Robots-Tag': 'noindex, nofollow' });
      return;
    }

    // 3. POST /api/auth/login (Single-Admin Lock + Rate Limiter + Encrypted Cookie)
    if (strippedPath === '/api/auth/login') {
      if (method !== 'POST') {
        sendJson(res, 404, { error: 'Not Found' });
        return;
      }

      const clientIp = getClientIp(req);
      const activeFailures = pruneFailures(clientIp, Date.now());
      if (activeFailures.length >= RATE_LIMIT_MAX_FAILURES) {
        sendJson(
          res,
          429,
          { error: 'Muitas tentativas de login falhas. Aguarde 15 minutos.' },
          { 'Retry-After': String(RATE_LIMIT_RETRY_AFTER_SEC) }
        );
        return;
      }

      let body;
      try {
        body = await readJsonBody(req);
      } catch (err) {
        sendJson(
          res,
          err && err.message === 'PAYLOAD_TOO_LARGE' ? 413 : 400,
          { error: 'Payload inválido.' }
        );
        return;
      }

      const email = String((body && body.email) || '').trim().toLowerCase();
      const password = String((body && body.password) || '');
      if (!email || !password) {
        recordLoginFailure(clientIp);
        sendJson(res, 400, { error: 'E-mail e senha são obrigatórios.' });
        return;
      }

      const { url: supabaseUrl, publishableKey } = getSupabaseEnv();
      if (!supabaseUrl || !publishableKey) {
        sendJson(res, 500, { error: 'Configuração de autenticação ausente no servidor.' });
        return;
      }

      let authRes;
      let authData;
      try {
        authRes = await fetch(`${supabaseUrl}/auth/v1/token?grant_type=password`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            apikey: publishableKey,
          },
          body: JSON.stringify({ email, password }),
        });
        authData = await authRes.json().catch(() => null);
      } catch {
        sendJson(res, 502, { error: 'Falha ao conectar ao serviço de autenticação.' });
        return;
      }

      if (
        !authRes.ok ||
        !authData ||
        !authData.access_token ||
        !authData.user ||
        !authData.user.id
      ) {
        recordLoginFailure(clientIp);
        sendJson(res, 401, { error: 'Credenciais inválidas.' });
        return;
      }

      const accessToken = String(authData.access_token);
      const refreshToken = String(authData.refresh_token || '');
      const tokenExpiresAt = parseTokenExpiresAtMs(authData);

      let profileCheck;
      try {
        profileCheck = await fetchProfileAndCompany(
          supabaseUrl,
          publishableKey,
          accessToken,
          authData.user.id,
          authData.user.email || email
        );
      } catch {
        await revokeSupabaseSession(supabaseUrl, publishableKey, accessToken);
        sendJson(res, 502, { error: 'Erro ao validar perfil administrativo.' });
        return;
      }

      if (profileCheck.status !== 'ok' || !profileCheck.session) {
        await revokeSupabaseSession(supabaseUrl, publishableKey, accessToken);
        recordLoginFailure(clientIp);
        sendJson(res, 401, { error: 'Credenciais inválidas.' });
        return;
      }

      clearLoginFailures(clientIp);

      const cookiePayload = {
        session: profileCheck.session,
        accessToken,
        refreshToken,
        tokenExpiresAt,
        exp: Date.now() + SESSION_TTL_MS,
      };
      const encryptedCookie = encryptSessionToken(cookiePayload, rootDir);

      sendJson(
        res,
        200,
        {
          session: profileCheck.session,
          supabase: {
            url: supabaseUrl,
            publishableKey,
            accessToken,
            refreshToken,
          },
        },
        {
          'Set-Cookie': buildSessionCookieHeader(encryptedCookie),
        }
      );
      return;
    }

    // 4. GET /api/auth/session
    if (strippedPath === '/api/auth/session') {
      if (method !== 'GET') {
        sendJson(res, 404, { error: 'Not Found' });
        return;
      }

      const auth = getVerifiedSession(req);
      if (!auth || !auth.accessToken) {
        sendJson(res, 401, { error: 'Não autenticado.' });
        return;
      }

      const { url: supabaseUrl, publishableKey } = getSupabaseEnv();
      if (!supabaseUrl || !publishableKey) {
        sendJson(res, 500, { error: 'Configuração de autenticação ausente no servidor.' });
        return;
      }

      let accessToken = auth.accessToken;
      let refreshToken = auth.refreshToken || '';
      let tokenExpiresAt = Number(auth.tokenExpiresAt) || 0;
      let currentSession = auth.session;
      let needsCookieRenewal = false;

      // Refresh Supabase token if expiring within 5 minutes
      if (refreshToken && (!tokenExpiresAt || tokenExpiresAt - Date.now() < REFRESH_THRESHOLD_MS)) {
        try {
          const refRes = await fetch(`${supabaseUrl}/auth/v1/token?grant_type=refresh_token`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              apikey: publishableKey,
            },
            body: JSON.stringify({ refresh_token: refreshToken }),
          });
          const refData = await refRes.json().catch(() => null);
          if (refRes.ok && refData && refData.access_token) {
            accessToken = String(refData.access_token);
            refreshToken = String(refData.refresh_token || refreshToken);
            tokenExpiresAt = parseTokenExpiresAtMs(refData);
            needsCookieRenewal = true;
          } else if (tokenExpiresAt > 0 && tokenExpiresAt <= Date.now()) {
            sendJson(
              res,
              401,
              { error: 'Sessão expirada.' },
              { 'Set-Cookie': buildClearSessionCookieHeader() }
            );
            return;
          }
        } catch {
          if (tokenExpiresAt > 0 && tokenExpiresAt <= Date.now()) {
            sendJson(
              res,
              401,
              { error: 'Sessão expirada.' },
              { 'Set-Cookie': buildClearSessionCookieHeader() }
            );
            return;
          }
        }
      }

      // Revalidate profile / company / brand identity when possible
      try {
        const reval = await fetchProfileAndCompany(
          supabaseUrl,
          publishableKey,
          accessToken,
          currentSession.userId,
          currentSession.email
        );
        if (reval.status === 'unauthorized' || reval.status === 'forbidden') {
          await revokeSupabaseSession(supabaseUrl, publishableKey, accessToken);
          sendJson(
            res,
            401,
            { error: 'Sessão inválida ou expirada.' },
            { 'Set-Cookie': buildClearSessionCookieHeader() }
          );
          return;
        }
        if (reval.status === 'ok' && reval.session) {
          currentSession = {
            ...reval.session,
            loggedInAt: currentSession.loggedInAt || reval.session.loggedInAt,
          };
          needsCookieRenewal = true;
        }
      } catch {
        // Keep validated encrypted session if transient network issue occurs
      }

      const extraHeaders = {};
      if (needsCookieRenewal) {
        const renewedCookie = encryptSessionToken(
          {
            session: currentSession,
            accessToken,
            refreshToken,
            tokenExpiresAt,
            exp: auth.exp,
          },
          rootDir
        );
        extraHeaders['Set-Cookie'] = buildSessionCookieHeader(renewedCookie);
      }

      sendJson(
        res,
        200,
        {
          session: currentSession,
          supabase: {
            url: supabaseUrl,
            publishableKey,
            accessToken,
            refreshToken,
          },
        },
        extraHeaders
      );
      return;
    }

    // 5. POST /api/auth/logout (requires valid ff_session; else 401)
    if (strippedPath === '/api/auth/logout') {
      if (method !== 'POST') {
        sendJson(res, 404, { error: 'Not Found' });
        return;
      }

      const auth = getVerifiedSession(req);
      if (!auth) {
        sendJson(res, 401, { error: 'Não autenticado.' });
        return;
      }

      const { url: supabaseUrl, publishableKey } = getSupabaseEnv();
      await revokeSupabaseSession(supabaseUrl, publishableKey, auth.accessToken);

      sendJson(
        res,
        200,
        { status: 'ok' },
        { 'Set-Cookie': buildClearSessionCookieHeader() }
      );
      return;
    }

    // 6. POST /api/auth/change-password (requires valid ff_session; else 401)
    if (strippedPath === '/api/auth/change-password') {
      if (method !== 'POST') {
        sendJson(res, 404, { error: 'Not Found' });
        return;
      }

      const auth = getVerifiedSession(req);
      if (!auth || !auth.session || !auth.session.email) {
        sendJson(res, 401, { error: 'Não autenticado.' });
        return;
      }

      let body;
      try {
        body = await readJsonBody(req);
      } catch {
        sendJson(res, 400, { error: 'Payload inválido.' });
        return;
      }

      const currentPassword = String((body && body.currentPassword) || '');
      const newPassword = String((body && body.newPassword) || '');
      if (!currentPassword) {
        sendJson(res, 400, { error: 'Informe sua senha atual.' });
        return;
      }
      if (newPassword.trim().length < 6) {
        sendJson(res, 400, { error: 'A nova senha deve ter pelo menos 6 caracteres.' });
        return;
      }

      const { url: supabaseUrl, publishableKey } = getSupabaseEnv();
      if (!supabaseUrl || !publishableKey) {
        sendJson(res, 500, { error: 'Configuração de autenticação ausente no servidor.' });
        return;
      }

      // Verify current password
      let verifyRes;
      let verifyData;
      try {
        verifyRes = await fetch(`${supabaseUrl}/auth/v1/token?grant_type=password`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            apikey: publishableKey,
          },
          body: JSON.stringify({
            email: auth.session.email,
            password: currentPassword,
          }),
        });
        verifyData = await verifyRes.json().catch(() => null);
      } catch {
        sendJson(res, 502, { error: 'Falha ao validar senha atual.' });
        return;
      }

      if (!verifyRes.ok || !verifyData || !verifyData.access_token) {
        sendJson(res, 401, { error: 'Senha atual incorreta.' });
        return;
      }

      // Update password via Supabase Auth
      let updateRes;
      let updateData;
      try {
        updateRes = await fetch(`${supabaseUrl}/auth/v1/user`, {
          method: 'PUT',
          headers: {
            'Content-Type': 'application/json',
            apikey: publishableKey,
            Authorization: `Bearer ${verifyData.access_token}`,
          },
          body: JSON.stringify({ password: newPassword }),
        });
        updateData = await updateRes.json().catch(() => null);
      } catch {
        sendJson(res, 502, { error: 'Falha ao atualizar senha no servidor.' });
        return;
      }

      if (!updateRes.ok) {
        sendJson(res, 400, {
          error:
            (updateData && (updateData.msg || updateData.error_description || updateData.message)) ||
            'Não foi possível atualizar a senha.',
        });
        return;
      }

      // Refresh session token with new password so cookie stays valid
      let nextAccessToken = String(verifyData.access_token);
      let nextRefreshToken = String(verifyData.refresh_token || auth.refreshToken || '');
      let nextExpiresAt = parseTokenExpiresAtMs(verifyData);

      try {
        const reloginRes = await fetch(`${supabaseUrl}/auth/v1/token?grant_type=password`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            apikey: publishableKey,
          },
          body: JSON.stringify({
            email: auth.session.email,
            password: newPassword,
          }),
        });
        const reloginData = await reloginRes.json().catch(() => null);
        if (reloginRes.ok && reloginData && reloginData.access_token) {
          nextAccessToken = String(reloginData.access_token);
          nextRefreshToken = String(reloginData.refresh_token || nextRefreshToken);
          nextExpiresAt = parseTokenExpiresAtMs(reloginData);
        }
      } catch {
        // fallback to verified token
      }

      const updatedCookie = encryptSessionToken(
        {
          session: auth.session,
          accessToken: nextAccessToken,
          refreshToken: nextRefreshToken,
          tokenExpiresAt: nextExpiresAt,
          exp: Date.now() + SESSION_TTL_MS,
        },
        rootDir
      );

      sendJson(
        res,
        200,
        { status: 'ok' },
        { 'Set-Cookie': buildSessionCookieHeader(updatedCookie) }
      );
      return;
    }

    // 7. Protect ALL other /api/* routes (never trust client headers like X-FacasFlow-Role)
    if (strippedPath === '/api' || strippedPath.startsWith('/api/')) {
      const auth = getVerifiedSession(req);
      if (!auth || !auth.session || !ALLOWED_LOGIN_ROLES.has(auth.session.role)) {
        sendJson(res, 401, { error: 'Não autenticado.' });
        return;
      }
      req.facasAuth = auth;
      if (typeof next === 'function') {
        next();
      } else {
        sendJson(res, 404, { error: 'Not Found' });
      }
      return;
    }

    // 8. Stealth 404 Camouflage & Secret Admin Portal & Chunk Guard
    const secretPath = getNormalizedSecretPath();
    const isSecretRoute = strippedPath === secretPath;
    const auth = getVerifiedSession(req);

    if (isSecretRoute) {
      if (method !== 'GET' && method !== 'HEAD') {
        sendNeutral404(res, method);
        return;
      }
      if (auth) {
        res.writeHead(302, {
          Location: '/dashboard',
          'Cache-Control': 'no-store',
          'X-Robots-Tag': 'noindex, nofollow, noarchive',
        });
        res.end();
        return;
      }
      sendSecretLoginPage(res, method);
      return;
    }

    // Unauthenticated visitors ALWAYS receive neutral 404 for EVERY other route
    if (!auth) {
      sendNeutral404(res, method);
      return;
    }

    // Authenticated admin routes
    if (method !== 'GET' && method !== 'HEAD') {
      sendNeutral404(res, method);
      return;
    }

    // Authenticated bundle serving
    if (BUNDLE_ROUTES.has(normalizedPath)) {
      const bundleFile = path.join(rootDir, 'dist', 'facasflow.bundle.js');
      if (!fs.existsSync(bundleFile)) {
        sendNeutral404(res, method);
        return;
      }
      try {
        const content = fs.readFileSync(bundleFile);
        res.writeHead(200, {
          'Content-Type': 'application/javascript; charset=utf-8',
          'Cache-Control': 'private, no-store',
          'X-Content-Type-Options': 'nosniff',
        });
        if (method === 'HEAD') {
          res.end();
        } else {
          res.end(content);
        }
      } catch {
        res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Internal Server Error');
      }
      return;
    }

    // Authenticated SPA routes
    if (AUTHENTICATED_SPA_ROUTES.has(strippedPath)) {
      const indexFile = path.join(rootDir, 'index.html');
      if (!fs.existsSync(indexFile)) {
        sendNeutral404(res, method);
        return;
      }
      try {
        const content = fs.readFileSync(indexFile);
        res.writeHead(200, {
          'Content-Type': 'text/html; charset=utf-8',
          'Cache-Control': 'private, no-store',
          'X-Robots-Tag': 'noindex, nofollow',
          'X-Content-Type-Options': 'nosniff',
        });
        if (method === 'HEAD') {
          res.end();
        } else {
          res.end(content);
        }
      } catch {
        res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Internal Server Error');
      }
      return;
    }

    // Any other unknown route -> 404 Not Found
    sendNeutral404(res, method);
  };
}

module.exports = {
  createSecurityMiddleware,
  loadEnvFile,
  encryptSessionToken,
  decryptSessionToken,
  NEUTRAL_404_HTML,
};
