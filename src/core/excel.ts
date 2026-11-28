import ExcelJS from 'exceljs';
import {
  Account,
  Dataset,
  Debt,
  ExportMode,
  RecurringEntry,
  Rule,
  SessionChanges,
  Snapshot,
  Transaction,
  TransactionPreset,
} from './types';
import {
  buildDebtTags,
  buildRecurringTags,
  buildTransactionTags,
  ensureLinkedNotesExist,
  normalizeAccountKind,
  normalizeConfidence,
  normalizeOrigin,
  normalizeStatus,
  normalizeTxnType,
  sanitizeObsidianTag,
} from './markdown';
import { parseWikilink } from './yaml';

const SHEET_NAMES = [
  'Transactions',
  'Accounts',
  'Categories',
  'Debts',
  'Recurring',
  'Rules',
  'Snapshots',
] as const;

export async function datasetToXlsxBytes(
  rawDataset: Dataset,
  mode: ExportMode = 'everything',
  changes?: SessionChanges
): Promise<Uint8Array> {
  const dataset = ensureLinkedNotesExist(rawDataset);
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'Northland Finance';

  const isNewOnly = mode === 'new_only' && Boolean(changes);

  const txns = isNewOnly
    ? dataset.transactions.filter(
        (t) => changes!.addedTxnIds.has(t.id) || changes!.updatedTxnIds.has(t.id)
      )
    : dataset.transactions;

  const debts = isNewOnly
    ? dataset.debts.filter(
        (d) => changes!.addedDebtNames.has(d.name) || changes!.updatedDebtNames.has(d.name)
      )
    : dataset.debts;

  const recurring = isNewOnly
    ? dataset.recurring.filter(
        (r) =>
          changes!.addedRecurringNames.has(r.name) || changes!.updatedRecurringNames.has(r.name)
      )
    : dataset.recurring;

  // 1. Transactions
  const txSheet = workbook.addWorksheet('Transactions');
  txSheet.addRow([
    'date',
    'time',
    'amount',
    'type',
    'name',
    'category',
    'account',
    'to_account',
    'instrument',
    'paired_ids',
    'counterparty',
    'origin',
    'txn_id',
    'utr',
    'debt',
    'recurring',
    'source',
    'status',
    'notes',
    'tags',
    'body',
  ]);
  for (const tx of txns) {
    const tags = buildTransactionTags(tx);
    txSheet.addRow([
      tx.date,
      tx.time ?? '',
      tx.amount,
      tx.type,
      tx.name,
      tx.category,
      tx.account,
      tx.to_account ?? '',
      tx.instrument ?? '',
      tx.paired_ids && tx.paired_ids.length > 0 ? tx.paired_ids.join(', ') : '',
      tx.counterparty ?? '',
      tx.origin,
      tx.txn_id ?? '',
      tx.utr ?? '',
      parseWikilink(tx.debt) ?? '',
      parseWikilink(tx.recurring) ?? '',
      tx.type === 'income' ? (tx.source ?? '') : '',
      tx.status,
      tx.notes ?? '',
      tags.join(', '),
      tx.body ?? '',
    ]);
  }

  // 2. Accounts
  const accSheet = workbook.addWorksheet('Accounts');
  accSheet.addRow(['name', 'kind', 'instrument_match']);
  if (!isNewOnly || changes!.configChanged) {
    for (const acc of dataset.accounts) {
      accSheet.addRow([acc.name, acc.kind, acc.instrument_match ?? '']);
    }
  }

  // 3. Categories
  const catSheet = workbook.addWorksheet('Categories');
  catSheet.addRow(['name']);
  if (!isNewOnly || changes!.configChanged) {
    for (const cat of dataset.categories) {
      catSheet.addRow([cat]);
    }
  }

  // 4. Debts
  const debtSheet = workbook.addWorksheet('Debts');
  debtSheet.addRow([
    'name',
    'total',
    'emi_amount',
    'interest_rate',
    'start_date',
    'tenure_months',
    'completed',
    'tags',
    'body',
  ]);
  for (const d of debts) {
    debtSheet.addRow([
      d.name,
      d.total,
      d.emi_amount ?? '',
      d.interest_rate ?? '',
      d.start_date ?? '',
      d.tenure_months ?? '',
      d.completed ? 'true' : 'false',
      buildDebtTags(d.tags).join(', '),
      d.body ?? '',
    ]);
  }

  // 5. Recurring
  const recSheet = workbook.addWorksheet('Recurring');
  recSheet.addRow([
    'name',
    'kind',
    'amount',
    'cadence',
    'match',
    'status',
    'started',
    'ended',
    'category',
    'tags',
    'body',
  ]);
  for (const r of recurring) {
    recSheet.addRow([
      r.name,
      r.kind,
      r.amount,
      r.cadence,
      r.match ?? '',
      r.status,
      r.started ?? '',
      r.ended ?? '',
      r.category ?? '',
      buildRecurringTags(r.tags).join(', '),
      r.body ?? '',
    ]);
  }

  // 6. Rules
  const ruleSheet = workbook.addWorksheet('Rules');
  ruleSheet.addRow([
    'match',
    'name',
    'category',
    'confidence',
    'enabled',
    'type',
    'debt',
    'recurring',
    'account',
    'to_account',
    'source',
  ]);
  if (!isNewOnly || changes!.configChanged) {
    for (const r of dataset.rules) {
      ruleSheet.addRow([
        r.match,
        r.name,
        r.category,
        r.confidence,
        r.enabled === false ? 'false' : 'true',
        r.type ?? '',
        parseWikilink(r.debt) ?? '',
        parseWikilink(r.recurring) ?? '',
        r.account ?? '',
        r.to_account ?? '',
        r.source ?? '',
      ]);
    }
  }

  // 7. Snapshots
  const snapSheet = workbook.addWorksheet('Snapshots');
  snapSheet.addRow(['date', 'account', 'balance']);
  if (!isNewOnly || changes!.configChanged) {
    for (const s of dataset.snapshots) {
      snapSheet.addRow([s.date, s.account, s.balance]);
    }
  }

  // 8. Presets
  const presetSheet = workbook.addWorksheet('Presets');
  presetSheet.addRow([
    'label',
    'type',
    'name',
    'category',
    'account',
    'to_account',
    'source',
    'debt',
    'recurring',
    'amount',
    'notes',
    'tags',
  ]);
  if (!isNewOnly || changes!.configChanged) {
    for (const p of dataset.presets ?? []) {
      presetSheet.addRow([
        p.label,
        p.type ?? '',
        p.name ?? '',
        p.category ?? '',
        p.account ?? '',
        p.to_account ?? '',
        p.source ?? '',
        parseWikilink(p.debt) ?? '',
        parseWikilink(p.recurring) ?? '',
        p.amount !== undefined && Number.isFinite(p.amount) ? p.amount : '',
        p.notes ?? '',
        (p.tags ?? []).join(', '),
      ]);
    }
  }

  const buffer = await workbook.xlsx.writeBuffer();
  return new Uint8Array(buffer as ArrayBuffer);
}

export async function xlsxBytesToDataset(bytes: ArrayBuffer | Uint8Array): Promise<Dataset> {
  const workbook = new ExcelJS.Workbook();
  const ab = bytes instanceof Uint8Array
    ? bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)
    : bytes;
  await workbook.xlsx.load(ab as ArrayBuffer);

  const transactions: Transaction[] = [];
  const accounts: Account[] = [];
  const categories: string[] = [];
  const debts: Debt[] = [];
  const recurring: RecurringEntry[] = [];
  const rules: Rule[] = [];
  const snapshots: Snapshot[] = [];
  const presets: TransactionPreset[] = [];

  for (const row of sheetToObjects(workbook.getWorksheet('Transactions'))) {
    const date = formatExcelDate(row.date);
    if (!date && !row.name) continue;
    const type = normalizeTxnType(row.type);
    const debt = parseWikilink(row.debt);
    const rec = parseWikilink(row.recurring);
    const utr = strOrUndef(row.utr);
    const txn_id = strOrUndef(row.txn_id);
    const origin = normalizeOrigin(row.origin);
    const rawTags = String(row.tags ?? '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);

    const txIdx = transactions.length;
    const id = utr
      ? `utr:${utr}`
      : txn_id
        ? `txnid:${origin}:${txn_id}`
        : `xlsx:${date}:${txIdx}:${String(row.name ?? '')}`;

    const rawPaired = String(row.paired_ids ?? '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);

    transactions.push({
      id,
      tags: buildTransactionTags({ type, debt, recurring: rec, tags: rawTags }),
      date,
      time: strOrUndef(row.time),
      amount: Math.abs(Number(row.amount ?? 0)) || 0,
      type,
      name: String(row.name ?? '').trim() || 'Untitled',
      category: String(row.category ?? '').trim() || 'Unaccounted',
      account: String(row.account ?? '').trim() || 'unknown',
      to_account: strOrUndef(row.to_account),
      instrument: strOrUndef(row.instrument),
      paired_ids: rawPaired.length > 0 ? rawPaired : undefined,
      counterparty: strOrUndef(row.counterparty),
      origin,
      txn_id,
      utr,
      debt,
      recurring: rec,
      source: strOrUndef(row.source),
      status: normalizeStatus(row.status),
      notes: strOrUndef(row.notes),
      body: strOrUndef(row.body),
    });
  }

  for (const row of sheetToObjects(workbook.getWorksheet('Accounts'))) {
    const name = String(row.name ?? '').trim();
    if (!name) continue;
    accounts.push({
      name,
      kind: normalizeAccountKind(row.kind),
      instrument_match: strOrUndef(row.instrument_match),
    });
  }

  for (const row of sheetToObjects(workbook.getWorksheet('Categories'))) {
    const name = String(row.name ?? '').trim();
    if (name) categories.push(name);
  }

  for (const row of sheetToObjects(workbook.getWorksheet('Debts'))) {
    const name = String(row.name ?? '').trim();
    if (!name) continue;
    const rawTags = String(row.tags ?? '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    debts.push({
      name,
      total: Number(row.total ?? 0) || 0,
      emi_amount: numOrUndef(row.emi_amount),
      interest_rate: numOrUndef(row.interest_rate),
      start_date: strOrUndef(formatExcelDate(row.start_date)),
      tenure_months: numOrUndef(row.tenure_months),
      completed: String(row.completed).toLowerCase() === 'true' || row.completed === true,
      tags: buildDebtTags(rawTags),
      body: strOrUndef(row.body),
    });
  }

  for (const row of sheetToObjects(workbook.getWorksheet('Recurring'))) {
    const name = String(row.name ?? '').trim();
    if (!name) continue;
    const rawTags = String(row.tags ?? '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    recurring.push({
      name,
      kind: row.kind === 'bill' ? 'bill' : 'subscription',
      amount: Number(row.amount ?? 0) || 0,
      cadence: String(row.cadence ?? 'monthly').trim() || 'monthly',
      match: strOrUndef(row.match),
      status: row.status === 'ended' ? 'ended' : 'active',
      started: strOrUndef(formatExcelDate(row.started)),
      ended: strOrUndef(formatExcelDate(row.ended)),
      category: strOrUndef(row.category),
      tags: buildRecurringTags(rawTags),
      body: strOrUndef(row.body),
    });
  }

  for (const row of sheetToObjects(workbook.getWorksheet('Rules'))) {
    const match = String(row.match ?? '').trim();
    if (!match) continue;
    rules.push({
      match,
      name: String(row.name ?? '').trim(),
      category: String(row.category ?? 'Shopping').trim(),
      confidence: normalizeConfidence(row.confidence),
      enabled:
        row.enabled !== undefined && String(row.enabled).trim().toLowerCase() === 'false'
          ? false
          : undefined,
      type: row.type ? normalizeTxnType(row.type) : undefined,
      debt: parseWikilink(row.debt),
      recurring: parseWikilink(row.recurring),
      account: strOrUndef(row.account),
      to_account: strOrUndef(row.to_account),
      source: strOrUndef(row.source),
    });
  }

  for (const row of sheetToObjects(workbook.getWorksheet('Snapshots'))) {
    const date = formatExcelDate(row.date);
    const account = String(row.account ?? '').trim();
    if (!date || !account) continue;
    snapshots.push({
      date,
      account,
      balance: Number(row.balance ?? 0) || 0,
    });
  }

  for (const row of sheetToObjects(workbook.getWorksheet('Presets'))) {
    const label = String(row.label ?? '').trim();
    if (!label) continue;
    const rawTags = String(row.tags ?? '')
      .split(',')
      .map((s) => sanitizeObsidianTag(s))
      .filter(Boolean);
    const typeVal = row.type ? normalizeTxnType(row.type) : undefined;
    const nameVal = strOrUndef(row.name);
    const catVal = strOrUndef(row.category);
    const accVal = strOrUndef(row.account);
    const toAccVal = strOrUndef(row.to_account);
    const srcVal = strOrUndef(row.source);
    const debtVal = parseWikilink(row.debt);
    const recVal = parseWikilink(row.recurring);
    const amtRaw = row.amount;
    const amtVal =
      amtRaw !== undefined && amtRaw !== null && String(amtRaw).trim() !== ''
        ? numOrUndef(amtRaw)
        : undefined;
    const notesVal = strOrUndef(row.notes);
    presets.push({
      label,
      ...(typeVal ? { type: typeVal } : {}),
      ...(nameVal ? { name: nameVal } : {}),
      ...(catVal ? { category: catVal } : {}),
      ...(accVal ? { account: accVal } : {}),
      ...(toAccVal ? { to_account: toAccVal } : {}),
      ...(srcVal ? { source: srcVal } : {}),
      ...(debtVal ? { debt: debtVal } : {}),
      ...(recVal ? { recurring: recVal } : {}),
      ...(amtVal !== undefined ? { amount: amtVal } : {}),
      ...(notesVal ? { notes: notesVal } : {}),
      ...(rawTags.length > 0 ? { tags: rawTags } : {}),
    });
  }

  return {
    transactions,
    accounts,
    categories,
    debts,
    recurring,
    rules,
    snapshots,
    presets,
  };
}

export function isDatasetWorkbook(sheetNames: string[]): boolean {
  const lower = new Set(sheetNames.map((s) => s.toLowerCase()));
  return SHEET_NAMES.every((s) => lower.has(s.toLowerCase()));
}

function sheetToObjects(sheet: ExcelJS.Worksheet | undefined): Array<Record<string, unknown>> {
  if (!sheet) return [];
  const rows: Array<Record<string, unknown>> = [];
  let headers: string[] = [];

  sheet.eachRow((row, rowNumber) => {
    const vals = row.values as unknown[];
    // ExcelJS row.values is 1-indexed (index 0 is empty)
    const cells = vals.slice(1).map((v) => unwrapCellValue(v));
    if (rowNumber === 1) {
      headers = cells.map((c) => String(c ?? '').trim().toLowerCase());
      return;
    }
    const obj: Record<string, unknown> = {};
    let hasValue = false;
    headers.forEach((h, idx) => {
      if (!h) return;
      const val = cells[idx];
      if (val !== undefined && val !== null && val !== '') hasValue = true;
      obj[h] = val;
    });
    if (hasValue) rows.push(obj);
  });

  return rows;
}

function unwrapCellValue(v: unknown): unknown {
  if (v && typeof v === 'object' && !(v instanceof Date)) {
    const obj = v as Record<string, unknown>;
    if ('result' in obj) return obj.result;
    if ('text' in obj) return obj.text;
    if ('richText' in obj && Array.isArray(obj.richText)) {
      return obj.richText.map((rt: { text?: string }) => rt.text ?? '').join('');
    }
  }
  return v;
}

function formatExcelDate(v: unknown): string {
  if (!v) return '';
  if (v instanceof Date) {
    return v.toISOString().slice(0, 10);
  }
  return String(v).trim().slice(0, 10);
}

function strOrUndef(v: unknown): string | undefined {
  if (v === undefined || v === null) return undefined;
  const s = String(v).trim();
  return s ? s : undefined;
}

function numOrUndef(v: unknown): number | undefined {
  if (v === undefined || v === null || v === '') return undefined;
  const n = Number(v);
  return Number.isFinite(n) ? n : undefined;
}
