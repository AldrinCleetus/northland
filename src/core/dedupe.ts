import { Account, Transaction } from './types';
import { buildTransactionTags } from './markdown';
import { cleanInstrumentPrefixes, matchAccountInstrument } from './rules';

export interface DedupeResult {
  newRows: Transaction[];
  skippedDuplicates: Transaction[];
  possibleDuplicates: Transaction[]; // no-ID existing rows matched on date + amount -> sent to review
}

export interface DualLegPairingResult {
  incoming: Transaction[];
  updatedExisting: Transaction[];
  removedExistingIds: Set<string>;
  mergedCount: number;
  ambiguousCount: number;
}

type Direction = 'debit' | 'credit';

function getDirection(tx: Pick<Transaction, 'type'>): Direction {
  return tx.type === 'income' || tx.type === 'refund' ? 'credit' : 'debit';
}

/**
 * Normalize UTR for dedupe keys only: trim and strip leading zeros (keep "0" if all zeros).
 * Never alters the stored `tx.utr` field.
 */
export function normalizeUtrForDedupe(utr: string): string {
  const stripped = utr.trim().replace(/^0+/, '');
  return stripped.length > 0 ? stripped : '0';
}

/**
 * Direction-aware dedupe keys so a DEBIT and CREDIT sharing the same UTR
 * are never treated as duplicates of each other, while re-importing a merged
 * transfer skips BOTH the debit leg and any `paired_ids` from the dropped credit leg.
 */
export function getDirectionalDedupeKeys(
  tx: Pick<Transaction, 'utr' | 'origin' | 'txn_id' | 'type' | 'paired_ids'>
): string[] {
  const keys: string[] = [];
  const dir = getDirection(tx);
  if (tx.utr && tx.utr.trim()) {
    keys.push(`utr:${dir}:${normalizeUtrForDedupe(tx.utr)}`);
  }
  if (tx.txn_id && tx.txn_id.trim()) {
    keys.push(`id:${dir}:${tx.origin}:${tx.txn_id.trim()}`);
  }
  if (tx.paired_ids && tx.paired_ids.length > 0) {
    for (const pid of tx.paired_ids) {
      const clean = pid.trim();
      if (!clean) continue;
      if (clean.startsWith('utr:')) {
        keys.push(`utr:credit:${normalizeUtrForDedupe(clean.slice(4))}`);
      } else if (clean.startsWith('txnid:')) {
        keys.push(`id:credit:${clean.slice(6)}`);
      } else {
        keys.push(`paired:${clean}`);
      }
    }
  }
  return keys;
}

/**
 * Legacy helper returning the primary direction-less key for callers/tests.
 */
export function getDedupeKeys(tx: Pick<Transaction, 'utr' | 'origin' | 'txn_id'>): string[] {
  const keys: string[] = [];
  if (tx.utr && tx.utr.trim()) {
    keys.push(`utr:${normalizeUtrForDedupe(tx.utr)}`);
  }
  if (tx.txn_id && tx.txn_id.trim()) {
    keys.push(`id:${tx.origin}:${tx.txn_id.trim()}`);
  }
  return keys;
}

export function getDedupeKey(tx: Pick<Transaction, 'utr' | 'origin' | 'txn_id'>): string | null {
  const keys = getDedupeKeys(tx);
  return keys[0] ?? null;
}

/**
 * Deduplicate incoming statement rows against an existing dataset:
 * 1. Exact direction-aware ID match (`utr` or `origin + txn_id`, plus `paired_ids` from merged transfers): skipped.
 * 2. Rows in existing dataset with NO ID (`utr` and `txn_id` absent, e.g. Notion/manual rows)
 *    that match an incoming row on `date` and `amount` are flagged as `possible_duplicate`
 *    and sent to the review queue (never silently dropped or silently imported).
 */
export function dedupeIncomingTransactions(
  existing: Transaction[],
  incoming: Transaction[]
): DedupeResult {
  const existingKeys = new Set<string>();
  const noIdByDateAmount = new Map<string, Transaction[]>();

  for (const tx of existing) {
    const keys = getDirectionalDedupeKeys(tx);
    if (keys.length > 0) {
      keys.forEach((k) => existingKeys.add(k));
    } else {
      const dir = getDirection(tx);
      const daKey = `${dir}|${tx.date}|${Math.round(tx.amount * 100)}`;
      const list = noIdByDateAmount.get(daKey) ?? [];
      list.push(tx);
      noIdByDateAmount.set(daKey, list);
    }
  }

  const seenIncomingKeys = new Set<string>();
  const newRows: Transaction[] = [];
  const skippedDuplicates: Transaction[] = [];
  const possibleDuplicates: Transaction[] = [];

  for (const tx of incoming) {
    const keys = getDirectionalDedupeKeys(tx);
    if (keys.length > 0) {
      if (keys.some((k) => existingKeys.has(k) || seenIncomingKeys.has(k))) {
        skippedDuplicates.push(tx);
        continue;
      }
      keys.forEach((k) => seenIncomingKeys.add(k));
    }

    const dir = getDirection(tx);
    const daKey = `${dir}|${tx.date}|${Math.round(tx.amount * 100)}`;
    const matchedNoId = noIdByDateAmount.get(daKey);
    if (matchedNoId && matchedNoId.length > 0) {
      const firstMatch = matchedNoId[0];
      possibleDuplicates.push({
        ...tx,
        status: 'review',
        reviewReason: 'possible_duplicate',
        possibleDuplicateOf: `${firstMatch.name} (${firstMatch.date}, ₹${firstMatch.amount})`,
      });
      continue;
    }

    newRows.push(tx);
  }

  return { newRows, skippedDuplicates, possibleDuplicates };
}

function buildPairedIdentifiers(credit: Transaction): string[] {
  const ids: string[] = [];
  if (credit.utr && credit.utr.trim()) ids.push(`utr:${credit.utr.trim()}`);
  if (credit.txn_id && credit.txn_id.trim()) {
    ids.push(`txnid:${credit.origin}:${credit.txn_id.trim()}`);
  }
  if (ids.length === 0) ids.push(credit.id);
  return ids;
}

function parseMinutesUtc(date: string, time?: string): number | null {
  if (!time || !/^\d{1,2}:\d{2}$/.test(time.trim())) return null;
  const ms = Date.parse(`${date}T${time.trim().padStart(5, '0')}:00Z`);
  return Number.isFinite(ms) ? ms / 60000 : null;
}

function timestampsCompatible(a: Transaction, b: Transaction): boolean {
  const ta = parseMinutesUtc(a.date, a.time);
  const tb = parseMinutesUtc(b.date, b.time);
  if (ta !== null && tb !== null) {
    return Math.abs(ta - tb) <= 10;
  }
  return a.date === b.date;
}

function isAlreadyMergedTransfer(tx: Transaction): boolean {
  return Boolean(tx.paired_ids && tx.paired_ids.length > 0) || (tx.type === 'transfer' && Boolean(tx.to_account));
}

/**
 * Pair DEBIT and CREDIT legs into ONE transfer row before merchant rules run.
 * Conditions:
 * - Equal amount
 * - Opposite direction (DEBIT + CREDIT)
 * - Different accounts, both resolving to configured accounts (not 'unknown')
 * - Timestamps within 10 minutes (when both have time) or same date (otherwise)
 * - Neither leg is already part of a merged transfer
 * If a leg has >1 eligible partner, do NOT merge; mark all ambiguous candidates as `ambiguous_transfer_pair` in review.
 */
export function pairDualLegTransfers(
  existing: Transaction[],
  incoming: Transaction[],
  accounts: Account[]
): DualLegPairingResult {
  const configured = new Set(
    accounts.map((a) => a.name).filter((n) => n && n !== 'unknown')
  );

  // Resolve instrument -> configured account on incoming rows without modifying merchant rules yet
  const resolvedIncoming: Transaction[] = incoming.map((tx) => {
    const rawInstr = tx.instrument
      ? cleanInstrumentPrefixes(tx.instrument)
      : tx.account !== 'unknown'
        ? cleanInstrumentPrefixes(tx.account)
        : undefined;
    const mapped = matchAccountInstrument(tx.account, accounts);
    return {
      ...tx,
      account: mapped,
      instrument: rawInstr || undefined,
    };
  });

  interface Node {
    source: 'incoming' | 'existing';
    idx: number;
    tx: Transaction;
    dir: Direction;
  }

  const debits: Node[] = [];
  const credits: Node[] = [];

  const pushIfEligible = (source: 'incoming' | 'existing', idx: number, tx: Transaction) => {
    if (isAlreadyMergedTransfer(tx)) return;
    if (!configured.has(tx.account)) return;
    if (tx.type === 'expense' || (tx.type === 'transfer' && !tx.to_account)) {
      debits.push({ source, idx, tx, dir: 'debit' });
    } else if (tx.type === 'income') {
      credits.push({ source, idx, tx, dir: 'credit' });
    }
  };

  resolvedIncoming.forEach((tx, idx) => pushIfEligible('incoming', idx, tx));
  existing.forEach((tx, idx) => pushIfEligible('existing', idx, tx));

  const debitEdges = new Map<Node, Node[]>();
  const creditEdges = new Map<Node, Node[]>();

  for (const d of debits) {
    for (const c of credits) {
      // Must involve at least one incoming transaction so we don't touch unrelated historical rows
      if (d.source === 'existing' && c.source === 'existing') continue;
      if (Math.abs(d.tx.amount - c.tx.amount) > 0.001) continue;
      if (d.tx.account === c.tx.account) continue;
      if (!timestampsCompatible(d.tx, c.tx)) continue;

      const dList = debitEdges.get(d) ?? [];
      dList.push(c);
      debitEdges.set(d, dList);

      const cList = creditEdges.get(c) ?? [];
      cList.push(d);
      creditEdges.set(c, cList);
    }
  }

  const ambiguousDebits = new Set<Node>();
  const ambiguousCredits = new Set<Node>();
  const mergedPairs: Array<{ debit: Node; credit: Node }> = [];

  for (const [d, cList] of debitEdges.entries()) {
    if (cList.length > 1) {
      ambiguousDebits.add(d);
      cList.forEach((c) => ambiguousCredits.add(c));
      continue;
    }
    const c = cList[0];
    const dList = creditEdges.get(c) ?? [];
    if (dList.length > 1) {
      ambiguousCredits.add(c);
      dList.forEach((dd) => ambiguousDebits.add(dd));
      continue;
    }
    mergedPairs.push({ debit: d, credit: c });
  }

  const droppedIncomingIdx = new Set<number>();
  const removedExistingIds = new Set<string>();
  const updatedExistingMap = new Map<string, Transaction>();

  const buildMerged = (debitTx: Transaction, creditTx: Transaction): Transaction => {
    const hasPossibleDup =
      debitTx.reviewReason === 'possible_duplicate' ||
      creditTx.reviewReason === 'possible_duplicate';
    const merged: Transaction = {
      ...debitTx,
      type: 'transfer',
      name: `Transfer to ${creditTx.account}`,
      category: 'Bank',
      account: debitTx.account,
      to_account: creditTx.account,
      paired_ids: buildPairedIdentifiers(creditTx),
      status: hasPossibleDup ? 'review' : 'auto',
      reviewReason: hasPossibleDup ? 'possible_duplicate' : undefined,
      possibleDuplicateOf:
        debitTx.possibleDuplicateOf || creditTx.possibleDuplicateOf,
    };
    merged.tags = buildTransactionTags(merged);
    return merged;
  };

  for (const { debit, credit } of mergedPairs) {
    const merged = buildMerged(debit.tx, credit.tx);
    if (debit.source === 'incoming') {
      resolvedIncoming[debit.idx] = merged;
    } else {
      updatedExistingMap.set(debit.tx.id, merged);
    }

    if (credit.source === 'incoming') {
      droppedIncomingIdx.add(credit.idx);
    } else {
      removedExistingIds.add(credit.tx.id);
    }
  }

  for (const d of ambiguousDebits) {
    const flagged: Transaction = {
      ...d.tx,
      status: 'review',
      reviewReason: 'ambiguous_transfer_pair',
    };
    if (d.source === 'incoming') {
      resolvedIncoming[d.idx] = flagged;
    } else {
      updatedExistingMap.set(d.tx.id, flagged);
    }
  }

  for (const c of ambiguousCredits) {
    const flagged: Transaction = {
      ...c.tx,
      status: 'review',
      reviewReason: 'ambiguous_transfer_pair',
    };
    if (c.source === 'incoming') {
      resolvedIncoming[c.idx] = flagged;
    } else {
      updatedExistingMap.set(c.tx.id, flagged);
    }
  }

  const finalIncoming = resolvedIncoming.filter((_, idx) => !droppedIncomingIdx.has(idx));

  return {
    incoming: finalIncoming,
    updatedExisting: Array.from(updatedExistingMap.values()),
    removedExistingIds,
    mergedCount: mergedPairs.length,
    ambiguousCount: ambiguousDebits.size + ambiguousCredits.size,
  };
}
