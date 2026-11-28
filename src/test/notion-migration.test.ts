import { describe, expect, it } from 'vitest';
import { convertNotionExport } from '../core';

describe('Notion CSV migration (synthetic fixtures)', () => {
  it('excludes placeholders, strips UUIDs, fixes typos, converts negative amounts to refunds, and links debts', () => {
    const files = new Map<string, string>([
      [
        'Categories abcdef1234567890abcdef1234567890_all.csv',
        [
          'Name,Budget,Spent',
          'Food,₹0.00,500',
          'Bank,₹0.00,2000',
          'New Category,₹0.00,0',
        ].join('\n'),
      ],
      [
        'Debt 1234567890abcdef1234567890abcdef_all.csv',
        [
          'Name,Debt Amount,Remaining,Progress,Notes,Date',
          '"Test Loan (EMI) ","₹10,000.00","₹8,000.00",20%,Synthetic note,"September 1, 2025"',
          'New Debt,₹0.00,₹0.00,0%,,',
        ].join('\n'),
      ],
      [
        'Expenses 99999999999999999999999999999999_all.csv',
        [
          'Name,Amount,Categories,Date,Expenses,Notes,tags',
          'Aamzon Order,"₹1,250.00",Shopping (Expense%20Tracker/Categories/Shopping%2011111111111111111111111111111111.md),"August 25, 2025",,Headphones,"amazon, shopping tag"',
          'Lunch,₹120.00,Food (Expense%20Tracker/Categories/Food%2022222222222222222222222222222222.md),"August 26, 2025",,,lunch',
          'Lunch,₹120.00,Food (Expense%20Tracker/Categories/Food%2022222222222222222222222222222222.md),"August 26, 2025",,,lunch',
          'Loan EMI,"₹2,000.00",Bank (Expense%20Tracker/Categories/Bank%2033333333333333333333333333333333.md),"September 1, 2025",Test Loan (EMI) (Expense%20Tracker/Debt/Test%20Loan%20(EMI)%2044444444444444444444444444444444.md),,',
          'Correction,-₹300.00,Food (Expense%20Tracker/Categories/Food%2022222222222222222222222222222222.md),"September 2, 2025",,,',
          'New Expense,,,"September 3, 2025",,,',
          ',,,"September 4, 2025",,,',
          'Missing Amt,,Food (Expense%20Tracker/Categories/Food%2022222222222222222222222222222222.md),"September 5, 2025",,,',
        ].join('\n'),
      ],
      [
        'Income 77777777777777777777777777777777_all.csv',
        [
          'Name,Amount,Date,Sources',
          'Salary,"₹20,000.00","August 30, 2025",Netstratum (Expense%20Tracker/Sources/Netstratum%2088888888888888888888888888888888.md)',
        ].join('\n'),
      ],
      ['Untitled 00000000000000000000000000000000.csv', 'Name,Amount,Date\n'],
    ]);

    const { dataset, report } = convertNotionExport({ files });

    expect(report.dedupedNotionRows).toBe(1);
    expect(report.refundRowsConverted).toBe(1);
    expect(report.missingAmountFlagged).toBe(1);
    expect(report.typoFixes).toHaveLength(1);
    expect(report.unmatchedRelations).toHaveLength(0);
    expect(report.droppedPlaceholders.length).toBeGreaterThanOrEqual(4);

    // 4 valid unique expenses + 1 missing-amount expense + 1 income = 6 transactions
    expect(dataset.transactions).toHaveLength(6);
    expect(dataset.categories).toContain('Income');

    const amazon = dataset.transactions.find((t) => t.name === 'Amazon Order')!;
    expect(amazon.amount).toBe(1250);
    expect(amazon.tags).toContain('shopping-tag');
    expect(amazon.origin).toBe('notion');
    expect(amazon.account).toBe('unknown');

    const emi = dataset.transactions.find((t) => t.name === 'Loan EMI')!;
    expect(emi.debt).toBe('Test Loan (EMI)');
    expect(emi.tags).toContain('debt');

    const refund = dataset.transactions.find((t) => t.name === 'Correction')!;
    expect(refund.type).toBe('refund');
    expect(refund.amount).toBe(300);

    const missing = dataset.transactions.find((t) => t.name === 'Missing Amt')!;
    expect(missing.status).toBe('review');
    expect(missing.amount).toBe(0);
  });

  it('prefers shallowest *_all.csv when a nested backup folder exists', () => {
    const files = new Map<string, string>([
      [
        'Expense Tracker/0000_nested_backup/Expenses abc_all.csv',
        'Name,Amount,Categories,Date,Expenses,Notes,tags\nOld Nested,₹10.00,,,,,\n',
      ],
      [
        'Expense Tracker/Expenses xyz_all.csv',
        'Name,Amount,Categories,Date,Expenses,Notes,tags\nCurrent Row,₹50.00,Food,"November 1, 2026",,,\n',
      ],
    ]);
    const { dataset, report } = convertNotionExport({ files });
    expect(report.counts.expensesRead).toBe(1);
    expect(dataset.transactions).toHaveLength(1);
    expect(dataset.transactions[0].name).toBe('Current Row');
  });
});
