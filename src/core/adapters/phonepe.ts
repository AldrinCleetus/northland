import ExcelJS from 'exceljs';
import Papa from 'papaparse';
import { Transaction } from '../types';
import { buildTransactionTags } from '../markdown';
import { ParsedStatementResult, SourceAdapter, StatementInput } from './types';

const HEADER_ALIASES: Record<string, string[]> = {
  date: ['date', 'transaction date', 'txn date', 'value date'],
  time: ['time', 'transaction time', 'txn time'],
  details: ['transaction details', 'details', 'description', 'narration', 'particulars', 'merchant', 'payee'],
  txnId: ['transaction id', 'txn id', 'txnid', 'reference id', 'ref id'],
  utr: ['utr', 'utr no', 'utr number', 'bank reference', 'rrn'],
  txnType: ['transaction type', 'type', 'debit/credit', 'dr/cr', 'credit/debit'],
  instrument: ['credit/debit instrument', 'instrument', 'paid by', 'payment method', 'account', 'paid via', 'bank account'],
  amount: ['amount', 'transaction amount', 'txn amount', 'amount (inr)', 'amount(inr)'],
};

export const phonePeAdapter: SourceAdapter = {
  id: 'phonepe',
  label: 'PhonePe (CSV / Excel)',

  canHandle(fileName: string, previewText?: string): boolean {
    const lower = fileName.toLowerCase();
    if (lower.includes('gpay') || lower.includes('google')) return false;
    if (lower.includes('phonepe')) return true;
    if (previewText) {
      const p = previewText.toLowerCase();
      if (p.includes('transaction details') && (p.includes('utr') || p.includes('credit/debit instrument'))) {
        return true;
      }
    }
    return lower.endsWith('.csv') || lower.endsWith('.xlsx') || lower.endsWith('.xls');
  },

  async parse(input: StatementInput): Promise<ParsedStatementResult> {
    const lower = input.fileName.toLowerCase();
    let table: string[][];

    if (lower.endsWith('.xlsx') || lower.endsWith('.xls')) {
      table = await readExcelTable(input.bytes);
    } else {
      const text = new TextDecoder('utf-8').decode(input.bytes).replace(/^\uFEFF/, '');
      const parsed = Papa.parse<string[]>(text, { skipEmptyLines: false });
      table = parsed.data;
    }

    return parsePhonePeTable(table);
  },
};

async function readExcelTable(bytes: Uint8Array): Promise<string[][]> {
  const wb = new ExcelJS.Workbook();
  const ab = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
  await wb.xlsx.load(ab as ArrayBuffer);
  const sheet = wb.worksheets[0];
  if (!sheet) return [];
  const rows: string[][] = [];
  sheet.eachRow((row) => {
    const vals = (row.values as unknown[]).slice(1).map((v) => {
      if (v === undefined || v === null) return '';
      if (v instanceof Date) return v.toISOString().slice(0, 10);
      if (typeof v === 'object' && v !== null) {
        const o = v as Record<string, unknown>;
        if ('result' in o) return String(o.result ?? '');
        if ('text' in o) return String(o.text ?? '');
      }
      return String(v);
    });
    rows.push(vals);
  });
  return rows;
}

export function cleanPhonePeDetails(raw: string): string {
  return raw
    .trim()
    .replace(/^(paid\s+to|payment\s+to|received\s+from)\s+/i, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function cleanPhonePeInstrument(raw: string): string {
  return raw
    .trim()
    .replace(/^(paid\s+by|credited\s+to)\s+/i, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function parsePhonePeTable(table: string[][]): ParsedStatementResult {
  const warnings: string[] = [];
  const headerIdx = findHeaderRowIndex(table);
  if (headerIdx === -1) {
    return {
      origin: 'phonepe',
      totalRowsRead: 0,
      transactions: [],
      skippedCashCount: 0,
      skippedInvalidCount: 0,
      warnings: ['Could not locate PhonePe statement headers (expected Date, Transaction Details, Amount).'],
    };
  }

  const rawHeaders = table[headerIdx].map((h) => normalizeHeader(h));
  const colIndex = mapColumns(rawHeaders);

  const transactions: Transaction[] = [];
  let totalRowsRead = 0;
  let skippedCashCount = 0;
  let skippedInvalidCount = 0;

  for (let i = headerIdx + 1; i < table.length; i++) {
    const row = table[i];
    if (!row || row.every((c) => !String(c ?? '').trim())) continue;
    totalRowsRead++;

    const rawDate = getCell(row, colIndex.date);
    const rawTime = getCell(row, colIndex.time);
    const detailsRaw = getCell(row, colIndex.details);
    const details = cleanPhonePeDetails(detailsRaw);
    const txnId = getCell(row, colIndex.txnId).trim() || undefined;
    const utr = getCell(row, colIndex.utr).trim() || undefined;
    const rawType = getCell(row, colIndex.txnType).trim().toUpperCase();
    const instrumentRaw = cleanPhonePeInstrument(getCell(row, colIndex.instrument));
    const rawAmount = getCell(row, colIndex.amount);

    const isoDate = parseFlexibleDate(rawDate);
    const amount = parseAmount(rawAmount);

    if (!isoDate || amount === null || amount <= 0) {
      skippedInvalidCount++;
      continue;
    }

    // Spec section 8: ATM/cash withdrawals are ignored
    if (/\b(atm|cash\s*withdrawal|atm\s*wdl|cash\s*wdl)\b/i.test(details)) {
      skippedCashCount++;
      continue;
    }

    const type = rawType === 'CREDIT' || rawType === 'CR' ? 'income' : 'expense';
    const time = parseFlexibleTime(rawTime);
    const id = utr
      ? `utr:${utr}`
      : txnId
        ? `txnid:phonepe:${txnId}`
        : `phonepe:${isoDate}:${i}:${amount}`;

    const tx: Transaction = {
      id,
      tags: [],
      date: isoDate,
      time,
      amount,
      type,
      name: details || 'PhonePe Transaction',
      category: 'Shopping',
      account: instrumentRaw || 'unknown',
      instrument: instrumentRaw || undefined,
      counterparty: details || undefined,
      origin: 'phonepe',
      txn_id: txnId,
      utr,
      status: 'review',
    };
    tx.tags = buildTransactionTags(tx);
    transactions.push(tx);
  }

  return {
    origin: 'phonepe',
    totalRowsRead,
    transactions,
    skippedCashCount,
    skippedInvalidCount,
    warnings,
  };
}

function normalizeHeader(h: string): string {
  return String(h ?? '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
}

function findHeaderRowIndex(table: string[][]): number {
  const limit = Math.min(table.length, 20);
  for (let i = 0; i < limit; i++) {
    const row = table[i].map(normalizeHeader);
    const hasDate = row.some((c) => HEADER_ALIASES.date.includes(c));
    const hasAmount = row.some((c) => HEADER_ALIASES.amount.includes(c));
    const hasDetails = row.some((c) => HEADER_ALIASES.details.includes(c));
    if (hasDate && (hasAmount || hasDetails)) return i;
  }
  return -1;
}

function mapColumns(headers: string[]): Record<keyof typeof HEADER_ALIASES, number> {
  const out = {} as Record<keyof typeof HEADER_ALIASES, number>;
  (Object.keys(HEADER_ALIASES) as Array<keyof typeof HEADER_ALIASES>).forEach((key) => {
    const aliases = HEADER_ALIASES[key];
    let idx = headers.findIndex((h) => aliases.includes(h));
    if (idx === -1) {
      idx = headers.findIndex((h) => aliases.some((a) => h.includes(a)));
    }
    out[key] = idx;
  });
  return out;
}

function getCell(row: string[], idx: number): string {
  if (idx < 0 || idx >= row.length) return '';
  return String(row[idx] ?? '');
}

const MONTHS: Record<string, string> = {
  jan: '01', january: '01',
  feb: '02', february: '02',
  mar: '03', march: '03',
  apr: '04', april: '04',
  may: '05',
  jun: '06', june: '06',
  jul: '07', july: '07',
  aug: '08', august: '08',
  sep: '09', sept: '09', september: '09',
  oct: '10', october: '10',
  nov: '11', november: '11',
  dec: '12', december: '12',
};

export function parseFlexibleDate(raw: string): string | null {
  const s = String(raw ?? '').trim();
  if (!s) return null;

  // YYYY-MM-DD
  const iso = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (iso) {
    return `${iso[1]}-${iso[2].padStart(2, '0')}-${iso[3].padStart(2, '0')}`;
  }

  // DD/MM/YYYY or DD-MM-YYYY
  const dmy = s.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
  if (dmy) {
    return `${dmy[3]}-${dmy[2].padStart(2, '0')}-${dmy[1].padStart(2, '0')}`;
  }

  // "Nov 03, 2026" or "August 25, 2023"
  const mdyText = s.match(/^([A-Za-z]+)\s+(\d{1,2}),?\s+(\d{4})$/);
  if (mdyText) {
    const m = MONTHS[mdyText[1].toLowerCase()];
    if (m) return `${mdyText[3]}-${m}-${mdyText[2].padStart(2, '0')}`;
  }

  // "03 Nov 2026" or "03 Nov, 2026"
  const dmyText = s.match(/^(\d{1,2})\s+([A-Za-z]+),?\s+(\d{4})$/);
  if (dmyText) {
    const m = MONTHS[dmyText[2].toLowerCase()];
    if (m) return `${dmyText[3]}-${m}-${dmyText[1].padStart(2, '0')}`;
  }

  const d = new Date(s);
  if (!isNaN(d.getTime())) {
    return d.toISOString().slice(0, 10);
  }
  return null;
}

export function parseFlexibleTime(raw: string): string | undefined {
  const s = String(raw ?? '').trim();
  if (!s) return undefined;
  const ampm = s.match(/^(\d{1,2}):(\d{2})(?::\d{2})?\s*(am|pm)$/i);
  if (ampm) {
    let hh = Number(ampm[1]);
    const mm = ampm[2];
    const period = ampm[3].toLowerCase();
    if (period === 'pm' && hh < 12) hh += 12;
    if (period === 'am' && hh === 12) hh = 0;
    return `${String(hh).padStart(2, '0')}:${mm}`;
  }
  const h24 = s.match(/^(\d{1,2}):(\d{2})(?::\d{2})?$/);
  if (h24) {
    return `${h24[1].padStart(2, '0')}:${h24[2]}`;
  }
  return undefined;
}

function parseAmount(raw: string): number | null {
  const cleaned = String(raw ?? '')
    .replace(/[₹$,\s]/g, '')
    .replace(/INR/gi, '')
    .trim();
  if (!cleaned) return null;
  const n = Number(cleaned);
  if (!Number.isFinite(n)) return null;
  return Math.abs(n);
}
