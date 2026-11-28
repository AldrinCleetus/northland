import {
  Account,
  AccountKind,
  Dataset,
  Debt,
  RecurringEntry,
  Snapshot,
  Transaction,
} from './types';
import { parseWikilink } from './yaml';

export interface DateRange {
  from?: string; // YYYY-MM-DD
  to?: string;   // YYYY-MM-DD
}

export interface CategoryStat {
  category: string;
  expense: number;
  refund: number;
  net: number;
  count: number;
}

export interface MonthlyStat {
  month: string; // YYYY-MM
  income: number;
  expense: number; // net of refunds
  net: number;
}

export interface DashboardStats {
  totalIncome: number;
  unconfirmedCreditsCount: number;
  unconfirmedCreditsAmount: number;
  totalExpense: number; // net of refunds
  totalRefunds: number;
  totalTransfers: number;
  netSavings: number;
  transactionCount: number;
  byCategory: CategoryStat[];
  byMonth: MonthlyStat[];
}

export interface DebtSummary {
  debt: Debt;
  paid: number;
  remaining: number;
  percentPaid: number;
  emiAmount: number;
  monthsLeft: number | null;
  lastPaidDate?: string;
  nextDueDate?: string;
  projectedPayoffDate?: string;
  linkedCount: number;
  status: 'ongoing' | 'completed';
}

export interface RecurringSummary {
  entry: RecurringEntry;
  linkedCount: number;
  lastChargeDate?: string;
  lastChargeAmount?: number;
  nextExpectedDate?: string;
  missedCharge: boolean;
  changedAmount: boolean;
  chargedAfterEnded: boolean;
  monthlyEquivalent: number;
}

export interface AccountBalanceSummary {
  account: string;
  kind: AccountKind;
  snapshotDate?: string;
  snapshotBalance: number;
  flowSinceSnapshot: number;
  currentBalance: number;
}

export interface WealthSummary {
  accounts: AccountBalanceSummary[];
  byKind: Array<{ kind: AccountKind; total: number }>;
  netWorth: number;
}

export function filterTransactionsByDate(
  transactions: Transaction[],
  range?: DateRange
): Transaction[] {
  if (!range || (!range.from && !range.to)) return transactions;
  return transactions.filter((tx) => {
    if (range.from && tx.date < range.from) return false;
    if (range.to && tx.date > range.to) return false;
    return true;
  });
}

export function computeDashboardStats(
  transactions: Transaction[],
  range?: DateRange
): DashboardStats {
  const filtered = filterTransactionsByDate(transactions, range);
  let totalIncome = 0;
  let unconfirmedCreditsCount = 0;
  let unconfirmedCreditsAmount = 0;
  let grossExpense = 0;
  let totalRefunds = 0;
  let totalTransfers = 0;

  const catMap = new Map<string, CategoryStat>();
  const monthMap = new Map<string, MonthlyStat>();

  const ensureCat = (cat: string): CategoryStat => {
    const existing = catMap.get(cat);
    if (existing) return existing;
    const created: CategoryStat = { category: cat, expense: 0, refund: 0, net: 0, count: 0 };
    catMap.set(cat, created);
    return created;
  };

  const ensureMonth = (month: string): MonthlyStat => {
    const existing = monthMap.get(month);
    if (existing) return existing;
    const created: MonthlyStat = { month, income: 0, expense: 0, net: 0 };
    monthMap.set(month, created);
    return created;
  };

  for (const tx of filtered) {
    const month = tx.date.slice(0, 7);
    const m = ensureMonth(month);

    if (tx.type === 'transfer') {
      totalTransfers += tx.amount;
      continue;
    }

    if (tx.type === 'income') {
      if (tx.status === 'review') {
        unconfirmedCreditsCount += 1;
        unconfirmedCreditsAmount += tx.amount;
        continue;
      }
      totalIncome += tx.amount;
      m.income += tx.amount;
      continue;
    }

    if (tx.type === 'refund') {
      totalRefunds += tx.amount;
      m.expense -= tx.amount;
      const c = ensureCat(tx.category || 'Unaccounted');
      c.refund += tx.amount;
      c.net -= tx.amount;
      c.count += 1;
      continue;
    }

    // expense
    grossExpense += tx.amount;
    m.expense += tx.amount;
    const c = ensureCat(tx.category || 'Unaccounted');
    c.expense += tx.amount;
    c.net += tx.amount;
    c.count += 1;
  }

  const totalExpense = round2(grossExpense - totalRefunds);
  totalIncome = round2(totalIncome);

  const byCategory = Array.from(catMap.values())
    .map((c) => ({
      ...c,
      expense: round2(c.expense),
      refund: round2(c.refund),
      net: round2(c.net),
    }))
    .sort((a, b) => b.net - a.net);

  const byMonth = Array.from(monthMap.values())
    .map((m) => ({
      month: m.month,
      income: round2(m.income),
      expense: round2(m.expense),
      net: round2(m.income - m.expense),
    }))
    .sort((a, b) => a.month.localeCompare(b.month));

  return {
    totalIncome,
    unconfirmedCreditsCount,
    unconfirmedCreditsAmount: round2(unconfirmedCreditsAmount),
    totalExpense,
    totalRefunds: round2(totalRefunds),
    totalTransfers: round2(totalTransfers),
    netSavings: round2(totalIncome - totalExpense),
    transactionCount: filtered.length,
    byCategory,
    byMonth,
  };
}

export function computeDebtSummaries(
  debts: Debt[],
  transactions: Transaction[]
): DebtSummary[] {
  return debts.map((debt) => {
    const linked = transactions
      .filter((tx) => parseWikilink(tx.debt) === debt.name)
      .sort((a, b) => a.date.localeCompare(b.date));

    const paid = round2(
      linked.reduce((acc, tx) => {
        if (tx.type === 'refund') return acc - tx.amount;
        if (tx.type === 'expense' || tx.type === 'transfer') return acc + tx.amount;
        return acc;
      }, 0)
    );

    const total = round2(debt.total);
    const remaining = total > 0 ? Math.max(0, round2(total - paid)) : 0;
    const percentPaid = total > 0 ? Math.min(100, Math.round((paid / total) * 100)) : 0;

    const latest = linked[linked.length - 1];
    const emiAmount = debt.emi_amount && debt.emi_amount > 0
      ? debt.emi_amount
      : latest?.amount ?? 0;

    const isCompleted = debt.completed || (total > 0 && remaining <= 0);
    const monthsLeft = isCompleted
      ? 0
      : emiAmount > 0 && remaining > 0
        ? Math.ceil(remaining / emiAmount)
        : null;

    const lastPaidDate = latest?.date;
    const nextDueDate =
      !isCompleted && lastPaidDate ? addMonthsIso(lastPaidDate, 1) : undefined;

    let projectedPayoffDate: string | undefined;
    if (!isCompleted) {
      let pace = 0;
      if (linked.length >= 2) {
        const firstDate = linked[0].date;
        const m1 = Number(firstDate.slice(0, 4)) * 12 + Number(firstDate.slice(5, 7));
        const m2 = Number(latest.date.slice(0, 4)) * 12 + Number(latest.date.slice(5, 7));
        const spanMonths = Math.max(1, m2 - m1 + 1);
        pace = paid > 0 ? paid / spanMonths : 0;
      }
      if (pace <= 0) pace = emiAmount;
      const anchor = lastPaidDate || debt.start_date || todayIso();
      if (pace > 0 && remaining > 0) {
        projectedPayoffDate = addMonthsIso(anchor, Math.ceil(remaining / pace));
      } else if (debt.start_date && debt.tenure_months && debt.tenure_months > 0) {
        projectedPayoffDate = addMonthsIso(debt.start_date, debt.tenure_months);
      }
    }

    return {
      debt,
      paid,
      remaining,
      percentPaid,
      emiAmount: round2(emiAmount),
      monthsLeft,
      lastPaidDate,
      nextDueDate,
      projectedPayoffDate,
      linkedCount: linked.length,
      status: isCompleted ? 'completed' : 'ongoing',
    };
  });
}

export function computeRecurringSummaries(
  recurring: RecurringEntry[],
  transactions: Transaction[],
  referenceDate: string = todayIso()
): RecurringSummary[] {
  return recurring.map((entry) => {
    const linked = transactions
      .filter((tx) => parseWikilink(tx.recurring) === entry.name)
      .sort((a, b) => a.date.localeCompare(b.date));

    const latest = linked[linked.length - 1];
    const lastChargeDate = latest?.date;
    const lastChargeAmount = latest?.amount;
    const anchorDate = lastChargeDate || entry.started;

    const nextExpectedDate =
      entry.status === 'active' && anchorDate
        ? addCadenceIso(anchorDate, entry.cadence)
        : undefined;

    const graceDays = entry.cadence === 'yearly' ? 14 : 5;
    const missedCharge = Boolean(
      entry.status === 'active' &&
        nextExpectedDate &&
        daysBetweenIso(nextExpectedDate, referenceDate) > graceDays
    );

    const changedAmount = Boolean(
      entry.amount > 0 &&
        lastChargeAmount !== undefined &&
        Math.abs(lastChargeAmount - entry.amount) / entry.amount > 0.05
    );

    const chargedAfterEnded = Boolean(
      entry.status === 'ended' &&
        entry.ended &&
        linked.some((tx) => tx.date > entry.ended!)
    );

    const monthlyEquivalent = toMonthlyEquivalent(
      entry.amount > 0 ? entry.amount : (lastChargeAmount ?? 0),
      entry.cadence
    );

    return {
      entry,
      linkedCount: linked.length,
      lastChargeDate,
      lastChargeAmount,
      nextExpectedDate,
      missedCharge,
      changedAmount,
      chargedAfterEnded,
      monthlyEquivalent: round2(monthlyEquivalent),
    };
  });
}

export function computeWealthDistribution(dataset: Dataset): WealthSummary {
  const accountMap = new Map<string, Account>();
  for (const acc of dataset.accounts) {
    accountMap.set(acc.name, acc);
  }

  // Find latest snapshot per account
  const latestSnapshot = new Map<string, Snapshot>();
  for (const snap of dataset.snapshots) {
    const prev = latestSnapshot.get(snap.account);
    if (!prev || snap.date >= prev.date) {
      latestSnapshot.set(snap.account, snap);
    }
    if (!accountMap.has(snap.account)) {
      accountMap.set(snap.account, { name: snap.account, kind: 'other' });
    }
  }

  for (const tx of dataset.transactions) {
    if (tx.account && tx.account !== 'unknown' && !accountMap.has(tx.account)) {
      accountMap.set(tx.account, { name: tx.account, kind: 'other' });
    }
    if (tx.to_account && tx.to_account !== 'unknown' && !accountMap.has(tx.to_account)) {
      accountMap.set(tx.to_account, { name: tx.to_account, kind: 'other' });
    }
  }

  const flows = new Map<string, number>();
  for (const name of accountMap.keys()) {
    flows.set(name, 0);
  }

  for (const tx of dataset.transactions) {
    const snap = latestSnapshot.get(tx.account);
    const afterSnap = !snap || tx.date > snap.date;

    if (afterSnap && tx.account && flows.has(tx.account)) {
      const cur = flows.get(tx.account) ?? 0;
      if (tx.type === 'income' || tx.type === 'refund') {
        flows.set(tx.account, cur + tx.amount);
      } else if (tx.type === 'expense' || tx.type === 'transfer') {
        flows.set(tx.account, cur - tx.amount);
      }
    }

    if (tx.type === 'transfer' && tx.to_account && flows.has(tx.to_account)) {
      const targetSnap = latestSnapshot.get(tx.to_account);
      if (!targetSnap || tx.date > targetSnap.date) {
        flows.set(tx.to_account, (flows.get(tx.to_account) ?? 0) + tx.amount);
      }
    }
  }

  const accounts: AccountBalanceSummary[] = [];
  const kindTotals = new Map<AccountKind, number>();

  for (const acc of accountMap.values()) {
    const snap = latestSnapshot.get(acc.name);
    const snapBal = snap ? snap.balance : 0;
    const flow = round2(flows.get(acc.name) ?? 0);
    const current = round2(snapBal + flow);

    // Skip 'unknown' only if not explicitly configured and has no snapshot and zero flow
    if (!snap && flow === 0 && acc.name === 'unknown' && !dataset.accounts.some((a) => a.name === 'unknown')) {
      continue;
    }

    accounts.push({
      account: acc.name,
      kind: acc.kind,
      snapshotDate: snap?.date,
      snapshotBalance: round2(snapBal),
      flowSinceSnapshot: flow,
      currentBalance: current,
    });

    kindTotals.set(acc.kind, round2((kindTotals.get(acc.kind) ?? 0) + current));
  }

  const byKind = Array.from(kindTotals.entries())
    .map(([kind, total]) => ({ kind, total }))
    .sort((a, b) => b.total - a.total);

  const netWorth = round2(accounts.reduce((sum, a) => sum + a.currentBalance, 0));
  return { accounts, byKind, netWorth };
}

export function toMonthlyEquivalent(amount: number, cadence: string): number {
  const c = cadence.toLowerCase().trim();
  if (c === 'yearly' || c === 'annual') return amount / 12;
  if (c === 'quarterly') return amount / 3;
  if (c === 'weekly') return (amount * 52) / 12;
  return amount;
}

export function addCadenceIso(isoDate: string, cadence: string): string {
  const c = cadence.toLowerCase().trim();
  if (c === 'yearly' || c === 'annual') return addMonthsIso(isoDate, 12);
  if (c === 'quarterly') return addMonthsIso(isoDate, 3);
  if (c === 'weekly') return addDaysIso(isoDate, 7);
  return addMonthsIso(isoDate, 1);
}

export function addMonthsIso(isoDate: string, months: number): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  if (!y || !m || !d) return isoDate;
  const targetMonthIdx = (m - 1) + months;
  const targetYear = y + Math.floor(targetMonthIdx / 12);
  const targetMonth = ((targetMonthIdx % 12) + 12) % 12;
  const maxDay = new Date(Date.UTC(targetYear, targetMonth + 1, 0)).getUTCDate();
  const clampedDay = Math.min(d, maxDay);
  return `${targetYear}-${String(targetMonth + 1).padStart(2, '0')}-${String(clampedDay).padStart(2, '0')}`;
}

export function addDaysIso(isoDate: string, days: number): string {
  const ms = Date.parse(`${isoDate}T00:00:00Z`);
  if (isNaN(ms)) return isoDate;
  return new Date(ms + days * 86400000).toISOString().slice(0, 10);
}

export function daysBetweenIso(fromIso: string, toIso: string): number {
  const a = Date.parse(`${fromIso}T00:00:00Z`);
  const b = Date.parse(`${toIso}T00:00:00Z`);
  if (isNaN(a) || isNaN(b)) return 0;
  return Math.floor((b - a) / 86400000);
}

export function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

export function round2(n: number): number {
  return Math.round(n * 100) / 100;
}
