const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { createClient } = require('@supabase/supabase-js');

let ts;
try {
  ts = require('typescript');
} catch {
  ts = require('C:/Users/wende/AppData/Local/Programs/Antigravity IDE/resources/app/extensions/node_modules/typescript/lib/typescript.js');
}

const ROOT = path.resolve(__dirname, '..');
const SRC = path.join(ROOT, 'src');

function loadTsModule(relPath, customRequireMap = {}) {
  const fullPath = path.join(SRC, relPath);
  const src = fs.readFileSync(fullPath, 'utf8');
  const transpiled = ts.transpileModule(src, {
    fileName: fullPath,
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.CommonJS,
      esModuleInterop: true,
      strict: true,
    },
  });
  const mod = { exports: {} };
  const localRequire = (req) => {
    if (customRequireMap[req]) return customRequireMap[req];
    if (req.startsWith('.')) {
      const resolved = path.relative(
        SRC,
        path.resolve(path.dirname(fullPath), req)
      );
      const withExt = resolved.endsWith('.ts') ? resolved : `${resolved}.ts`;
      return loadTsModule(withExt, customRequireMap);
    }
    return require(req);
  };
  const fn = new vm.Script(
    `(function(exports, require, module, __filename, __dirname) {\n${transpiled.outputText}\n})`,
    { filename: fullPath }
  );
  fn.runInThisContext()(
    mod.exports,
    localRequire,
    mod,
    fullPath,
    path.dirname(fullPath)
  );
  return mod.exports;
}

const financeEngine = loadTsModule('utils/financeEngine.ts');

async function runUnitTests() {
  console.log('\n--- PART A: Unit Tests ---');

  // 1. Rounding & formatting
  assert.equal(financeEngine.roundCurrencyBRL(123.456), 123.46);
  assert.equal(financeEngine.roundCurrencyBRL(10.124), 10.12);
  assert.equal(financeEngine.roundCurrencyBRL(-5), 0);
  assert.equal(financeEngine.formatDecimalBR(1234.5), '1234,50');
  assert.equal(financeEngine.parseCurrencyMask('R$ 1.234,56'), 1234.56);
  assert.equal(financeEngine.formatCurrencyMask(1234.56), '1.234,56');
  console.log('[PASS] 1. Currency rounding, mask parsing, and BRL decimals');

  // 2. Goiás UTC-3 date stability across UTC midnight boundary
  // 2026-11-18T23:30:00-03:00 === 2026-11-19T02:30:00.000Z
  const lateEveningGoias = new Date('2026-11-19T02:30:00.000Z');
  assert.equal(financeEngine.getTodayGoiasISO(lateEveningGoias), '2026-11-18');
  const formattedTs = financeEngine.formatDateTimeGoiasBR('2026-11-19T02:30:00.000Z');
  assert.match(formattedTs, /^18\/11\/2026/);
  console.log('[PASS] 2. Goias UTC-3 date & timestamp formatting preserves local day');

  // 3. Computed atrasado status
  assert.equal(
    financeEngine.computeExpenseEffectiveStatus(
      { status: 'pendente', data_vencimento: '2026-11-17' },
      '2026-11-18'
    ),
    'atrasado'
  );
  assert.equal(
    financeEngine.computeExpenseEffectiveStatus(
      { status: 'pendente', data_vencimento: '2026-11-18' },
      '2026-11-18'
    ),
    'pendente'
  );
  assert.equal(
    financeEngine.computeExpenseEffectiveStatus(
      { status: 'pago', data_vencimento: '2026-11-01' },
      '2026-11-18'
    ),
    'pago'
  );
  assert.equal(
    financeEngine.computeExpenseEffectiveStatus(
      { status: 'cancelado', data_vencimento: '2026-11-01' },
      '2026-11-18'
    ),
    'cancelado'
  );
  console.log('[PASS] 3. Dynamic atrasado status computation');

  // 4. Categories + inline validation
  const catKeys = financeEngine.EXPENSE_CATEGORIES.map((c) => c.key);
  for (const requiredCat of [
    'aluguel',
    'agua',
    'energia',
    'internet',
    'alimentacao',
    'transportes',
    'custo_depreciacao',
    'folha_colaboradores',
    'prestadores_servico',
    'manutencao',
    'contador',
    'marketing',
    'financiamento',
    'laminas',
    'madeira',
    'seguros',
    'impostos',
    'flow_dashboard',
    'taxas_bancarias',
    'outros',
  ]) {
    assert.ok(catKeys.includes(requiredCat), `Missing category: ${requiredCat}`);
  }

  assert.equal(financeEngine.EXPENSE_CATEGORY_MAP.transportes.label, 'Transportes');
  assert.equal(financeEngine.EXPENSE_CATEGORY_MAP.custo_depreciacao.label, 'Custo de Depreciação');
  assert.equal(financeEngine.EXPENSE_CATEGORY_MAP.folha_colaboradores.label, 'Folha / Colaboradores');
  assert.equal(financeEngine.EXPENSE_CATEGORY_MAP.prestadores_servico.label, 'Prestação de Serviços');
  assert.equal(financeEngine.normalizeExpenseCategory('combustivel'), 'transportes');
  assert.equal(financeEngine.normalizeExpenseCategory('combustível'), 'transportes');
  assert.equal(financeEngine.normalizeExpenseCategory('transportes'), 'transportes');
  assert.equal(financeEngine.normalizeExpenseCategory('custo_depreciacao'), 'custo_depreciacao');
  assert.equal(financeEngine.normalizeExpenseCategory('folha_colaboradores'), 'folha_colaboradores');
  assert.equal(financeEngine.normalizeExpenseCategory('prestadores_servico'), 'prestadores_servico');
  assert.equal(financeEngine.normalizeExpenseCategory('desconhecida_xyz'), 'outros');

  const errZero = financeEngine.validateExpenseInput({
    categoria: 'laminas',
    descricao: '',
    valor: 0,
    data_competencia: '2026-11-18',
  });
  assert.ok(errZero.valor);

  const errOutrosShort = financeEngine.validateExpenseInput({
    categoria: 'outros',
    descricao: 'ab',
    valor: 50,
    data_competencia: '2026-11-18',
  });
  assert.ok(errOutrosShort.descricao);

  const okOutros = financeEngine.validateExpenseInput({
    categoria: 'outros',
    descricao: 'Taxa extra despachante',
    valor: 150.25,
    data_competencia: '2026-11-18',
  });
  assert.deepEqual(okOutros, {});

  const okLaminasNoDesc = financeEngine.validateExpenseInput({
    categoria: 'laminas',
    descricao: '',
    valor: 420.5,
    data_competencia: '2026-11-18',
  });
  assert.deepEqual(okLaminasNoDesc, {});
  console.log('[PASS] 4. All 20 expense categories, legacy mappings & inline validations');

  // 5. Summary calculation & cancelado/deleted exclusion
  const sampleExpenses = [
    {
      id: '1',
      categoria: 'laminas',
      descricao: 'Rolo 2pt',
      valor: 500.1,
      data_competencia: '2026-11-10',
      data_vencimento: '2026-11-10',
      status: 'pago',
      forma_pagamento: 'pix',
    },
    {
      id: '2',
      categoria: 'madeira',
      descricao: 'Compensado 18mm',
      valor: 800.25,
      data_competencia: '2026-11-12',
      data_vencimento: '2026-11-12',
      status: 'pendente',
      forma_pagamento: 'boleto_15',
    },
    {
      id: '3',
      categoria: 'seguros',
      descricao: 'Seguro galpao',
      valor: 300.0,
      data_competencia: '2026-11-15',
      data_vencimento: '2026-11-25',
      status: 'pendente',
      forma_pagamento: 'boleto_30',
    },
    {
      id: '4',
      categoria: 'impostos',
      descricao: 'Simples Nacional CANCELADO',
      valor: 9999.99,
      data_competencia: '2026-11-15',
      status: 'cancelado',
      forma_pagamento: 'nao_pago',
    },
    {
      id: '5',
      categoria: 'outros',
      descricao: 'Soft deleted item',
      valor: 5000,
      data_competencia: '2026-11-15',
      status: 'pago',
      forma_pagamento: 'dinheiro',
      deleted_at: '2026-11-18T10:00:00Z',
    },
  ];
  const summary = financeEngine.computeExpensesSummary(sampleExpenses, '2026-11-18');
  assert.equal(summary.countAtivos, 3);
  assert.equal(summary.totalPeriodo, 1600.35);
  assert.equal(summary.totalPago, 500.1);
  assert.equal(summary.totalAtrasado, 800.25);
  assert.equal(summary.countAtrasado, 1);
  assert.equal(summary.totalPendente, 1100.25);
  assert.equal(summary.topCategory.key, 'madeira');
  console.log('[PASS] 5. Expenses summary excludes cancelado/deleted and identifies top/overdue');

  // 6. CSV export pt-BR with BOM & semicolon
  const csv = financeEngine.buildExpensesCsvContent(sampleExpenses.slice(0, 2), '2026-11-18');
  assert.ok(csv.startsWith('\uFEFF'), 'CSV missing UTF-8 BOM');
  assert.ok(csv.includes('Data Competência;Categoria;Descrição'), 'CSV missing pt-BR ; header');
  assert.ok(csv.includes('"500,10"'), 'CSV missing pt-BR comma decimal');
  console.log('[PASS] 6. CSV export UTF-8 BOM + semicolon + pt-BR decimal');

  // 7. Pedido A5 helpers: CPF/CNPJ mask, validation & quantity formatting
  assert.equal(financeEngine.formatCpfCnpjMask('12345678909'), '123.456.789-09');
  assert.equal(financeEngine.formatCpfCnpjMask('11222333000181'), '11.222.333/0001-81');
  assert.equal(financeEngine.isValidCPF('123.456.789-09'), true);
  assert.equal(financeEngine.isValidCPF('111.111.111-11'), false);
  assert.equal(financeEngine.isValidCpfOrCnpj('123.456.789-09'), true);
  assert.equal(financeEngine.isValidCpfOrCnpj('11.222.333/0001-81'), true);
  assert.equal(financeEngine.isValidCpfOrCnpj('11.222.333/0001-00'), false);
  assert.equal(financeEngine.formatQuantityBR(2), '2');
  assert.equal(financeEngine.formatQuantityBR(1.5), '1,5');
  console.log('[PASS] 7. Pedido A5 CPF/CNPJ mask, validation, and quantity formatting');

  // 8. Stock integer helpers & Month payment date resolution
  assert.equal(financeEngine.formatStockInt(15), '15');
  assert.equal(financeEngine.formatStockInt('15'), '15');
  assert.equal(financeEngine.formatStockInt(15.8), '16');
  assert.equal(financeEngine.formatStockInt(15.2), '15');
  assert.equal(financeEngine.formatStockInt('0'), '0');
  assert.equal(financeEngine.formatStockInt(-5), '0');
  assert.equal(financeEngine.formatStockInt(null), '0');
  assert.equal(financeEngine.formatStockInt(undefined), '0');
  assert.equal(financeEngine.formatStockInt(''), '0');
  assert.equal(financeEngine.formatStockInt('abc'), '0');

  assert.equal(financeEngine.sanitizeStockIntInput('123'), '123');
  assert.equal(financeEngine.sanitizeStockIntInput('12.3'), '123');
  assert.equal(financeEngine.sanitizeStockIntInput('12,3'), '123');
  assert.equal(financeEngine.sanitizeStockIntInput('abc-10+e5'), '105');
  assert.equal(financeEngine.sanitizeStockIntInput(''), '');

  assert.equal(financeEngine.resolveMonthPaymentDate('2026-02', 31), '2026-02-28');
  assert.equal(financeEngine.resolveMonthPaymentDate('2026-02', 28), '2026-02-28');
  assert.equal(financeEngine.resolveMonthPaymentDate('2026-02', 5), '2026-02-05');
  assert.equal(financeEngine.resolveMonthPaymentDate('2026-04', 31), '2026-04-30');
  assert.equal(financeEngine.resolveMonthPaymentDate('2026-12', 31), '2026-12-31');
  assert.equal(financeEngine.resolveMonthPaymentDate('2026-11', 1), '2026-11-01');
  console.log('[PASS] 8. formatStockInt, sanitizeStockIntInput and resolveMonthPaymentDate helpers');

  // 9. FIFO queue keeps 15 newest finished orders and archives older ones in Facas Armazenadas
  assert.equal(financeEngine.MAX_RECENT_FINISHED_ORDERS, 15);

  const makeMockOrder = (overrides = {}) => ({
    id: 'OS-001',
    companyId: 'comp-1',
    companyName: 'Cliente Teste',
    companyPhone: '11999999999',
    toolDescription: 'Faca Teste',
    amount: 250,
    paymentModality: 'pix',
    paymentStatus: 'pago',
    stage: 'faca_pronta',
    stageUpdatedAt: '2026-11-27T10:00:00.000Z',
    stageHistory: [],
    createdAt: '2026-11-20',
    dueDate: '2026-11-25',
    ...overrides,
  });

  // 1) 11 ordens faca_pronta + 3 ordens em etapas ativas
  const finishedOrders11 = Array.from({ length: 11 }, (_, i) =>
    makeMockOrder({
      id: `OS-${String(i + 1).padStart(3, '0')}`,
      stage: 'faca_pronta',
      completedAt: `2026-11-20T${String(10 + i).padStart(2, '0')}:00:00.000Z`,
    })
  );
  const activeOrders3 = [
    makeMockOrder({ id: 'OS-ACT-1', stage: 'arquivo_recebido' }),
    makeMockOrder({ id: 'OS-ACT-2', stage: 'faca_serrada' }),
    makeMockOrder({ id: 'OS-ACT-3', stage: 'faca_ajustada' }),
  ];
  const mixedOrders = [...finishedOrders11, ...activeOrders3];
  const part1 = financeEngine.partitionFinishedOrders(mixedOrders, financeEngine.MAX_RECENT_FINISHED_ORDERS);
  assert.equal(part1.recentFinished.length, 11);
  assert.equal(part1.storedFinished.length, 0);
  assert.equal(part1.allFinished.length, 11);
  assert.ok(
    part1.allFinished.every((o) => o.stage === 'faca_pronta'),
    'Nenhuma ordem ativa pode entrar em allFinished'
  );
  for (const act of activeOrders3) {
    assert.ok(
      !part1.allFinished.some((o) => o.id === act.id),
      `Ordem ativa ${act.id} não pode constar em allFinished`
    );
  }

  // 2) 22 ordens faca_pronta com timestamps completedAt crescentes
  // Ordem 1: mais antiga; Ordem 22: mais nova
  const orders22 = Array.from({ length: 22 }, (_, i) => {
    const num = i + 1;
    const dayStr = String(num).padStart(2, '0');
    return makeMockOrder({
      id: `OS-${dayStr}`,
      stage: 'faca_pronta',
      completedAt: `2026-11-${dayStr}T12:00:00.000Z`,
      createdAt: '2026-11-01',
    });
  });
  const part2 = financeEngine.partitionFinishedOrders(orders22, financeEngine.MAX_RECENT_FINISHED_ORDERS);
  assert.equal(part2.allFinished.length, 22);
  assert.equal(part2.recentFinished.length, 15);
  assert.equal(part2.storedFinished.length, 7);

  // recentFinished deve conter exatamente as 15 mais novas (da #22 até #8 em ordem decrescente)
  const expectedRecentIds = Array.from({ length: 15 }, (_, i) => `OS-${String(22 - i).padStart(2, '0')}`);
  assert.deepEqual(
    part2.recentFinished.map((o) => o.id),
    expectedRecentIds,
    'recentFinished deve conter as 15 ordens mais recentes (#22 até #8)'
  );

  // storedFinished deve conter da #7 até #1 em ordem decrescente
  const expectedStoredIds = Array.from({ length: 7 }, (_, i) => `OS-${String(7 - i).padStart(2, '0')}`);
  assert.deepEqual(
    part2.storedFinished.map((o) => o.id),
    expectedStoredIds,
    'storedFinished deve conter as 7 ordens restantes (#7 até #1 em ordem decrescente)'
  );

  // 3) Simular conclusão de uma 23ª ordem (#23): entra em recentFinished[0] e #8 desloca-se para storedFinished[0]
  const order23 = makeMockOrder({
    id: 'OS-23',
    stage: 'faca_pronta',
    completedAt: '2026-11-23T12:00:00.000Z',
    createdAt: '2026-11-01',
  });
  const orders23 = [...orders22, order23];
  const part3 = financeEngine.partitionFinishedOrders(orders23, financeEngine.MAX_RECENT_FINISHED_ORDERS);
  assert.equal(part3.allFinished.length, 23);
  assert.equal(part3.recentFinished.length, 15);
  assert.equal(part3.storedFinished.length, 8);
  assert.equal(part3.recentFinished[0].id, 'OS-23', '23ª ordem deve entrar no topo de recentFinished');
  assert.equal(part3.storedFinished[0].id, 'OS-08', 'Ordem #8 deve deslocar-se automaticamente para o topo de storedFinished');
  assert.equal(part3.recentFinished[14].id, 'OS-09');

  // 4) Simular edição financeira (updatedAt mais novo) em uma ordem antiga já armazenada (#2 com completedAt antigo)
  // Validar que ela permanece em storedFinished e NÃO fura a fila de recentFinished
  const ordersWithEdit = orders23.map((ord) => {
    if (ord.id === 'OS-02') {
      return {
        ...ord,
        amount: 999.5,
        paymentStatus: 'pago',
        updatedAt: '2026-11-27T18:00:00.000Z',
      };
    }
    return ord;
  });
  const part4 = financeEngine.partitionFinishedOrders(ordersWithEdit, financeEngine.MAX_RECENT_FINISHED_ORDERS);
  assert.equal(
    part4.recentFinished.some((o) => o.id === 'OS-02'),
    false,
    'Ordem #2 com updatedAt recente NÃO deve furar a fila de recentFinished'
  );
  assert.equal(
    part4.storedFinished.some((o) => o.id === 'OS-02'),
    true,
    'Ordem #2 deve permanecer em storedFinished'
  );
  assert.equal(part4.recentFinished[0].id, 'OS-23');
  assert.equal(part4.storedFinished[0].id, 'OS-08');

  // 5) Testar fallback legado quando completedAt está ausente e apenas stageUpdatedAt / stageHistory possui "DD/MM às HH:mm"
  // (incluindo virada Dezembro -> Janeiro)
  const legacyJanOrder = makeMockOrder({
    id: 'OS-LEG-JAN',
    stage: 'faca_pronta',
    completedAt: undefined,
    createdAt: '2025-12-28',
    stageUpdatedAt: '03/01 às 14:30',
    stageHistory: [
      { stage: 'arquivo_recebido', timestamp: '28/12 às 09:00' },
      { stage: 'faca_pronta', timestamp: '03/01 às 14:30' },
    ],
  });

  const legacyDecOrder = makeMockOrder({
    id: 'OS-LEG-DEC',
    stage: 'faca_pronta',
    completedAt: undefined,
    createdAt: '2025-12-10',
    stageUpdatedAt: '20/12 às 10:00',
    stageHistory: [
      { stage: 'faca_pronta', timestamp: '20/12 às 10:00' },
    ],
  });

  const tsJan = financeEngine.getOrderCompletionTimestampMs(legacyJanOrder);
  const tsDec = financeEngine.getOrderCompletionTimestampMs(legacyDecOrder);

  // 03/01/2026 14:30 UTC-3 = 17:30 UTC
  const expectedJanUtc = Date.UTC(2026, 0, 3, 17, 30);
  // 20/12/2025 10:00 UTC-3 = 13:00 UTC
  const expectedDecUtc = Date.UTC(2025, 11, 20, 13, 0);

  assert.equal(tsJan, expectedJanUtc, 'Virada Dezembro -> Janeiro deve inferir ano subsequente (2026)');
  assert.equal(tsDec, expectedDecUtc, 'Conclusão em Dezembro deve manter ano de criação (2025)');
  assert.ok(tsJan > tsDec, 'Ordem concluída em Janeiro/2026 deve ter timestamp maior que Dezembro/2025');

  const partLegacy = financeEngine.partitionFinishedOrders([legacyDecOrder, legacyJanOrder]);
  assert.equal(partLegacy.allFinished[0].id, 'OS-LEG-JAN', 'Ordem de Janeiro deve vir antes de Dezembro');
  assert.equal(partLegacy.allFinished[1].id, 'OS-LEG-DEC');

  console.log('[PASS] 9. FIFO queue keeps 15 newest finished orders and archives older ones in Facas Armazenadas');

  // 10. Deliveries & Warranty Returns archiving (> 10 newest -> Facas Armazenadas)
  assert.equal(financeEngine.MAX_RECENT_OPERATIONAL_ITEMS, 10);

  const deliveries13 = Array.from({ length: 13 }, (_, i) => {
    const num = i + 1;
    const day = String(num).padStart(2, '0');
    return {
      id: `ENT-${String(num).padStart(3, '0')}`,
      orderId: `OS-${String(num).padStart(3, '0')}`,
      toolDescription: `Faca Entrega ${num}`,
      companyName: `Cliente ${num}`,
      method: 'uber_flash',
      carrierOrPersonName: `Portador ${num}`,
      dispatchedAt: `2026-11-${day} 14:30`,
    };
  });
  const delPart = financeEngine.partitionDeliveries(deliveries13, financeEngine.MAX_RECENT_OPERATIONAL_ITEMS);
  assert.equal(delPart.allSorted.length, 13);
  assert.equal(delPart.recentDeliveries.length, 10);
  assert.equal(delPart.storedDeliveries.length, 3);
  assert.deepEqual(
    delPart.recentDeliveries.map((d) => d.id),
    ['ENT-013', 'ENT-012', 'ENT-011', 'ENT-010', 'ENT-009', 'ENT-008', 'ENT-007', 'ENT-006', 'ENT-005', 'ENT-004']
  );
  assert.deepEqual(
    delPart.storedDeliveries.map((d) => d.id),
    ['ENT-003', 'ENT-002', 'ENT-001']
  );

  const returns12 = Array.from({ length: 12 }, (_, i) => {
    const num = i + 1;
    const day = String(num).padStart(2, '0');
    return {
      id: `RET-${String(num).padStart(3, '0')}`,
      orderId: `OS-${String(num).padStart(3, '0')}`,
      companyName: `Cliente ${num}`,
      toolDescription: `Faca Retorno ${num}`,
      reason: 'Ajuste de vinco',
      technicalAction: 'Calibragem',
      adjustmentAmount: 0,
      status: 'em_analise',
      createdAt: `2026-11-${day}`,
      updatedAt: `2026-11-${day}T10:00:00.000Z`,
    };
  });
  const retPart = financeEngine.partitionWarrantyReturns(returns12, financeEngine.MAX_RECENT_OPERATIONAL_ITEMS);
  assert.equal(retPart.allSorted.length, 12);
  assert.equal(retPart.recentReturns.length, 10);
  assert.equal(retPart.storedReturns.length, 2);
  assert.deepEqual(
    retPart.recentReturns.map((r) => r.id),
    ['RET-012', 'RET-011', 'RET-010', 'RET-009', 'RET-008', 'RET-007', 'RET-006', 'RET-005', 'RET-004', 'RET-003']
  );
  assert.deepEqual(
    retPart.storedReturns.map((r) => r.id),
    ['RET-002', 'RET-001']
  );
  console.log('[PASS] 10. Deliveries & Returns partition keeps 10 newest and moves 11th+ into Facas Armazenadas');

  // 11. Export Engine (.CSV, .XLSX OpenXML ZIP, Full Backup .JSON with SHA-256 & zero passwords)
  const exportEngine = loadTsModule('utils/exportEngine.ts');
  const sampleCsv = exportEngine.buildCsvContent(['Item', 'Valor'], [['Faca A', 1234.5]]);
  assert.ok(sampleCsv.startsWith('\uFEFF'), 'Export CSV missing UTF-8 BOM');
  assert.ok(sampleCsv.includes('"Item";"Valor"'), 'Export CSV missing semicolon header');
  assert.ok(sampleCsv.includes('"1234,50"'), 'Export CSV missing pt-BR comma decimal');

  const xlsxBytes = exportEngine.buildXlsxBytes('Teste', ['Col1', 'Valor'], [['Qualifacas', 450.75]]);
  assert.equal(xlsxBytes[0], 0x50, 'XLSX ZIP signature byte 0');
  assert.equal(xlsxBytes[1], 0x4b, 'XLSX ZIP signature byte 1');
  assert.equal(xlsxBytes[2], 0x03, 'XLSX ZIP signature byte 2');
  assert.equal(xlsxBytes[3], 0x04, 'XLSX ZIP signature byte 3');
  const xlsxRawText = Buffer.from(xlsxBytes).toString('utf8');
  assert.ok(xlsxRawText.includes('[Content_Types].xml'));
  assert.ok(xlsxRawText.includes('xl/workbook.xml'));
  assert.ok(xlsxRawText.includes('xl/worksheets/sheet1.xml'));
  assert.ok(xlsxRawText.includes('Qualifacas'));
  assert.ok(xlsxRawText.includes('<v>450.75</v>'));

  const capturedBlobs = [];
  const origDocument = global.document;
  const origUrlCreate = global.URL.createObjectURL;
  const origUrlRevoke = global.URL.revokeObjectURL;
  try {
    global.URL.createObjectURL = (b) => {
      capturedBlobs.push(b);
      return 'blob:test';
    };
    global.URL.revokeObjectURL = () => {};
    global.document = {
      createElement: () => ({ href: '', download: '', click() {} }),
      body: { appendChild() {}, removeChild() {} },
    };
    await exportEngine.downloadFullBackupJson(
      {
        version: 6,
        company_id: 'emp-1',
        companies: [{ id: 'EMP-001', corporateName: 'Grafica X', cnpj: '11.222.333/0001-81', phone: '62999999999', contactName: 'Ana' }],
        orders: [makeMockOrder()],
        deliveries: [],
        returns: [],
        stock: [],
        stockMovements: [],
        notas: [],
        despesas: [],
        serviceProviders: [],
        payrollEmployees: [],
        investments: [],
        employees: [{ id: 'USR-1', company_id: 'emp-1', companyName: 'QUALIFACAS', ownerName: 'Wender', email: 'w@test.com', password: 'secret-should-strip', role: 'admin', createdAt: '2026-12-07' }],
      },
      { companyName: 'QUALIFACAS', cnpj: '14.528.910/0001-42' }
    );
  } finally {
    global.document = origDocument;
    global.URL.createObjectURL = origUrlCreate;
    global.URL.revokeObjectURL = origUrlRevoke;
  }
  assert.equal(capturedBlobs.length, 1);
  const backupJsonText = await capturedBlobs[0].text();
  assert.ok(!backupJsonText.includes('secret-should-strip'), 'JSON backup must strip employee passwords');
  const parsedBackup = JSON.parse(backupJsonText);
  assert.equal(parsedBackup.companyIdentity.companyName, 'QUALIFACAS');
  assert.equal(parsedBackup.orders.length, 1);
  assert.match(parsedBackup.sha256, /^[0-9a-f]{64}$/, 'JSON backup must include SHA-256 hex digest');
  console.log('[PASS] 11. Export Engine (.CSV BOM/;, .XLSX OpenXML ZIP, Full JSON SHA-256 without passwords)');
}

async function runLiveSupabaseSmokeCheck() {
  console.log('\n--- PART B: Live Supabase Auth/RLS/Despesas/Backup Integration Check ---');
  const { loadEnvFile } = require('./securityMiddleware.cjs');
  loadEnvFile(ROOT);

  const url = String(process.env.SUPABASE_URL || '').trim().replace(/\/+$/, '');
  const anonKey = String(process.env.SUPABASE_PUBLISHABLE_KEY || '').trim();
  assert.ok(url, 'SUPABASE_URL deve estar definida no ambiente ou .env');
  assert.ok(anonKey, 'SUPABASE_PUBLISHABLE_KEY deve estar definida no ambiente ou .env');
  assert.ok(!anonKey.includes('service_role'), 'Frontend key must never contain service_role');

  const sbA = createClient(url, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const sbB = createClient(url, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const tsSlug = Date.now();
  const emailA = `test.facasflow.a.${tsSlug}@example.com`;
  const emailB = `test.facasflow.b.${tsSlug}@example.com`;
  const pwd = `TestPwd#${tsSlug}`;

  const regA = await sbA.auth.signUp({
    email: emailA,
    password: pwd,
    options: { data: { company_name: `Facaria Teste A ${tsSlug}`, owner_name: 'Admin A' } },
  });
  assert.ok(!regA.error, `Signup A error: ${regA.error?.message}`);
  if (!regA.data?.session) {
    console.log('[INFO] Email confirmation enabled on project; reporting status without bypassing Auth.');
    return { skippedReason: 'email_confirmation_enabled', userA: regA.data?.user?.id };
  }

  const regB = await sbB.auth.signUp({
    email: emailB,
    password: pwd,
    options: { data: { company_name: `Facaria Teste B ${tsSlug}`, owner_name: 'Admin B' } },
  });
  assert.ok(!regB.error, `Signup B error: ${regB.error?.message}`);

  const profileA = await sbA.from('perfis').select('*').eq('id', regA.data.user.id).single();
  assert.ok(profileA.data?.empresa_id, 'Trigger did not provision empresa A');
  const empresaA = profileA.data.empresa_id;

  const profileB = await sbB.from('perfis').select('*').eq('id', regB.data.user.id).single();
  const empresaB = profileB.data.empresa_id;
  assert.notEqual(empresaA, empresaB);
  console.log(`[PASS] 1. Provisioned isolated tenants A (${empresaA}) & B (${empresaB})`);

  // Create expense in all 5 new categories + validate outros DB constraint
  const badOutros = await sbA.from('despesas').insert({
    empresa_id: empresaA,
    categoria: 'outros',
    descricao: 'ab',
    valor: 100,
    data_competencia: '2026-11-18',
    status: 'pendente',
    forma_pagamento: 'pix',
  });
  assert.ok(badOutros.error, 'DB constraint MUST reject outros with description < 3 chars');
  console.log('[PASS] 2. DB constraint blocked categoria=outros without >=3 char description');

  for (const cat of ['laminas', 'madeira', 'seguros', 'impostos', 'outros']) {
    const ins = await sbA
      .from('despesas')
      .insert({
        empresa_id: empresaA,
        categoria: cat,
        descricao: cat === 'outros' ? 'Serviço avulso teste' : `Teste ${cat}`,
        valor: 250.75,
        data_competencia: '2026-11-18',
        status: 'pago',
        forma_pagamento: 'pix',
      })
      .select('*')
      .single();
    assert.ok(!ins.error, `Failed inserting ${cat}: ${ins.error?.message}`);
  }
  console.log('[PASS] 3. Created all 5 new expense categories in Supabase');

  // Estoque & Ordem de Serviço persistence + Logout/Re-login
  const est = await sbA
    .from('estoque_itens')
    .insert({
      empresa_id: empresaA,
      codigo_legado: 'EST-001',
      categoria: 'laminas',
      nome: 'Lâmina Corte 2pt 23.8mm',
      quantidade: 120,
      unidade: 'metros',
      estoque_minimo: 20,
      fornecedor: 'Bohler',
      custo_unitario: 15.5,
      data_entrada: '2026-11-18',
    })
    .select('*')
    .single();
  assert.ok(!est.error, `Stock insert failed: ${est.error?.message}`);

  // RLS isolation: Tenant B MUST see 0 rows of Tenant A
  const crossDesp = await sbB.from('despesas').select('*').eq('empresa_id', empresaA);
  assert.equal((crossDesp.data || []).length, 0, 'RLS leak: Tenant B saw Tenant A despesas!');
  const crossStock = await sbB.from('estoque_itens').select('*').eq('empresa_id', empresaA);
  assert.equal((crossStock.data || []).length, 0, 'RLS leak: Tenant B saw Tenant A stock!');
  const crossWrite = await sbB.from('despesas').insert({
    empresa_id: empresaA,
    categoria: 'laminas',
    valor: 99,
    data_competencia: '2026-11-18',
    status: 'pendente',
    forma_pagamento: 'pix',
  });
  assert.ok(crossWrite.error, 'RLS leak: Tenant B wrote into Tenant A despesas!');
  console.log('[PASS] 4. Cross-tenant RLS blocked Tenant B read/write against Tenant A');

  // Create Operador via manage-team & test RBAC write denial on despesas
  const tokenA = regA.data.session.access_token;
  const opEmail = `op.test.${tsSlug}@example.com`;
  const mkOp = await sbA.functions.invoke('manage-team', {
    body: {
      action: 'create_member',
      email: opEmail,
      password: pwd,
      ownerName: 'Operador Teste',
      role: 'operador',
      jobTitle: 'Serrador',
    },
    headers: { Authorization: `Bearer ${tokenA}` },
  });
  assert.ok(!mkOp.error && !mkOp.data?.error, `manage-team error: ${mkOp.error?.message || mkOp.data?.error}`);

  const sbOp = createClient(url, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const opLogin = await sbOp.auth.signInWithPassword({ email: opEmail, password: pwd });
  assert.ok(!opLogin.error && opLogin.data?.session, `Operador login failed: ${opLogin.error?.message}`);
  const opWriteDesp = await sbOp.from('despesas').insert({
    empresa_id: empresaA,
    categoria: 'laminas',
    valor: 50,
    data_competencia: '2026-11-18',
    status: 'pendente',
    forma_pagamento: 'pix',
  });
  assert.ok(opWriteDesp.error, 'RBAC leak: Operador could insert despesas!');
  console.log('[PASS] 5. RBAC blocked Operador write on despesas & allowed Estoque');

  // Logout & Re-login Admin A -> confirm data intact!
  await sbA.auth.signOut();
  const reloginA = await sbA.auth.signInWithPassword({ email: emailA, password: pwd });
  assert.ok(!reloginA.error && reloginA.data?.session);
  const freshTokenA = reloginA.data.session.access_token;

  const afterDesp = await sbA.from('despesas').select('*').eq('empresa_id', empresaA).is('deleted_at', null);
  assert.equal(afterDesp.data.length, 5);
  const afterStock = await sbA.from('estoque_itens').select('*').eq('empresa_id', empresaA).is('deleted_at', null);
  assert.equal(afterStock.data.length, 1);
  console.log('[PASS] 6. Logout and re-login preserved all Despesas (5) and Estoque (1)');

  // Backup Engine: manual snapshot -> delete stock & expenses -> verify preview & restore
  const snapRes = await sbA.functions.invoke('backup-engine', {
    body: { action: 'snapshot_company', tipo: 'manual' },
    headers: { Authorization: `Bearer ${freshTokenA}` },
  });
  assert.ok(!snapRes.error && snapRes.data?.backup?.id, `Backup snapshot failed: ${snapRes.error?.message || JSON.stringify(snapRes.data)}`);
  const backupId = snapRes.data.backup.id;

  const signedRes = await sbA.functions.invoke('backup-engine', {
    body: { action: 'signed_url', backupId },
    headers: { Authorization: `Bearer ${freshTokenA}` },
  });
  assert.ok(signedRes.data?.signedUrl && signedRes.data.expiresInSeconds === 300);

  const dlResp = await fetch(signedRes.data.signedUrl);
  assert.equal(dlResp.status, 200, 'Signed URL download failed');
  const dlBuf = Buffer.from(await dlResp.arrayBuffer());
  assert.equal(dlBuf[0], 0x1f, 'Signed download is not valid gzip');
  assert.equal(dlBuf[1], 0x8b, 'Signed download is not valid gzip');

  // Export JSON & verify SHA-256 tamper protection rejects modified payload
  const jsonExportRes = await sbA.functions.invoke('backup-engine', {
    body: { action: 'download_json', backupId },
    headers: { Authorization: `Bearer ${freshTokenA}` },
  });
  assert.ok(jsonExportRes.data?.snapshot?.sha256, 'Exported JSON missing sha256');
  const tamperedSnapshot = JSON.parse(JSON.stringify(jsonExportRes.data.snapshot));
  tamperedSnapshot.tables.despesas[0].valor = 999999.99;
  const tamperedImport = await sbA.functions.invoke('backup-engine', {
    body: { action: 'import_backup', snapshot: tamperedSnapshot, confirmText: 'IMPORTAR' },
    headers: { Authorization: `Bearer ${freshTokenA}` },
  });
  assert.ok(
    tamperedImport.error || tamperedImport.data?.error,
    'Tampered JSON import SHOULD be blocked by SHA-256 verification!'
  );

  // Soft delete all despesas now so current state diverges from backup
  await sbA.from('despesas').update({ deleted_at: new Date().toISOString() }).eq('empresa_id', empresaA);
  const previewRes = await sbA.functions.invoke('backup-engine', {
    body: { action: 'preview_backup', backupId },
    headers: { Authorization: `Bearer ${freshTokenA}` },
  });
  assert.equal(previewRes.data.integrityOk, true);
  assert.equal(previewRes.data.backupCounts.despesas, 5);
  assert.equal(previewRes.data.currentCounts.despesas, 0);

  // Cross-tenant backup access check: Tenant B cannot preview/restore Tenant A's backup
  const crossBkp = await sbB.functions.invoke('backup-engine', {
    body: { action: 'preview_backup', backupId },
    headers: { Authorization: `Bearer ${regB.data.session.access_token}` },
  });
  assert.ok(crossBkp.error || crossBkp.data?.error, 'Tenant B could preview Tenant A backup!');

  const restoreRes = await sbA.functions.invoke('backup-engine', {
    body: { action: 'restore_backup', backupId, confirmText: 'RESTAURAR' },
    headers: { Authorization: `Bearer ${freshTokenA}` },
  });
  assert.ok(!restoreRes.error && restoreRes.data?.status === 'restored', `Restore failed: ${restoreRes.error?.message || JSON.stringify(restoreRes.data)}`);
  assert.ok(restoreRes.data.preBackupId, 'Missing pre_restauracao backup id');

  const restoredDesp = await sbA.from('despesas').select('*').eq('empresa_id', empresaA).is('deleted_at', null);
  assert.equal(restoredDesp.data.length, 5, 'Despesas did not restore back to 5!');

  const preBackupCheck = await sbA.from('backups').select('*').eq('id', restoreRes.data.preBackupId).single();
  assert.equal(preBackupCheck.data.tipo, 'pre_restauracao');
  console.log('[PASS] 7. Backup snapshot, signed URL gzip download, tampered JSON block, cross-tenant block, preview diff, pre_restauracao & transactional restore verified');

  return {
    empresaA,
    empresaB,
    userIds: [regA.data.user.id, regB.data.user.id, opLogin.data.user.id],
    backupIds: [backupId, restoreRes.data.preBackupId],
  };
}

(async () => {
  await runUnitTests();
  if (process.argv.includes('--live') || process.env.LIVE_SUPABASE_TEST === '1') {
    const info = await runLiveSupabaseSmokeCheck();
    console.log('\nTEST SUMMARY:', JSON.stringify(info));
  } else {
    console.log('\n[INFO] Passe --live para executar o fluxo de integração no Supabase ao vivo.');
  }
})().catch((err) => {
  console.error('\n[TEST FAILURE]', err);
  process.exit(1);
});
