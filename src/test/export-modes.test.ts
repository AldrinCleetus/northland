import { describe, expect, it } from 'vitest';
import {
  datasetToFileMap,
  datasetToXlsxBytes,
  datasetToZipBytes,
  SessionChanges,
  xlsxBytesToDataset,
  zipBytesToDataset,
} from '../core';
import { createSyntheticDataset } from './fixtures';

describe('Export modes: everything vs new_only (including _updated/)', () => {
  it('exports only new rows and puts modified existing notes under _updated/ in zip mode', async () => {
    const ds = createSyntheticDataset();
    // Simulate adding one new transaction, one new recurring note, and modifying one existing recurring note
    const newTxId = 'utr:NEW_TX_1';
    ds.transactions.push({
      id: newTxId,
      tags: ['finance', 'expense'],
      date: '2026-11-10',
      time: '12:00',
      amount: 150,
      type: 'expense',
      name: 'Coffee',
      category: 'Food',
      account: 'HDFC-UPI',
      origin: 'phonepe',
      utr: 'NEW_TX_1',
      status: 'confirmed',
    });

    ds.recurring.push({
      name: 'Cloud Backup',
      kind: 'subscription',
      amount: 199,
      cadence: 'monthly',
      status: 'active',
      started: '2026-11-10',
      tags: ['finance', 'recurring'],
    });

    // Existing Spotify Premium was ended in this session
    const spotify = ds.recurring.find((r) => r.name === 'Spotify Premium')!;
    spotify.status = 'ended';
    spotify.ended = '2026-10-12';

    const changes: SessionChanges = {
      addedTxnIds: new Set([newTxId]),
      updatedTxnIds: new Set(),
      addedDebtNames: new Set(),
      updatedDebtNames: new Set(),
      addedRecurringNames: new Set(['Cloud Backup']),
      updatedRecurringNames: new Set(['Spotify Premium']),
      configChanged: false,
    };

    const fileMap = datasetToFileMap(ds, 'new_only', changes);
    const paths = Array.from(fileMap.keys());

    expect(paths).toContain('Finance/Recurring/Cloud Backup.md');
    expect(paths).toContain('Finance/_updated/Recurring/Spotify Premium.md');
    expect(paths.some((p) => p.startsWith('Finance/Transactions/2026/2026-11/'))).toBe(true);
    // Existing unmodified October transactions must NOT be in new_only export
    expect(paths.some((p) => p.includes('2026-10'))).toBe(false);

    // Also verify zip bytes succeed
    const zipBytes = await datasetToZipBytes(ds, 'new_only', changes);
    const parsedNew = await zipBytesToDataset(zipBytes);
    // fileMapToDataset ignores _updated/, so parsedNew has only newly added transactions & recurring
    expect(parsedNew.transactions).toHaveLength(1);
    expect(parsedNew.transactions[0].name).toBe('Coffee');
    expect(parsedNew.recurring.map((r) => r.name)).toEqual(['Cloud Backup']);
  });

  it('omits _updated/ completely when nothing existing changed', () => {
    const ds = createSyntheticDataset();
    const changes: SessionChanges = {
      addedTxnIds: new Set(['utr:UTR1001']),
      updatedTxnIds: new Set(),
      addedDebtNames: new Set(),
      updatedDebtNames: new Set(),
      addedRecurringNames: new Set(),
      updatedRecurringNames: new Set(),
      configChanged: false,
    };
    const fileMap = datasetToFileMap(ds, 'new_only', changes);
    expect(Array.from(fileMap.keys()).some((p) => p.includes('_updated/'))).toBe(false);
  });

  it('exports only new rows in Excel new_only mode vs all rows in everything mode', async () => {
    const ds = createSyntheticDataset();
    const changes: SessionChanges = {
      addedTxnIds: new Set(['utr:UTR1001']),
      updatedTxnIds: new Set(),
      addedDebtNames: new Set(),
      updatedDebtNames: new Set(),
      addedRecurringNames: new Set(),
      updatedRecurringNames: new Set(),
      configChanged: false,
    };

    const newOnlyXlsx = await datasetToXlsxBytes(ds, 'new_only', changes);
    const parsedNewOnly = await xlsxBytesToDataset(newOnlyXlsx);
    expect(parsedNewOnly.transactions).toHaveLength(1);
    expect(parsedNewOnly.transactions[0].utr).toBe('UTR1001');

    const allXlsx = await datasetToXlsxBytes(ds, 'everything');
    const parsedAll = await xlsxBytesToDataset(allXlsx);
    expect(parsedAll.transactions).toHaveLength(ds.transactions.length);
  });
});
