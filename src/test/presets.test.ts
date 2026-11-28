import { describe, expect, it } from 'vitest';
import {
  buildPresetFromTransaction,
  buildTransactionTags,
  Dataset,
  datasetToXlsxBytes,
  datasetToZipBytes,
  deleteAccount,
  extractPresetExtraTags,
  getDefaultPresetFieldSelection,
  mergeAccounts,
  renameAccount,
  Transaction,
  TransactionPreset,
  validatePreset,
  xlsxBytesToDataset,
  zipBytesToDataset,
} from '../core';

function makePresetDataset(): Dataset {
  return {
    accounts: [
      { name: 'Main-Bank', kind: 'bank', instrument_match: 'XXXX1111' },
      { name: 'Card-One', kind: 'credit_card', instrument_match: 'XXXX2222' },
      { name: 'unknown', kind: 'other' },
    ],
    categories: ['Food', 'Bank', 'Shopping', 'Debt', 'Utilities'],
    debts: [{ name: 'Home Appliance EMI', total: 24000, completed: false }],
    recurring: [
      {
        name: 'Cloud Music',
        kind: 'subscription',
        amount: 149,
        cadence: 'monthly',
        status: 'active',
      },
    ],
    rules: [],
    snapshots: [],
    presets: [
      {
        label: 'Grocery Order',
        type: 'expense',
        name: 'Quick Groceries',
        category: 'Shopping',
        account: 'Main-Bank',
        notes: 'weekly basket',
        tags: ['essentials'],
      },
      {
        label: 'Card Bill Payment',
        type: 'transfer',
        name: 'Card Bill',
        category: 'Bank',
        account: 'Main-Bank',
        to_account: 'Card-One',
      },
      {
        label: 'Monthly Salary',
        type: 'income',
        name: 'Salary',
        category: 'Bank',
        account: 'Main-Bank',
        source: 'Acme Corp',
        amount: 50000,
      },
      {
        label: 'EMI Installment',
        type: 'expense',
        name: 'Appliance EMI',
        category: 'Debt',
        account: 'Main-Bank',
        debt: 'Home Appliance EMI',
        amount: 2000,
      },
      {
        label: 'Music Sub',
        type: 'expense',
        name: 'Cloud Music',
        category: 'Utilities',
        account: 'Card-One',
        recurring: 'Cloud Music',
        amount: 149,
      },
    ],
    transactions: [],
  };
}

describe('Quick-add presets serialization, validation, and account propagation', () => {
  it('round-trips presets losslessly through zip (_config/presets.md) and Excel (Presets sheet)', async () => {
    const ds = makePresetDataset();

    const zipBytes = await datasetToZipBytes(ds, 'everything');
    const fromZip = await zipBytesToDataset(zipBytes);
    expect(fromZip.presets).toEqual(ds.presets);
    expect(fromZip.presets?.[0].amount).toBeUndefined();
    expect(fromZip.presets?.[0].tags).toEqual(['essentials']);
    expect(fromZip.presets?.[1].to_account).toBe('Card-One');
    expect(fromZip.presets?.[3].debt).toBe('Home Appliance EMI');
    expect(fromZip.presets?.[4].recurring).toBe('Cloud Music');

    const xlsxBytes = await datasetToXlsxBytes(ds, 'everything');
    const fromXlsx = await xlsxBytesToDataset(xlsxBytes);
    expect(fromXlsx.presets).toEqual(ds.presets);
    expect(fromXlsx.presets?.[0].amount).toBeUndefined();
    expect(fromXlsx.presets?.[2].amount).toBe(50000);
  });

  it('validates missing references cleanly without dropping or crashing', () => {
    const ds = makePresetDataset();
    const broken: TransactionPreset = {
      label: 'Stale Preset',
      type: 'transfer',
      category: 'DeletedCat',
      account: 'GhostBank',
      to_account: 'GhostCard',
      debt: 'OldLoan',
      recurring: 'OldSub',
    };

    const warnings = validatePreset(broken, ds);
    expect(warnings).toEqual([
      'Missing account: GhostBank',
      'Missing to_account: GhostCard',
      'Missing category: DeletedCat',
      'Missing debt: OldLoan',
      'Missing recurring: OldSub',
    ]);
    expect(validatePreset(ds.presets![0], ds)).toEqual([]);
  });

  it('updates preset account and to_account on rename, merge, and delete', () => {
    const ds = makePresetDataset();

    const renamed = renameAccount(ds, 'Card-One', {
      name: 'Primary-Card',
      kind: 'credit_card',
      instrument_match: 'XXXX2222',
    }).dataset;
    expect(renamed.presets?.find((p) => p.label === 'Card Bill Payment')?.to_account).toBe(
      'Primary-Card'
    );
    expect(renamed.presets?.find((p) => p.label === 'Music Sub')?.account).toBe('Primary-Card');

    const merged = mergeAccounts(renamed, 'Primary-Card', 'Main-Bank').dataset;
    expect(merged.presets?.find((p) => p.label === 'Card Bill Payment')?.to_account).toBe(
      'Main-Bank'
    );
    expect(merged.presets?.find((p) => p.label === 'Music Sub')?.account).toBe('Main-Bank');

    const deleted = deleteAccount(merged, 'Main-Bank', 'unknown').dataset;
    expect(deleted.presets?.find((p) => p.label === 'Grocery Order')?.account).toBe('unknown');
    expect(deleted.presets?.find((p) => p.label === 'Card Bill Payment')?.to_account).toBe('unknown');
  });

  it('builds a preset from an existing transaction defaulting to everything except amount and extra tags only', () => {
    const tx: Transaction = {
      id: 'tx-src',
      tags: ['finance', 'expense', 'debt', 'custom-tag'],
      date: '2026-11-15',
      amount: 1250,
      type: 'expense',
      name: 'EMI Charge',
      category: 'Debt',
      account: 'Main-Bank',
      debt: 'Home Appliance EMI',
      origin: 'phonepe',
      status: 'confirmed',
      notes: 'auto debit',
    };

    expect(extractPresetExtraTags(tx.tags)).toEqual(['custom-tag']);
    const defaults = getDefaultPresetFieldSelection(tx);
    expect(defaults.amount).toBe(false);
    expect(defaults.name).toBe(true);
    expect(defaults.debt).toBe(true);
    expect(defaults.tags).toBe(true);

    const preset = buildPresetFromTransaction(tx, 'EMI Quick', defaults);
    expect(preset).toEqual({
      label: 'EMI Quick',
      type: 'expense',
      name: 'EMI Charge',
      category: 'Debt',
      account: 'Main-Bank',
      debt: 'Home Appliance EMI',
      notes: 'auto debit',
      tags: ['custom-tag'],
    });
    expect(preset.amount).toBeUndefined();

    // Verify creating a manual tx from this preset sets default tags + extra tags cleanly
    const builtTags = buildTransactionTags({
      type: preset.type ?? 'expense',
      debt: preset.debt,
      recurring: preset.recurring,
      tags: preset.tags,
    });
    expect(builtTags).toEqual(['finance', 'expense', 'debt', 'custom-tag']);
  });
});
