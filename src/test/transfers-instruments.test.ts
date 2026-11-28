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
} from '../core';

describe('Transfers, dual-leg pairing, and unmatched instruments (regression suite)', () => {
  const accounts = [
    { name: 'Main', kind: 'bank' as const, instrument_match: 'XX1234' },
    { name: 'Family', kind: 'earmarked' as const, instrument_match: 'XX5678' },
  ];

  it('models both ends via to_account, uses earmarked kind bucket, and never guesses from name', () => {
    const ds: Dataset = {
      accounts,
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
          id: 'tx:trf',
          tags: ['finance', 'transfer'],
          date: '2026-10-02',
          amount: 5000,
          type: 'transfer',
          name: 'Monthly Allowance', // does NOT contain "Family"
          category: 'Bank',
          account: 'Main',
          to_account: 'Family',
          origin: 'manual',
          status: 'confirmed',
        },
        {
          id: 'tx:fam_exp',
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
          id: 'tx:main_exp',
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
    expect(wealth.accounts.find((a) => a.account === 'Main')!.currentBalance).toBe(4700);
    expect(wealth.accounts.find((a) => a.account === 'Family')!.currentBalance).toBe(3800);
    expect(wealth.netWorth).toBe(8500);
    expect(wealth.byKind.find((b) => b.kind === 'earmarked')!.total).toBe(3800);

    const stats = computeDashboardStats(ds.transactions);
    expect(stats.totalExpense).toBe(1500);
    expect(stats.totalIncome).toBe(0);
    expect(stats.totalTransfers).toBe(5000);
  });

  it('never guesses destination from name when to_account is omitted on a transfer', () => {
    const ds: Dataset = {
      accounts,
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
          id: 'tx:no_dest',
          tags: ['finance', 'transfer'],
          date: '2026-10-02',
          amount: 5000,
          type: 'transfer',
          name: 'Transfer to Family', // name mentions Family, but to_account is missing
          category: 'Bank',
          account: 'Main',
          origin: 'manual',
          status: 'review',
        },
      ],
    };

    const wealth = computeWealthDistribution(ds);
    expect(wealth.accounts.find((a) => a.account === 'Main')!.currentBalance).toBe(5000);
    expect(wealth.accounts.find((a) => a.account === 'Family')!.currentBalance).toBe(0);
  });

  it('pairs dual-leg DEBIT + CREDIT into one transfer, remembers paired_ids, and skips both legs on re-import', async () => {
    const csv = [
      'Date,Time,Transaction Details,Transaction ID,UTR,Transaction Type,Credit/debit instrument,Amount',
      '2026-10-02,10:00,Self Transfer,T1001,UTR_LEG1,DEBIT,Main Bank XX1234,5000',
      '2026-10-02,10:05,Received from Main,T1002,UTR_LEG2,CREDIT,Family Bank XX5678,5000',
    ].join('\n');

    const parsed = await parseStatementFile({
      fileName: 'PhonePe_DualLeg.csv',
      bytes: new TextEncoder().encode(csv),
    });

    const deduped1 = dedupeIncomingTransactions([], parsed.transactions);
    const paired1 = pairDualLegTransfers([], deduped1.newRows, accounts);
    const processed1 = paired1.incoming.map((tx) =>
      applyRulesToTransaction(tx, { rules: DEFAULT_SEED_RULES, accounts, recurring: [] })
    );

    expect(processed1).toHaveLength(1);
    expect(processed1[0].type).toBe('transfer');
    expect(processed1[0].account).toBe('Main');
    expect(processed1[0].to_account).toBe('Family');
    expect(processed1[0].paired_ids).toEqual(['utr:UTR_LEG2', 'txnid:phonepe:T1002']);
    expect(computeDashboardStats(processed1).totalIncome).toBe(0);

    // Re-importing the exact same statement must skip BOTH debit and dropped credit leg
    const deduped2 = dedupeIncomingTransactions(processed1, parsed.transactions);
    expect(deduped2.newRows).toHaveLength(0);
    expect(deduped2.skippedDuplicates).toHaveLength(2);
  });

  it('handles shared UTR across both legs without dropping credit leg before pairing, and skips both on re-import', async () => {
    const csv = [
      'Date,Time,Transaction Details,Transaction ID,UTR,Transaction Type,Credit/debit instrument,Amount',
      '2026-10-02,11:00,Self Transfer,T2001,UTR_SHARED,DEBIT,Main Bank XX1234,2500',
      '2026-10-02,11:02,Received from Main,T2002,UTR_SHARED,CREDIT,Family Bank XX5678,2500',
    ].join('\n');

    const parsed = await parseStatementFile({
      fileName: 'PhonePe_SharedUtr.csv',
      bytes: new TextEncoder().encode(csv),
    });

    const deduped1 = dedupeIncomingTransactions([], parsed.transactions);
    expect(deduped1.newRows).toHaveLength(2); // direction-aware dedupe kept both legs!

    const paired1 = pairDualLegTransfers([], deduped1.newRows, accounts);
    const processed1 = paired1.incoming.map((tx) =>
      applyRulesToTransaction(tx, { rules: DEFAULT_SEED_RULES, accounts, recurring: [] })
    );

    expect(processed1).toHaveLength(1);
    expect(processed1[0].type).toBe('transfer');
    expect(processed1[0].account).toBe('Main');
    expect(processed1[0].to_account).toBe('Family');
    expect(processed1[0].paired_ids).toContain('utr:UTR_SHARED');
    expect(processed1[0].paired_ids).toContain('txnid:phonepe:T2002');

    // Re-import must skip both legs cleanly
    const deduped2 = dedupeIncomingTransactions(processed1, parsed.transactions);
    expect(deduped2.newRows).toHaveLength(0);
    expect(deduped2.skippedDuplicates).toHaveLength(2);
  });

  it('flags ambiguous pairing (>1 eligible candidate) for review without merging, and never re-pairs already merged transfers', async () => {
    const csv = [
      'Date,Time,Transaction Details,Transaction ID,UTR,Transaction Type,Credit/debit instrument,Amount',
      '2026-10-02,10:00,Self Transfer,T3001,U3001,DEBIT,Main Bank XX1234,1000',
      '2026-10-02,10:03,Credit 1,T3002,U3002,CREDIT,Family Bank XX5678,1000',
      '2026-10-02,10:06,Credit 2,T3003,U3003,CREDIT,Family Bank XX5678,1000',
    ].join('\n');

    const parsed = await parseStatementFile({
      fileName: 'PhonePe_Ambiguous.csv',
      bytes: new TextEncoder().encode(csv),
    });

    const paired = pairDualLegTransfers([], parsed.transactions, accounts);
    expect(paired.mergedCount).toBe(0);
    expect(paired.incoming).toHaveLength(3);
    for (const tx of paired.incoming) {
      expect(tx.status).toBe('review');
      expect(tx.reviewReason).toBe('ambiguous_transfer_pair');
    }

    // Already-merged transfer in existing dataset must never be re-paired
    const existingMerged = [
      {
        id: 'utr:U4001',
        tags: ['finance', 'transfer'],
        date: '2026-10-05',
        time: '09:00',
        amount: 3000,
        type: 'transfer' as const,
        name: 'Transfer to Family',
        category: 'Bank',
        account: 'Main',
        to_account: 'Family',
        paired_ids: ['utr:U4002'],
        origin: 'phonepe' as const,
        utr: 'U4001',
        status: 'auto' as const,
      },
    ];
    const incomingCredit = [
      {
        id: 'utr:U4003',
        tags: ['finance', 'income'],
        date: '2026-10-05',
        time: '09:02',
        amount: 3000,
        type: 'income' as const,
        name: 'Credit',
        category: 'Shopping',
        account: 'Family Bank XX5678',
        origin: 'phonepe' as const,
        utr: 'U4003',
        status: 'review' as const,
      },
    ];
    const noRePair = pairDualLegTransfers(existingMerged, incomingCredit, accounts);
    expect(noRePair.mergedCount).toBe(0);
    expect(noRePair.updatedExisting).toHaveLength(0);
  });

  it('resolves "Transfer to XXXX5678" via trailing digits and leaves unresolved digits as expense in review', () => {
    const resolved = applyRulesToTransaction(
      {
        id: 't:5678',
        tags: ['finance', 'expense'],
        date: '2026-10-02',
        amount: 5000,
        type: 'expense',
        name: 'Transfer to XXXXXXXX5678',
        counterparty: 'Transfer to XXXXXXXX5678',
        category: 'Shopping',
        account: 'Main Bank XX1234',
        origin: 'phonepe',
        status: 'review',
      },
      { rules: DEFAULT_SEED_RULES, accounts, recurring: [] }
    );
    expect(resolved.type).toBe('transfer');
    expect(resolved.to_account).toBe('Family');
    expect(resolved.status).toBe('auto');

    const unresolved = applyRulesToTransaction(
      {
        id: 't:9999',
        tags: ['finance', 'expense'],
        date: '2026-10-02',
        amount: 2000,
        type: 'expense',
        name: 'Transfer to XXXXXXXX9999',
        counterparty: 'Transfer to XXXXXXXX9999',
        category: 'Shopping',
        account: 'Main Bank XX1234',
        origin: 'phonepe',
        status: 'review',
      },
      { rules: DEFAULT_SEED_RULES, accounts, recurring: [] }
    );
    expect(unresolved.type).toBe('expense');
    expect(unresolved.to_account).toBeUndefined();
    expect(unresolved.status).toBe('review');
    expect(unresolved.reviewReason).toBe('unresolved_transfer');
  });

  it('maps unmatched instrument to unknown + preserves raw instrument + forces review even on high-confidence merchant', async () => {
    const csv = [
      'Date,Time,Transaction Details,Transaction ID,UTR,Transaction Type,Credit/debit instrument,Amount',
      '2026-11-01,10:00,SPOTIFY,T1,U1,DEBIT,Main Bank XX1234,119',
      '2026-11-02,12:00,SWIGGY,T2,U2,DEBIT,Family Bank XX5678,240',
      '2026-11-03,14:00,SPOTIFY,T3,U3,DEBIT,Unconfigured Bank XX9999,119',
    ].join('\n');

    const parsed = await parseStatementFile({
      fileName: 'PhonePe_Instruments.csv',
      bytes: new TextEncoder().encode(csv),
    });

    const mapped = parsed.transactions.map((tx) =>
      applyRulesToTransaction(tx, { rules: DEFAULT_SEED_RULES, accounts, recurring: [] })
    );

    expect(mapped[0].account).toBe('Main');
    expect(mapped[0].instrument).toBe('Main Bank XX1234');
    expect(mapped[0].status).toBe('auto');

    expect(mapped[1].account).toBe('Family');

    // Unmatched instrument -> unknown + raw instrument preserved + review(unknown_account)
    expect(mapped[2].account).toBe('unknown');
    expect(mapped[2].instrument).toBe('Unconfigured Bank XX9999');
    expect(mapped[2].status).toBe('review');
    expect(mapped[2].reviewReason).toBe('unknown_account');
  });

  it('round-trips to_account, paired_ids, and instrument through zip, Excel, and new_only export (omitting when empty)', async () => {
    const ds: Dataset = {
      accounts,
      categories: ['Bank', 'Food'],
      debts: [],
      recurring: [],
      rules: [],
      snapshots: [],
      transactions: [
        {
          id: 'utr:U_TRF',
          tags: ['finance', 'transfer'],
          date: '2026-10-05',
          amount: 5000,
          type: 'transfer',
          name: 'Monthly Allowance',
          category: 'Bank',
          account: 'Main',
          to_account: 'Family',
          instrument: 'Main Bank XX1234',
          paired_ids: ['utr:U_CR', 'txnid:phonepe:T_CR'],
          origin: 'phonepe',
          txn_id: 'T_DR',
          utr: 'U_TRF',
          status: 'auto',
        },
        {
          id: 'utr:U_PLAIN',
          tags: ['finance', 'expense'],
          date: '2026-10-06',
          amount: 100,
          type: 'expense',
          name: 'Snack',
          category: 'Food',
          account: 'Main',
          origin: 'manual',
          utr: 'U_PLAIN',
          status: 'confirmed',
        },
      ],
    };

    const fileMap = datasetToFileMap(ds, 'everything');
    const plainMd = Array.from(fileMap.entries()).find(([p]) => p.includes('Snack'))![1];
    expect(plainMd).not.toContain('to_account:');
    expect(plainMd).not.toContain('paired_ids:');
    expect(plainMd).not.toContain('instrument:');

    const zipBytes = await datasetToZipBytes(ds, 'everything');
    const fromZip = await zipBytesToDataset(zipBytes);
    const xlsxBytes = await datasetToXlsxBytes(fromZip, 'everything');
    const fromXlsx = await xlsxBytesToDataset(xlsxBytes);

    const trf = fromXlsx.transactions.find((t) => t.utr === 'U_TRF')!;
    expect(trf.to_account).toBe('Family');
    expect(trf.instrument).toBe('Main Bank XX1234');
    expect(trf.paired_ids).toEqual(['utr:U_CR', 'txnid:phonepe:T_CR']);

    const wealthAfter = computeWealthDistribution(fromXlsx);
    expect(wealthAfter.accounts.find((a) => a.account === 'Family')!.currentBalance).toBe(5000);

    const changes: SessionChanges = {
      addedTxnIds: new Set(['utr:U_TRF']),
      updatedTxnIds: new Set(),
      addedDebtNames: new Set(),
      updatedDebtNames: new Set(),
      addedRecurringNames: new Set(),
      updatedRecurringNames: new Set(),
      configChanged: false,
    };
    const newOnlyZip = await zipBytesToDataset(await datasetToZipBytes(fromXlsx, 'new_only', changes));
    expect(newOnlyZip.transactions).toHaveLength(1);
    expect(newOnlyZip.transactions[0].to_account).toBe('Family');
    expect(newOnlyZip.transactions[0].paired_ids).toEqual(['utr:U_CR', 'txnid:phonepe:T_CR']);
  });
});
