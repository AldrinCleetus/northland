import { Account, Dataset, Snapshot, Transaction, TransactionPreset } from './types';
import { buildTransactionTags } from './markdown';

function reassignPresetsAccount(
  presets: TransactionPreset[] | undefined,
  fromName: string,
  toName: string
): TransactionPreset[] | undefined {
  if (!presets) return undefined;
  return presets.map((p) => ({
    ...p,
    ...(p.account === fromName ? { account: toName } : {}),
    ...(p.to_account === fromName ? { to_account: toName } : {}),
  }));
}

export interface MergePreview {
  sourceName: string;
  targetName: string;
  txSourceCount: number;
  txDestCount: number;
  selfTransferCount: number;
  snapshotCount: number;
  snapshotConflictDates: string[];
  rulesCount: number;
}

export interface DeletePreview {
  accountName: string;
  txCount: number;
  snapshotCount: number;
  rulesCount: number;
}

export interface AccountMutationResult {
  dataset: Dataset;
  changedTxnIds: string[];
}

export function previewMergeAccount(
  dataset: Dataset,
  sourceName: string,
  targetName: string
): MergePreview {
  let txSourceCount = 0;
  let txDestCount = 0;
  let selfTransferCount = 0;

  for (const tx of dataset.transactions) {
    const srcMatches = tx.account === sourceName;
    const dstMatches = tx.to_account === sourceName;
    if (srcMatches) txSourceCount++;
    if (dstMatches) txDestCount++;
    if (
      tx.type === 'transfer' &&
      ((tx.account === sourceName && tx.to_account === targetName) ||
        (tx.account === targetName && tx.to_account === sourceName) ||
        (tx.account === sourceName && tx.to_account === sourceName))
    ) {
      selfTransferCount++;
    }
  }

  const targetSnapDates = new Set(
    dataset.snapshots.filter((s) => s.account === targetName).map((s) => s.date)
  );
  const sourceSnaps = dataset.snapshots.filter((s) => s.account === sourceName);
  const snapshotConflictDates = sourceSnaps
    .filter((s) => targetSnapDates.has(s.date))
    .map((s) => s.date);

  const rulesCount = dataset.rules.filter(
    (r) => r.account === sourceName || r.to_account === sourceName
  ).length;

  return {
    sourceName,
    targetName,
    txSourceCount,
    txDestCount,
    selfTransferCount,
    snapshotCount: sourceSnaps.length,
    snapshotConflictDates,
    rulesCount,
  };
}

export function renameAccount(
  dataset: Dataset,
  oldName: string,
  updatedAccount: Account
): AccountMutationResult {
  const newName = updatedAccount.name.trim();
  if (!newName) {
    return { dataset, changedTxnIds: [] };
  }

  const changedTxnIds: string[] = [];
  const nextAccounts = dataset.accounts.map((a) =>
    a.name === oldName ? { ...updatedAccount, name: newName } : a
  );

  if (oldName === newName) {
    return {
      dataset: { ...dataset, accounts: nextAccounts },
      changedTxnIds: [],
    };
  }

  const nextTransactions = dataset.transactions.map((tx) => {
    const matchAcc = tx.account === oldName;
    const matchTo = tx.to_account === oldName;
    if (!matchAcc && !matchTo) return tx;
    changedTxnIds.push(tx.id);
    return {
      ...tx,
      account: matchAcc ? newName : tx.account,
      to_account: matchTo ? newName : tx.to_account,
    };
  });

  const nextSnapshots = dataset.snapshots.map((s) =>
    s.account === oldName ? { ...s, account: newName } : s
  );

  const nextRules = dataset.rules.map((r) => ({
    ...r,
    account: r.account === oldName ? newName : r.account,
    to_account: r.to_account === oldName ? newName : r.to_account,
  }));

  const nextPresets = reassignPresetsAccount(dataset.presets, oldName, newName);

  return {
    dataset: {
      ...dataset,
      accounts: nextAccounts,
      transactions: nextTransactions,
      snapshots: nextSnapshots,
      rules: nextRules,
      ...(nextPresets ? { presets: nextPresets } : {}),
    },
    changedTxnIds,
  };
}

export function combineInstrumentMatch(targetMatch?: string, sourceMatch?: string): string | undefined {
  const t = targetMatch?.trim() ?? '';
  const s = sourceMatch?.trim() ?? '';
  if (!t && !s) return undefined;
  if (!t) return s;
  if (!s) return t;
  const parts = new Set(
    [...t.split('|'), ...s.split('|')].map((p) => p.trim()).filter(Boolean)
  );
  return Array.from(parts).join('|');
}

export function mergeAccounts(
  dataset: Dataset,
  sourceName: string,
  targetName: string
): AccountMutationResult {
  if (!sourceName || !targetName || sourceName === targetName) {
    return { dataset, changedTxnIds: [] };
  }

  const sourceAcc = dataset.accounts.find((a) => a.name === sourceName);
  const changedTxnIds: string[] = [];

  const nextAccounts = dataset.accounts
    .filter((a) => a.name !== sourceName)
    .map((a) =>
      a.name === targetName
        ? {
            ...a,
            instrument_match: combineInstrumentMatch(a.instrument_match, sourceAcc?.instrument_match),
          }
        : a
    );

  const nextTransactions = dataset.transactions.map((tx) => {
    const matchAcc = tx.account === sourceName;
    const matchTo = tx.to_account === sourceName;
    if (!matchAcc && !matchTo) return tx;
    changedTxnIds.push(tx.id);

    const newAcc = matchAcc ? targetName : tx.account;
    const newTo = matchTo ? targetName : tx.to_account;
    const isSelfAfterMerge = tx.type === 'transfer' && newAcc === targetName && newTo === targetName;
    const clearedReviewReason =
      !isSelfAfterMerge &&
      newAcc !== 'unknown' &&
      (tx.reviewReason === 'unknown_account' || tx.reviewReason === 'ambiguous_account')
        ? undefined
        : tx.reviewReason;

    const updated: Transaction = {
      ...tx,
      account: newAcc,
      to_account: newTo,
      reviewReason: isSelfAfterMerge ? 'self_transfer_after_merge' : clearedReviewReason,
      ...(isSelfAfterMerge ? { status: 'review' as const } : {}),
    };
    updated.tags = buildTransactionTags(updated);
    return updated;
  });

  // Snapshot conflicts: keep target's snapshot on the same date, discard source's
  const targetDates = new Set(
    dataset.snapshots.filter((s) => s.account === targetName).map((s) => s.date)
  );
  const nextSnapshots: Snapshot[] = [];
  for (const s of dataset.snapshots) {
    if (s.account === sourceName) {
      if (!targetDates.has(s.date)) {
        nextSnapshots.push({ ...s, account: targetName });
      }
    } else {
      nextSnapshots.push(s);
    }
  }

  const nextRules = dataset.rules.map((r) => ({
    ...r,
    account: r.account === sourceName ? targetName : r.account,
    to_account: r.to_account === sourceName ? targetName : r.to_account,
  }));

  const nextPresets = reassignPresetsAccount(dataset.presets, sourceName, targetName);

  return {
    dataset: {
      ...dataset,
      accounts: nextAccounts,
      transactions: nextTransactions,
      snapshots: nextSnapshots,
      rules: nextRules,
      ...(nextPresets ? { presets: nextPresets } : {}),
    },
    changedTxnIds,
  };
}

export function previewDeleteAccount(dataset: Dataset, accountName: string): DeletePreview {
  const txCount = dataset.transactions.filter(
    (tx) => tx.account === accountName || tx.to_account === accountName
  ).length;
  const snapshotCount = dataset.snapshots.filter((s) => s.account === accountName).length;
  const rulesCount = dataset.rules.filter(
    (r) => r.account === accountName || r.to_account === accountName
  ).length;
  return { accountName, txCount, snapshotCount, rulesCount };
}

export function deleteAccount(
  dataset: Dataset,
  accountName: string,
  reassignTo?: string
): AccountMutationResult {
  const preview = previewDeleteAccount(dataset, accountName);
  const target = reassignTo?.trim();
  if ((preview.txCount > 0 || preview.rulesCount > 0) && (!target || target === accountName)) {
    throw new Error('Must select a target account to reassign transactions/rules before deleting.');
  }

  let nextAccounts = dataset.accounts.filter((a) => a.name !== accountName);
  if (target === 'unknown' && !nextAccounts.some((a) => a.name === 'unknown')) {
    nextAccounts = [...nextAccounts, { name: 'unknown', kind: 'other' }];
  }

  const changedTxnIds: string[] = [];
  const nextTransactions = dataset.transactions.map((tx) => {
    const matchAcc = tx.account === accountName;
    const matchTo = tx.to_account === accountName;
    if (!matchAcc && !matchTo) return tx;
    changedTxnIds.push(tx.id);

    const newAcc = matchAcc ? target! : tx.account;
    const newTo = matchTo ? target! : tx.to_account;
    const isSelfAfter = tx.type === 'transfer' && newAcc === target && newTo === target;
    const clearedReviewReason =
      !isSelfAfter &&
      newAcc !== 'unknown' &&
      (tx.reviewReason === 'unknown_account' || tx.reviewReason === 'ambiguous_account')
        ? undefined
        : tx.reviewReason;
    const updated: Transaction = {
      ...tx,
      account: newAcc,
      to_account: newTo,
      reviewReason: isSelfAfter ? 'self_transfer_after_merge' : clearedReviewReason,
      ...(isSelfAfter ? { status: 'review' as const } : {}),
    };
    updated.tags = buildTransactionTags(updated);
    return updated;
  });

  const nextSnapshots = dataset.snapshots.filter((s) => s.account !== accountName);
  const nextRules = dataset.rules.map((r) => ({
    ...r,
    account: r.account === accountName && target ? target : r.account,
    to_account: r.to_account === accountName && target ? target : r.to_account,
  }));

  const nextPresets = target
    ? reassignPresetsAccount(dataset.presets, accountName, target)
    : dataset.presets;

  return {
    dataset: {
      ...dataset,
      accounts: nextAccounts,
      transactions: nextTransactions,
      snapshots: nextSnapshots,
      rules: nextRules,
      ...(nextPresets ? { presets: nextPresets } : {}),
    },
    changedTxnIds,
  };
}

export function bulkMoveTransactionsAccount(
  dataset: Dataset,
  txIds: Set<string>,
  fromAccount: string | undefined,
  targetAccount: string
): AccountMutationResult {
  const changedTxnIds: string[] = [];
  const nextTransactions = dataset.transactions.map((tx) => {
    if (!txIds.has(tx.id)) return tx;
    if (fromAccount && tx.account !== fromAccount && tx.to_account !== fromAccount) {
      return tx;
    }
    const moveSrc = !fromAccount || tx.account === fromAccount;
    const moveDst = Boolean(fromAccount && tx.to_account === fromAccount);
    if (!moveSrc && !moveDst) return tx;

    const newAcc = moveSrc ? targetAccount : tx.account;
    const newTo = moveDst ? targetAccount : tx.to_account;
    if (newAcc === tx.account && newTo === tx.to_account) return tx;

    changedTxnIds.push(tx.id);
    const isSelf = tx.type === 'transfer' && newAcc === newTo && Boolean(newTo);
    const clearedReviewReason =
      !isSelf &&
      newAcc !== 'unknown' &&
      (tx.reviewReason === 'unknown_account' || tx.reviewReason === 'ambiguous_account')
        ? undefined
        : tx.reviewReason;
    const updated: Transaction = {
      ...tx,
      account: newAcc,
      to_account: newTo,
      reviewReason: isSelf ? 'self_transfer_after_merge' : clearedReviewReason,
      ...(isSelf ? { status: 'review' as const } : {}),
    };
    updated.tags = buildTransactionTags(updated);
    return updated;
  });

  return {
    dataset: { ...dataset, transactions: nextTransactions },
    changedTxnIds,
  };
}
