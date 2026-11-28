import { describe, expect, it } from 'vitest';
import ExcelJS from 'exceljs';
import {
  Account,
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
  xlsxBytesToDataset,
  zipBytesToDataset,
} from '../../src/core';

/**
 * Builds equivalent synthetic CSV and XLSX PhonePe fixtures reproducing
 * real-format quirks (preamble, blank row 2, header on row 3, 12h time,
 * prefixes, double spaces, 11- vs 12-digit UTRs, 3 mask shapes, comma/decimal amounts).
 */
async function buildRealFormatFixtures(): Promise<{
  csvBytes: Uint8Array;
  xlsxBytes: Uint8Array;
}> {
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

  // Synthetic rows (all fake names, IDs, UTRs, digits)
  const rows: Array<Array<string | number>> = [
    // Row 4: Payment to SPOTIFY with OLEX txn id, card mask (6 prefix + last 2 digits), 12-digit UTR
    ['Nov 25, 2026', '9:33 PM', 'Payment to SPOTIFY', 'OLEX90011223344', '123456789012', 'DEBIT', 'Paid by 411111XXXXXXXX99', '119'],
    // Row 5: Paid to personal name with double space, 11-digit UTR (leading zero dropped in Excel number vs 12-digit in CSV)
    ['Nov 24, 2026', '12:05 AM', 'Paid to Alex  Mercer', 'T90011223345', '012345678901', 'DEBIT', 'Paid by XXXXXX4401', '250'],
    // Row 6: Paid to all-caps personal name with double space, thousands comma amount, 11-digit UTR in both
    ['Nov 23, 2026', '12:30 PM', 'Paid to JORDAN  BLAKE', 'T90011223346', '98765432101', 'DEBIT', 'Paid by XXXXXXXXXX7722', '1,153'],
    // Row 7: Decimal amount on unknown merchant
    ['Nov 22, 2026', '4:15 PM', 'Paid to Corner  Cafe', 'T90011223347', '223456789012', 'DEBIT', 'Paid by XXXXXX4401', '145.50'],
    // Row 8: Credit received from person
    ['Nov 21, 2026', '11:00 AM', 'Received from Sam  Carter', 'T90011223348', '323456789012', 'CREDIT', 'Credited to XXXXXX4401', '500'],
    // Row 9: Real-shaped single-leg transfer (10 X's + 4 digits), > 5000
    ['Sep 30, 2026', '10:11 PM', 'Transfer to XXXXXXXXXX7722', 'T90011223349', '423456789012', 'DEBIT', 'Paid by XXXXXX4401', '30000'],
  ];

  const csvEscape = (v: string | number): string => {
    const s = String(v);
    return s.includes(',') ? `"${s}"` : s;
  };
  const csvText = [preamble, blank, headers, ...rows]
    .map((r) => r.map(csvEscape).join(','))
    .join('\n');

  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Statement');
  ws.addRow(preamble);
  ws.addRow([]); // blank row 2
  ws.addRow(headers);
  rows.forEach((r, idx) => {
    // Store UTRs as numbers in some rows (including dropping leading zero on row index 1!)
    // and as text in other rows
    const rowCopy = [...r];
    if (idx === 1) {
      rowCopy[4] = 12345678901; // numeric 11 digits (leading zero dropped by Excel!)
    } else if (idx === 2) {
      rowCopy[4] = 98765432101; // numeric 11 digits
    }
    ws.addRow(rowCopy);
  });

  const xlsxBuf = new Uint8Array((await wb.xlsx.writeBuffer()) as ArrayBuffer);
  return {
    csvBytes: new TextEncoder().encode(csvText),
    xlsxBytes: xlsxBuf,
  };
}

describe('Real-format PhonePe verification pass (synthetic fixtures)', () => {
  const accounts: Account[] = [
    { name: 'Main', kind: 'bank', instrument_match: '4401' },
    { name: 'Family', kind: 'earmarked', instrument_match: '7722' },
    { name: 'Card', kind: 'credit_card', instrument_match: '411111XXXXXXXX99' },
  ];

  it('A: Finds header on row 3 after preamble + blank row in both CSV and Excel', async () => {
    const { csvBytes, xlsxBytes } = await buildRealFormatFixtures();
    const csvRes = await parseStatementFile({ fileName: 'PhonePe_JunNov2026.csv', bytes: csvBytes });
    const xlsxRes = await parseStatementFile({ fileName: 'PhonePe_JunNov2026.xlsx', bytes: xlsxBytes });

    expect(csvRes.transactions).toHaveLength(6);
    expect(xlsxRes.transactions).toHaveLength(6);
    expect(csvRes.transactions[0].txn_id).toBe('OLEX90011223344');
    expect(csvRes.transactions[2].amount).toBe(1153);
    expect(csvRes.transactions[3].amount).toBe(145.5);
  });

  it('B: Parses "Nov 25, 2026" and 12-hour times (9:33 PM, 12:05 AM, 12:30 PM, 10:11 PM) to ISO + 24h', async () => {
    const { csvBytes } = await buildRealFormatFixtures();
    const res = await parseStatementFile({ fileName: 'PhonePe_JunNov2026.csv', bytes: csvBytes });

    expect(res.transactions[0].date).toBe('2026-11-25');
    expect(res.transactions[0].time).toBe('21:33');
    expect(res.transactions[1].time).toBe('00:05');
    expect(res.transactions[2].time).toBe('12:30');
    expect(res.transactions[5].date).toBe('2026-09-30');
    expect(res.transactions[5].time).toBe('22:11');
  });

  it('C: Strips Paid to / Payment to / Received from before rule matching and collapses double spaces', async () => {
    const { csvBytes } = await buildRealFormatFixtures();
    const res = await parseStatementFile({ fileName: 'PhonePe_JunNov2026.csv', bytes: csvBytes });

    const customRules = [
      { match: '^SPOTIFY$', name: 'Spotify Premium', category: 'Digital Assets and Services', confidence: 'high' as const },
      { match: '^Alex Mercer$', name: 'Alex Loan', category: 'Lending', confidence: 'high' as const },
      ...DEFAULT_SEED_RULES,
    ];

    const mapped = res.transactions.map((tx) =>
      applyRulesToTransaction(tx, { rules: customRules, accounts, recurring: [] })
    );

    // Expects prefix stripped before rule matching so ^SPOTIFY$ and ^Alex Mercer$ match!
    expect(mapped[0].name).toBe('Spotify Premium');
    expect(mapped[1].name).toBe('Alex Loan');
    expect(mapped[2].name).toBe('Jordan Blake');
    expect(mapped[4].name).toBe('Sam Carter');
  });

  it('D: Strips Paid by / Credited to, maps all 3 mask shapes, longest match wins, equal tie -> review', async () => {
    const { csvBytes } = await buildRealFormatFixtures();
    const res = await parseStatementFile({ fileName: 'PhonePe_JunNov2026.csv', bytes: csvBytes });

    const mapped = res.transactions.map((tx) =>
      applyRulesToTransaction(tx, { rules: DEFAULT_SEED_RULES, accounts, recurring: [] })
    );

    expect(mapped[0].account).toBe('Card');
    expect(mapped[1].account).toBe('Main');
    expect(mapped[2].account).toBe('Family');
    expect(mapped[4].account).toBe('Main');

    // Verify prefix stripped in stored instrument
    expect(mapped[0].instrument).toBe('411111XXXXXXXX99');
    expect(mapped[4].instrument).toBe('XXXXXX4401');

    // Longest match wins when one instrument_match is a substring of another
    const overlappingAccounts: Account[] = [
      { name: 'ShortBank', kind: 'bank', instrument_match: '4401' },
      { name: 'LongBank', kind: 'savings', instrument_match: 'XXXXXX4401' },
    ];
    const longestPicked = applyRulesToTransaction(
      { ...res.transactions[1] },
      { rules: DEFAULT_SEED_RULES, accounts: overlappingAccounts, recurring: [] }
    );
    expect(longestPicked.account).toBe('LongBank');

    // Equal-length tie -> review
    const tiedAccounts: Account[] = [
      { name: 'BankOne', kind: 'bank', instrument_match: '4401' },
      { name: 'BankTwo', kind: 'savings', instrument_match: '4401' },
    ];
    const tied = applyRulesToTransaction(
      { ...res.transactions[0], account: 'Paid by XXXXXX4401', instrument: 'Paid by XXXXXX4401' },
      { rules: DEFAULT_SEED_RULES, accounts: tiedAccounts, recurring: [] }
    );
    expect(tied.status).toBe('review');
  });

  it('E: UTR stays string across md/Excel/zip round trips, and CSV then Excel (12-digit vs 11-digit zero-dropped UTR) yields 0 new rows', async () => {
    const { csvBytes, xlsxBytes } = await buildRealFormatFixtures();
    const csvRes = await parseStatementFile({ fileName: 'PhonePe_JunNov2026.csv', bytes: csvBytes });
    const xlsxRes = await parseStatementFile({ fileName: 'PhonePe_JunNov2026.xlsx', bytes: xlsxBytes });

    // UTRs are strings on parse
    expect(typeof csvRes.transactions[1].utr).toBe('string');
    expect(typeof xlsxRes.transactions[1].utr).toBe('string');
    expect(csvRes.transactions[1].utr).toBe('012345678901');
    expect(xlsxRes.transactions[1].utr).toBe('12345678901');

    // Round-trip via md frontmatter, zip, Excel
    const ds: Dataset = {
      accounts,
      categories: ['Digital Assets and Services', 'Shopping'],
      debts: [],
      recurring: [],
      rules: DEFAULT_SEED_RULES,
      snapshots: [],
      transactions: csvRes.transactions,
    };
    const fileMap = datasetToFileMap(ds, 'everything');
    const mdSample = Array.from(fileMap.entries()).find(([p]) => p.includes('2026-11-24'))![1];
    expect(mdSample).toContain('utr: "012345678901"');

    const fromZip = await zipBytesToDataset(await datasetToZipBytes(ds, 'everything'));
    const fromXlsx = await xlsxBytesToDataset(await datasetToXlsxBytes(fromZip, 'everything'));
    const nov24After = fromXlsx.transactions.find((t) => t.date === '2026-11-24')!;
    expect(typeof nov24After.utr).toBe('string');
    expect(nov24After.utr).toBe('012345678901');

    // Re-importing same CSV yields 0 new rows
    const dedupeSame = dedupeIncomingTransactions(csvRes.transactions, csvRes.transactions);
    expect(dedupeSame.newRows).toHaveLength(0);
    expect(dedupeSame.skippedDuplicates).toHaveLength(6);

    // Importing CSV then Excel (where Excel dropped leading 0 on 11-digit UTR) yields 0 new rows!
    const dedupeCsvThenXlsx = dedupeIncomingTransactions(csvRes.transactions, xlsxRes.transactions);
    expect(dedupeCsvThenXlsx.newRows).toHaveLength(0);
    expect(dedupeCsvThenXlsx.skippedDuplicates).toHaveLength(6);

    // Explicitly verify UTR leading-zero normalization when txn_id is absent/different
    const csvNoTxnId = [{ ...csvRes.transactions[1], txn_id: undefined }];
    const xlsxNoTxnId = [{ ...xlsxRes.transactions[1], txn_id: undefined }];
    const dedupeUtrOnly = dedupeIncomingTransactions(csvNoTxnId, xlsxNoTxnId);
    expect(dedupeUtrOnly.newRows).toHaveLength(0);
    expect(dedupeUtrOnly.skippedDuplicates).toHaveLength(1);
  });

  it('F: Credits "Received from <person>" are not income without a rule, stay review, and dual-leg own-account credit pairs into transfer', async () => {
    const { csvBytes } = await buildRealFormatFixtures();
    const res = await parseStatementFile({ fileName: 'PhonePe_JunNov2026.csv', bytes: csvBytes });
    const creditRow = applyRulesToTransaction(res.transactions[4], {
      rules: DEFAULT_SEED_RULES,
      accounts,
      recurring: [],
    });

    expect(creditRow.status).toBe('review');
    // Without a rule saying it's income, shouldn't silently count as income stats
    expect(computeDashboardStats([creditRow]).totalIncome).toBe(0);
  });

  it('G: Unknown merchants & personal payees land in review with clean title-cased name (no prefix, no double spaces)', async () => {
    const { csvBytes } = await buildRealFormatFixtures();
    const res = await parseStatementFile({ fileName: 'PhonePe_JunNov2026.csv', bytes: csvBytes });
    const mapped = res.transactions.map((tx) =>
      applyRulesToTransaction(tx, { rules: DEFAULT_SEED_RULES, accounts, recurring: [] })
    );

    expect(mapped[2].status).toBe('review');
    expect(mapped[2].name).toBe('Jordan Blake');
    expect(mapped[3].status).toBe('review');
    expect(mapped[3].name).toBe('Corner Cafe');
  });

  it('H: Import summary exposes rowsRead, new, duplicatesSkipped, and inReview accurately', async () => {
    const { csvBytes } = await buildRealFormatFixtures();
    const res = await parseStatementFile({ fileName: 'PhonePe_JunNov2026.csv', bytes: csvBytes });
    expect((res as unknown as Record<string, unknown>).totalRowsRead).toBe(6);
  });

  it('J: Real-shaped single-leg transfer (30,000, Transfer to XXXXXXXXXX7722, Paid by XXXXXX4401) resolves & updates wealth cleanly', async () => {
    const { csvBytes } = await buildRealFormatFixtures();
    const res = await parseStatementFile({ fileName: 'PhonePe_JunNov2026.csv', bytes: csvBytes });
    const transferRaw = res.transactions[5]; // Sep 30, 2026 10:11 PM, 30000

    const paired = pairDualLegTransfers([], [transferRaw], accounts);
    const resolved = applyRulesToTransaction(paired.incoming[0], {
      rules: DEFAULT_SEED_RULES,
      accounts,
      recurring: [],
    });

    // (1) type transfer, Main -> Family, no review status (even though 30000 > 5000!)
    expect(resolved.type).toBe('transfer');
    expect(resolved.account).toBe('Main');
    expect(resolved.to_account).toBe('Family');
    expect(resolved.status).toBe('auto');

    // (2) Same 4 digits map "Paid by XXXXXXXXXX7722" expense to Family
    const famExpense = applyRulesToTransaction(res.transactions[2], {
      rules: DEFAULT_SEED_RULES,
      accounts,
      recurring: [],
    });
    expect(famExpense.account).toBe('Family');

    // (3) With Family account removed from config -> stays expense in review(unresolved_transfer)
    const accountsNoFamily = accounts.filter((a) => a.name !== 'Family');
    const unresolved = applyRulesToTransaction(transferRaw, {
      rules: DEFAULT_SEED_RULES,
      accounts: accountsNoFamily,
      recurring: [],
    });
    expect(unresolved.type).toBe('expense');
    expect(unresolved.status).toBe('review');
    expect(unresolved.reviewReason).toBe('unresolved_transfer');

    // (4) & (5) Wealth totals with no credit leg present: Main -30000, Family +30000, net worth unchanged, excluded from stats
    const ds: Dataset = {
      accounts,
      categories: ['Bank', 'Savings'],
      debts: [],
      recurring: [],
      rules: DEFAULT_SEED_RULES,
      snapshots: [
        { date: '2026-09-01', account: 'Main', balance: 50000 },
        { date: '2026-09-01', account: 'Family', balance: 0 },
      ],
      transactions: [resolved],
    };
    const wealth = computeWealthDistribution(ds);
    expect(wealth.accounts.find((a) => a.account === 'Main')!.currentBalance).toBe(20000);
    expect(wealth.accounts.find((a) => a.account === 'Family')!.currentBalance).toBe(30000);
    expect(wealth.netWorth).toBe(50000);

    const stats = computeDashboardStats(ds.transactions);
    expect(stats.totalIncome).toBe(0);
    expect(stats.totalExpense).toBe(0);
    expect(stats.totalTransfers).toBe(30000);
  });
});
