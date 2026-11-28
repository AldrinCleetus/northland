import { describe, expect, it } from 'vitest';
import {
  applyRulesToTransaction,
  computeDashboardStats,
  computeDebtSummaries,
  computeRecurringSummaries,
  computeWealthDistribution,
  detectRecurringCandidates,
  Transaction,
} from '../core';
import { createSyntheticDataset } from './fixtures';

describe('Stats, EMI math, recurring detection/flags, and wealth distribution', () => {
  it('nets refunds against categories and excludes transfers from income/expense stats', () => {
    const ds = createSyntheticDataset();
    ds.transactions.push({
      id: 'utr:UTR_CC',
      tags: ['finance', 'transfer'],
      date: '2026-10-25',
      amount: 4000,
      type: 'transfer',
      name: 'Credit Card Bill',
      category: 'Bank',
      account: 'HDFC-UPI',
      to_account: 'Millennia-CC',
      origin: 'phonepe',
      utr: 'UTR_CC',
      status: 'auto',
    });

    const stats = computeDashboardStats(ds.transactions, { from: '2026-10-01', to: '2026-10-31' });
    // Expenses: 320 (Lunch) + 2000 (EMI) + 119 (Spotify) - 70 (Lunch Refund) = 2369
    expect(stats.totalIncome).toBe(25000);
    expect(stats.totalExpense).toBe(2369);
    expect(stats.totalTransfers).toBe(4000);
    expect(stats.netSavings).toBe(22631);

    const food = stats.byCategory.find((c) => c.category === 'Food')!;
    expect(food.expense).toBe(320);
    expect(food.refund).toBe(70);
    expect(food.net).toBe(250);
  });

  it('computes EMI paid, remaining, months left, next due, and ongoing vs completed', () => {
    const ds = createSyntheticDataset();
    // Gadget EMI total 12000, emi 2000, 1 payment of 2000 on 2026-10-10
    const summaries = computeDebtSummaries(ds.debts, ds.transactions);
    const gadget = summaries.find((s) => s.debt.name === 'Gadget EMI')!;
    expect(gadget.paid).toBe(2000);
    expect(gadget.remaining).toBe(10000);
    expect(gadget.monthsLeft).toBe(5);
    expect(gadget.nextDueDate).toBe('2026-11-10');
    expect(gadget.status).toBe('ongoing');

    const oldLoan = summaries.find((s) => s.debt.name === 'Old Loan')!;
    expect(oldLoan.status).toBe('completed');
    expect(oldLoan.monthsLeft).toBe(0);
  });

  it('detects 3+ month recurring candidates, missed charges, and charged-after-ended flags', () => {
    const ds = createSyntheticDataset();
    // Add 3 months of a new gym charge
    const gymTxns: Transaction[] = ['2026-08-03', '2026-09-03', '2026-10-03'].map((d, idx) => ({
      id: `utr:GYM${idx}`,
      tags: ['finance', 'expense'],
      date: d,
      amount: 1200,
      type: 'expense',
      name: 'Cult Fit',
      category: 'Health',
      account: 'HDFC-UPI',
      counterparty: 'CULT FIT',
      origin: 'phonepe',
      utr: `GYM${idx}`,
      status: 'confirmed',
    }));

    const candidates = detectRecurringCandidates([...ds.transactions, ...gymTxns], ds.recurring);
    expect(candidates).toHaveLength(1);
    expect(candidates[0].suggestedName).toBe('Cult Fit');
    expect(candidates[0].months).toEqual(['2026-08', '2026-09', '2026-10']);

    // Check missed charge for Spotify (last paid 2026-10-12, reference 2026-11-25)
    const summaries = computeRecurringSummaries(ds.recurring, ds.transactions, '2026-11-25');
    const spotify = summaries.find((s) => s.entry.name === 'Spotify Premium')!;
    expect(spotify.missedCharge).toBe(true);

    // Check charged after ended for Old Gym (ended 2026-06-30)
    const lateGym = applyRulesToTransaction(
      {
        id: 'utr:LATE_GYM',
        tags: ['finance', 'expense'],
        date: '2026-11-01',
        amount: 1500,
        type: 'expense',
        name: 'Golds Gym',
        category: 'Health',
        account: 'HDFC-UPI',
        counterparty: 'GOLDS GYM',
        origin: 'phonepe',
        utr: 'LATE_GYM',
        status: 'review',
      },
      { rules: ds.rules, accounts: ds.accounts, recurring: ds.recurring }
    );
    expect(lateGym.recurring).toBe('Old Gym');
    expect(lateGym.status).toBe('review');
    expect(lateGym.reviewReason).toBe('charged_after_ended');

    const summariesAfter = computeRecurringSummaries(
      ds.recurring,
      [...ds.transactions, lateGym],
      '2026-11-25'
    );
    expect(summariesAfter.find((s) => s.entry.name === 'Old Gym')!.chargedAfterEnded).toBe(true);
  });

  it('computes wealth distribution from latest snapshots plus flows since, including credit card transfer', () => {
    const ds = createSyntheticDataset();
    ds.transactions.push({
      id: 'utr:CC_BILL',
      tags: ['finance', 'transfer'],
      date: '2026-10-25',
      amount: 3000,
      type: 'transfer',
      name: 'Credit Card Bill',
      category: 'Bank',
      account: 'HDFC-UPI',
      to_account: 'Millennia-CC',
      origin: 'phonepe',
      utr: 'CC_BILL',
      status: 'auto',
    });

    const wealth = computeWealthDistribution(ds);
    // HDFC-UPI snapshot 2026-10-01 = 50000
    // Flows > 2026-10-01: -320 (Lunch) -119 (Spotify) +25000 (Salary) +70 (Refund) -3000 (CC Bill) = +21631 => 71631
    // (Note: Gadget EMI is account: unknown, so doesn't alter HDFC-UPI)
    // Millennia-CC snapshot = -5000 + 3000 (CC Bill) = -2000
    const hdfc = wealth.accounts.find((a) => a.account === 'HDFC-UPI')!;
    const cc = wealth.accounts.find((a) => a.account === 'Millennia-CC')!;
    expect(hdfc.currentBalance).toBe(71631);
    expect(cc.currentBalance).toBe(-2000);
    expect(wealth.netWorth).toBe(71631 - 2000 + 25000);
  });
});
