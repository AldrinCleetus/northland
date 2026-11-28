export type TransactionType = 'expense' | 'income' | 'transfer' | 'refund';
export type TransactionOrigin = 'phonepe' | 'gpay' | 'notion' | 'manual';
export type TransactionStatus = 'auto' | 'review' | 'confirmed';

export interface Transaction {
  id: string; // internal runtime id (not necessarily persisted if no txn_id/utr)
  tags: string[];
  date: string; // YYYY-MM-DD
  time?: string; // HH:mm
  amount: number; // positive INR
  type: TransactionType;
  name: string;
  category: string;
  account: string;
  to_account?: string; // destination account for transfers
  instrument?: string; // raw payment instrument text from statement
  paired_ids?: string[]; // identifiers of merged counter-leg on dual-leg transfers
  counterparty?: string;
  origin: TransactionOrigin;
  txn_id?: string;
  utr?: string;
  debt?: string; // plain name in memory & Excel; [[Name]] in markdown
  recurring?: string; // plain name in memory & Excel; [[Name]] in markdown
  source?: string; // income only
  status: TransactionStatus;
  notes?: string;
  // Round-trip preservation (Obsidian md body, path, custom frontmatter)
  body?: string;
  filePath?: string; // relative path inside Finance/, e.g. Transactions/2026/2026-11/2026-11-03 1432 Lunch 4d5e6f.md
  extraFrontmatter?: Record<string, unknown>;
  // Session-only UI metadata (not persisted to dataset)
  reviewReason?: string;
  possibleDuplicateOf?: string;
}

export type AccountKind =
  | 'bank'
  | 'credit_card'
  | 'wallet'
  | 'savings'
  | 'earmarked'
  | 'investment'
  | 'lent'
  | 'other';

export interface Account {
  name: string;
  kind: AccountKind;
  instrument_match?: string;
}

export interface Debt {
  name: string;
  total: number;
  emi_amount?: number;
  interest_rate?: number;
  start_date?: string;
  tenure_months?: number;
  completed: boolean;
  tags?: string[];
  body?: string;
  filePath?: string;
}

export type RecurringKind = 'subscription' | 'bill';
export type RecurringStatus = 'active' | 'ended';

export interface RecurringEntry {
  name: string;
  kind: RecurringKind;
  amount: number;
  cadence: string; // monthly | yearly | weekly | quarterly
  match?: string;
  status: RecurringStatus;
  started?: string;
  ended?: string;
  category?: string;
  tags?: string[];
  body?: string;
  filePath?: string;
}

export type RuleConfidence = 'high' | 'medium' | 'review';

export interface Rule {
  match: string;
  name: string;
  category: string;
  confidence: RuleConfidence;
  enabled?: boolean; // defaults to true when omitted
  type?: TransactionType;
  debt?: string;
  recurring?: string;
  account?: string;
  to_account?: string;
  source?: string;
}

export interface TransactionPreset {
  label: string;
  type?: TransactionType;
  name?: string;
  category?: string;
  account?: string;
  to_account?: string;
  source?: string;
  debt?: string;
  recurring?: string;
  notes?: string;
  amount?: number;
  tags?: string[];
}

export interface Snapshot {
  date: string; // YYYY-MM-DD
  account: string;
  balance: number;
}

export interface ConfigBodies {
  accounts?: string;
  categories?: string;
  rules?: string;
  snapshots?: string;
  presets?: string;
}

export interface ConfigTags {
  accounts?: string[];
  categories?: string[];
  rules?: string[];
  snapshots?: string[];
  presets?: string[];
}

export interface Dataset {
  transactions: Transaction[];
  accounts: Account[];
  categories: string[];
  debts: Debt[];
  recurring: RecurringEntry[];
  rules: Rule[];
  snapshots: Snapshot[];
  presets?: TransactionPreset[];
  configBodies?: ConfigBodies;
  configTags?: ConfigTags;
}

export type ExportMode = 'everything' | 'new_only';
export type DatasetFormat = 'zip' | 'xlsx';

export interface SessionChanges {
  addedTxnIds: Set<string>;
  updatedTxnIds: Set<string>;
  addedDebtNames: Set<string>;
  updatedDebtNames: Set<string>;
  addedRecurringNames: Set<string>;
  updatedRecurringNames: Set<string>;
  configChanged: boolean;
}

export interface ValidationReport {
  sourceFiles: string[];
  counts: {
    expensesRead: number;
    incomeRead: number;
    categoriesRead: number;
    debtsRead: number;
    sourcesRead: number;
    transactionsExported: number;
    debtsExported: number;
    recurringExported: number;
    categoriesExported: number;
    accountsExported: number;
    rulesExported: number;
  };
  droppedPlaceholders: Array<{ table: string; reason: string; rawName: string }>;
  dedupedNotionRows: number;
  typoFixes: Array<{ original: string; fixed: string }>;
  refundRowsConverted: number;
  missingAmountFlagged: number;
  missingCategoryFallback: number;
  unmatchedRelations: Array<{ rowName: string; relationType: string; target: string }>;
  warnings: string[];
}
