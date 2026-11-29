import { describe, expect, it } from 'vitest';
import ExcelJS from 'exceljs';
import {
  Account,
  applyRulesToTransaction,
  buildRuleFromTransaction,
  computeDashboardStats,
  Dataset,
  datasetToFileMap,
  datasetToXlsxBytes,
  datasetToZipBytes,
  dedupeIncomingTransactions,
  DEFAULT_SEED_RULES,
  normalizeUtrForDedupe,
  pairDualLegTransfers,
  parseStatementFile,
  queuePhonePeForReview,
  xlsxBytesToDataset,
  zipBytesToDataset,
} from '../core';

describe('PhonePe normalization, longest-match, UTR leading-zero dedupe, unruled credits, and import summary', () => {
  const accounts: Account[] = [
    { name: 'Main', kind: 'bank', instrument_match: '4401' },
    { name: 'Family', kind: 'earmarked', instrument_match: '7722' },
    { name: 'Card', kind: 'credit_card', instrument_match: '411111XXXXXXXX99' },
  ];

  async function buildFixture() {
    const preamble = ['Duration', '01 Jun, 2026 - 28 Nov, 2026', '', '', '', '', '', ''];
    const blank: string[] = [];
    const headers = [
      'Date',
      'Time',
      'Transaction Details',
      'Transaction ID',
      'UTR',
      'Transaction Type',
      'Credit/debit instrument',
      'Amount',
    ];
    const rows: Array<Array<string | number>> = [
      ['Nov 25, 2026', '9:33 PM', 'Payment to SPOTIFY', 'OLEX90011223344', '123456789012', 'DEBIT', 'Paid by 411111XXXXXXXX99', '119'],
      ['Nov 24, 2026', '12:05 AM', 'Paid to Alex  Mercer', 'T90011223345', '012345678901', 'DEBIT', 'Paid by XXXXXX4401', '250'],
      ['Nov 23, 2026', '12:30 PM', 'Paid to JORDAN  BLAKE', 'T90011223346', '98765432101', 'DEBIT', 'Paid by XXXXXXXXXX7722', '1,153'],
      ['Nov 22, 2026', '4:15 PM', 'Paid to Corner  Cafe', 'T90011223347', '223456789012', 'DEBIT', 'Paid by XXXXXX4401', '145.50'],
      ['Nov 21, 2026', '11:00 AM', 'Received from Sam  Carter', 'T90011223348', '323456789012', 'CREDIT', 'Credited to XXXXXX4401', '500'],
      ['Sep 30, 2026', '10:11 PM', 'Transfer to XXXXXXXXXX7722', 'T90011223349', '423456789012', 'DEBIT', 'Paid by XXXXXX4401', '30000'],
    ];
    const csvEscape = (v: string | number) => (String(v).includes(',') ? `"${v}"` : String(v));
    const csvBytes = new TextEncoder().encode(
      [preamble, blank, headers, ...rows].map((r) => r.map(csvEscape).join(',')).join('\n')
    );

    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('Statement');
    ws.addRow(preamble);
    ws.addRow([]);
    ws.addRow(headers);
    rows.forEach((r, idx) => {
      const copy = [...r];
      if (idx === 1) copy[4] = 12345678901;
      if (idx === 2) copy[4] = 98765432101;
      ws.addRow(copy);
    });
    const xlsxBytes = new Uint8Array((await wb.xlsx.writeBuffer()) as ArrayBuffer);
    return { csvBytes, xlsxBytes };
  }

  it('strips detail/instrument prefixes, collapses double spaces, reports totalRowsRead', async () => {
    const { csvBytes, xlsxBytes } = await buildFixture();
    const csvRes = await parseStatementFile({ fileName: 'PhonePe.csv', bytes: csvBytes });
    const xlsxRes = await parseStatementFile({ fileName: 'PhonePe.xlsx', bytes: xlsxBytes });

    expect(csvRes.totalRowsRead).toBe(6);
    expect(xlsxRes.totalRowsRead).toBe(6);
    expect(csvRes.transactions[0].counterparty).toBe('SPOTIFY');
    expect(csvRes.transactions[0].instrument).toBe('411111XXXXXXXX99');
    expect(csvRes.transactions[1].counterparty).toBe('Alex Mercer');
    expect(csvRes.transactions[4].instrument).toBe('XXXXXX4401');
    expect(csvRes.transactions[4].type).toBe('income'); // direction from CREDIT column

    const customRules = [
      { match: '^SPOTIFY$', name: 'Spotify Premium', category: 'Digital Assets and Services', confidence: 'high' as const },
      { match: '^Alex Mercer$', name: 'Alex Loan', category: 'Lending', confidence: 'high' as const },
      ...DEFAULT_SEED_RULES,
    ];
    const mapped = csvRes.transactions.map((tx) =>
      applyRulesToTransaction(tx, { rules: customRules, accounts, recurring: [] })
    );
    expect(mapped[0].name).toBe('Spotify Premium');
    expect(mapped[1].name).toBe('Alex Loan');
    expect(mapped[2].name).toBe('Jordan Blake');
    expect(mapped[2].status).toBe('review');
    expect(mapped[3].name).toBe('Corner Cafe');
    expect(mapped[3].status).toBe('review');
    expect(mapped[4].name).toBe('Sam Carter');
  });

  it('picks longest instrument_match and flags equal-length ties as ambiguous_account in review', async () => {
    const { csvBytes } = await buildFixture();
    const res = await parseStatementFile({ fileName: 'PhonePe.csv', bytes: csvBytes });

    const overlapping: Account[] = [
      { name: 'ShortBank', kind: 'bank', instrument_match: '4401' },
      { name: 'LongBank', kind: 'savings', instrument_match: 'XXXXXX4401' },
    ];
    const picked = applyRulesToTransaction(res.transactions[1], {
      rules: DEFAULT_SEED_RULES,
      accounts: overlapping,
      recurring: [],
    });
    expect(picked.account).toBe('LongBank');

    const tied: Account[] = [
      { name: 'BankOne', kind: 'bank', instrument_match: '4401' },
      { name: 'BankTwo', kind: 'savings', instrument_match: '4401' },
    ];
    const ambig = applyRulesToTransaction(res.transactions[0], {
      rules: DEFAULT_SEED_RULES,
      accounts: tied,
      recurring: [],
    });
    // Use row 1 (4401) for tie
    const ambig4401 = applyRulesToTransaction(res.transactions[1], {
      rules: DEFAULT_SEED_RULES,
      accounts: tied,
      recurring: [],
    });
    expect(ambig.account).toBe('unknown');
    expect(ambig4401.account).toBe('unknown');
    expect(ambig4401.status).toBe('review');
    expect(ambig4401.reviewReason).toBe('ambiguous_account');
  });

  it('normalizes leading zeros in UTR dedupe keys (both orders, non-collision, paired_ids)', async () => {
    expect(normalizeUtrForDedupe('012345678901')).toBe('12345678901');
    expect(normalizeUtrForDedupe('0000')).toBe('0');
    expect(normalizeUtrForDedupe('012345678902')).not.toBe(normalizeUtrForDedupe('012345678901'));

    const { csvBytes, xlsxBytes } = await buildFixture();
    const csvRes = await parseStatementFile({ fileName: 'PhonePe.csv', bytes: csvBytes });
    const xlsxRes = await parseStatementFile({ fileName: 'PhonePe.xlsx', bytes: xlsxBytes });

    const csvNoTxn = [{ ...csvRes.transactions[1], txn_id: undefined }];
    const xlsxNoTxn = [{ ...xlsxRes.transactions[1], txn_id: undefined }];

    // CSV -> Excel
    expect(dedupeIncomingTransactions(csvNoTxn, xlsxNoTxn).newRows).toHaveLength(0);
    // Excel -> CSV
    expect(dedupeIncomingTransactions(xlsxNoTxn, csvNoTxn).newRows).toHaveLength(0);
    // Different UTR with same digits in other positions does not collide
    const otherUtr = [{ ...xlsxNoTxn[0], utr: '012345678902' }];
    expect(dedupeIncomingTransactions(csvNoTxn, otherUtr).newRows).toHaveLength(1);

    // Stored UTR text remains untouched across zip & Excel round-trips
    const ds: Dataset = {
      accounts,
      categories: ['Shopping'],
      debts: [],
      recurring: [],
      rules: DEFAULT_SEED_RULES,
      snapshots: [],
      transactions: csvNoTxn,
    };
    const fileMap = datasetToFileMap(ds, 'everything');
    const md = Array.from(fileMap.entries()).find(([p]) => p.includes('2026-11-24'))![1];
    expect(md).toContain('utr: "012345678901"');
    const rt = await xlsxBytesToDataset(
      await datasetToXlsxBytes(await zipBytesToDataset(await datasetToZipBytes(ds, 'everything')), 'everything')
    );
    expect(rt.transactions[0].utr).toBe('012345678901');

    // paired_ids also honor leading-zero normalization on re-import
    const dualCsv = [
      'Date,Time,Transaction Details,Transaction ID,UTR,Transaction Type,Credit/debit instrument,Amount',
      '2026-11-10,10:00,Self Transfer,T1,111111111111,DEBIT,Paid by XXXXXX4401,500',
      '2026-11-10,10:01,Received from Main,T2,099988887777,CREDIT,Credited to XXXXXXXXXX7722,500',
    ].join('\n');
    const dualParsed = await parseStatementFile({
      fileName: 'dual.csv',
      bytes: new TextEncoder().encode(dualCsv),
    });
    const paired = pairDualLegTransfers([], dualParsed.transactions, accounts);
    expect(paired.incoming).toHaveLength(1);
    const reimportCreditNoTxn = [
      { ...dualParsed.transactions[1], txn_id: undefined, utr: '99988887777' },
    ];
    expect(dedupeIncomingTransactions(paired.incoming, reimportCreditNoTxn).newRows).toHaveLength(0);
  });

  it('excludes unruled credits from totalIncome, exposes unconfirmedCredits, and resolves as income/refund/rule', async () => {
    const { csvBytes } = await buildFixture();
    const res = await parseStatementFile({ fileName: 'PhonePe.csv', bytes: csvBytes });
    const credit = applyRulesToTransaction(res.transactions[4], {
      rules: DEFAULT_SEED_RULES,
      accounts,
      recurring: [],
    });

    expect(credit.status).toBe('review');
    expect(credit.reviewReason).toBe('unclassified_credit');

    // Excluded from totalIncome while unconfirmed
    const beforeStats = computeDashboardStats([credit]);
    expect(beforeStats.totalIncome).toBe(0);
    expect(beforeStats.unconfirmedCreditsCount).toBe(1);
    expect(beforeStats.unconfirmedCreditsAmount).toBe(500);

    // Resolving as income -> adds to totalIncome
    const resolvedIncome = { ...credit, type: 'income' as const, source: 'Family', status: 'confirmed' as const };
    const incomeStats = computeDashboardStats([resolvedIncome]);
    expect(incomeStats.totalIncome).toBe(500);
    expect(incomeStats.unconfirmedCreditsCount).toBe(0);

    // Resolving as refund -> reduces category spend
    const foodExp = {
      id: 'exp:1',
      tags: ['finance', 'expense'],
      date: '2026-11-20',
      amount: 800,
      type: 'expense' as const,
      name: 'Dinner',
      category: 'Food',
      account: 'Main',
      origin: 'manual' as const,
      status: 'confirmed' as const,
    };
    const resolvedRefund = { ...credit, type: 'refund' as const, category: 'Food', status: 'confirmed' as const };
    const refundStats = computeDashboardStats([foodExp, resolvedRefund]);
    expect(refundStats.totalExpense).toBe(300);
    expect(refundStats.totalIncome).toBe(0);

    // Saving rule classifies next import automatically
    const savedRule = buildRuleFromTransaction(resolvedIncome, 'high')!;
    const nextCredit = applyRulesToTransaction(res.transactions[4], {
      rules: [savedRule, ...DEFAULT_SEED_RULES],
      accounts,
      recurring: [],
    });
    expect(nextCredit.type).toBe('income');
    expect(nextCredit.source).toBe('Family');
    expect(nextCredit.status).toBe('auto');
  });

  it('queues high-confidence PhonePe rows into review with high_confidence reason while keeping non-PhonePe rows untouched', () => {
    const autoPhonePe = {
      id: 'pp:1',
      tags: ['finance', 'expense'],
      date: '2026-11-20',
      amount: 149,
      type: 'expense' as const,
      name: 'Spotify Premium',
      category: 'Digital Assets and Services',
      account: 'Main',
      origin: 'phonepe' as const,
      status: 'auto' as const,
    };
    const queued = queuePhonePeForReview(autoPhonePe);
    expect(queued.status).toBe('review');
    expect(queued.reviewReason).toBe('high_confidence');
    expect(queued.name).toBe('Spotify Premium');

    const manualRow = { ...autoPhonePe, id: 'm:1', origin: 'manual' as const, status: 'confirmed' as const };
    expect(queuePhonePeForReview(manualRow)).toEqual(manualRow);
  });
});
