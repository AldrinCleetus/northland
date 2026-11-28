import { describe, expect, it } from 'vitest';
import {
  applyRulesToTransaction,
  computeDashboardStats,
  computeWealthDistribution,
  Dataset,
  datasetToFileMap,
  datasetToXlsxBytes,
  datasetToZipBytes,
  dedupeIncomingTransactions,
  DEFAULT_SEED_RULES,
  pairDualLegTransfers,
  parseStatementFile,
  SessionChanges,
  xlsxBytesToDataset,
  zipBytesToDataset,
} from '../../src/core';

describe('CHECK A: Transfer modeling & wealth distribution', () => {
  it('A.2: Main (bank) -> Family (earmarked) transfer + expenses on both accounts', () => {
    const ds: Dataset = {
      accounts: [
        { name: 'Main', kind: 'bank', instrument_match: 'MAIN|1111' },
        { name: 'Family', kind: 'earmarked', instrument_match: 'FAM|5678' },
      ],
      categories: ['Food', 'Bank'],
      debts: [],
      recurring: [],
      rules: [...DEFAULT_SEED_RULES],
      snapshots: [
        { date: '2026-10-01', account: 'Main', balance: 10000 },
        { date: '2026-10-01', account: 'Family', balance: 0 },
      ],
      transactions: [
        {
          id: 'tx:1',
          tags: ['finance', 'transfer'],
          date: '2026-10-02',
          amount: 5000,
          type: 'transfer',
          name: 'Monthly Allowance',
          category: 'Bank',
          account: 'Main',
          to_account: 'Family',
          origin: 'manual',
          status: 'confirmed',
        },
        {
          id: 'tx:2',
          tags: ['finance', 'expense'],
          date: '2026-10-03',
          amount: 1200,
          type: 'expense',
          name: 'Groceries',
          category: 'Food',
          account: 'Family',
          origin: 'manual',
          status: 'confirmed',
        },
        {
          id: 'tx:3',
          tags: ['finance', 'expense'],
          date: '2026-10-04',
          amount: 300,
          type: 'expense',
          name: 'Lunch',
          category: 'Food',
          account: 'Main',
          origin: 'manual',
          status: 'confirmed',
        },
      ],
    };

    const wealth = computeWealthDistribution(ds);
    const main = wealth.accounts.find((a) => a.account === 'Main')!;
    const family = wealth.accounts.find((a) => a.account === 'Family')!;

    expect(main.currentBalance).toBe(4700);
    expect(family.currentBalance).toBe(3800);
    expect(wealth.netWorth).toBe(8500);
    expect(wealth.byKind.find((b) => b.kind === 'earmarked')!.total).toBe(3800);

    const stats = computeDashboardStats(ds.transactions);
    expect(stats.totalExpense).toBe(1500);
    expect(stats.totalIncome).toBe(0);
    expect(stats.totalTransfers).toBe(5000);
  });

  it('A.3: PhonePe statement with BOTH legs (debit Main + credit Family) merges into ONE transfer and credit is not income', async () => {
    const csv = [
      'Date,Time,Transaction Details,Transaction ID,UTR,Transaction Type,Credit/debit instrument,Amount',
      '2026-10-02,10:00,Self Transfer to Family,T1001,UTR_LEG1,DEBIT,Main Bank XX1111,5000',
      '2026-10-02,10:04,Received from Main Bank,T1002,UTR_LEG2,CREDIT,Family Bank XX5678,5000',
    ].join('\n');

    const parsed = await parseStatementFile({
      fileName: 'PhonePe_DualLeg.csv',
      bytes: new TextEncoder().encode(csv),
    });

    const accounts = [
      { name: 'Main', kind: 'bank' as const, instrument_match: '1111' },
      { name: 'Family', kind: 'earmarked' as const, instrument_match: '5678' },
    ];
    const deduped = dedupeIncomingTransactions([], parsed.transactions);
    const paired = pairDualLegTransfers([], deduped.newRows, accounts);
    const processed = paired.incoming.map((tx) =>
      applyRulesToTransaction(tx, { rules: DEFAULT_SEED_RULES, accounts, recurring: [] })
    );

    const stats = computeDashboardStats(processed);
    expect(processed).toHaveLength(1);
    expect(processed[0].type).toBe('transfer');
    expect(processed[0].account).toBe('Main');
    expect(processed[0].to_account).toBe('Family');
    expect(stats.totalIncome).toBe(0);
  });

  it('A.4: Sending leg only ("Transfer to XXXX5678") resolves destination via account digits so Family balance rises, and unknown digits go to review as unresolved expense', async () => {
    const accounts = [
      { name: 'Main', kind: 'bank' as const, instrument_match: '1111' },
      { name: 'Family', kind: 'earmarked' as const, instrument_match: '5678' },
    ];

    const matchedTransfer = applyRulesToTransaction(
      {
        id: 't:5678',
        tags: ['finance', 'expense'],
        date: '2026-10-02',
        amount: 5000,
        type: 'expense',
        name: 'Transfer to XXXXXXXX5678',
        counterparty: 'Transfer to XXXXXXXX5678',
        category: 'Shopping',
        account: 'Main Bank XX1111',
        origin: 'phonepe',
        status: 'review',
      },
      { rules: DEFAULT_SEED_RULES, accounts, recurring: [] }
    );

    const ds: Dataset = {
      accounts,
      categories: ['Bank', 'Savings'],
      debts: [],
      recurring: [],
      rules: DEFAULT_SEED_RULES,
      snapshots: [
        { date: '2026-10-01', account: 'Main', balance: 10000 },
        { date: '2026-10-01', account: 'Family', balance: 0 },
      ],
      transactions: [matchedTransfer],
    };

    const wealth = computeWealthDistribution(ds);
    const family = wealth.accounts.find((a) => a.account === 'Family')!;
    expect(family.currentBalance).toBe(5000);

    // Unmatched digits "Transfer to XXXXXXXX9999" -> review(unresolved_transfer), type kept as expense until resolved
    const unknownTransfer = applyRulesToTransaction(
      {
        id: 't:9999',
        tags: ['finance', 'expense'],
        date: '2026-10-02',
        amount: 2000,
        type: 'expense',
        name: 'Transfer to XXXXXXXX9999',
        counterparty: 'Transfer to XXXXXXXX9999',
        category: 'Shopping',
        account: 'Main Bank XX1111',
        origin: 'phonepe',
        status: 'review',
      },
      { rules: DEFAULT_SEED_RULES, accounts, recurring: [] }
    );
    expect(unknownTransfer.status).toBe('review');
    expect(unknownTransfer.reviewReason).toBe('unresolved_transfer');
    expect(unknownTransfer.type).toBe('expense');
  });

  it('A.5: Later balance snapshot overrides computed balance from before its date', () => {
    const ds: Dataset = {
      accounts: [{ name: 'Main', kind: 'bank' }],
      categories: ['Food'],
      debts: [],
      recurring: [],
      rules: [],
      snapshots: [
        { date: '2026-10-01', account: 'Main', balance: 10000 },
        { date: '2026-10-15', account: 'Main', balance: 8000 },
      ],
      transactions: [
        {
          id: 'tx:before',
          tags: ['finance', 'expense'],
          date: '2026-10-05',
          amount: 500,
          type: 'expense',
          name: 'Old Expense',
          category: 'Food',
          account: 'Main',
          origin: 'manual',
          status: 'confirmed',
        },
        {
          id: 'tx:on_snap',
          tags: ['finance', 'expense'],
          date: '2026-10-15',
          amount: 400,
          type: 'expense',
          name: 'Same Day Expense',
          category: 'Food',
          account: 'Main',
          origin: 'manual',
          status: 'confirmed',
        },
        {
          id: 'tx:after',
          tags: ['finance', 'expense'],
          date: '2026-10-20',
          amount: 300,
          type: 'expense',
          name: 'Newer Expense',
          category: 'Food',
          account: 'Main',
          origin: 'manual',
          status: 'confirmed',
        },
      ],
    };

    const wealth = computeWealthDistribution(ds);
    const main = wealth.accounts.find((a) => a.account === 'Main')!;
    expect(main.snapshotDate).toBe('2026-10-15');
    expect(main.currentBalance).toBe(7700);
  });

  it('A.6: Explicit transfer destination (even when name does not mention account name) survives zip, Excel, and new_only export', async () => {
    const ds: Dataset = {
      accounts: [
        { name: 'Main', kind: 'bank' },
        { name: 'Family', kind: 'earmarked' },
      ],
      categories: ['Bank'],
      debts: [],
      recurring: [],
      rules: [],
      snapshots: [
        { date: '2026-10-01', account: 'Main', balance: 10000 },
        { date: '2026-10-01', account: 'Family', balance: 0 },
      ],
      transactions: [
        {
          id: 'utr:TRF_DEST',
          tags: ['finance', 'transfer'],
          date: '2026-10-05',
          amount: 5000,
          type: 'transfer',
          name: 'Monthly Allowance', // does NOT contain "Family"
          category: 'Bank',
          account: 'Main',
          to_account: 'Family',
          origin: 'manual',
          utr: 'TRF_DEST',
          status: 'confirmed',
        },
      ],
    };

    const zipBytes = await datasetToZipBytes(ds, 'everything');
    const fromZip = await zipBytesToDataset(zipBytes);
    const xlsxBytes = await datasetToXlsxBytes(fromZip, 'everything');
    const fromXlsx = await xlsxBytesToDataset(xlsxBytes);

    const changes: SessionChanges = {
      addedTxnIds: new Set(['utr:TRF_DEST']),
      updatedTxnIds: new Set(),
      addedDebtNames: new Set(),
      updatedDebtNames: new Set(),
      addedRecurringNames: new Set(),
      updatedRecurringNames: new Set(),
      configChanged: false,
    };
    const newOnlyMap = datasetToFileMap(fromXlsx, 'new_only', changes);
    expect(Array.from(newOnlyMap.keys()).some((p) => p.includes('Monthly Allowance'))).toBe(true);

    const wealthAfter = computeWealthDistribution(fromXlsx);
    expect(wealthAfter.accounts.find((a) => a.account === 'Family')!.currentBalance).toBe(5000);
  });
});

describe('CHECK B: PhonePe instrument mapping', () => {
  it('B.2: Maps two configured instruments correctly, and maps unmatched instrument to unknown + review', async () => {
    const csv = [
      'Date,Time,Transaction Details,Transaction ID,UTR,Transaction Type,Credit/debit instrument,Amount',
      '2026-11-01,10:00,SPOTIFY,T1,U1,DEBIT,Bank A XX1234,119',
      '2026-11-02,12:00,SWIGGY,T2,U2,DEBIT,Bank B XX5678,240',
      '2026-11-03,14:00,SPOTIFY,T3,U3,DEBIT,Unconfigured Bank XX9999,119',
    ].join('\n');

    const parsed = await parseStatementFile({
      fileName: 'PhonePe_MultiInstrument.csv',
      bytes: new TextEncoder().encode(csv),
    });

    const accounts = [
      { name: 'Main-BankA', kind: 'bank' as const, instrument_match: 'XX1234' },
      { name: 'Family-BankB', kind: 'earmarked' as const, instrument_match: 'XX5678' },
    ];

    const mapped = parsed.transactions.map((tx) =>
      applyRulesToTransaction(tx, { rules: DEFAULT_SEED_RULES, accounts, recurring: [] })
    );

    expect(mapped[0].account).toBe('Main-BankA');
    expect(mapped[1].account).toBe('Family-BankB');
    expect(mapped[2].account).toBe('unknown');
    expect(mapped[2].instrument).toBe('Unconfigured Bank XX9999');
    expect(mapped[2].status).toBe('review');
    expect(mapped[2].reviewReason).toBe('unknown_account');
  });
});
