import {
  DieOrder,
  EnterpriseDatabase,
  ExpenseRecord,
  InvestmentRecord,
  PaymentStatus,
  PayrollEmployeeRecord,
  ServiceProviderRecord,
  StockItem,
  StockMovementRecord,
} from '../types/order';
import {
  computeExpenseEffectiveStatus,
  EXPENSE_CATEGORY_MAP,
  EXPENSE_PAYMENT_META,
  EXPENSE_STATUS_META,
  formatDateBR,
  formatDateTimeGoiasBR,
  formatDecimalBR,
  formatQuantityBR,
  getTodayGoiasISO,
  normalizeExpenseCategory,
  PAYMENT_MODALITY_META,
  roundCurrencyBRL,
  toISODate,
} from './financeEngine';

const ORDER_PAYMENT_STATUS_LABELS: Record<PaymentStatus, string> = {
  pago: 'Pago',
  a_receber: 'A Receber',
  vencido: 'Vencido',
  sem_nota: 'Sem Nota',
  nao_pago: 'Não Pago',
};

type CellValue = string | number | null | undefined;

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    crc = CRC32_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function escapeXml(raw: string): string {
  return raw
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function colIndexToLetters(index: number): string {
  let col = index + 1;
  let letters = '';
  while (col > 0) {
    const rem = (col - 1) % 26;
    letters = String.fromCharCode(65 + rem) + letters;
    col = Math.floor((col - 1) / 26);
  }
  return letters;
}

function getDosDateTime(now: Date = new Date()): { dosTime: number; dosDate: number } {
  const year = Math.max(1980, now.getFullYear());
  const dosTime =
    ((now.getHours() & 0x1f) << 11) |
    ((now.getMinutes() & 0x3f) << 5) |
    ((now.getSeconds() >> 1) & 0x1f);
  const dosDate =
    (((year - 1980) & 0x7f) << 9) |
    (((now.getMonth() + 1) & 0x0f) << 5) |
    (now.getDate() & 0x1f);
  return { dosTime, dosDate };
}

function buildZipStore(files: Array<{ name: string; data: Uint8Array }>): Uint8Array {
  const encoder = new TextEncoder();
  const { dosTime, dosDate } = getDosDateTime();

  const localParts: Uint8Array[] = [];
  const cdParts: Uint8Array[] = [];
  let offset = 0;

  for (const file of files) {
    const nameBytes = encoder.encode(file.name);
    const data = file.data;
    const crc = crc32(data);

    const localHeader = new Uint8Array(30 + nameBytes.length);
    const lv = new DataView(localHeader.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);
    lv.setUint16(6, 0x0800, true);
    lv.setUint16(8, 0, true); // STORE
    lv.setUint16(10, dosTime, true);
    lv.setUint16(12, dosDate, true);
    lv.setUint32(14, crc, true);
    lv.setUint32(18, data.length, true);
    lv.setUint32(22, data.length, true);
    lv.setUint16(26, nameBytes.length, true);
    lv.setUint16(28, 0, true);
    localHeader.set(nameBytes, 30);

    localParts.push(localHeader, data);

    const cdHeader = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(cdHeader.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(8, 0x0800, true);
    cv.setUint16(10, 0, true); // STORE
    cv.setUint16(12, dosTime, true);
    cv.setUint16(14, dosDate, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, data.length, true);
    cv.setUint32(24, data.length, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint16(30, 0, true);
    cv.setUint16(32, 0, true);
    cv.setUint16(34, 0, true);
    cv.setUint16(36, 0, true);
    cv.setUint32(38, 0, true);
    cv.setUint32(42, offset, true);
    cdHeader.set(nameBytes, 46);

    cdParts.push(cdHeader);
    offset += localHeader.length + data.length;
  }

  const cdOffset = offset;
  let cdSize = 0;
  for (const part of cdParts) cdSize += part.length;

  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(4, 0, true);
  ev.setUint16(6, 0, true);
  ev.setUint16(8, files.length, true);
  ev.setUint16(10, files.length, true);
  ev.setUint32(12, cdSize, true);
  ev.setUint32(16, cdOffset, true);
  ev.setUint16(20, 0, true);

  const totalLength = offset + cdSize + eocd.length;
  const out = new Uint8Array(totalLength);
  let pos = 0;
  for (const part of localParts) {
    out.set(part, pos);
    pos += part.length;
  }
  for (const part of cdParts) {
    out.set(part, pos);
    pos += part.length;
  }
  out.set(eocd, pos);
  return out;
}

export function buildCsvContent(headers: string[], rows: CellValue[][]): string {
  const esc = (val: CellValue): string => {
    if (val === null || val === undefined) return '""';
    if (typeof val === 'number' && Number.isFinite(val)) {
      return `"${formatDecimalBR(val)}"`;
    }
    const clean = String(val).replace(/"/g, '""');
    return `"${clean}"`;
  };

  const lines = [
    headers.map((h) => esc(h)).join(';'),
    ...rows.map((row) => row.map((cell) => esc(cell)).join(';')),
  ];
  return '\uFEFF' + lines.join('\r\n');
}

export function buildXlsxBytes(
  sheetName: string,
  headers: string[],
  rows: CellValue[][]
): Uint8Array {
  const encoder = new TextEncoder();
  const safeSheetName = escapeXml(
    (sheetName || 'Dados').replace(/[\\/*?:\[\]]/g, ' ').trim().slice(0, 31) || 'Dados'
  );

  const allRows: CellValue[][] = [headers, ...rows];
  const rowXmlParts: string[] = [];

  for (let rIdx = 0; rIdx < allRows.length; rIdx++) {
    const row = allRows[rIdx];
    const rowNum = rIdx + 1;
    const cellParts: string[] = [];

    for (let cIdx = 0; cIdx < row.length; cIdx++) {
      const val = row[cIdx];
      if (val === null || val === undefined || val === '') continue;
      const ref = `${colIndexToLetters(cIdx)}${rowNum}`;
      if (typeof val === 'number' && Number.isFinite(val)) {
        cellParts.push(`<c r="${ref}"><v>${val}</v></c>`);
      } else {
        const text = escapeXml(String(val));
        cellParts.push(
          `<c r="${ref}" t="inlineStr"><is><t xml:space="preserve">${text}</t></is></c>`
        );
      }
    }

    rowXmlParts.push(`<row r="${rowNum}">${cellParts.join('')}</row>`);
  }

  const contentTypesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
  <Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
</Types>`;

  const rootRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`;

  const workbookXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheets>
    <sheet name="${safeSheetName}" sheetId="1" r:id="rId1"/>
  </sheets>
</workbook>`;

  const workbookRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>
</Relationships>`;

  const sheetXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <sheetData>${rowXmlParts.join('')}</sheetData>
</worksheet>`;

  return buildZipStore([
    { name: '[Content_Types].xml', data: encoder.encode(contentTypesXml) },
    { name: '_rels/.rels', data: encoder.encode(rootRelsXml) },
    { name: 'xl/workbook.xml', data: encoder.encode(workbookXml) },
    { name: 'xl/_rels/workbook.xml.rels', data: encoder.encode(workbookRelsXml) },
    { name: 'xl/worksheets/sheet1.xml', data: encoder.encode(sheetXml) },
  ]);
}

function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

function downloadTabular(
  filenameBase: string,
  sheetName: string,
  headers: string[],
  rows: CellValue[][],
  format: 'csv' | 'xlsx'
): void {
  const dateSuffix = toISODate();
  if (format === 'csv') {
    const csv = buildCsvContent(headers, rows);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    triggerBlobDownload(blob, `${filenameBase}_${dateSuffix}.csv`);
    return;
  }

  const xlsxBytes = buildXlsxBytes(sheetName, headers, rows);
  const blob = new Blob([xlsxBytes.slice().buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  triggerBlobDownload(blob, `${filenameBase}_${dateSuffix}.xlsx`);
}

export function downloadStockExport(
  items: StockItem[],
  movements: StockMovementRecord[],
  format: 'csv' | 'xlsx'
): void {
  const headers = [
    'Registro',
    'Código',
    'Categoria',
    'Material / Item',
    'Tipo Movimentação',
    'Quantidade / Saldo',
    'Unidade',
    'Estoque Mínimo',
    'Custo Unitário (R$)',
    'Fornecedor / Responsável',
    'Data',
    'Observação',
  ];

  const rows: CellValue[][] = [];

  for (const item of items) {
    rows.push([
      'Item em Estoque',
      item.id,
      item.category === 'madeiras' ? 'Madeiras' : 'Lâminas',
      item.name,
      'Saldo Atual',
      format === 'xlsx' ? Number(item.quantity) || 0 : formatQuantityBR(item.quantity),
      item.unit,
      format === 'xlsx' ? Number(item.minStock) || 0 : formatQuantityBR(item.minStock),
      roundCurrencyBRL(item.unitCost),
      item.supplier || '',
      formatDateBR(item.entryDate),
      item.quantity <= item.minStock ? 'Abaixo/No Mínimo' : 'Normal',
    ]);
  }

  for (const mov of movements) {
    const typeLabel =
      mov.type === 'consumo'
        ? 'Consumo'
        : mov.type === 'reposicao'
          ? 'Reposição'
          : 'Estorno';
    rows.push([
      'Movimentação',
      mov.itemCode,
      mov.category === 'madeiras' ? 'Madeiras' : 'Lâminas',
      mov.itemName,
      typeLabel,
      format === 'xlsx' ? Number(mov.quantity) || 0 : formatQuantityBR(mov.quantity),
      mov.unit,
      format === 'xlsx' ? Number(mov.newBalance) || 0 : formatQuantityBR(mov.newBalance),
      '',
      mov.actorName,
      formatDateTimeGoiasBR(mov.createdAt),
      mov.note || (mov.revertedAt ? 'Estornada' : ''),
    ]);
  }

  downloadTabular('facasflow_estoque', 'Estoque', headers, rows, format);
}

export function downloadFinancialExport(
  data: {
    orders: DieOrder[];
    despesas: ExpenseRecord[];
    payrollEmployees: PayrollEmployeeRecord[];
    serviceProviders: ServiceProviderRecord[];
    investments: InvestmentRecord[];
  },
  format: 'csv' | 'xlsx'
): void {
  const todayIso = getTodayGoiasISO();
  const headers = [
    'Módulo',
    'Referência / ID',
    'Descrição / Cliente',
    'Categoria / Modalidade',
    'Valor Principal (R$)',
    'Valor Atual / Saldo (R$)',
    'Status',
    'Data Base',
    'Vencimento / Dia Pgto',
    'Observação / Pagamento',
  ];

  const rows: CellValue[][] = [];

  for (const ord of data.orders) {
    rows.push([
      'Receita (OS)',
      ord.id,
      `${ord.companyName} — ${ord.toolDescription}`,
      PAYMENT_MODALITY_META[ord.paymentModality]?.label || ord.paymentModality,
      roundCurrencyBRL(ord.amount),
      roundCurrencyBRL(ord.amount),
      ORDER_PAYMENT_STATUS_LABELS[ord.paymentStatus] || ord.paymentStatus,
      formatDateBR(ord.createdAt),
      formatDateBR(ord.dueDate),
      ord.paidAt ? `Pago em ${formatDateBR(ord.paidAt)}` : ord.financialNotes || '',
    ]);
  }

  for (const exp of data.despesas) {
    const eff = computeExpenseEffectiveStatus(exp, todayIso);
    const cat = normalizeExpenseCategory(exp.categoria);
    rows.push([
      'Despesa',
      exp.id.slice(0, 8).toUpperCase(),
      exp.descricao,
      EXPENSE_CATEGORY_MAP[cat]?.label || exp.categoria,
      roundCurrencyBRL(exp.valor),
      roundCurrencyBRL(exp.valor),
      EXPENSE_STATUS_META[eff]?.label || eff,
      formatDateBR(exp.data_competencia),
      exp.data_vencimento ? formatDateBR(exp.data_vencimento) : '',
      `${EXPENSE_PAYMENT_META[exp.forma_pagamento]?.label || exp.forma_pagamento}${exp.fornecedor ? ` • ${exp.fornecedor}` : ''}`,
    ]);
  }

  for (const emp of data.payrollEmployees) {
    rows.push([
      'Folha CLT',
      emp.id,
      emp.name,
      emp.roleTitle,
      roundCurrencyBRL(emp.salary),
      roundCurrencyBRL(emp.salary),
      emp.paymentStatus === 'pago' ? 'Pago' : 'Pendente',
      formatDateBR(emp.admissionDate),
      `Dia ${emp.paymentDay}`,
      PAYMENT_MODALITY_META[emp.paymentModality]?.label || emp.paymentModality,
    ]);
  }

  for (const pst of data.serviceProviders) {
    rows.push([
      'Prestador de Serviço',
      pst.id,
      pst.name,
      pst.service,
      roundCurrencyBRL(pst.amount),
      roundCurrencyBRL(pst.amount),
      pst.status === 'pago' ? 'Pago' : pst.status === 'atrasado' ? 'Atrasado' : 'Pendente',
      pst.dueDate ? formatDateBR(pst.dueDate) : '',
      pst.paymentDay ? `Dia ${pst.paymentDay}` : formatDateBR(pst.dueDate),
      PAYMENT_MODALITY_META[pst.paymentModality]?.label || pst.paymentModality,
    ]);
  }

  for (const inv of data.investments) {
    rows.push([
      'Investimento',
      inv.id,
      inv.assetName,
      inv.assetType,
      roundCurrencyBRL(inv.investedAmount),
      roundCurrencyBRL(inv.currentAmount),
      'Ativo',
      formatDateBR(inv.appliedDate),
      '',
      inv.description || '',
    ]);
  }

  downloadTabular('facasflow_financeiro', 'Financeiro', headers, rows, format);
}

async function computeSha256Hex(text: string): Promise<string> {
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const bytes = new TextEncoder().encode(text);
    const hashBuffer = await crypto.subtle.digest('SHA-256', bytes);
    const hashArray = Array.from(new Uint8Array(hashBuffer));
    return hashArray.map((b) => b.toString(16).padStart(2, '0')).join('');
  }
  return '';
}

export async function downloadFullBackupJson(
  db: EnterpriseDatabase,
  brandIdentity: {
    companyName: string;
    cnpj?: string;
    telefone?: string;
    endereco?: string;
  }
): Promise<void> {
  const safeEmployees = (db.employees || []).map(
    ({ password: _password, ...safeEmp }) => safeEmp
  );

  const corePayload = {
    exportedAt: new Date().toISOString(),
    schemaVersion: db.version || 6,
    companyIdentity: {
      companyName: brandIdentity.companyName,
      cnpj: brandIdentity.cnpj || '',
      telefone: brandIdentity.telefone || '',
      endereco: brandIdentity.endereco || '',
    },
    companies: db.companies || [],
    orders: db.orders || [],
    deliveries: db.deliveries || [],
    returns: db.returns || [],
    stock: db.stock || [],
    stockMovements: db.stockMovements || [],
    notas: db.notas || [],
    despesas: db.despesas || [],
    serviceProviders: db.serviceProviders || [],
    payrollEmployees: db.payrollEmployees || [],
    investments: db.investments || [],
    employees: safeEmployees,
  };

  const sha256 = await computeSha256Hex(JSON.stringify(corePayload));
  const fullBackup = {
    ...corePayload,
    sha256,
  };

  const slug = (brandIdentity.companyName || 'facaria')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 24) || 'facaria';

  const blob = new Blob([JSON.stringify(fullBackup, null, 2)], {
    type: 'application/json;charset=utf-8;',
  });
  triggerBlobDownload(blob, `facasflow_backup_completo_${slug}_${toISODate()}.json`);
}
