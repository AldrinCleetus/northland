import {
  Account,
  AccountKind,
  ConfigBodies,
  ConfigTags,
  Dataset,
  Debt,
  ExportMode,
  RecurringEntry,
  RecurringKind,
  RecurringStatus,
  Rule,
  RuleConfidence,
  SessionChanges,
  Snapshot,
  Transaction,
  TransactionOrigin,
  TransactionPreset,
  TransactionStatus,
  TransactionType,
} from './types';
import { parseMarkdown, parseWikilink, serializeMarkdown, toWikilink } from './yaml';

const SYSTEM_TXN_TAGS = new Set([
  'finance',
  'expense',
  'income',
  'transfer',
  'refund',
  'debt',
  'recurring',
]);
const SYSTEM_DEBT_TAGS = new Set(['finance', 'debt']);
const SYSTEM_RECURRING_TAGS = new Set(['finance', 'recurring']);
const SYSTEM_CONFIG_TAGS = new Set(['finance', 'config']);

/**
 * Sanitize an arbitrary tag for Obsidian (plain names, no #, spaces -> hyphens, invalid chars removed).
 */
export function sanitizeObsidianTag(raw: string): string {
  return raw
    .trim()
    .replace(/^#+/, '')
    .replace(/\s+/g, '-')
    .replace(/[^A-Za-z0-9_/-]/g, '')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
}

function buildTags(required: string[], existing: string[] | undefined, systemSet: Set<string>): string[] {
  const out: string[] = [];
  const seen = new Set<string>();

  for (const t of required) {
    const clean = sanitizeObsidianTag(t);
    if (clean && !seen.has(clean)) {
      seen.add(clean);
      out.push(clean);
    }
  }

  for (const t of existing ?? []) {
    const clean = sanitizeObsidianTag(t);
    if (!clean || systemSet.has(clean) || seen.has(clean)) continue;
    seen.add(clean);
    out.push(clean);
  }

  return out;
}

export function buildTransactionTags(
  tx: Pick<Transaction, 'type' | 'debt' | 'recurring'> & { tags?: string[] }
): string[] {
  const required = ['finance', tx.type];
  if (tx.recurring) required.push('recurring');
  if (tx.debt) required.push('debt');
  return buildTags(required, tx.tags, SYSTEM_TXN_TAGS);
}

export function buildDebtTags(existing?: string[]): string[] {
  return buildTags(['finance', 'debt'], existing, SYSTEM_DEBT_TAGS);
}

export function buildRecurringTags(existing?: string[]): string[] {
  return buildTags(['finance', 'recurring'], existing, SYSTEM_RECURRING_TAGS);
}

export function buildConfigTags(existing?: string[]): string[] {
  return buildTags(['finance', 'config'], existing, SYSTEM_CONFIG_TAGS);
}

/**
 * Deterministic 6-hex-char short id from a seed string (FNV-1a 32-bit mixed).
 */
export function shortHash6(seed: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < seed.length; i++) {
    const ch = seed.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= ch + (i << 1);
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  const combined = ((h1 >>> 0).toString(16).padStart(8, '0') + (h2 >>> 0).toString(16).padStart(8, '0'));
  return combined.slice(0, 6);
}

export function sanitizeFilenamePart(name: string): string {
  return name
    .replace(/[\\/:*?"<>|]/g, '-')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80) || 'Untitled';
}

/**
 * Sanitize a transaction note's name component:
 * removes / \ : * ? " < > | and # ^ [ ], collapses whitespace,
 * trims spaces & trailing dots, caps at 80 chars, falls back to "Transaction".
 */
export function sanitizeTransactionFilenamePart(name: string): string {
  const cleaned = name
    .replace(/[\\/:*?"<>|#^\[\]]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/\.+$/g, '')
    .trim();
  const capped = cleaned.slice(0, 80).trim().replace(/\.+$/g, '').trim();
  return capped || 'Transaction';
}

export function buildTransactionRelativePath(tx: Transaction): string {
  if (tx.filePath) return tx.filePath;
  const dateStr = /^\d{4}-\d{2}-\d{2}$/.test(tx.date) ? tx.date : '1970-01-01';
  const year = dateStr.slice(0, 4);
  const yearMonth = dateStr.slice(0, 7);
  const safeName = sanitizeTransactionFilenamePart(tx.name);
  return `Transactions/${year}/${yearMonth}/${dateStr} ${safeName}.md`;
}

export function buildDebtRelativePath(debt: Debt): string {
  if (debt.filePath) return debt.filePath;
  return `Debts/${sanitizeFilenamePart(debt.name)}.md`;
}

export function buildRecurringRelativePath(rec: RecurringEntry): string {
  if (rec.filePath) return rec.filePath;
  return `Recurring/${sanitizeFilenamePart(rec.name)}.md`;
}

const KNOWN_TXN_KEYS = new Set([
  'tags',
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
]);

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function localTodayIso(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function resolveAutoReferenceDate(preferredDate?: string): string {
  if (preferredDate && ISO_DATE_RE.test(preferredDate.trim())) {
    return preferredDate.trim();
  }
  return localTodayIso();
}

/**
 * Strip a trailing `## Auto Reference\n\n- [[YYYY-MM-DD]]` section from a parsed body
 * so repeated parse -> serialize round-trips preserve user content without duplicating it.
 */
export function stripAutoReferenceSection(body: string): string {
  const stripped = body.replace(
    /(?:\r?\n)*## Auto Reference\r?\n\s*-\s*\[\[\d{4}-\d{2}-\d{2}\]\]\s*$/i,
    ''
  );
  return stripped.trim() === '' ? '' : `${stripped.trimEnd()}\n`;
}

/**
 * Append the required `## Auto Reference\n\n- [[YYYY-MM-DD]]` footer to any generated markdown body.
 */
export function appendAutoReferenceSection(body: string, preferredDate?: string): string {
  const clean = stripAutoReferenceSection(body).trimEnd();
  const block = `## Auto Reference\n\n- [[${resolveAutoReferenceDate(preferredDate)}]]`;
  return clean ? `${clean}\n\n${block}\n` : `${block}\n`;
}

function serializeMarkdownWithAutoRef(
  frontmatter: Record<string, unknown>,
  body: string | undefined,
  preferredDate?: string
): string {
  return serializeMarkdown(frontmatter, appendAutoReferenceSection(body ?? '', preferredDate));
}

export function serializeTransactionMarkdown(tx: Transaction): string {
  const tags = buildTransactionTags(tx);
  const fm: Record<string, unknown> = {
    ...(tx.extraFrontmatter ?? {}),
    tags,
    date: tx.date,
    time: tx.time,
    amount: Number(tx.amount),
    type: tx.type,
    name: tx.name,
    category: tx.category,
    account: tx.account,
    to_account: tx.to_account,
    instrument: tx.instrument,
    paired_ids: tx.paired_ids && tx.paired_ids.length > 0 ? tx.paired_ids : undefined,
    counterparty: tx.counterparty,
    origin: tx.origin,
    txn_id: tx.txn_id,
    utr: tx.utr,
    debt: tx.debt ? toWikilink(tx.debt) : undefined,
    recurring: tx.recurring ? toWikilink(tx.recurring) : undefined,
    source: tx.type === 'income' ? tx.source : undefined,
    status: tx.status,
    notes: tx.notes,
  };
  return serializeMarkdownWithAutoRef(fm, tx.body, tx.date);
}

export function parseTransactionMarkdown(content: string, relativePath: string): Transaction {
  const { frontmatter, body: rawBody } = parseMarkdown(content);
  const body = stripAutoReferenceSection(rawBody);
  const extraFrontmatter: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(frontmatter)) {
    if (!KNOWN_TXN_KEYS.has(k)) {
      extraFrontmatter[k] = v;
    }
  }

  const rawDate = frontmatter.date instanceof Date
    ? frontmatter.date.toISOString().slice(0, 10)
    : String(frontmatter.date ?? '').slice(0, 10);

  const type = normalizeTxnType(frontmatter.type);
  const debt = parseWikilink(frontmatter.debt);
  const recurring = parseWikilink(frontmatter.recurring);
  const rawTags = Array.isArray(frontmatter.tags)
    ? frontmatter.tags.map(String)
    : typeof frontmatter.tags === 'string'
      ? frontmatter.tags.split(',').map((s) => s.trim()).filter(Boolean)
      : [];

  const utr = strOrUndef(frontmatter.utr);
  const txn_id = strOrUndef(frontmatter.txn_id);
  const origin = normalizeOrigin(frontmatter.origin);
  const id = utr
    ? `utr:${utr}`
    : txn_id
      ? `txnid:${origin}:${txn_id}`
      : `path:${relativePath}`;

  const rawPairedIds = Array.isArray(frontmatter.paired_ids)
    ? frontmatter.paired_ids.map((s) => String(s).trim()).filter(Boolean)
    : typeof frontmatter.paired_ids === 'string'
      ? frontmatter.paired_ids.split(',').map((s) => s.trim()).filter(Boolean)
      : [];

  const tx: Transaction = {
    id,
    tags: buildTransactionTags({ type, debt, recurring, tags: rawTags }),
    date: rawDate,
    time: strOrUndef(frontmatter.time),
    amount: Math.abs(Number(frontmatter.amount ?? 0)) || 0,
    type,
    name: String(frontmatter.name ?? '').trim() || 'Untitled',
    category: String(frontmatter.category ?? '').trim() || 'Unaccounted',
    account: String(frontmatter.account ?? '').trim() || 'unknown',
    to_account: strOrUndef(frontmatter.to_account),
    instrument: strOrUndef(frontmatter.instrument),
    paired_ids: rawPairedIds.length > 0 ? rawPairedIds : undefined,
    counterparty: strOrUndef(frontmatter.counterparty),
    origin,
    txn_id,
    utr,
    debt,
    recurring,
    source: strOrUndef(frontmatter.source),
    status: normalizeStatus(frontmatter.status),
    notes: strOrUndef(frontmatter.notes),
    body,
    filePath: relativePath,
    extraFrontmatter: Object.keys(extraFrontmatter).length > 0 ? extraFrontmatter : undefined,
  };
  return tx;
}

export function serializeDebtMarkdown(debt: Debt): string {
  const fm: Record<string, unknown> = {
    tags: buildDebtTags(debt.tags),
    name: debt.name,
    total: debt.total,
    emi_amount: debt.emi_amount,
    interest_rate: debt.interest_rate,
    start_date: debt.start_date,
    tenure_months: debt.tenure_months,
    completed: debt.completed,
  };
  return serializeMarkdownWithAutoRef(fm, debt.body, debt.start_date);
}

export function parseDebtMarkdown(content: string, relativePath: string): Debt {
  const { frontmatter, body: rawBody } = parseMarkdown(content);
  const body = stripAutoReferenceSection(rawBody);
  const fileBase = relativePath.replace(/^.*\//, '').replace(/\.md$/i, '');
  const rawTags = Array.isArray(frontmatter.tags) ? frontmatter.tags.map(String) : [];
  const startRaw = frontmatter.start_date instanceof Date
    ? frontmatter.start_date.toISOString().slice(0, 10)
    : strOrUndef(frontmatter.start_date);
  return {
    name: String(frontmatter.name ?? fileBase).trim(),
    total: Number(frontmatter.total ?? 0) || 0,
    emi_amount: numOrUndef(frontmatter.emi_amount),
    interest_rate: numOrUndef(frontmatter.interest_rate),
    start_date: startRaw,
    tenure_months: numOrUndef(frontmatter.tenure_months),
    completed: Boolean(frontmatter.completed),
    tags: buildDebtTags(rawTags),
    body,
    filePath: relativePath,
  };
}

export function serializeRecurringMarkdown(rec: RecurringEntry): string {
  const fm: Record<string, unknown> = {
    tags: buildRecurringTags(rec.tags),
    name: rec.name,
    kind: rec.kind,
    amount: rec.amount,
    cadence: rec.cadence,
    match: rec.match,
    status: rec.status,
    started: rec.started,
    ended: rec.ended,
    category: rec.category,
  };
  return serializeMarkdownWithAutoRef(fm, rec.body, rec.started);
}

export function parseRecurringMarkdown(content: string, relativePath: string): RecurringEntry {
  const { frontmatter, body: rawBody } = parseMarkdown(content);
  const body = stripAutoReferenceSection(rawBody);
  const fileBase = relativePath.replace(/^.*\//, '').replace(/\.md$/i, '');
  const rawTags = Array.isArray(frontmatter.tags) ? frontmatter.tags.map(String) : [];
  const startedRaw = frontmatter.started instanceof Date
    ? frontmatter.started.toISOString().slice(0, 10)
    : strOrUndef(frontmatter.started);
  const endedRaw = frontmatter.ended instanceof Date
    ? frontmatter.ended.toISOString().slice(0, 10)
    : strOrUndef(frontmatter.ended);
  const kind: RecurringKind = frontmatter.kind === 'bill' ? 'bill' : 'subscription';
  const status: RecurringStatus = frontmatter.status === 'ended' ? 'ended' : 'active';

  return {
    name: String(frontmatter.name ?? fileBase).trim(),
    kind,
    amount: Number(frontmatter.amount ?? 0) || 0,
    cadence: String(frontmatter.cadence ?? 'monthly').trim() || 'monthly',
    match: strOrUndef(frontmatter.match),
    status,
    started: startedRaw,
    ended: endedRaw,
    category: strOrUndef(frontmatter.category),
    tags: buildRecurringTags(rawTags),
    body,
    filePath: relativePath,
  };
}

/**
 * Ensure every debt/recurring referenced by transactions exists in debts/recurring lists
 * so no Obsidian wikilink is ever unresolved.
 */
export function ensureLinkedNotesExist(dataset: Dataset): Dataset {
  const debtMap = new Map(dataset.debts.map((d) => [d.name, d]));
  const recMap = new Map(dataset.recurring.map((r) => [r.name, r]));

  for (const tx of dataset.transactions) {
    if (tx.debt && !debtMap.has(tx.debt)) {
      const stub: Debt = {
        name: tx.debt,
        total: 0,
        completed: false,
        tags: buildDebtTags(),
      };
      debtMap.set(tx.debt, stub);
    }
    if (tx.recurring && !recMap.has(tx.recurring)) {
      const stub: RecurringEntry = {
        name: tx.recurring,
        kind: 'subscription',
        amount: tx.amount,
        cadence: 'monthly',
        status: 'active',
        started: tx.date,
        category: tx.category,
        tags: buildRecurringTags(),
      };
      recMap.set(tx.recurring, stub);
    }
  }

  return {
    ...dataset,
    debts: Array.from(debtMap.values()),
    recurring: Array.from(recMap.values()),
  };
}

function serializePresetsConfigMarkdown(dataset: Dataset, refDate: string): string {
  const presets = (dataset.presets ?? []).map((p) => ({
    label: p.label,
    ...(p.type ? { type: p.type } : {}),
    ...(p.name ? { name: p.name } : {}),
    ...(p.category ? { category: p.category } : {}),
    ...(p.account ? { account: p.account } : {}),
    ...(p.to_account ? { to_account: p.to_account } : {}),
    ...(p.source ? { source: p.source } : {}),
    ...(p.debt ? { debt: toWikilink(p.debt) } : {}),
    ...(p.recurring ? { recurring: toWikilink(p.recurring) } : {}),
    ...(p.amount !== undefined && Number.isFinite(p.amount) ? { amount: p.amount } : {}),
    ...(p.notes ? { notes: p.notes } : {}),
    ...(p.tags && p.tags.length > 0 ? { tags: p.tags } : {}),
  }));
  return serializeMarkdownWithAutoRef(
    { tags: buildConfigTags(dataset.configTags?.presets), presets },
    dataset.configBodies?.presets,
    refDate
  );
}

function writeConfigFiles(
  files: Map<string, string>,
  basePrefix: string,
  dataset: Dataset,
  refDate: string
): void {
  const latestSnapshotDate =
    dataset.snapshots.reduce((max, s) => (s.date > max ? s.date : max), '') || refDate;

  files.set(
    `${basePrefix}_config/accounts.md`,
    serializeMarkdownWithAutoRef(
      { tags: buildConfigTags(dataset.configTags?.accounts), accounts: dataset.accounts },
      dataset.configBodies?.accounts,
      refDate
    )
  );
  files.set(
    `${basePrefix}_config/categories.md`,
    serializeMarkdownWithAutoRef(
      { tags: buildConfigTags(dataset.configTags?.categories), categories: dataset.categories },
      dataset.configBodies?.categories,
      refDate
    )
  );
  files.set(
    `${basePrefix}_config/rules.md`,
    serializeMarkdownWithAutoRef(
      {
        tags: buildConfigTags(dataset.configTags?.rules),
        rules: dataset.rules.map((r) => ({
          match: r.match,
          name: r.name,
          category: r.category,
          confidence: r.confidence,
          ...(r.enabled === false ? { enabled: false } : {}),
          ...(r.type ? { type: r.type } : {}),
          ...(r.debt ? { debt: toWikilink(r.debt) } : {}),
          ...(r.recurring ? { recurring: toWikilink(r.recurring) } : {}),
          ...(r.account ? { account: r.account } : {}),
          ...(r.to_account ? { to_account: r.to_account } : {}),
          ...(r.source ? { source: r.source } : {}),
        })),
      },
      dataset.configBodies?.rules,
      refDate
    )
  );
  files.set(
    `${basePrefix}_config/snapshots.md`,
    serializeMarkdownWithAutoRef(
      { tags: buildConfigTags(dataset.configTags?.snapshots), snapshots: dataset.snapshots },
      dataset.configBodies?.snapshots,
      latestSnapshotDate
    )
  );
  files.set(`${basePrefix}_config/presets.md`, serializePresetsConfigMarkdown(dataset, refDate));
}

function allocateTransactionRelativePaths(
  dataset: Dataset,
  addedTxnIds?: Set<string>
): Map<Transaction, string> {
  const allocated = new Map<Transaction, string>();
  const usedLower = new Set<string>([
    '_config/accounts.md',
    '_config/categories.md',
    '_config/rules.md',
    '_config/snapshots.md',
    '_config/presets.md',
  ]);
  for (const debt of dataset.debts) {
    usedLower.add(buildDebtRelativePath(debt).toLowerCase());
  }
  for (const rec of dataset.recurring) {
    usedLower.add(buildRecurringRelativePath(rec).toLowerCase());
  }

  // 1. Preserve existing notes' filePath verbatim first (never renamed/overwritten)
  for (const tx of dataset.transactions) {
    if (tx.filePath) {
      allocated.set(tx, tx.filePath);
      usedLower.add(tx.filePath.toLowerCase());
    }
  }

  // 2. Allocate paths for existing non-filePath rows before newly added rows
  const assignUnique = (tx: Transaction) => {
    const baseRel = buildTransactionRelativePath(tx);
    let candidate = baseRel;
    if (usedLower.has(candidate.toLowerCase())) {
      const ext = '.md';
      const stem = candidate.endsWith(ext) ? candidate.slice(0, -ext.length) : candidate;
      let n = 2;
      while (usedLower.has(`${stem} ${n}${ext}`.toLowerCase())) {
        n++;
      }
      candidate = `${stem} ${n}${ext}`;
    }
    usedLower.add(candidate.toLowerCase());
    allocated.set(tx, candidate);
  };

  for (const tx of dataset.transactions) {
    if (!tx.filePath && !(addedTxnIds && addedTxnIds.has(tx.id))) {
      assignUnique(tx);
    }
  }
  for (const tx of dataset.transactions) {
    if (!tx.filePath && addedTxnIds && addedTxnIds.has(tx.id)) {
      assignUnique(tx);
    }
  }

  return allocated;
}

/**
 * Convert a Dataset to a map of `Finance/...` paths -> UTF-8 markdown strings.
 * Supports `everything` and `new_only` (including `_updated/` for modified existing files).
 */
export function datasetToFileMap(
  rawDataset: Dataset,
  mode: ExportMode = 'everything',
  changes?: SessionChanges
): Map<string, string> {
  const dataset = ensureLinkedNotesExist(rawDataset);
  const files = new Map<string, string>();
  const prefix = 'Finance/';
  const relPaths = allocateTransactionRelativePaths(dataset, changes?.addedTxnIds);
  const configRefDate = localTodayIso();

  if (mode === 'everything' || !changes) {
    writeConfigFiles(files, prefix, dataset, configRefDate);

    for (const debt of dataset.debts) {
      const rel = buildDebtRelativePath(debt);
      files.set(`${prefix}${rel}`, serializeDebtMarkdown(debt));
    }

    for (const rec of dataset.recurring) {
      const rel = buildRecurringRelativePath(rec);
      files.set(`${prefix}${rel}`, serializeRecurringMarkdown(rec));
    }

    for (const tx of dataset.transactions) {
      const rel = relPaths.get(tx) ?? buildTransactionRelativePath(tx);
      files.set(`${prefix}${rel}`, serializeTransactionMarkdown(tx));
    }
    return files;
  }

  // new_only mode:
  // New transactions + newly created Debts/ and Recurring/ go directly under Finance/
  // Changed existing files (transactions, debts, recurring, or config) go under Finance/_updated/
  for (const tx of dataset.transactions) {
    const rel = relPaths.get(tx) ?? buildTransactionRelativePath(tx);
    if (changes.addedTxnIds.has(tx.id)) {
      files.set(`${prefix}${rel}`, serializeTransactionMarkdown(tx));
    } else if (changes.updatedTxnIds.has(tx.id)) {
      files.set(`${prefix}_updated/${rel}`, serializeTransactionMarkdown(tx));
    }
  }

  for (const debt of dataset.debts) {
    const rel = buildDebtRelativePath(debt);
    if (changes.addedDebtNames.has(debt.name)) {
      files.set(`${prefix}${rel}`, serializeDebtMarkdown(debt));
    } else if (changes.updatedDebtNames.has(debt.name)) {
      files.set(`${prefix}_updated/${rel}`, serializeDebtMarkdown(debt));
    }
  }

  for (const rec of dataset.recurring) {
    const rel = buildRecurringRelativePath(rec);
    if (changes.addedRecurringNames.has(rec.name)) {
      files.set(`${prefix}${rel}`, serializeRecurringMarkdown(rec));
    } else if (changes.updatedRecurringNames.has(rec.name)) {
      files.set(`${prefix}_updated/${rel}`, serializeRecurringMarkdown(rec));
    }
  }

  if (changes.configChanged) {
    writeConfigFiles(files, `${prefix}_updated/`, dataset, configRefDate);
  }

  return files;
}

/**
 * Parse a map of file paths (with or without leading `Finance/`) back into a Dataset.
 */
export function fileMapToDataset(files: Map<string, string>): Dataset {
  const transactions: Transaction[] = [];
  const debts: Debt[] = [];
  const recurring: RecurringEntry[] = [];
  let accounts: Account[] = [];
  let categories: string[] = [];
  let rules: Rule[] = [];
  let snapshots: Snapshot[] = [];
  let presets: TransactionPreset[] = [];
  const configBodies: ConfigBodies = {};
  const configTags: ConfigTags = {};

  const sortedPaths = Array.from(files.keys()).sort();
  for (const rawPath of sortedPaths) {
    const norm = rawPath.replace(/\\/g, '/').replace(/^\/+/, '');
    const rel = norm.startsWith('Finance/') ? norm.slice('Finance/'.length) : norm;
    if (!rel.endsWith('.md') || rel.startsWith('_updated/')) continue;

    const content = files.get(rawPath) ?? '';
    if (rel === '_config/accounts.md') {
      const { frontmatter, body } = parseMarkdown(content);
      configBodies.accounts = stripAutoReferenceSection(body);
      configTags.accounts = Array.isArray(frontmatter.tags) ? frontmatter.tags.map(String) : undefined;
      if (Array.isArray(frontmatter.accounts)) {
        accounts = frontmatter.accounts
          .filter((a): a is Record<string, unknown> => Boolean(a && typeof a === 'object'))
          .map((a) => ({
            name: String(a.name ?? '').trim(),
            kind: normalizeAccountKind(a.kind),
            instrument_match: strOrUndef(a.instrument_match),
          }))
          .filter((a) => a.name);
      }
    } else if (rel === '_config/categories.md') {
      const { frontmatter, body } = parseMarkdown(content);
      configBodies.categories = stripAutoReferenceSection(body);
      configTags.categories = Array.isArray(frontmatter.tags) ? frontmatter.tags.map(String) : undefined;
      if (Array.isArray(frontmatter.categories)) {
        categories = frontmatter.categories.map((c) => String(c).trim()).filter(Boolean);
      }
    } else if (rel === '_config/rules.md') {
      const { frontmatter, body } = parseMarkdown(content);
      configBodies.rules = stripAutoReferenceSection(body);
      configTags.rules = Array.isArray(frontmatter.tags) ? frontmatter.tags.map(String) : undefined;
      if (Array.isArray(frontmatter.rules)) {
        rules = frontmatter.rules
          .filter((r): r is Record<string, unknown> => Boolean(r && typeof r === 'object'))
          .map((r) => ({
            match: String(r.match ?? ''),
            name: String(r.name ?? ''),
            category: String(r.category ?? 'Shopping'),
            confidence: normalizeConfidence(r.confidence),
            enabled: r.enabled === false ? false : undefined,
            type: r.type ? normalizeTxnType(r.type) : undefined,
            debt: parseWikilink(r.debt),
            recurring: parseWikilink(r.recurring),
            account: strOrUndef(r.account),
            to_account: strOrUndef(r.to_account),
            source: strOrUndef(r.source),
          }))
          .filter((r) => r.match);
      }
    } else if (rel === '_config/snapshots.md') {
      const { frontmatter, body } = parseMarkdown(content);
      configBodies.snapshots = stripAutoReferenceSection(body);
      configTags.snapshots = Array.isArray(frontmatter.tags) ? frontmatter.tags.map(String) : undefined;
      if (Array.isArray(frontmatter.snapshots)) {
        snapshots = frontmatter.snapshots
          .filter((s): s is Record<string, unknown> => Boolean(s && typeof s === 'object'))
          .map((s) => ({
            date: s.date instanceof Date ? s.date.toISOString().slice(0, 10) : String(s.date ?? '').slice(0, 10),
            account: String(s.account ?? '').trim(),
            balance: Number(s.balance ?? 0) || 0,
          }))
          .filter((s) => s.account && s.date);
      }
    } else if (rel === '_config/presets.md') {
      const { frontmatter, body } = parseMarkdown(content);
      configBodies.presets = stripAutoReferenceSection(body);
      configTags.presets = Array.isArray(frontmatter.tags) ? frontmatter.tags.map(String) : undefined;
      if (Array.isArray(frontmatter.presets)) {
        presets = frontmatter.presets
          .filter((p): p is Record<string, unknown> => Boolean(p && typeof p === 'object'))
          .map((p): TransactionPreset | null => {
            const label = String(p.label ?? '').trim();
            if (!label) return null;
            const rawTags = Array.isArray(p.tags)
              ? p.tags.map((t) => sanitizeObsidianTag(String(t))).filter(Boolean)
              : [];
            const typeVal = p.type ? normalizeTxnType(p.type) : undefined;
            const debtVal = parseWikilink(p.debt);
            const recVal = parseWikilink(p.recurring);
            const amtVal = numOrUndef(p.amount);
            return {
              label,
              ...(typeVal ? { type: typeVal } : {}),
              ...(strOrUndef(p.name) ? { name: strOrUndef(p.name) } : {}),
              ...(strOrUndef(p.category) ? { category: strOrUndef(p.category) } : {}),
              ...(strOrUndef(p.account) ? { account: strOrUndef(p.account) } : {}),
              ...(strOrUndef(p.to_account) ? { to_account: strOrUndef(p.to_account) } : {}),
              ...(strOrUndef(p.source) ? { source: strOrUndef(p.source) } : {}),
              ...(debtVal ? { debt: debtVal } : {}),
              ...(recVal ? { recurring: recVal } : {}),
              ...(amtVal !== undefined ? { amount: amtVal } : {}),
              ...(strOrUndef(p.notes) ? { notes: strOrUndef(p.notes) } : {}),
              ...(rawTags.length > 0 ? { tags: rawTags } : {}),
            };
          })
          .filter((p): p is TransactionPreset => p !== null);
      }
    } else if (rel.startsWith('Debts/')) {
      debts.push(parseDebtMarkdown(content, rel));
    } else if (rel.startsWith('Recurring/')) {
      recurring.push(parseRecurringMarkdown(content, rel));
    } else if (rel.startsWith('Transactions/')) {
      transactions.push(parseTransactionMarkdown(content, rel));
    }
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
    configBodies,
    configTags,
  };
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

export function normalizeTxnType(v: unknown): TransactionType {
  const s = String(v ?? '').toLowerCase().trim();
  if (s === 'income' || s === 'transfer' || s === 'refund' || s === 'expense') return s;
  return 'expense';
}

export function normalizeOrigin(v: unknown): TransactionOrigin {
  const s = String(v ?? '').toLowerCase().trim();
  if (s === 'phonepe' || s === 'gpay' || s === 'notion' || s === 'manual') return s;
  return 'manual';
}

export function normalizeStatus(v: unknown): TransactionStatus {
  const s = String(v ?? '').toLowerCase().trim();
  if (s === 'auto' || s === 'review' || s === 'confirmed') return s;
  return 'confirmed';
}

export function normalizeAccountKind(v: unknown): AccountKind {
  const s = String(v ?? '').toLowerCase().trim();
  if (
    s === 'bank' ||
    s === 'credit_card' ||
    s === 'wallet' ||
    s === 'savings' ||
    s === 'earmarked' ||
    s === 'investment' ||
    s === 'lent' ||
    s === 'other'
  ) {
    return s;
  }
  return 'other';
}

export function normalizeConfidence(v: unknown): RuleConfidence {
  const s = String(v ?? '').toLowerCase().trim();
  if (s === 'high' || s === 'medium' || s === 'review') return s;
  return 'review';
}
