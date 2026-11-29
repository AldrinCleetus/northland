import { describe, expect, it } from 'vitest';
import {
  applyRulesToReviewRows,
  applyRulesToTransaction,
  bulkMoveTransactionsAccount,
  computeWealthDistribution,
  createDefaultTransactionFilters,
  Dataset,
  datasetToXlsxBytes,
  datasetToZipBytes,
  deleteAccount,
  filterAndSortTransactions,
  findMatchingTransactionsForRule,
  mergeAccounts,
  previewDeleteAccount,
  previewMergeAccount,
  renameAccount,
  Rule,
  Transaction,
  validateRulePattern,
  xlsxBytesToDataset,
  zipBytesToDataset,
} from '../core';

function makeBaseDataset(): Dataset {
  return {
    accounts: [
      { name: 'HDFC-UPI', kind: 'bank', instrument_match: 'XXXX1234' },
      { name: 'Card-A', kind: 'credit_card', instrument_match: 'XXXX5678' },
      { name: 'Family', kind: 'earmarked', instrument_match: 'XXXX9012' },
      { name: 'unknown', kind: 'other' },
    ],
    categories: ['Food', 'Bank', 'Shopping', 'Utilities', 'Savings', 'Unaccounted'],
    debts: [{ name: 'Monitor EMI', total: 12000, completed: false }],
    recurring: [
      {
        name: 'Streaming',
        kind: 'subscription',
        amount: 199,
        cadence: 'monthly',
        status: 'active',
      },
    ],
    rules: [
      { match: 'cafe', name: 'Local Cafe', category: 'Food', confidence: 'high' },
      {
        match: 'cloud',
        name: 'Cloud Backup',
        category: 'Utilities',
        confidence: 'high',
        enabled: false,
      },
    ],
    snapshots: [
      { date: '2026-11-01', account: 'HDFC-UPI', balance: 10000 },
      { date: '2026-11-01', account: 'Card-A', balance: -2500 },
      { date: '2026-11-01', account: 'unknown', balance: 0 },
    ],
    transactions: [
      {
        id: 't1',
        tags: [],
        date: '2026-11-02',
        amount: 500,
        type: 'expense',
        name: 'Morning Coffee',
        counterparty: 'SUNRISE CAFE',
        category: 'Food',
        account: 'Card-A',
        origin: 'phonepe',
        status: 'confirmed',
        notes: 'espresso',
      },
      {
        id: 't2',
        tags: [],
        date: '2026-11-05',
        amount: 1500,
        type: 'transfer',
        name: 'Transfer to Family',
        category: 'Savings',
        account: 'HDFC-UPI',
        to_account: 'Family',
        origin: 'phonepe',
        status: 'auto',
      },
      {
        id: 't3',
        tags: [],
        date: '2026-11-07',
        amount: 300,
        type: 'expense',
        name: 'Cloud Store',
        counterparty: 'CLOUD BOX',
        category: 'Unaccounted',
        account: 'unknown',
        origin: 'phonepe',
        status: 'review',
        reviewReason: 'unknown_account',
      },
      {
        id: 't4',
        tags: [],
        date: '2026-11-08',
        amount: 1000,
        type: 'expense',
        name: 'EMI Payment',
        category: 'Food',
        account: 'HDFC-UPI',
        debt: 'Monitor EMI',
        origin: 'manual',
        status: 'confirmed',
      },
      {
        id: 't5',
        tags: [],
        date: '2026-11-10',
        amount: 199,
        type: 'expense',
        name: 'Stream Monthly',
        category: 'Utilities',
        account: 'unknown',
        recurring: 'Streaming',
        origin: 'manual',
        status: 'auto',
      },
    ],
  };
}

describe('Negative balances and unknown account wealth', () => {
  it('stores negative and zero snapshots, sums into net worth, and round-trips through zip and xlsx', async () => {
    const ds = makeBaseDataset();
    const wealth = computeWealthDistribution(ds);

    const card = wealth.accounts.find((a) => a.account === 'Card-A');
    expect(card?.snapshotBalance).toBe(-2500);
    expect(card?.flowSinceSnapshot).toBe(-500);
    expect(card?.currentBalance).toBe(-3000);

    const unk = wealth.accounts.find((a) => a.account === 'unknown');
    expect(unk).toBeDefined();
    expect(unk?.snapshotBalance).toBe(0);
    expect(unk?.flowSinceSnapshot).toBe(-499);
    expect(unk?.currentBalance).toBe(-499);

    // HDFC-UPI: 10000 - 1500 - 1000 = 7500; Family: 0 + 1500 = 1500; Card-A: -3000; unknown: -499
    expect(wealth.netWorth).toBe(5501);

    const zipBytes = await datasetToZipBytes(ds, 'everything');
    const fromZip = await zipBytesToDataset(zipBytes);
    expect(fromZip.snapshots.find((s) => s.account === 'Card-A')?.balance).toBe(-2500);
    expect(fromZip.snapshots.find((s) => s.account === 'unknown')?.balance).toBe(0);

    const xlsxBytes = await datasetToXlsxBytes(ds, 'everything');
    const fromXlsx = await xlsxBytesToDataset(xlsxBytes);
    expect(fromXlsx.snapshots.find((s) => s.account === 'Card-A')?.balance).toBe(-2500);
    expect(fromXlsx.snapshots.find((s) => s.account === 'unknown')?.balance).toBe(0);
  });
});

describe('Account rename, merge, delete, and bulk move from unknown', () => {
  it('renames an account and updates transactions, to_account, snapshots, and rules', () => {
    const ds = makeBaseDataset();
    ds.rules.push({
      match: 'special',
      name: 'Special',
      category: 'Bank',
      confidence: 'high',
      account: 'Family',
      to_account: 'Family',
    });

    const res = renameAccount(ds, 'Family', {
      name: 'Household',
      kind: 'earmarked',
      instrument_match: 'XXXX9012',
    });

    expect(res.changedTxnIds).toEqual(['t2']);
    expect(res.dataset.transactions.find((t) => t.id === 't2')?.to_account).toBe('Household');
    expect(res.dataset.accounts.some((a) => a.name === 'Family')).toBe(false);
    expect(res.dataset.accounts.find((a) => a.name === 'Household')?.kind).toBe('earmarked');
    expect(res.dataset.rules[res.dataset.rules.length - 1].to_account).toBe('Household');
  });

  it('merges accounts, resolves snapshot conflicts in favor of target, combines instrument_match, and flags self-transfers', () => {
    const ds = makeBaseDataset();
    ds.snapshots.push({ date: '2026-11-01', account: 'Family', balance: 9999 }); // conflicts with HDFC-UPI on 2026-11-01
    ds.snapshots.push({ date: '2026-11-12', account: 'Family', balance: 1200 });

    const preview = previewMergeAccount(ds, 'Family', 'HDFC-UPI');
    expect(preview.txSourceCount).toBe(0);
    expect(preview.txDestCount).toBe(1);
    expect(preview.selfTransferCount).toBe(1); // t2 was HDFC-UPI -> Family
    expect(preview.snapshotConflictDates).toEqual(['2026-11-01']);

    const merged = mergeAccounts(ds, 'Family', 'HDFC-UPI');
    expect(merged.dataset.accounts.some((a) => a.name === 'Family')).toBe(false);
    const targetAcc = merged.dataset.accounts.find((a) => a.name === 'HDFC-UPI');
    expect(targetAcc?.instrument_match).toBe('XXXX1234|XXXX9012');

    // Conflict on 2026-11-01 kept target's 10000; non-conflicting 2026-11-12 moved to target
    const hdfcSnaps = merged.dataset.snapshots.filter((s) => s.account === 'HDFC-UPI');
    expect(hdfcSnaps.find((s) => s.date === '2026-11-01')?.balance).toBe(10000);
    expect(hdfcSnaps.find((s) => s.date === '2026-11-12')?.balance).toBe(1200);

    // Self-transfer flagged in review
    const t2 = merged.dataset.transactions.find((t) => t.id === 't2');
    expect(t2?.account).toBe('HDFC-UPI');
    expect(t2?.to_account).toBe('HDFC-UPI');
    expect(t2?.status).toBe('review');
    expect(t2?.reviewReason).toBe('self_transfer_after_merge');
  });

  it('deletes an account and reassigns referenced transactions and rules', () => {
    const ds = makeBaseDataset();
    const preview = previewDeleteAccount(ds, 'Card-A');
    expect(preview.txCount).toBe(1);
    expect(preview.snapshotCount).toBe(1);

    const deleted = deleteAccount(ds, 'Card-A', 'HDFC-UPI');
    expect(deleted.dataset.accounts.some((a) => a.name === 'Card-A')).toBe(false);
    expect(deleted.dataset.snapshots.some((s) => s.account === 'Card-A')).toBe(false);
    expect(deleted.dataset.transactions.find((t) => t.id === 't1')?.account).toBe('HDFC-UPI');
    expect(deleted.changedTxnIds).toEqual(['t1']);
  });

  it('bulk moves filtered unknown transactions to a target account and clears unknown_account reviewReason', () => {
    const ds = makeBaseDataset();
    const moved = bulkMoveTransactionsAccount(ds, new Set(['t3']), 'unknown', 'HDFC-UPI');
    const t3 = moved.dataset.transactions.find((t) => t.id === 't3');
    expect(t3?.account).toBe('HDFC-UPI');
    expect(t3?.reviewReason).toBeUndefined();
    expect(moved.changedTxnIds).toEqual(['t3']);
  });
});

describe('Transaction filters and sorting', () => {
  it('filters by date range, category, account, type, status, debt, recurring, amount range, and free text', () => {
    const ds = makeBaseDataset();
    const base = createDefaultTransactionFilters();

    expect(filterAndSortTransactions(ds.transactions, { ...base, dateFrom: '2026-11-05', dateTo: '2026-11-08' }).rows.map((r) => r.id)).toEqual(['t4', 't3', 't2']);
    expect(filterAndSortTransactions(ds.transactions, { ...base, account: 'unknown' }).rows.map((r) => r.id)).toEqual(['t5', 't3']);
    expect(filterAndSortTransactions(ds.transactions, { ...base, status: 'review' }).rows.map((r) => r.id)).toEqual(['t3']);
    expect(filterAndSortTransactions(ds.transactions, { ...base, debt: 'Monitor EMI' }).rows.map((r) => r.id)).toEqual(['t4']);
    expect(filterAndSortTransactions(ds.transactions, { ...base, recurring: 'Streaming' }).rows.map((r) => r.id)).toEqual(['t5']);
    expect(filterAndSortTransactions(ds.transactions, { ...base, search: 'espresso' }).rows.map((r) => r.id)).toEqual(['t1']);

    const rangeRes = filterAndSortTransactions(
      ds.transactions,
      { ...base, category: 'Food', amountMin: '600', amountMax: '1200' },
      'amount',
      'asc'
    );
    expect(rangeRes.rows.map((r) => r.id)).toEqual(['t4']);
    expect(rangeRes.totalAmount).toBe(1000);

    const byKind = filterAndSortTransactions(
      ds.transactions,
      { ...base, accountKind: 'earmarked' },
      'date',
      'desc',
      ds.accounts
    );
    expect(byKind.rows.map((r) => r.id)).toEqual(['t2']);

    // Search by amount (raw and formatted with comma / ₹)
    expect(
      filterAndSortTransactions(ds.transactions, { ...base, search: '1500' }).rows.map((r) => r.id)
    ).toEqual(['t2']);
    expect(
      filterAndSortTransactions(ds.transactions, { ...base, search: '₹1,500' }).rows.map((r) => r.id)
    ).toEqual(['t2']);
  });
});

describe('Rules enable/disable, validation, preview, apply-to-review, and round-trip', () => {
  it('validates regex patterns and previews matching existing transactions', () => {
    const ds = makeBaseDataset();
    expect(validateRulePattern('')).not.toBeNull();
    expect(validateRulePattern('[invalid')).not.toBeNull();
    expect(validateRulePattern('sunrise|cloud')).toBeNull();

    const matched = findMatchingTransactionsForRule('sunrise', ds.transactions);
    expect(matched.map((t) => t.id)).toEqual(['t1']);
  });

  it('skips disabled rules during apply and only updates review rows when applying rules to existing rows', () => {
    const ds = makeBaseDataset();
    // t3 has counterparty 'CLOUD BOX' and 'cloud' rule is disabled -> should not auto-match
    const incoming: Transaction = {
      id: 'inc1',
      tags: [],
      date: '2026-11-11',
      amount: 250,
      type: 'expense',
      name: 'Cloud Box',
      counterparty: 'CLOUD BOX',
      category: 'Unaccounted',
      account: 'HDFC-UPI',
      origin: 'phonepe',
      status: 'review',
    };
    const disabledRes = applyRulesToTransaction(incoming, {
      rules: ds.rules,
      accounts: ds.accounts,
      recurring: ds.recurring,
    });
    expect(disabledRes.name).not.toBe('Cloud Backup');

    // Enable the rule + move t3 to HDFC-UPI and run applyRulesToReviewRows; t1 (confirmed) must not change!
    ds.rules[1] = { ...ds.rules[1], enabled: true };
    ds.transactions = ds.transactions.map((t) => (t.id === 't3' ? { ...t, account: 'HDFC-UPI' } : t));
    // Also alter t1's counterparty to match cloud to prove confirmed row is untouched
    ds.transactions[0] = { ...ds.transactions[0], counterparty: 'CLOUD CAFE CONFIRMED' };

    const batch = applyRulesToReviewRows(ds.transactions, {
      rules: ds.rules,
      accounts: ds.accounts,
      recurring: ds.recurring,
    });
    expect(batch.updatedIds).toEqual(['t3']);
    const t3After = batch.transactions.find((t) => t.id === 't3');
    expect(t3After?.name).toBe('Cloud Backup');
    expect(t3After?.status).toBe('auto');
    expect(batch.transactions.find((t) => t.id === 't1')?.name).toBe('Morning Coffee');
  });

  it('round-trips rule enabled=false and ordering through zip and xlsx', async () => {
    const ds = makeBaseDataset();
    const rules: Rule[] = [
      { match: 'first', name: 'First Rule', category: 'Food', confidence: 'high', enabled: false },
      { match: 'second', name: 'Second Rule', category: 'Utilities', confidence: 'medium' },
    ];
    ds.rules = rules;

    const fromZip = await zipBytesToDataset(await datasetToZipBytes(ds, 'everything'));
    expect(fromZip.rules).toHaveLength(2);
    expect(fromZip.rules[0].enabled).toBe(false);
    expect(fromZip.rules[1].enabled).toBeUndefined();

    const fromXlsx = await xlsxBytesToDataset(await datasetToXlsxBytes(ds, 'everything'));
    expect(fromXlsx.rules).toHaveLength(2);
    expect(fromXlsx.rules[0].enabled).toBe(false);
    expect(fromXlsx.rules[1].enabled).toBeUndefined();
  });
});
