import { Account, AccountKind, Transaction } from './types';

export type TransactionSortField =
  | 'date'
  | 'name'
  | 'type'
  | 'category'
  | 'account'
  | 'status'
  | 'amount';
export type SortDirection = 'asc' | 'desc';

export interface TransactionFilterState {
  search: string;
  dateFrom: string;
  dateTo: string;
  category: string; // 'all' | name
  account: string;  // 'all' | name
  accountKind?: 'all' | AccountKind;
  type: string;     // 'all' | TransactionType
  status: string;   // 'all' | TransactionStatus
  debt: string;     // 'all' | 'none' | name
  recurring: string;// 'all' | 'none' | name
  amountMin: string;
  amountMax: string;
}

export function createDefaultTransactionFilters(): TransactionFilterState {
  return {
    search: '',
    dateFrom: '',
    dateTo: '',
    category: 'all',
    account: 'all',
    accountKind: 'all',
    type: 'all',
    status: 'all',
    debt: 'all',
    recurring: 'all',
    amountMin: '',
    amountMax: '',
  };
}

/**
 * Match a free-text query against transaction text fields and formatted/raw amount.
 */
export function matchesTransactionSearch(tx: Transaction, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;

  if (
    tx.name.toLowerCase().includes(q) ||
    (tx.counterparty ?? '').toLowerCase().includes(q) ||
    (tx.notes ?? '').toLowerCase().includes(q) ||
    tx.category.toLowerCase().includes(q) ||
    (tx.instrument ?? '').toLowerCase().includes(q) ||
    (tx.debt ?? '').toLowerCase().includes(q) ||
    (tx.recurring ?? '').toLowerCase().includes(q) ||
    (tx.source ?? '').toLowerCase().includes(q)
  ) {
    return true;
  }

  const rawAmt = String(tx.amount);
  if (rawAmt.includes(q)) return true;

  const cleanAmtQuery = q.replace(/[₹,\s]/g, '');
  if (cleanAmtQuery && /^\d+(\.\d*)?$/.test(cleanAmtQuery)) {
    return rawAmt.includes(cleanAmtQuery) || tx.amount.toFixed(2).includes(cleanAmtQuery);
  }

  return false;
}

export function filterTransactions(
  transactions: Transaction[],
  f: TransactionFilterState,
  accounts: Account[] = []
): Transaction[] {
  const minAmt = f.amountMin.trim() !== '' ? Number(f.amountMin) : null;
  const maxAmt = f.amountMax.trim() !== '' ? Number(f.amountMax) : null;
  const kindFilter = f.accountKind && f.accountKind !== 'all' ? f.accountKind : null;
  const accountsOfKind = kindFilter
    ? new Set(accounts.filter((a) => a.kind === kindFilter).map((a) => a.name))
    : null;

  return transactions.filter((tx) => {
    if (f.dateFrom && tx.date < f.dateFrom) return false;
    if (f.dateTo && tx.date > f.dateTo) return false;
    if (f.category !== 'all' && tx.category !== f.category) return false;
    if (f.account !== 'all' && tx.account !== f.account && tx.to_account !== f.account) {
      return false;
    }
    if (
      accountsOfKind &&
      !accountsOfKind.has(tx.account) &&
      !(tx.to_account && accountsOfKind.has(tx.to_account))
    ) {
      return false;
    }
    if (f.type !== 'all' && tx.type !== f.type) return false;
    if (f.status !== 'all' && tx.status !== f.status) return false;
    if (f.debt === 'none' && tx.debt) return false;
    if (f.debt !== 'all' && f.debt !== 'none' && tx.debt !== f.debt) return false;
    if (f.recurring === 'none' && tx.recurring) return false;
    if (f.recurring !== 'all' && f.recurring !== 'none' && tx.recurring !== f.recurring) {
      return false;
    }
    if (minAmt !== null && Number.isFinite(minAmt) && tx.amount < minAmt) return false;
    if (maxAmt !== null && Number.isFinite(maxAmt) && tx.amount > maxAmt) return false;
    if (!matchesTransactionSearch(tx, f.search)) return false;
    return true;
  });
}

export function sortTransactions(
  transactions: Transaction[],
  sortField: TransactionSortField,
  sortDir: SortDirection
): Transaction[] {
  const mult = sortDir === 'asc' ? 1 : -1;
  return transactions.slice().sort((a, b) => {
    let cmp = 0;
    if (sortField === 'date') {
      cmp = a.date.localeCompare(b.date) || (a.time ?? '').localeCompare(b.time ?? '');
    } else if (sortField === 'amount') {
      cmp = a.amount - b.amount;
    } else {
      cmp = String(a[sortField] ?? '').localeCompare(String(b[sortField] ?? ''), undefined, {
        sensitivity: 'base',
      });
    }
    if (cmp !== 0) return cmp * mult;
    return a.name.localeCompare(b.name) * mult;
  });
}

export function filterAndSortTransactions(
  transactions: Transaction[],
  filters: TransactionFilterState,
  sortField: TransactionSortField = 'date',
  sortDir: SortDirection = 'desc',
  accounts: Account[] = []
): { rows: Transaction[]; totalAmount: number } {
  const filtered = filterTransactions(transactions, filters, accounts);
  const rows = sortTransactions(filtered, sortField, sortDir);
  const totalAmount =
    Math.round(rows.reduce((sum, tx) => sum + tx.amount, 0) * 100) / 100;
  return { rows, totalAmount };
}
