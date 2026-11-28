import { describe, expect, it } from 'vitest';
import {
  computeDebtPayoffTimeline,
  computeDebtSummaries,
  computeInsightsData,
  computeOverviewInsights,
  computeRecurringInsights,
  computeRecurringSummaries,
  computeWealthDistribution,
  computeWealthTimeline,
  Dataset,
  Transaction,
} from '../core';

function makeTx(overrides: Partial<Transaction> & { id: string }): Transaction {
  return {
    tags: ['finance', 'expense'],
    date: '2026-11-10',
    amount: 100,
    type: 'expense',
    name: 'Coffee',
    category: 'Food',
    account: 'Main-Bank',
    origin: 'phonepe',
    status: 'confirmed',
    ...overrides,
  };
}

describe('Overview & Insights analytics (synthetic datasets)', () => {
  it('handles empty and single-transaction datasets safely without crashing', () => {
    const emptyOv = computeOverviewInsights([], {}, '2026-11-15');
    expect(emptyOv.stats.totalIncome).toBe(0);
    expect(emptyOv.stats.totalExpense).toBe(0);
    expect(emptyOv.savingsRate).toBeNull();
    expect(emptyOv.avgSpendPerDay).toBe(0);
    expect(emptyOv.projectedMonthEndSpend).toBeNull();
    expect(emptyOv.previousStats).toBeNull();

    const emptyIns = computeInsightsData([], {}, '2026-11-15');
    expect(emptyIns.categoryTrendRows).toEqual([]);
    expect(emptyIns.heatmapDays).toEqual([]);
    expect(emptyIns.unusualSpending).toEqual([]);
    expect(emptyIns.accountUsage).toEqual([]);

    const singleTx = [makeTx({ id: 's1', date: '2026-11-10', amount: 250, time: '09:15' })];
    const singleOv = computeOverviewInsights(
      singleTx,
      { from: '2026-11-01', to: '2026-11-10' },
      '2026-11-10'
    );
    expect(singleOv.stats.totalExpense).toBe(250);
    expect(singleOv.avgSpendPerDay).toBe(25); // 250 / 10 days
    // Current month (Nov has 30 days), day 10: 250 / 10 * 30 = 750
    expect(singleOv.projectedMonthEndSpend).toBe(750);
  });

  it('enforces exclusions (transfers, unconfirmed credits), nets refunds, counts unknown account, and computes previous-period deltas', () => {
    const txns: Transaction[] = [
      // Previous period: 2026-10-01 .. 2026-10-10 (10 days)
      makeTx({ id: 'p1', date: '2026-10-02', type: 'income', category: 'Income', source: 'Acme', amount: 10000 }),
      makeTx({ id: 'p2', date: '2026-10-05', type: 'expense', category: 'Food', amount: 2000 }),
      // Current period: 2026-10-11 .. 2026-10-20 (10 days)
      makeTx({ id: 'c1', date: '2026-10-12', type: 'income', category: 'Income', source: 'Acme', amount: 15000 }),
      makeTx({ id: 'c2', date: '2026-10-13', type: 'income', category: 'Income', status: 'review', reviewReason: 'unclassified_credit', amount: 9999 }),
      makeTx({ id: 'c3', date: '2026-10-14', type: 'transfer', category: 'Savings', to_account: 'Card', amount: 5000 }),
      makeTx({ id: 'c4', date: '2026-10-15', type: 'expense', category: 'Food', account: 'unknown', amount: 3500 }),
      makeTx({ id: 'c5', date: '2026-10-16', type: 'refund', category: 'Food', amount: 500 }),
    ];

    const ov = computeOverviewInsights(
      txns,
      { from: '2026-10-11', to: '2026-10-20' },
      '2026-11-28'
    );
    expect(ov.stats.totalIncome).toBe(15000); // unconfirmed 9999 excluded
    expect(ov.stats.totalExpense).toBe(3000); // 3500 - 500 refund; unknown counted; transfer excluded
    expect(ov.stats.netSavings).toBe(12000);
    expect(ov.savingsRate).toBe(80);
    expect(ov.projectedMonthEndSpend).toBeNull(); // October != Nov referenceDate
    expect(ov.previousRange).toEqual({ from: '2026-10-01', to: '2026-10-10' });
    expect(ov.deltas?.incomeDelta).toBe(5000);
    expect(ov.deltas?.expenseDelta).toBe(1000);
    expect(ov.deltas?.netDelta).toBe(4000);
  });

  it('computes category change vs prev & 3m avg, heatmap, weekday/hour with missing times, and unusual spending (>3x median after 3+ priors)', () => {
    const txns: Transaction[] = [
      // Trailing 3 months (Aug, Sep, Oct) Food: 300 + 600 + 900 -> avg 600/mo
      makeTx({ id: 'm1', date: '2026-08-10', time: '09:00', name: 'Cafe', category: 'Food', amount: 300 }),
      makeTx({ id: 'm2', date: '2026-09-10', time: '09:30', name: 'Cafe', category: 'Food', amount: 600 }),
      makeTx({ id: 'm3', date: '2026-10-10', time: '10:00', name: 'Cafe', category: 'Food', amount: 900 }),
      // Current Nov (2026-11-01..2026-11-30): Cafe median so far = 600 -> 3x = 1800 -> 2500 triggers unusual!
      // Missing time on n1
      makeTx({ id: 'n1', date: '2026-11-02', time: undefined, name: 'Cafe', category: 'Food', amount: 2500 }),
      makeTx({ id: 'n2', date: '2026-11-02', time: '14:15', name: 'Grocery', category: 'Shopping', amount: 400 }),
    ];

    const ins = computeInsightsData(txns, { from: '2026-11-01', to: '2026-11-30' }, '2026-11-28');

    const foodRow = ins.categoryChanges.find((c) => c.category === 'Food')!;
    expect(foodRow.currentSpend).toBe(2500);
    expect(foodRow.avg3mSpend).toBe(600);
    expect(foodRow.vsAvgAbs).toBe(1900);

    // Missing time count
    expect(ins.missingTimeCount).toBe(1);
    expect(ins.hourSpend.find((h) => h.hour === 14)?.spend).toBe(400);

    // Heatmap day 2026-11-02 has 2900 total and Cafe as topItem
    const nov2 = ins.heatmapDays.find((d) => d.date === '2026-11-02')!;
    expect(nov2.total).toBe(2900);
    expect(nov2.topItem).toBe('Cafe');
    expect(nov2.level).toBe(4);

    // Unusual spending: Cafe 2500 > 3 * median(600) with 3 priors
    expect(ins.unusualSpending).toHaveLength(1);
    expect(ins.unusualSpending[0].payee).toBe('Cafe');
    expect(ins.unusualSpending[0].median).toBe(600);
    expect(ins.unusualSpending[0].priorCount).toBe(3);
  });

  it('computes net worth timeline strictly from earliest snapshot and projects debt payoff & recurring next 30d', () => {
    const ds: Dataset = {
      accounts: [
        { name: 'Bank', kind: 'bank' },
        { name: 'Card', kind: 'credit_card' },
      ],
      categories: ['Food', 'Debt', 'Utilities'],
      debts: [
        { name: 'Loan A', total: 10000, emi_amount: 2000, completed: false },
      ],
      recurring: [
        {
          name: 'Fiber',
          kind: 'bill',
          amount: 999,
          cadence: 'monthly',
          status: 'active',
          started: '2026-10-15',
        },
      ],
      rules: [],
      snapshots: [
        { date: '2026-11-05', account: 'Bank', balance: 20000 },
        { date: '2026-11-05', account: 'Card', balance: -1000 },
      ],
      transactions: [
        // Before earliest snapshot -> ignored in timeline & absorbed by snapshot on 2026-11-05
        makeTx({ id: 'b1', date: '2026-11-01', account: 'Bank', amount: 5000 }),
        // After snapshot
        makeTx({ id: 'a1', date: '2026-11-08', account: 'Card', amount: 500 }),
        makeTx({ id: 'a2', date: '2026-11-10', account: 'Bank', debt: 'Loan A', category: 'Debt', amount: 4000 }),
        makeTx({ id: 'a3', date: '2026-11-15', account: 'Bank', recurring: 'Fiber', category: 'Utilities', amount: 999 }),
      ],
    };

    const tl = computeWealthTimeline(ds);
    expect(tl.earliestSnapshotDate).toBe('2026-11-05');
    expect(tl.points[0].date).toBe('2026-11-05');
    expect(tl.points[0].netWorth).toBe(19000);
    const finalWealth = computeWealthDistribution(ds);
    expect(tl.points[tl.points.length - 1].netWorth).toBe(finalWealth.netWorth);

    // No snapshots case
    expect(computeWealthTimeline({ ...ds, snapshots: [] }).points).toEqual([]);

    // Debt payoff projection
    const debtSums = computeDebtSummaries(ds.debts, ds.transactions);
    expect(debtSums[0].remaining).toBe(6000);
    expect(debtSums[0].monthsLeft).toBe(3);
    expect(debtSums[0].projectedPayoffDate).toBe('2027-02-10');
    const payoff = computeDebtPayoffTimeline(debtSums, '2026-11-28');
    expect(payoff[0].totalRemaining).toBe(6000);
    expect(payoff[payoff.length - 1].totalRemaining).toBe(0);

    // Recurring insights + next 30d upcoming (Fiber last charged 2026-11-15 -> next 2026-12-15 inside 30 days from 2026-11-28)
    const recSums = computeRecurringSummaries(ds.recurring, ds.transactions, '2026-11-28');
    const recIns = computeRecurringInsights(recSums, 20000, '2026-11-28');
    expect(recIns.billMonthly).toBe(999);
    expect(recIns.annualizedCost).toBe(11988);
    expect(recIns.upcomingNext30Days).toHaveLength(1);
    expect(recIns.upcomingNext30Days[0].date).toBe('2026-12-15');
  });
});
