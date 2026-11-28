import { Dataset, Transaction } from './types';
import {
  addCadenceIso,
  addDaysIso,
  addMonthsIso,
  CategoryStat,
  computeDashboardStats,
  DashboardStats,
  DateRange,
  daysBetweenIso,
  DebtSummary,
  filterTransactionsByDate,
  RecurringSummary,
  round2,
  todayIso,
} from './stats';

export const CATEGORY_COLOR_PALETTE = [
  '#4f8cff',
  '#22c55e',
  '#f59e0b',
  '#a855f7',
  '#06b6d4',
  '#ec4899',
  '#84cc16',
  '#f97316',
  '#eab308',
  '#38bdf8',
  '#fb7185',
  '#2dd4bf',
];

export const OTHER_CATEGORY_COLOR = '#64748b';

export function getCategoryColor(category: string, rankedCategories?: string[]): string {
  if (category === 'Other') return OTHER_CATEGORY_COLOR;
  if (rankedCategories) {
    const idx = rankedCategories.indexOf(category);
    if (idx >= 0) return CATEGORY_COLOR_PALETTE[idx % CATEGORY_COLOR_PALETTE.length];
  }
  let hash = 0;
  for (let i = 0; i < category.length; i++) {
    hash = (hash * 31 + category.charCodeAt(i)) >>> 0;
  }
  return CATEGORY_COLOR_PALETTE[hash % CATEGORY_COLOR_PALETTE.length];
}

function signedSpend(tx: Transaction): number {
  if (tx.type === 'expense') return tx.amount;
  if (tx.type === 'refund') return -tx.amount;
  return 0;
}

function isSpendTx(tx: Transaction): boolean {
  return tx.type === 'expense' || tx.type === 'refund';
}

function isConfirmedIncome(tx: Transaction): boolean {
  return tx.type === 'income' && tx.status !== 'review';
}

function daysInMonth(ym: string): number {
  const [y, m] = ym.split('-').map(Number);
  if (!y || !m) return 30;
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

export function countRangeMonths(transactions: Transaction[], range: DateRange): number {
  if (range.from && range.to) {
    const span = Math.max(1, daysBetweenIso(range.from, range.to) + 1);
    return Math.max(1, span / 30.4375);
  }
  if (transactions.length === 0) return 1;
  const filtered = filterTransactionsByDate(transactions, range);
  if (filtered.length === 0) return 1;
  const months = new Set(filtered.map((t) => t.date.slice(0, 7)));
  return Math.max(1, months.size);
}

/**
 * Compute an equal-length date range immediately preceding `range`.
 * Returns null for "All Time" (when both `from` and `to` are unset).
 */
export function computePreviousPeriodRange(
  transactions: Transaction[],
  range: DateRange,
  referenceDate: string = todayIso()
): DateRange | null {
  if (!range.from && !range.to) return null;

  let minDate = '';
  let maxDate = '';
  for (const tx of transactions) {
    if (!minDate || tx.date < minDate) minDate = tx.date;
    if (!maxDate || tx.date > maxDate) maxDate = tx.date;
  }

  const effTo = range.to || maxDate || referenceDate;
  const effFrom = range.from || minDate || effTo;
  if (!effFrom || !effTo || effFrom > effTo) return null;

  const spanDays = daysBetweenIso(effFrom, effTo) + 1;
  const prevTo = addDaysIso(effFrom, -1);
  const prevFrom = addDaysIso(prevTo, -(spanDays - 1));
  return { from: prevFrom, to: prevTo };
}

export interface PeriodDeltas {
  incomeDelta: number;
  expenseDelta: number;
  netDelta: number;
  savingsRateDelta: number | null;
  avgSpendPerDayDelta: number;
}

export interface CategorySlice extends CategoryStat {
  isOther?: boolean;
}

export interface CumulativeDayPoint {
  day: number;
  thisMonth: number | null;
  lastMonth: number | null;
}

export interface PayeeSummary {
  payee: string;
  spend: number;
  count: number;
}

export interface OverviewInsights {
  stats: DashboardStats;
  previousRange: DateRange | null;
  previousStats: DashboardStats | null;
  savingsRate: number | null;
  prevSavingsRate: number | null;
  spanDays: number;
  avgSpendPerDay: number;
  prevAvgSpendPerDay: number | null;
  projectedMonthEndSpend: number | null;
  deltas: PeriodDeltas | null;
  topCategories: CategorySlice[];
  cumulativeThisLabel: string;
  cumulativeLastLabel: string;
  cumulativeByDay: CumulativeDayPoint[];
  topPayees: PayeeSummary[];
}

export function computeOverviewInsights(
  transactions: Transaction[],
  range: DateRange = {},
  referenceDate: string = todayIso()
): OverviewInsights {
  const stats = computeDashboardStats(transactions, range);
  const filtered = filterTransactionsByDate(transactions, range);

  let minDate = '';
  let maxDate = '';
  for (const tx of filtered) {
    if (!minDate || tx.date < minDate) minDate = tx.date;
    if (!maxDate || tx.date > maxDate) maxDate = tx.date;
  }

  let spanDays = 1;
  if (range.from || range.to) {
    const f = range.from || minDate || referenceDate;
    const t = range.to || maxDate || referenceDate;
    spanDays = Math.max(1, daysBetweenIso(f, t) + 1);
  } else if (minDate && maxDate) {
    spanDays = Math.max(1, daysBetweenIso(minDate, maxDate) + 1);
  }

  const avgSpendPerDay = filtered.length > 0 || range.from || range.to
    ? round2(stats.totalExpense / spanDays)
    : 0;
  const savingsRate = stats.totalIncome > 0
    ? round2((stats.netSavings / stats.totalIncome) * 100)
    : null;

  // Projected month-end spend (current pace; only when viewing the current month)
  const curYM = referenceDate.slice(0, 7);
  const viewingCurrentMonth =
    Boolean(range.from && range.from.startsWith(curYM)) &&
    (!range.to || range.to.startsWith(curYM));
  let projectedMonthEndSpend: number | null = null;
  if (viewingCurrentMonth) {
    let mtdSpend = 0;
    for (const tx of transactions) {
      if (tx.date.startsWith(curYM) && tx.date <= referenceDate) {
        mtdSpend += signedSpend(tx);
      }
    }
    const dayOfMonth = Math.max(1, Number(referenceDate.slice(8, 10)) || 1);
    const totalDays = daysInMonth(curYM);
    projectedMonthEndSpend = round2((mtdSpend / dayOfMonth) * totalDays);
  }

  const previousRange = computePreviousPeriodRange(transactions, range, referenceDate);
  const previousStats = previousRange ? computeDashboardStats(transactions, previousRange) : null;
  const prevSavingsRate =
    previousStats && previousStats.totalIncome > 0
      ? round2((previousStats.netSavings / previousStats.totalIncome) * 100)
      : null;
  const prevSpanDays = previousRange?.from && previousRange?.to
    ? Math.max(1, daysBetweenIso(previousRange.from, previousRange.to) + 1)
    : spanDays;
  const prevAvgSpendPerDay = previousStats
    ? round2(previousStats.totalExpense / prevSpanDays)
    : null;

  const deltas: PeriodDeltas | null = previousStats
    ? {
        incomeDelta: round2(stats.totalIncome - previousStats.totalIncome),
        expenseDelta: round2(stats.totalExpense - previousStats.totalExpense),
        netDelta: round2(stats.netSavings - previousStats.netSavings),
        savingsRateDelta:
          savingsRate !== null && prevSavingsRate !== null
            ? round2(savingsRate - prevSavingsRate)
            : null,
        avgSpendPerDayDelta: round2(avgSpendPerDay - (prevAvgSpendPerDay ?? 0)),
      }
    : null;

  // Top 8 categories + Other (positive net spend categories, or all if <= 8)
  const sortedCats = stats.byCategory;
  let topCategories: CategorySlice[];
  if (sortedCats.length <= 8) {
    topCategories = sortedCats.map((c) => ({ ...c }));
  } else {
    const head = sortedCats.slice(0, 8).map((c) => ({ ...c }));
    const tail = sortedCats.slice(8).reduce(
      (acc, c) => ({
        category: 'Other',
        expense: round2(acc.expense + c.expense),
        refund: round2(acc.refund + c.refund),
        net: round2(acc.net + c.net),
        count: acc.count + c.count,
        isOther: true,
      }),
      { category: 'Other', expense: 0, refund: 0, net: 0, count: 0, isOther: true }
    );
    topCategories = [...head, tail];
  }

  // Cumulative spending: this month vs last month
  const singleSelectedMonth =
    range.from && range.to && range.from.slice(0, 7) === range.to.slice(0, 7)
      ? range.from.slice(0, 7)
      : null;
  const thisYM = singleSelectedMonth ?? curYM;
  const lastYM = addMonthsIso(`${thisYM}-01`, -1).slice(0, 7);

  const thisDaily = new Array<number>(32).fill(0);
  const lastDaily = new Array<number>(32).fill(0);
  for (const tx of transactions) {
    if (!isSpendTx(tx)) continue;
    const ym = tx.date.slice(0, 7);
    const day = Number(tx.date.slice(8, 10));
    if (!day || day < 1 || day > 31) continue;
    if (ym === thisYM) thisDaily[day] += signedSpend(tx);
    else if (ym === lastYM) lastDaily[day] += signedSpend(tx);
  }

  const maxThisDay =
    thisYM === curYM
      ? Math.min(daysInMonth(thisYM), Math.max(1, Number(referenceDate.slice(8, 10)) || daysInMonth(thisYM)))
      : daysInMonth(thisYM);
  const maxLastDay = daysInMonth(lastYM);

  const cumulativeByDay: CumulativeDayPoint[] = [];
  let runThis = 0;
  let runLast = 0;
  for (let d = 1; d <= 31; d++) {
    runThis += thisDaily[d];
    runLast += lastDaily[d];
    cumulativeByDay.push({
      day: d,
      thisMonth: d <= maxThisDay ? round2(runThis) : null,
      lastMonth: d <= maxLastDay ? round2(runLast) : null,
    });
  }

  // Top 10 payees by total spend
  const payeeMap = new Map<string, { spend: number; count: number }>();
  for (const tx of filtered) {
    if (!isSpendTx(tx)) continue;
    const key = (tx.name || tx.counterparty || 'Unknown').trim() || 'Unknown';
    const cur = payeeMap.get(key) ?? { spend: 0, count: 0 };
    cur.spend += signedSpend(tx);
    cur.count += 1;
    payeeMap.set(key, cur);
  }
  const topPayees: PayeeSummary[] = Array.from(payeeMap.entries())
    .map(([payee, v]) => ({ payee, spend: round2(v.spend), count: v.count }))
    .filter((p) => p.spend > 0)
    .sort((a, b) => b.spend - a.spend)
    .slice(0, 10);

  return {
    stats,
    previousRange,
    previousStats,
    savingsRate,
    prevSavingsRate,
    spanDays,
    avgSpendPerDay,
    prevAvgSpendPerDay,
    projectedMonthEndSpend,
    deltas,
    topCategories,
    cumulativeThisLabel: thisYM,
    cumulativeLastLabel: lastYM,
    cumulativeByDay,
    topPayees,
  };
}

export interface CategoryChangeRow {
  category: string;
  currentSpend: number;
  prevSpend: number | null;
  vsPrevAbs: number | null;
  vsPrevPct: number | null;
  avg3mSpend: number;
  vsAvgAbs: number;
  vsAvgPct: number | null;
}

export interface HeatmapDay {
  date: string;
  total: number;
  count: number;
  topItem: string;
  topAmount: number;
  level: 0 | 1 | 2 | 3 | 4;
}

export interface WeekdaySpendPoint {
  dayIndex: number;
  label: string;
  spend: number;
  count: number;
}

export interface HourSpendPoint {
  hour: number;
  label: string;
  spend: number;
  count: number;
}

export interface UnusualSpendItem {
  tx: Transaction;
  payee: string;
  amount: number;
  median: number;
  ratio: number;
  priorCount: number;
}

export interface IncomeSourceStat {
  source: string;
  total: number;
  count: number;
}

export interface MonthlyRatioStat {
  month: string;
  income: number;
  expense: number;
  ratio: number | null;
}

export interface AccountUsageStat {
  account: string;
  spend: number;
  count: number;
  sharePct: number;
}

export interface DataQualitySummary {
  reviewCount: number;
  unconfirmedCreditsCount: number;
  unconfirmedCreditsAmount: number;
  unknownAccountCount: number;
  possibleDuplicateCount: number;
}

export interface InsightsData {
  categoryTrendCategories: string[];
  categoryTrendRows: Array<{ month: string; [category: string]: string | number }>;
  categoryChanges: CategoryChangeRow[];
  heatmapDays: HeatmapDay[];
  heatmapMaxSpend: number;
  weekdaySpend: WeekdaySpendPoint[];
  hourSpend: HourSpendPoint[];
  missingTimeCount: number;
  largestExpenses: Transaction[];
  unusualSpending: UnusualSpendItem[];
  incomeBySource: IncomeSourceStat[];
  monthlyRatio: MonthlyRatioStat[];
  accountUsage: AccountUsageStat[];
  dataQuality: DataQualitySummary;
}

function medianOf(nums: number[]): number {
  if (nums.length === 0) return 0;
  const sorted = nums.slice().sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return sorted[mid];
  return (sorted[mid - 1] + sorted[mid]) / 2;
}

export function computeInsightsData(
  allTransactions: Transaction[],
  range: DateRange = {},
  referenceDate: string = todayIso()
): InsightsData {
  const filtered = filterTransactionsByDate(allTransactions, range);
  const stats = computeDashboardStats(allTransactions, range);
  const previousRange = computePreviousPeriodRange(allTransactions, range, referenceDate);
  const previousStats = previousRange ? computeDashboardStats(allTransactions, previousRange) : null;

  // 5. Category trend: stacked bars by month for top 6 categories + Other
  const top6 = stats.byCategory.slice(0, 6).map((c) => c.category);
  const top6Set = new Set(top6);
  const hasOtherTrend = stats.byCategory.length > 6;
  const categoryTrendCategories = hasOtherTrend ? [...top6, 'Other'] : top6;

  const trendByMonth = new Map<string, Record<string, number>>();
  for (const tx of filtered) {
    if (!isSpendTx(tx)) continue;
    const month = tx.date.slice(0, 7);
    const cat = top6Set.has(tx.category) ? tx.category : hasOtherTrend ? 'Other' : tx.category;
    const bucket = trendByMonth.get(month) ?? {};
    bucket[cat] = (bucket[cat] ?? 0) + signedSpend(tx);
    trendByMonth.set(month, bucket);
  }
  const categoryTrendRows = Array.from(trendByMonth.keys())
    .sort()
    .map((month) => {
      const bucket = trendByMonth.get(month) ?? {};
      const row: { month: string; [cat: string]: string | number } = { month };
      for (const cat of categoryTrendCategories) {
        row[cat] = round2(bucket[cat] ?? 0);
      }
      return row;
    });

  // 6. Category change table: current vs previous period & vs trailing 3-month average
  let avgAnchorEndYM = referenceDate.slice(0, 7);
  if (range.from) {
    avgAnchorEndYM = addMonthsIso(`${range.from.slice(0, 7)}-01`, -1).slice(0, 7);
  } else if (filtered.length > 0) {
    let maxM = '';
    for (const tx of filtered) {
      const ym = tx.date.slice(0, 7);
      if (ym > maxM) maxM = ym;
    }
    if (maxM) avgAnchorEndYM = maxM;
  }
  const avg3mStart = `${addMonthsIso(`${avgAnchorEndYM}-01`, -2).slice(0, 7)}-01`;
  const avg3mEnd = `${avgAnchorEndYM}-${String(daysInMonth(avgAnchorEndYM)).padStart(2, '0')}`;
  const avg3mStats = computeDashboardStats(allTransactions, { from: avg3mStart, to: avg3mEnd });

  const curCatMap = new Map(stats.byCategory.map((c) => [c.category, c.net]));
  const prevCatMap = new Map((previousStats?.byCategory ?? []).map((c) => [c.category, c.net]));
  const avgCatMap = new Map(avg3mStats.byCategory.map((c) => [c.category, round2(c.net / 3)]));

  const allCatNames = new Set<string>([
    ...curCatMap.keys(),
    ...prevCatMap.keys(),
    ...avgCatMap.keys(),
  ]);
  const categoryChanges: CategoryChangeRow[] = Array.from(allCatNames)
    .map((category) => {
      const currentSpend = round2(curCatMap.get(category) ?? 0);
      const prevSpend = previousStats ? round2(prevCatMap.get(category) ?? 0) : null;
      const vsPrevAbs = prevSpend !== null ? round2(currentSpend - prevSpend) : null;
      const vsPrevPct =
        prevSpend !== null && prevSpend > 0
          ? round2(((currentSpend - prevSpend) / prevSpend) * 100)
          : null;
      const avg3mSpend = round2(avgCatMap.get(category) ?? 0);
      const vsAvgAbs = round2(currentSpend - avg3mSpend);
      const vsAvgPct =
        avg3mSpend > 0 ? round2(((currentSpend - avg3mSpend) / avg3mSpend) * 100) : null;
      return {
        category,
        currentSpend,
        prevSpend,
        vsPrevAbs,
        vsPrevPct,
        avg3mSpend,
        vsAvgAbs,
        vsAvgPct,
      };
    })
    .sort((a, b) => (b.vsPrevAbs ?? b.vsAvgAbs) - (a.vsPrevAbs ?? a.vsAvgAbs));

  // 7. Spending calendar heatmap
  const dayAgg = new Map<string, { total: number; count: number; items: Map<string, number> }>();
  let minDay = '';
  let maxDay = '';
  for (const tx of filtered) {
    if (!isSpendTx(tx)) continue;
    if (!minDay || tx.date < minDay) minDay = tx.date;
    if (!maxDay || tx.date > maxDay) maxDay = tx.date;
    const entry = dayAgg.get(tx.date) ?? { total: 0, count: 0, items: new Map() };
    const amt = signedSpend(tx);
    entry.total += amt;
    entry.count += 1;
    if (tx.type === 'expense') {
      entry.items.set(tx.name, (entry.items.get(tx.name) ?? 0) + tx.amount);
    }
    dayAgg.set(tx.date, entry);
  }

  let gridStart = range.from || minDay;
  let gridEnd = range.to || maxDay;
  if (gridStart && gridEnd && daysBetweenIso(gridStart, gridEnd) > 365) {
    gridStart = addDaysIso(gridEnd, -365);
  }

  let heatmapMaxSpend = 0;
  for (const d of dayAgg.values()) {
    if (d.total > heatmapMaxSpend) heatmapMaxSpend = d.total;
  }
  heatmapMaxSpend = round2(heatmapMaxSpend);

  const heatmapDays: HeatmapDay[] = [];
  if (gridStart && gridEnd && gridStart <= gridEnd) {
    let cursor = gridStart;
    while (cursor <= gridEnd) {
      const agg = dayAgg.get(cursor);
      const total = round2(agg?.total ?? 0);
      let topItem = '';
      let topAmount = 0;
      if (agg) {
        for (const [item, amt] of agg.items.entries()) {
          if (amt > topAmount) {
            topItem = item;
            topAmount = round2(amt);
          }
        }
      }
      let level: 0 | 1 | 2 | 3 | 4 = 0;
      if (total > 0 && heatmapMaxSpend > 0) {
        const ratio = total / heatmapMaxSpend;
        if (ratio >= 0.75) level = 4;
        else if (ratio >= 0.5) level = 3;
        else if (ratio >= 0.25) level = 2;
        else level = 1;
      }
      heatmapDays.push({
        date: cursor,
        total,
        count: agg?.count ?? 0,
        topItem,
        topAmount,
        level,
      });
      cursor = addDaysIso(cursor, 1);
    }
  }

  // 8. Spend by weekday and hour of day
  const weekdayOrder = [
    { dow: 1, label: 'Mon' },
    { dow: 2, label: 'Tue' },
    { dow: 3, label: 'Wed' },
    { dow: 4, label: 'Thu' },
    { dow: 5, label: 'Fri' },
    { dow: 6, label: 'Sat' },
    { dow: 0, label: 'Sun' },
  ];
  const dowTotals = new Array<number>(7).fill(0);
  const dowCounts = new Array<number>(7).fill(0);
  const hourTotals = new Array<number>(24).fill(0);
  const hourCounts = new Array<number>(24).fill(0);
  let missingTimeCount = 0;

  for (const tx of filtered) {
    if (!isSpendTx(tx)) continue;
    const amt = signedSpend(tx);
    const ms = Date.parse(`${tx.date}T00:00:00Z`);
    if (!Number.isNaN(ms)) {
      const dow = new Date(ms).getUTCDay();
      dowTotals[dow] += amt;
      dowCounts[dow] += 1;
    }

    const timeMatch = tx.time?.trim().match(/^(\d{1,2}):\d{2}/);
    if (timeMatch) {
      const hr = Number(timeMatch[1]);
      if (hr >= 0 && hr <= 23) {
        hourTotals[hr] += amt;
        hourCounts[hr] += 1;
      } else {
        missingTimeCount += 1;
      }
    } else {
      missingTimeCount += 1;
    }
  }

  const weekdaySpend: WeekdaySpendPoint[] = weekdayOrder.map((w, idx) => ({
    dayIndex: idx,
    label: w.label,
    spend: round2(dowTotals[w.dow]),
    count: dowCounts[w.dow],
  }));

  const hourSpend: HourSpendPoint[] = Array.from({ length: 24 }, (_, hour) => ({
    hour,
    label: `${String(hour).padStart(2, '0')}:00`,
    spend: round2(hourTotals[hour]),
    count: hourCounts[hour],
  }));

  // 9. Largest 10 transactions & unusual spending (> 3x median with >= 3 prior transactions for same payee)
  const largestExpenses = filtered
    .filter((tx) => tx.type === 'expense')
    .slice()
    .sort((a, b) => b.amount - a.amount)
    .slice(0, 10);

  const filteredIdSet = new Set(filtered.map((t) => t.id));
  const chronologicalExpenses = allTransactions
    .filter((tx) => tx.type === 'expense')
    .slice()
    .sort((a, b) => a.date.localeCompare(b.date) || (a.time ?? '').localeCompare(b.time ?? ''));

  const priorByPayee = new Map<string, number[]>();
  const unusualSpending: UnusualSpendItem[] = [];
  for (const tx of chronologicalExpenses) {
    const payee = (tx.name || tx.counterparty || '').trim();
    const key = payee.toLowerCase();
    const prior = priorByPayee.get(key) ?? [];
    if (key && filteredIdSet.has(tx.id) && prior.length >= 3) {
      const med = medianOf(prior);
      if (med > 0 && tx.amount > 3 * med) {
        unusualSpending.push({
          tx,
          payee,
          amount: tx.amount,
          median: round2(med),
          ratio: round2(tx.amount / med),
          priorCount: prior.length,
        });
      }
    }
    if (key) {
      prior.push(tx.amount);
      priorByPayee.set(key, prior);
    }
  }
  unusualSpending.sort((a, b) => b.ratio - a.ratio || b.amount - a.amount);

  // 10. Income by source & monthly income/spending ratio
  const sourceMap = new Map<string, { total: number; count: number }>();
  for (const tx of filtered) {
    if (!isConfirmedIncome(tx)) continue;
    const src = (tx.source || tx.name || 'Unspecified').trim() || 'Unspecified';
    const cur = sourceMap.get(src) ?? { total: 0, count: 0 };
    cur.total += tx.amount;
    cur.count += 1;
    sourceMap.set(src, cur);
  }
  const incomeBySource: IncomeSourceStat[] = Array.from(sourceMap.entries())
    .map(([source, v]) => ({ source, total: round2(v.total), count: v.count }))
    .sort((a, b) => b.total - a.total);

  const monthlyRatio: MonthlyRatioStat[] = stats.byMonth.map((m) => ({
    month: m.month,
    income: m.income,
    expense: m.expense,
    ratio: m.expense > 0 ? round2(m.income / m.expense) : null,
  }));

  // 11. Account usage (spending per payment account)
  const acctSpendMap = new Map<string, { spend: number; count: number }>();
  let totalAcctSpend = 0;
  for (const tx of filtered) {
    if (!isSpendTx(tx)) continue;
    const acc = (tx.account || 'unknown').trim() || 'unknown';
    const amt = signedSpend(tx);
    totalAcctSpend += amt;
    const cur = acctSpendMap.get(acc) ?? { spend: 0, count: 0 };
    cur.spend += amt;
    cur.count += 1;
    acctSpendMap.set(acc, cur);
  }
  const accountUsage: AccountUsageStat[] = Array.from(acctSpendMap.entries())
    .map(([account, v]) => ({
      account,
      spend: round2(v.spend),
      count: v.count,
      sharePct: totalAcctSpend > 0 ? round2((v.spend / totalAcctSpend) * 100) : 0,
    }))
    .filter((a) => a.spend > 0)
    .sort((a, b) => b.spend - a.spend);

  // 12. Data quality counts (global review / unknown status)
  const reviewTxns = allTransactions.filter((t) => t.status === 'review');
  const unconfirmedCredits = reviewTxns.filter((t) => t.type === 'income');
  const dataQuality: DataQualitySummary = {
    reviewCount: reviewTxns.length,
    unconfirmedCreditsCount: unconfirmedCredits.length,
    unconfirmedCreditsAmount: round2(unconfirmedCredits.reduce((s, t) => s + t.amount, 0)),
    unknownAccountCount: allTransactions.filter((t) => t.account === 'unknown').length,
    possibleDuplicateCount: reviewTxns.filter((t) => t.reviewReason === 'possible_duplicate').length,
  };

  return {
    categoryTrendCategories,
    categoryTrendRows,
    categoryChanges,
    heatmapDays,
    heatmapMaxSpend,
    weekdaySpend,
    hourSpend,
    missingTimeCount,
    largestExpenses,
    unusualSpending,
    incomeBySource,
    monthlyRatio,
    accountUsage,
    dataQuality,
  };
}

export interface WealthTimelinePoint {
  date: string;
  netWorth: number;
  [account: string]: string | number;
}

export interface WealthTimeline {
  earliestSnapshotDate: string | null;
  accountNames: string[];
  points: WealthTimelinePoint[];
}

/**
 * Reconstruct account balances & net worth over time strictly for dates >= earliest snapshot.
 * Matches `computeWealthDistribution` end-state math identically: snapshots are end-of-day anchors.
 */
export function computeWealthTimeline(dataset: Dataset): WealthTimeline {
  if (dataset.snapshots.length === 0) {
    return { earliestSnapshotDate: null, accountNames: [], points: [] };
  }

  let earliestSnapshotDate = dataset.snapshots[0].date;
  for (const s of dataset.snapshots) {
    if (s.date < earliestSnapshotDate) earliestSnapshotDate = s.date;
  }

  const accountNamesSet = new Set<string>(dataset.accounts.map((a) => a.name));
  for (const s of dataset.snapshots) accountNamesSet.add(s.account);
  for (const tx of dataset.transactions) {
    if (tx.account && tx.account !== 'unknown') accountNamesSet.add(tx.account);
    if (tx.to_account && tx.to_account !== 'unknown') accountNamesSet.add(tx.to_account);
  }

  const snapByDate = new Map<string, Array<{ account: string; balance: number }>>();
  const allDates = new Set<string>();
  for (const s of dataset.snapshots) {
    allDates.add(s.date);
    const list = snapByDate.get(s.date) ?? [];
    list.push({ account: s.account, balance: s.balance });
    snapByDate.set(s.date, list);
  }

  const txByDate = new Map<string, Transaction[]>();
  for (const tx of dataset.transactions) {
    if (!tx.date) continue;
    allDates.add(tx.date);
    const list = txByDate.get(tx.date) ?? [];
    list.push(tx);
    txByDate.set(tx.date, list);
  }

  const balances = new Map<string, number>();
  for (const acc of accountNamesSet) balances.set(acc, 0);

  const sortedDates = Array.from(allDates).sort();
  const points: WealthTimelinePoint[] = [];
  const activeAccountsList = Array.from(accountNamesSet).filter(
    (name) =>
      name !== 'unknown' ||
      dataset.accounts.some((a) => a.name === 'unknown') ||
      dataset.snapshots.some((s) => s.account === 'unknown')
  );

  for (const d of sortedDates) {
    for (const tx of txByDate.get(d) ?? []) {
      if (tx.account && balances.has(tx.account)) {
        const cur = balances.get(tx.account) ?? 0;
        if (tx.type === 'income' || tx.type === 'refund') {
          balances.set(tx.account, cur + tx.amount);
        } else if (tx.type === 'expense' || tx.type === 'transfer') {
          balances.set(tx.account, cur - tx.amount);
        }
      }
      if (tx.type === 'transfer' && tx.to_account && balances.has(tx.to_account)) {
        balances.set(tx.to_account, (balances.get(tx.to_account) ?? 0) + tx.amount);
      }
    }

    for (const snap of snapByDate.get(d) ?? []) {
      balances.set(snap.account, snap.balance);
    }

    if (d >= earliestSnapshotDate) {
      const point: WealthTimelinePoint = { date: d, netWorth: 0 };
      let sum = 0;
      for (const acc of activeAccountsList) {
        const b = round2(balances.get(acc) ?? 0);
        point[acc] = b;
        sum += b;
      }
      point.netWorth = round2(sum);
      points.push(point);
    }
  }

  return {
    earliestSnapshotDate,
    accountNames: activeAccountsList,
    points,
  };
}

export interface DebtPayoffPoint {
  month: string;
  totalRemaining: number;
  [debtName: string]: string | number;
}

export function computeDebtPayoffTimeline(
  summaries: DebtSummary[],
  startDate: string = todayIso(),
  maxMonths: number = 60
): DebtPayoffPoint[] {
  const ongoing = summaries.filter((s) => s.status === 'ongoing' && s.remaining > 0);
  if (ongoing.length === 0) return [];

  const remainingMap = new Map<string, number>();
  const monthlyPace = new Map<string, number>();
  for (const s of ongoing) {
    remainingMap.set(s.debt.name, s.remaining);
    const pace =
      s.emiAmount > 0
        ? s.emiAmount
        : s.debt.tenure_months && s.debt.tenure_months > 0
          ? round2(s.debt.total / s.debt.tenure_months)
          : 0;
    monthlyPace.set(s.debt.name, pace);
  }

  const points: DebtPayoffPoint[] = [];
  const baseMonth = `${startDate.slice(0, 7)}-01`;

  for (let i = 0; i <= maxMonths; i++) {
    const month = addMonthsIso(baseMonth, i).slice(0, 7);
    const point: DebtPayoffPoint = { month, totalRemaining: 0 };
    let total = 0;
    for (const s of ongoing) {
      const rem = round2(remainingMap.get(s.debt.name) ?? 0);
      point[s.debt.name] = rem;
      total += rem;
    }
    point.totalRemaining = round2(total);
    points.push(point);
    if (total <= 0) break;

    let anyReduced = false;
    for (const s of ongoing) {
      const rem = remainingMap.get(s.debt.name) ?? 0;
      const pace = monthlyPace.get(s.debt.name) ?? 0;
      if (rem > 0 && pace > 0) {
        remainingMap.set(s.debt.name, Math.max(0, round2(rem - pace)));
        anyReduced = true;
      }
    }
    if (!anyReduced) break;
  }

  return points;
}

export interface UpcomingRecurringCharge {
  date: string;
  name: string;
  kind: 'subscription' | 'bill';
  amount: number;
  cadence: string;
}

export interface RecurringInsights {
  subscriptionMonthly: number;
  billMonthly: number;
  totalMonthly: number;
  annualizedCost: number;
  pctOfIncome: number | null;
  upcomingNext30Days: UpcomingRecurringCharge[];
}

export function computeRecurringInsights(
  summaries: RecurringSummary[],
  monthlyIncomeInRange: number,
  referenceDate: string = todayIso()
): RecurringInsights {
  const active = summaries.filter((s) => s.entry.status === 'active');
  let subscriptionMonthly = 0;
  let billMonthly = 0;
  for (const s of active) {
    if (s.entry.kind === 'bill') billMonthly += s.monthlyEquivalent;
    else subscriptionMonthly += s.monthlyEquivalent;
  }
  subscriptionMonthly = round2(subscriptionMonthly);
  billMonthly = round2(billMonthly);
  const totalMonthly = round2(subscriptionMonthly + billMonthly);
  const annualizedCost = round2(totalMonthly * 12);
  const pctOfIncome =
    monthlyIncomeInRange > 0 ? round2((totalMonthly / monthlyIncomeInRange) * 100) : null;

  const endDate = addDaysIso(referenceDate, 30);
  const upcomingNext30Days: UpcomingRecurringCharge[] = [];
  for (const s of active) {
    let cursor = s.nextExpectedDate ?? s.lastChargeDate ?? s.entry.started;
    if (!cursor) continue;
    let safety = 0;
    while (cursor < referenceDate && safety < 60) {
      cursor = addCadenceIso(cursor, s.entry.cadence);
      safety++;
    }
    while (cursor >= referenceDate && cursor <= endDate && safety < 60) {
      upcomingNext30Days.push({
        date: cursor,
        name: s.entry.name,
        kind: s.entry.kind,
        amount: s.entry.amount > 0 ? s.entry.amount : (s.lastChargeAmount ?? 0),
        cadence: s.entry.cadence,
      });
      cursor = addCadenceIso(cursor, s.entry.cadence);
      safety++;
    }
  }
  upcomingNext30Days.sort((a, b) => a.date.localeCompare(b.date) || b.amount - a.amount);

  return {
    subscriptionMonthly,
    billMonthly,
    totalMonthly,
    annualizedCost,
    pctOfIncome,
    upcomingNext30Days,
  };
}
