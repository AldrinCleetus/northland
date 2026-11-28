import { describe, expect, it } from 'vitest';
import {
  buildTransactionRelativePath,
  Dataset,
  datasetToFileMap,
  datasetToZipBytes,
  fileMapToDataset,
  sanitizeTransactionFilenamePart,
  SessionChanges,
  Transaction,
  zipBytesToDataset,
} from '../core';

function makeTx(overrides: Partial<Transaction>): Transaction {
  return {
    id: overrides.id ?? 'id:1',
    tags: ['finance', 'expense'],
    date: '2026-11-25',
    time: '14:32',
    amount: 249,
    type: 'expense',
    name: 'Zepto Order',
    category: 'Shopping',
    account: 'Main-Bank',
    origin: 'phonepe',
    status: 'confirmed',
    ...overrides,
  };
}

describe('Transaction note filenames (YYYY-MM-DD <name>.md)', () => {
  it('formats new filenames without short id, time, or amount', () => {
    const tx = makeTx({ time: '21:45', amount: 999, utr: '123456789012' });
    expect(buildTransactionRelativePath(tx)).toBe(
      'Transactions/2026/2026-11/2026-11-25 Zepto Order.md'
    );
  });

  it('sanitizes invalid characters, collapses whitespace, trims dots/spaces, caps at 80, and falls back to Transaction', () => {
    expect(
      sanitizeTransactionFilenamePart('Cafe /\\:*?"<>| #tag ^ref [link]   Express...')
    ).toBe('Cafe tag ref link Express');

    const longName = 'A'.repeat(100);
    const sanitizedLong = sanitizeTransactionFilenamePart(longName);
    expect(sanitizedLong).toHaveLength(80);
    expect(sanitizedLong).toBe('A'.repeat(80));

    expect(sanitizeTransactionFilenamePart('   ... /#^[]:*?  ')).toBe('Transaction');
    expect(buildTransactionRelativePath(makeTx({ name: '///' }))).toBe(
      'Transactions/2026/2026-11/2026-11-25 Transaction.md'
    );
  });

  it('numbers duplicate date+name collisions case-insensitively across existing and new notes, and new_only never overwrites loaded paths', () => {
    const existing1 = makeTx({
      id: 'utr:1',
      name: 'Zepto Order',
      filePath: 'Transactions/2026/2026-11/2026-11-25 zepto order.md',
    });
    const new1 = makeTx({ id: 'utr:2', name: 'Zepto Order' });
    const new2 = makeTx({ id: 'utr:3', name: 'ZEPTO ORDER' });

    const ds: Dataset = {
      transactions: [new1, new2, existing1],
      accounts: [{ name: 'Main-Bank', kind: 'bank' }],
      categories: ['Shopping'],
      debts: [],
      recurring: [],
      rules: [],
      snapshots: [],
    };
    const changes: SessionChanges = {
      addedTxnIds: new Set(['utr:2', 'utr:3']),
      updatedTxnIds: new Set(),
      addedDebtNames: new Set(),
      updatedDebtNames: new Set(),
      addedRecurringNames: new Set(),
      updatedRecurringNames: new Set(),
      configChanged: false,
    };

    const newOnlyFiles = datasetToFileMap(ds, 'new_only', changes);
    const newOnlyPaths = Array.from(newOnlyFiles.keys());
    expect(newOnlyPaths).toHaveLength(2);
    expect(newOnlyPaths).not.toContain('Finance/Transactions/2026/2026-11/2026-11-25 Zepto Order.md');
    expect(newOnlyPaths).not.toContain('Finance/Transactions/2026/2026-11/2026-11-25 zepto order.md');
    expect(newOnlyPaths).toContain('Finance/Transactions/2026/2026-11/2026-11-25 Zepto Order 2.md');
    expect(newOnlyPaths).toContain('Finance/Transactions/2026/2026-11/2026-11-25 ZEPTO ORDER 3.md');
  });

  it('preserves old-format filenames untouched on load, name edit, and round-trip', async () => {
    const oldPath = 'Transactions/2026/2026-10/2026-10-05 1432 Old Lunch ab12cd.md';
    const loadedTx = makeTx({
      id: 'utr:OLD1',
      date: '2026-10-05',
      name: 'Old Lunch',
      utr: 'OLD1',
      filePath: oldPath,
    });
    const ds: Dataset = {
      transactions: [loadedTx],
      accounts: [{ name: 'Main-Bank', kind: 'bank' }],
      categories: ['Shopping'],
      debts: [],
      recurring: [],
      rules: [],
      snapshots: [],
    };

    // Simulate loading from zip, editing name, and exporting everything + new_only _updated/
    const fromZip = await zipBytesToDataset(await datasetToZipBytes(ds, 'everything'));
    expect(fromZip.transactions[0].filePath).toBe(oldPath);

    fromZip.transactions[0].name = 'Edited Lunch Name';
    const changes: SessionChanges = {
      addedTxnIds: new Set(),
      updatedTxnIds: new Set([fromZip.transactions[0].id]),
      addedDebtNames: new Set(),
      updatedDebtNames: new Set(),
      addedRecurringNames: new Set(),
      updatedRecurringNames: new Set(),
      configChanged: false,
    };

    const updatedMap = datasetToFileMap(fromZip, 'new_only', changes);
    expect(updatedMap.has(`Finance/_updated/${oldPath}`)).toBe(true);

    const everythingMap = datasetToFileMap(fromZip, 'everything');
    expect(everythingMap.has(`Finance/${oldPath}`)).toBe(true);
    const parsedBack = fileMapToDataset(everythingMap);
    expect(parsedBack.transactions[0].name).toBe('Edited Lunch Name');
    expect(parsedBack.transactions[0].filePath).toBe(oldPath);
  });
});
