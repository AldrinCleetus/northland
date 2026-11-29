import React, { useMemo, useState } from 'react';
import {
  Account,
  applyRulesToReviewRows,
  applyRulesToTransaction,
  buildDebtTags,
  buildRecurringTags,
  buildRuleFromTransaction,
  buildTransactionTags,
  bulkMoveTransactionsAccount,
  computeDebtPayoffTimeline,
  computeDebtSummaries,
  computeInsightsData,
  computeOverviewInsights,
  computeRecurringInsights,
  computeRecurringSummaries,
  computeWealthDistribution,
  computeWealthTimeline,
  countRangeMonths,
  createDefaultTransactionFilters,
  Dataset,
  DatasetFormat,
  datasetToXlsxBytes,
  datasetToZipBytes,
  DateRange,
  Debt,
  dedupeIncomingTransactions,
  DEFAULT_RECURRING_SEED,
  DEFAULT_SEED_RULES,
  deleteAccount,
  detectRecurringCandidates,
  ExportMode,
  filterAndSortTransactions,
  mergeAccounts,
  pairDualLegTransfers,
  parseStatementFile,
  queuePhonePeForReview,
  RecurringEntry,
  renameAccount,
  resolveTransferTargetByDigits,
  Rule,
  SessionChanges,
  Snapshot,
  SortDirection,
  todayIso,
  Transaction,
  TransactionFilterState,
  TransactionPreset,
  TransactionSortField,
  UnsupportedAdapterError,
  xlsxBytesToDataset,
  zipBytesToDataset,
} from '../core';
import { ImportExportBar } from './components/ImportExportBar';
import { OverviewStats } from './components/OverviewStats';
import { InsightsView } from './components/InsightsView';
import { ReviewQueue } from './components/ReviewQueue';
import { NewTransactionInput, TransactionsTable } from './components/TransactionsTable';
import { RulesView } from './components/RulesView';
import { SavePresetModal } from './components/SavePresetModal';
import { RecurringView } from './components/RecurringView';
import { DebtsView } from './components/DebtsView';
import { WealthView } from './components/WealthView';

type TabId =
  | 'overview'
  | 'insights'
  | 'review'
  | 'transactions'
  | 'rules'
  | 'recurring'
  | 'debts'
  | 'wealth';

function createEmptyDataset(): Dataset {
  return {
    transactions: [],
    accounts: [
      { name: 'HDFC-UPI', kind: 'bank', instrument_match: 'HDFC|UPI' },
      { name: 'unknown', kind: 'other' },
    ],
    categories: [
      'Apparel',
      'Bank',
      'Debt',
      'Digital Assets and Services',
      'Education',
      'Electronics',
      'Entertainment',
      'EV Charging',
      'Family',
      'Food',
      'Furniture',
      'Gamble',
      'Gaming',
      'Health',
      'Income',
      'Lending',
      'Savings',
      'Shopping',
      'Stocks',
      'Transport',
      'Unaccounted',
      'Utilities',
    ],
    debts: [],
    recurring: DEFAULT_RECURRING_SEED.map((r) => ({ ...r, tags: buildRecurringTags(r.tags) })),
    rules: [...DEFAULT_SEED_RULES],
    snapshots: [],
    presets: [],
  };
}

function emptySessionChanges(): SessionChanges {
  return {
    addedTxnIds: new Set(),
    updatedTxnIds: new Set(),
    addedDebtNames: new Set(),
    updatedDebtNames: new Set(),
    addedRecurringNames: new Set(),
    updatedRecurringNames: new Set(),
    configChanged: false,
  };
}

function matchPattern(pattern: string, text: string): boolean {
  try {
    return new RegExp(pattern, 'i').test(text);
  } catch {
    return text.toLowerCase().includes(pattern.toLowerCase());
  }
}

export const App: React.FC = () => {
  const [dataset, setDataset] = useState<Dataset>(createEmptyDataset);
  const [datasetLoaded, setDatasetLoaded] = useState(false);
  const [datasetFormat, setDatasetFormat] = useState<DatasetFormat>('zip');
  const [exportMode, setExportMode] = useState<ExportMode>('new_only');
  const [changes, setChanges] = useState<SessionChanges>(emptySessionChanges);
  const [skippedDuplicatesCount, setSkippedDuplicatesCount] = useState(0);

  const [activeTab, setActiveTab] = useState<TabId>('overview');
  const [banner, setBanner] = useState<{ kind: 'info' | 'warn' | 'error'; text: string } | null>(
    null
  );

  const [datePreset, setDatePreset] = useState('all');
  const [dateRange, setDateRange] = useState<DateRange>({});
  const [comparePrevious, setComparePrevious] = useState(false);
  const [reviewReasonRequest, setReviewReasonRequest] = useState<
    { reason: string; seq: number } | undefined
  >(undefined);
  const [recurringDraft, setRecurringDraft] = useState<Partial<RecurringEntry> | null>(null);
  const [savingPresetTx, setSavingPresetTx] = useState<Transaction | null>(null);

  // Persistent Transactions tab filter/sort/pagination state
  const [txFilters, setTxFilters] = useState<TransactionFilterState>(createDefaultTransactionFilters);
  const [txSortField, setTxSortField] = useState<TransactionSortField>('date');
  const [txSortDir, setTxSortDir] = useState<SortDirection>('desc');
  const [txPage, setTxPage] = useState(1);
  const [txPageSize, setTxPageSize] = useState(50);

  // Single-step account undo + existing-note change tracking
  const [accountUndo, setAccountUndo] = useState<{
    label: string;
    dataset: Dataset;
    changes: SessionChanges;
    accountEditedNotesCount: number;
  } | null>(null);
  const [accountEditedNotesCount, setAccountEditedNotesCount] = useState(0);

  const handleLoadDatasetFile = async (file: File) => {
    try {
      const buf = new Uint8Array(await file.arrayBuffer());
      const lower = file.name.toLowerCase();
      let loaded: Dataset;
      let fmt: DatasetFormat;
      if (lower.endsWith('.xlsx')) {
        loaded = await xlsxBytesToDataset(buf);
        fmt = 'xlsx';
      } else {
        loaded = await zipBytesToDataset(buf);
        fmt = 'zip';
      }
      if (!loaded.categories.some((c) => c.toLowerCase() === 'income')) {
        loaded = {
          ...loaded,
          categories: [...loaded.categories, 'Income'].sort((a, b) => a.localeCompare(b)),
        };
      }
      setDataset(loaded);
      setDatasetLoaded(true);
      setDatasetFormat(fmt);
      setExportMode(fmt === 'zip' ? 'new_only' : 'everything');
      setChanges(emptySessionChanges());
      setSkippedDuplicatesCount(0);
      setAccountUndo(null);
      setAccountEditedNotesCount(0);
      setBanner({
        kind: 'info',
        text: `Loaded ${loaded.transactions.length} transactions, ${loaded.debts.length} debts, ${loaded.recurring.length} recurring entries from ${file.name}.`,
      });
    } catch (err) {
      setBanner({
        kind: 'error',
        text: `Failed to load dataset "${file.name}": ${err instanceof Error ? err.message : String(err)}`,
      });
    }
  };

  const handleImportStatementFile = async (
    file: File,
    originOverride?: 'phonepe' | 'gpay'
  ) => {
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const parsed = await parseStatementFile({ fileName: file.name, bytes }, originOverride);

      if (parsed.warnings.length > 0 && parsed.transactions.length === 0) {
        setBanner({ kind: 'error', text: parsed.warnings.join(' ') });
        return;
      }

      const deduped = dedupeIncomingTransactions(dataset.transactions, parsed.transactions);
      const paired = pairDualLegTransfers(
        dataset.transactions,
        [...deduped.newRows, ...deduped.possibleDuplicates],
        dataset.accounts
      );

      const ruleCtx = {
        rules: dataset.rules,
        accounts: dataset.accounts,
        recurring: dataset.recurring,
      };

      const processedNew = paired.incoming
        .map((tx) => applyRulesToTransaction(tx, ruleCtx))
        .map(queuePhonePeForReview);
      const updatedExistingMap = new Map(paired.updatedExisting.map((t) => [t.id, t]));

      setDataset((prev) => ({
        ...prev,
        transactions: [
          ...prev.transactions
            .filter((t) => !paired.removedExistingIds.has(t.id))
            .map((t) => updatedExistingMap.get(t.id) ?? t),
          ...processedNew,
        ],
      }));

      setChanges((prev) => {
        const added = new Set(prev.addedTxnIds);
        const updated = new Set(prev.updatedTxnIds);
        processedNew.forEach((t) => added.add(t.id));
        paired.updatedExisting.forEach((t) => {
          if (!added.has(t.id)) updated.add(t.id);
        });
        return { ...prev, addedTxnIds: added, updatedTxnIds: updated };
      });
      setSkippedDuplicatesCount((c) => c + deduped.skippedDuplicates.length);

      const reviewCount =
        processedNew.filter((t) => t.status === 'review').length +
        paired.updatedExisting.filter((t) => t.status === 'review').length;
      const summaryLine = `Read ${parsed.totalRowsRead} rows · ${processedNew.length} new · ${deduped.skippedDuplicates.length} duplicates skipped · ${reviewCount} in review · ${parsed.skippedCashCount} cash skipped`;
      const extraNotes = [
        paired.mergedCount > 0 ? `${paired.mergedCount} dual-leg transfer(s) paired.` : '',
        paired.ambiguousCount > 0 ? `${paired.ambiguousCount} ambiguous pair(s) in review.` : '',
        deduped.possibleDuplicates.length > 0
          ? `${deduped.possibleDuplicates.length} possible duplicate(s) in review.`
          : '',
      ]
        .filter(Boolean)
        .join(' ');

      if (!datasetLoaded) {
        setDatasetLoaded(true);
        setBanner({
          kind: 'warn',
          text: `No existing data loaded — ${summaryLine}${extraNotes ? ` (${extraNotes})` : ''}`,
        });
      } else {
        setBanner({
          kind: 'info',
          text: `${summaryLine}${extraNotes ? ` (${extraNotes})` : ''}`,
        });
      }

      if (reviewCount > 0) {
        setActiveTab('review');
      }
    } catch (err) {
      if (err instanceof UnsupportedAdapterError) {
        setBanner({ kind: 'error', text: err.message });
      } else {
        setBanner({
          kind: 'error',
          text: `Statement import failed: ${err instanceof Error ? err.message : String(err)}`,
        });
      }
    }
  };

  const handleExport = async () => {
    try {
      const bytes =
        datasetFormat === 'zip'
          ? await datasetToZipBytes(dataset, exportMode, changes)
          : await datasetToXlsxBytes(dataset, exportMode, changes);

      const suffix = exportMode === 'new_only' ? '-new' : '';
      const filename = `Finance${suffix}.${datasetFormat}`;
      const mime =
        datasetFormat === 'zip'
          ? 'application/zip'
          : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

      const blob = new Blob([bytes as BlobPart], { type: mime });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);

      setAccountUndo(null);
      if (exportMode === 'everything') {
        setAccountEditedNotesCount(0);
      }

      setBanner({
        kind: 'info',
        text: `Exported ${filename} (${exportMode === 'new_only' ? 'new only' : 'everything'}).`,
      });
    } catch (err) {
      setBanner({
        kind: 'error',
        text: `Export failed: ${err instanceof Error ? err.message : String(err)}`,
      });
    }
  };

  const markTxnsUpdated = (ids: string[]) => {
    setChanges((prev) => {
      const next = new Set(prev.updatedTxnIds);
      let changed = false;
      for (const id of ids) {
        if (!prev.addedTxnIds.has(id) && !next.has(id)) {
          next.add(id);
          changed = true;
        }
      }
      return changed ? { ...prev, updatedTxnIds: next } : prev;
    });
  };

  const handleAddCustomTransaction = (input: NewTransactionInput) => {
    const rnd = Math.floor(Math.random() * 0xffffff)
      .toString(16)
      .padStart(6, '0');
    const id = `manual:${input.date}:${Date.now()}:${rnd}`;
    const newTx: Transaction = {
      id,
      tags: input.tags ?? [],
      date: input.date,
      time: input.time,
      amount: input.amount,
      type: input.type,
      name: input.name,
      category: input.category,
      account: input.account,
      to_account: input.type === 'transfer' ? input.to_account : undefined,
      origin: 'manual',
      debt: input.debt,
      recurring: input.recurring,
      source: input.source,
      status: 'confirmed',
      notes: input.notes,
    };
    newTx.tags = buildTransactionTags(newTx);

    setDataset((prev) => ({
      ...prev,
      transactions: [newTx, ...prev.transactions],
    }));
    setDatasetLoaded(true);
    setChanges((prev) => {
      const added = new Set(prev.addedTxnIds);
      added.add(id);
      return { ...prev, addedTxnIds: added };
    });
    setBanner({ kind: 'info', text: `Added custom transaction "${input.name}".` });
  };

  const updateTransaction = (id: string, patch: Partial<Transaction>) => {
    setDataset((prev) => ({
      ...prev,
      transactions: prev.transactions.map((tx) => {
        if (tx.id !== id) return tx;
        const merged: Transaction = { ...tx, ...patch };
        merged.tags = buildTransactionTags(merged);
        return merged;
      }),
    }));
    markTxnsUpdated([id]);
  };

  const handleBulkUpdate = (ids: string[], patch: Partial<Transaction>) => {
    const idSet = new Set(ids);
    setDataset((prev) => ({
      ...prev,
      transactions: prev.transactions.map((tx) => {
        if (!idSet.has(tx.id)) return tx;
        const merged: Transaction = { ...tx, ...patch };
        merged.tags = buildTransactionTags(merged);
        return merged;
      }),
    }));
    markTxnsUpdated(ids);
  };

  const confirmTransaction = (id: string) => {
    updateTransaction(id, { status: 'confirmed', reviewReason: undefined });
  };

  const confirmMany = (ids: string[]) => {
    handleBulkUpdate(ids, { status: 'confirmed', reviewReason: undefined });
    setBanner({ kind: 'info', text: `Confirmed ${ids.length} transactions.` });
  };

  const confirmAndSaveRule = (tx: Transaction) => {
    const newRule = buildRuleFromTransaction(tx, 'high');
    const updatedOtherIds: string[] = [];

    setDataset((prev) => {
      const nextRules = newRule ? [newRule, ...prev.rules] : prev.rules;
      const nextTxns = prev.transactions.map((item) => {
        if (item.id === tx.id) {
          const updated: Transaction = {
            ...tx,
            status: 'confirmed',
            reviewReason: undefined,
          };
          updated.tags = buildTransactionTags(updated);
          return updated;
        }
        if (
          item.status === 'review' &&
          newRule &&
          (item.counterparty || item.name).toLowerCase() ===
            (tx.counterparty || tx.name).toLowerCase()
        ) {
          updatedOtherIds.push(item.id);
          return applyRulesToTransaction(item, {
            rules: nextRules,
            accounts: prev.accounts,
            recurring: prev.recurring,
          });
        }
        return item;
      });
      return { ...prev, rules: nextRules, transactions: nextTxns };
    });
    markTxnsUpdated([tx.id, ...updatedOtherIds]);
    setChanges((prev) => ({ ...prev, configChanged: true }));
    setBanner({
      kind: 'info',
      text: `Confirmed "${tx.name}" and saved high-confidence rule for "${tx.counterparty || tx.name}".`,
    });
  };

  const saveRulesAndConfirmMany = (ids: string[]) => {
    const idSet = new Set(ids);
    const addedRules: Rule[] = [];
    const seenMatches = new Set<string>();

    setDataset((prev) => {
      for (const tx of prev.transactions) {
        if (!idSet.has(tx.id)) continue;
        const rule = buildRuleFromTransaction(tx, 'high');
        if (rule && !seenMatches.has(rule.match.toLowerCase())) {
          seenMatches.add(rule.match.toLowerCase());
          addedRules.push(rule);
        }
      }
      const nextRules = [...addedRules, ...prev.rules];
      const nextTxns = prev.transactions.map((tx) => {
        if (!idSet.has(tx.id)) return tx;
        const updated: Transaction = { ...tx, status: 'confirmed', reviewReason: undefined };
        updated.tags = buildTransactionTags(updated);
        return updated;
      });
      return { ...prev, rules: nextRules, transactions: nextTxns };
    });

    markTxnsUpdated(ids);
    setChanges((prev) => ({ ...prev, configChanged: true }));
    setBanner({
      kind: 'info',
      text: `Confirmed ${ids.length} transactions and saved ${addedRules.length} new rules.`,
    });
  };

  const discardTransaction = (id: string) => {
    discardMany([id]);
  };

  const discardMany = (ids: string[]) => {
    const idSet = new Set(ids);
    setDataset((prev) => ({
      ...prev,
      transactions: prev.transactions.filter((tx) => !idSet.has(tx.id)),
    }));
    setChanges((prev) => {
      const added = new Set(prev.addedTxnIds);
      const updated = new Set(prev.updatedTxnIds);
      ids.forEach((id) => {
        added.delete(id);
        updated.delete(id);
      });
      return { ...prev, addedTxnIds: added, updatedTxnIds: updated };
    });
  };

  const handleMakeRecurring = (tx: Transaction) => {
    setRecurringDraft({
      name: tx.name,
      kind: 'subscription',
      amount: tx.amount,
      cadence: 'monthly',
      match: tx.counterparty || tx.name,
      category: tx.category,
      started: tx.date,
    });
    setActiveTab('recurring');
  };

  const handleAddRecurring = (entry: RecurringEntry, linkIds?: string[]) => {
    const withTags: RecurringEntry = { ...entry, tags: buildRecurringTags(entry.tags) };
    const touchedIds: string[] = [];

    setDataset((prev) => {
      const exists = prev.recurring.some((r) => r.name === withTags.name);
      const nextRecurring = exists
        ? prev.recurring.map((r) => (r.name === withTags.name ? withTags : r))
        : [...prev.recurring, withTags];

      const nextTxns = prev.transactions.map((tx) => {
        const shouldLink =
          (linkIds && linkIds.includes(tx.id)) ||
          (withTags.match && matchPattern(withTags.match, tx.counterparty || tx.name));
        if (!shouldLink) return tx;
        touchedIds.push(tx.id);
        const updated: Transaction = { ...tx, recurring: withTags.name };
        updated.tags = buildTransactionTags(updated);
        return updated;
      });

      return { ...prev, recurring: nextRecurring, transactions: nextTxns };
    });

    markTxnsUpdated(touchedIds);
    setChanges((prev) => {
      const added = new Set(prev.addedRecurringNames);
      added.add(withTags.name);
      return { ...prev, addedRecurringNames: added };
    });
  };

  const handleUpdateRecurring = (originalName: string, updatedEntry: RecurringEntry) => {
    const withTags: RecurringEntry = {
      ...updatedEntry,
      tags: buildRecurringTags(updatedEntry.tags),
    };
    const touchedTxIds: string[] = [];

    setDataset((prev) => {
      const nextRecurring = prev.recurring.map((r) =>
        r.name === originalName ? withTags : r
      );
      const nextTxns =
        originalName !== withTags.name
          ? prev.transactions.map((tx) => {
              if (tx.recurring !== originalName) return tx;
              touchedTxIds.push(tx.id);
              const nextTx: Transaction = { ...tx, recurring: withTags.name };
              nextTx.tags = buildTransactionTags(nextTx);
              return nextTx;
            })
          : prev.transactions;
      return { ...prev, recurring: nextRecurring, transactions: nextTxns };
    });

    markTxnsUpdated(touchedTxIds);
    setChanges((prev) => {
      if (prev.addedRecurringNames.has(originalName)) {
        const added = new Set(prev.addedRecurringNames);
        added.delete(originalName);
        added.add(withTags.name);
        return { ...prev, addedRecurringNames: added };
      }
      const updated = new Set(prev.updatedRecurringNames);
      updated.add(withTags.name);
      return { ...prev, updatedRecurringNames: updated };
    });
    setBanner({ kind: 'info', text: `Updated recurring entry "${withTags.name}".` });
  };

  const handleLinkMatchingRecurring = (name: string) => {
    const rec = dataset.recurring.find((r) => r.name === name);
    if (!rec) return;
    const pattern = rec.match || rec.name;
    const linkedIds: string[] = [];

    setDataset((prev) => ({
      ...prev,
      transactions: prev.transactions.map((tx) => {
        if (tx.type !== 'expense' || tx.debt) return tx;
        const target = `${tx.counterparty ?? ''} ${tx.name}`.trim();
        if (!matchPattern(pattern, target) && !target.toLowerCase().includes(rec.name.toLowerCase())) {
          return tx;
        }
        if (tx.recurring === rec.name) return tx;
        linkedIds.push(tx.id);
        const updated: Transaction = { ...tx, recurring: rec.name };
        updated.tags = buildTransactionTags(updated);
        return updated;
      }),
    }));

    markTxnsUpdated(linkedIds);
    setBanner({
      kind: 'info',
      text: `Linked ${linkedIds.length} matching transaction(s) to "${rec.name}".`,
    });
  };

  const handleToggleRecurringStatus = (name: string, endedDate?: string) => {
    setDataset((prev) => ({
      ...prev,
      recurring: prev.recurring.map((r) => {
        if (r.name !== name) return r;
        if (r.status === 'active') {
          return { ...r, status: 'ended', ended: endedDate || todayIso() };
        }
        return { ...r, status: 'active', ended: undefined };
      }),
    }));
    setChanges((prev) => {
      if (prev.addedRecurringNames.has(name)) return prev;
      const updated = new Set(prev.updatedRecurringNames);
      updated.add(name);
      return { ...prev, updatedRecurringNames: updated };
    });
  };

  const handleAddDebt = (debt: Debt) => {
    const withTags: Debt = { ...debt, tags: buildDebtTags(debt.tags) };
    setDataset((prev) => ({ ...prev, debts: [...prev.debts, withTags] }));
    setChanges((prev) => {
      const added = new Set(prev.addedDebtNames);
      added.add(withTags.name);
      return { ...prev, addedDebtNames: added };
    });
  };

  const handleQuickAddDebt = (rawName: string) => {
    const clean = rawName.trim();
    if (!clean) return;
    if (dataset.debts.some((d) => d.name.toLowerCase() === clean.toLowerCase())) return;
    handleAddDebt({ name: clean, total: 0, completed: false });
  };

  const handleQuickAddCategory = (rawName: string) => {
    const clean = rawName.trim();
    if (!clean) return;
    if (dataset.categories.some((c) => c.toLowerCase() === clean.toLowerCase())) return;
    setDataset((prev) => ({
      ...prev,
      categories: [...prev.categories, clean].sort((a, b) => a.localeCompare(b)),
    }));
    setChanges((prev) => ({ ...prev, configChanged: true }));
    setBanner({ kind: 'info', text: `Added category "${clean}".` });
  };

  const handleQuickAddRecurring = (
    rawName: string,
    hint?: { amount?: number; category?: string; date?: string }
  ) => {
    const clean = rawName.trim();
    if (!clean) return;
    if (dataset.recurring.some((r) => r.name.toLowerCase() === clean.toLowerCase())) return;
    const withTags: RecurringEntry = {
      name: clean,
      kind: 'subscription',
      amount: hint?.amount ?? 0,
      cadence: 'monthly',
      status: 'active',
      started: hint?.date,
      category: hint?.category,
      tags: buildRecurringTags(),
    };
    setDataset((prev) => ({ ...prev, recurring: [...prev.recurring, withTags] }));
    setChanges((prev) => {
      const added = new Set(prev.addedRecurringNames);
      added.add(clean);
      return { ...prev, addedRecurringNames: added };
    });
  };

  const handleUpdateDebt = (originalName: string, updatedDebt: Debt) => {
    const withTags: Debt = { ...updatedDebt, tags: buildDebtTags(updatedDebt.tags) };
    const touchedTxIds: string[] = [];

    setDataset((prev) => {
      const nextDebts = prev.debts.map((d) => (d.name === originalName ? withTags : d));
      const nextTxns =
        originalName !== withTags.name
          ? prev.transactions.map((tx) => {
              if (tx.debt !== originalName) return tx;
              touchedTxIds.push(tx.id);
              const nextTx: Transaction = { ...tx, debt: withTags.name };
              nextTx.tags = buildTransactionTags(nextTx);
              return nextTx;
            })
          : prev.transactions;
      return { ...prev, debts: nextDebts, transactions: nextTxns };
    });

    markTxnsUpdated(touchedTxIds);
    setChanges((prev) => {
      if (prev.addedDebtNames.has(originalName)) {
        const added = new Set(prev.addedDebtNames);
        added.delete(originalName);
        added.add(withTags.name);
        return { ...prev, addedDebtNames: added };
      }
      const updated = new Set(prev.updatedDebtNames);
      updated.add(withTags.name);
      return { ...prev, updatedDebtNames: updated };
    });
    setBanner({ kind: 'info', text: `Updated debt "${withTags.name}".` });
  };

  const handleToggleDebtCompleted = (name: string) => {
    setDataset((prev) => ({
      ...prev,
      debts: prev.debts.map((d) => (d.name === name ? { ...d, completed: !d.completed } : d)),
    }));
    setChanges((prev) => {
      if (prev.addedDebtNames.has(name)) return prev;
      const updated = new Set(prev.updatedDebtNames);
      updated.add(name);
      return { ...prev, updatedDebtNames: updated };
    });
  };

  const handleAddSnapshot = (snap: Snapshot) => {
    setDataset((prev) => ({ ...prev, snapshots: [...prev.snapshots, snap] }));
    setChanges((prev) => ({ ...prev, configChanged: true }));
  };

  const handleAddAccount = (acc: Account) => {
    setDataset((prev) => ({
      ...prev,
      accounts: [...prev.accounts.filter((a) => a.name !== acc.name), acc],
    }));
    setChanges((prev) => ({ ...prev, configChanged: true }));
  };

  const applyAccountMutation = (
    label: string,
    mutator: (ds: Dataset) => { dataset: Dataset; changedTxnIds: string[] }
  ): number => {
    const prevSnapshot = {
      label,
      dataset,
      changes: {
        addedTxnIds: new Set(changes.addedTxnIds),
        updatedTxnIds: new Set(changes.updatedTxnIds),
        addedDebtNames: new Set(changes.addedDebtNames),
        updatedDebtNames: new Set(changes.updatedDebtNames),
        addedRecurringNames: new Set(changes.addedRecurringNames),
        updatedRecurringNames: new Set(changes.updatedRecurringNames),
        configChanged: changes.configChanged,
      },
      accountEditedNotesCount,
    };
    const res = mutator(dataset);
    const existingChanged = res.changedTxnIds.filter((id) => !changes.addedTxnIds.has(id)).length;
    setAccountUndo(prevSnapshot);
    setDataset(res.dataset);
    markTxnsUpdated(res.changedTxnIds);
    setChanges((prev) => ({ ...prev, configChanged: true }));
    if (existingChanged > 0) {
      setAccountEditedNotesCount((c) => c + existingChanged);
    }
    setBanner({
      kind: 'info',
      text: `${label} (${res.changedTxnIds.length} transaction(s) updated).`,
    });
    return res.changedTxnIds.length;
  };

  const handleRenameAccount = (oldName: string, updated: Account) => {
    const label =
      oldName !== updated.name
        ? `Renamed account "${oldName}" -> "${updated.name}"`
        : `Updated account "${oldName}"`;
    applyAccountMutation(label, (ds) => renameAccount(ds, oldName, updated));
  };

  const handleMergeAccounts = (sourceName: string, targetName: string) => {
    applyAccountMutation(`Merged "${sourceName}" into "${targetName}"`, (ds) =>
      mergeAccounts(ds, sourceName, targetName)
    );
  };

  const handleDeleteAccount = (accountName: string, reassignTo?: string) => {
    applyAccountMutation(
      reassignTo
        ? `Deleted "${accountName}" (reassigned to "${reassignTo}")`
        : `Deleted "${accountName}"`,
      (ds) => deleteAccount(ds, accountName, reassignTo)
    );
  };

  const handleBulkMoveFromUnknown = (
    filters: TransactionFilterState,
    targetAccount: string
  ): number => {
    const matched = filterAndSortTransactions(dataset.transactions, {
      ...filters,
      account: 'unknown',
    }).rows;
    const ids = new Set(matched.map((t) => t.id));
    return applyAccountMutation(
      `Moved ${ids.size} "unknown" transaction(s) to "${targetAccount}"`,
      (ds) => bulkMoveTransactionsAccount(ds, ids, 'unknown', targetAccount)
    );
  };

  const handleUndoAccountChange = () => {
    if (!accountUndo) return;
    setDataset(accountUndo.dataset);
    setChanges(accountUndo.changes);
    setAccountEditedNotesCount(accountUndo.accountEditedNotesCount);
    setBanner({ kind: 'info', text: `Undid: ${accountUndo.label}.` });
    setAccountUndo(null);
  };

  const handleTxSortChange = (field: TransactionSortField) => {
    if (txSortField === field) {
      setTxSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setTxSortField(field);
      setTxSortDir(field === 'date' || field === 'amount' ? 'desc' : 'asc');
    }
    setTxPage(1);
  };

  const handleDrillDownToTransactions = (patch: Partial<TransactionFilterState>) => {
    setTxFilters({
      ...createDefaultTransactionFilters(),
      ...patch,
    });
    setTxPage(1);
    setActiveTab('transactions');
  };

  const handleSaveRule = (rule: Rule, index?: number) => {
    setDataset((prev) => {
      const nextRules = prev.rules.slice();
      if (index === undefined) {
        nextRules.push(rule);
      } else if (index >= 0 && index < nextRules.length) {
        nextRules[index] = rule;
      }
      return { ...prev, rules: nextRules };
    });
    setChanges((prev) => ({ ...prev, configChanged: true }));
    setBanner({
      kind: 'info',
      text: `${index === undefined ? 'Added' : 'Updated'} rule "${rule.name}".`,
    });
  };

  const handleDeleteRule = (index: number) => {
    const removed = dataset.rules[index];
    setDataset((prev) => ({
      ...prev,
      rules: prev.rules.filter((_, i) => i !== index),
    }));
    setChanges((prev) => ({ ...prev, configChanged: true }));
    setBanner({
      kind: 'info',
      text: `Deleted rule${removed ? ` "${removed.name}"` : ''}.`,
    });
  };

  const handleToggleRuleEnabled = (index: number) => {
    setDataset((prev) => ({
      ...prev,
      rules: prev.rules.map((r, i) => {
        if (i !== index) return r;
        const nextEnabled = r.enabled === false ? undefined : false;
        const updated: Rule = { ...r };
        if (nextEnabled === false) {
          updated.enabled = false;
        } else {
          delete updated.enabled;
        }
        return updated;
      }),
    }));
    setChanges((prev) => ({ ...prev, configChanged: true }));
  };

  const handleReorderRule = (fromIndex: number, toIndex: number) => {
    setDataset((prev) => {
      if (
        fromIndex < 0 ||
        toIndex < 0 ||
        fromIndex >= prev.rules.length ||
        toIndex >= prev.rules.length ||
        fromIndex === toIndex
      ) {
        return prev;
      }
      const nextRules = prev.rules.slice();
      const [moved] = nextRules.splice(fromIndex, 1);
      nextRules.splice(toIndex, 0, moved);
      return { ...prev, rules: nextRules };
    });
    setChanges((prev) => ({ ...prev, configChanged: true }));
  };

  const handleApplyRulesToReview = () => {
    const res = applyRulesToReviewRows(dataset.transactions, {
      rules: dataset.rules,
      accounts: dataset.accounts,
      recurring: dataset.recurring,
    });
    if (res.updatedIds.length > 0) {
      setDataset((prev) => ({ ...prev, transactions: res.transactions }));
      markTxnsUpdated(res.updatedIds);
    }
    setBanner({
      kind: 'info',
      text: `Applied rules to review queue: ${res.updatedIds.length} row(s) updated (confirmed rows untouched).`,
    });
  };

  const handleSavePreset = (preset: TransactionPreset, index?: number) => {
    setDataset((prev) => {
      const current = prev.presets ?? [];
      const next = current.slice();
      if (index === undefined) {
        next.push(preset);
      } else if (index >= 0 && index < next.length) {
        next[index] = preset;
      }
      return { ...prev, presets: next };
    });
    setChanges((prev) => ({ ...prev, configChanged: true }));
    setBanner({
      kind: 'info',
      text: `${index === undefined ? 'Saved' : 'Updated'} preset "${preset.label}".`,
    });
  };

  const handleDeletePreset = (index: number) => {
    const removed = (dataset.presets ?? [])[index];
    setDataset((prev) => ({
      ...prev,
      presets: (prev.presets ?? []).filter((_, i) => i !== index),
    }));
    setChanges((prev) => ({ ...prev, configChanged: true }));
    setBanner({
      kind: 'info',
      text: `Deleted preset${removed ? ` "${removed.label}"` : ''}.`,
    });
  };

  const handleReorderPreset = (fromIndex: number, toIndex: number) => {
    setDataset((prev) => {
      const current = prev.presets ?? [];
      if (
        fromIndex < 0 ||
        toIndex < 0 ||
        fromIndex >= current.length ||
        toIndex >= current.length ||
        fromIndex === toIndex
      ) {
        return prev;
      }
      const next = current.slice();
      const [moved] = next.splice(fromIndex, 1);
      next.splice(toIndex, 0, moved);
      return { ...prev, presets: next };
    });
    setChanges((prev) => ({ ...prev, configChanged: true }));
  };

  const handleLinkOwnAccountDigits = (accountName: string, digits: string) => {
    const cleanDigits = digits.replace(/\D/g, '').slice(-4);
    if (!cleanDigits) return;
    const touchedIds: string[] = [];

    setDataset((prev) => {
      const nextAccounts = prev.accounts.map((acc) => {
        if (acc.name !== accountName) return acc;
        const existing = acc.instrument_match?.trim();
        const nextMatch = existing
          ? existing.includes(cleanDigits)
            ? existing
            : `${existing}|${cleanDigits}`
          : cleanDigits;
        return { ...acc, instrument_match: nextMatch };
      });

      const nextTxns = prev.transactions.map((tx) => {
        const target = `${tx.counterparty ?? ''} ${tx.name}`.trim();
        const dm = resolveTransferTargetByDigits(target, tx.account, nextAccounts);
        if (
          dm.hasTransferDigits &&
          dm.matchedAccount === accountName &&
          (tx.reviewReason === 'unresolved_transfer' || (tx.type === 'transfer' && !tx.to_account))
        ) {
          touchedIds.push(tx.id);
          const updated: Transaction = {
            ...tx,
            type: 'transfer',
            to_account: accountName,
            name: `Transfer to ${accountName}`,
            category: 'Savings',
            status: tx.account === 'unknown' ? 'review' : 'auto',
            reviewReason: tx.account === 'unknown' ? 'unknown_account' : undefined,
          };
          updated.tags = buildTransactionTags(updated);
          return updated;
        }
        return tx;
      });

      return { ...prev, accounts: nextAccounts, transactions: nextTxns };
    });

    markTxnsUpdated(touchedIds);
    setChanges((prev) => ({ ...prev, configChanged: true }));
    setBanner({
      kind: 'info',
      text: `Linked digits ${cleanDigits} to "${accountName}" and resolved ${touchedIds.length} transfer(s).`,
    });
  };

  const handleAddAccountForInstrument = (rawInstrument: string, newAccount: Account) => {
    const touchedIds: string[] = [];

    setDataset((prev) => {
      const nextAccounts = [
        ...prev.accounts.filter((a) => a.name !== newAccount.name),
        newAccount,
      ];
      const ruleCtx = {
        rules: prev.rules,
        accounts: nextAccounts,
        recurring: prev.recurring,
      };
      const nextTxns = prev.transactions.map((tx) => {
        if (tx.instrument !== rawInstrument && tx.account !== rawInstrument) return tx;
        touchedIds.push(tx.id);
        const remapped = queuePhonePeForReview(
          applyRulesToTransaction(
            {
              ...tx,
              account: rawInstrument,
              instrument: rawInstrument,
              reviewReason:
                tx.reviewReason === 'unknown_account' || tx.reviewReason === 'ambiguous_account'
                  ? undefined
                  : tx.reviewReason,
            },
            ruleCtx
          )
        );
        return remapped;
      });

      return { ...prev, accounts: nextAccounts, transactions: nextTxns };
    });

    markTxnsUpdated(touchedIds);
    setChanges((prev) => ({ ...prev, configChanged: true }));
    setBanner({
      kind: 'info',
      text: `Added account "${newAccount.name}" and remapped ${touchedIds.length} transaction(s).`,
    });
  };

  const handleSelectDatePreset = (preset: string) => {
    setDatePreset(preset);
    const today = todayIso();
    const year = Number(today.slice(0, 4));
    const month = Number(today.slice(5, 7));
    if (preset === 'all') {
      setDateRange({});
    } else if (preset === 'this_month') {
      setDateRange({ from: `${today.slice(0, 7)}-01`, to: today });
    } else if (preset === 'last_3m') {
      const d = new Date(Date.UTC(year, month - 3, 1)).toISOString().slice(0, 10);
      setDateRange({ from: d, to: today });
    } else if (preset === 'last_12m') {
      const d = new Date(Date.UTC(year - 1, month - 1, 1)).toISOString().slice(0, 10);
      setDateRange({ from: d, to: today });
    }
  };

  const reviewTransactions = useMemo(
    () => dataset.transactions.filter((t) => t.status === 'review'),
    [dataset.transactions]
  );

  const handleOpenReview = (reason?: string) => {
    setReviewReasonRequest((prev) => ({ reason: reason ?? 'all', seq: (prev?.seq ?? 0) + 1 }));
    setActiveTab('review');
  };

  const overviewInsights = useMemo(
    () => computeOverviewInsights(dataset.transactions, dateRange),
    [dataset.transactions, dateRange]
  );

  const insightsData = useMemo(
    () => computeInsightsData(dataset.transactions, dateRange),
    [dataset.transactions, dateRange]
  );

  const rangeMonths = useMemo(
    () => countRangeMonths(dataset.transactions, dateRange),
    [dataset.transactions, dateRange]
  );

  const monthlyIncomeInRange = useMemo(
    () =>
      rangeMonths > 0
        ? overviewInsights.stats.totalIncome / rangeMonths
        : overviewInsights.stats.totalIncome,
    [overviewInsights.stats.totalIncome, rangeMonths]
  );

  const debtSummaries = useMemo(
    () => computeDebtSummaries(dataset.debts, dataset.transactions),
    [dataset.debts, dataset.transactions]
  );

  const debtPayoffTimeline = useMemo(
    () => computeDebtPayoffTimeline(debtSummaries),
    [debtSummaries]
  );

  const totalRemainingDebt = useMemo(
    () =>
      debtSummaries
        .filter((s) => s.status === 'ongoing')
        .reduce((acc, s) => acc + s.remaining, 0),
    [debtSummaries]
  );

  const recurringSummaries = useMemo(
    () => computeRecurringSummaries(dataset.recurring, dataset.transactions),
    [dataset.recurring, dataset.transactions]
  );

  const recurringInsights = useMemo(
    () => computeRecurringInsights(recurringSummaries, monthlyIncomeInRange),
    [recurringSummaries, monthlyIncomeInRange]
  );

  const recurringSuggestions = useMemo(
    () => detectRecurringCandidates(dataset.transactions, dataset.recurring),
    [dataset.transactions, dataset.recurring]
  );

  const wealth = useMemo(() => computeWealthDistribution(dataset), [dataset]);
  const wealthTimeline = useMemo(() => computeWealthTimeline(dataset), [dataset]);

  const exportSummary = {
    newCount: changes.addedTxnIds.size,
    skippedDuplicates: skippedDuplicatesCount,
    possibleDuplicatesInReview: reviewTransactions.filter(
      (t) => t.reviewReason === 'possible_duplicate'
    ).length,
    updatedCount:
      changes.updatedTxnIds.size +
      changes.updatedDebtNames.size +
      changes.updatedRecurringNames.size +
      (changes.configChanged ? 1 : 0),
    totalCount: dataset.transactions.length,
    accountEditedNotesCount,
  };

  return (
    <div className="app-shell">
      <header className="app-header">
        <div className="app-title">
          <h1>Northland Personal Finance</h1>
          <p>Offline-first Obsidian &amp; Excel ledger · Zero network requests</p>
        </div>
      </header>

      <ImportExportBar
        datasetLoaded={datasetLoaded}
        datasetFormat={datasetFormat}
        exportMode={exportMode}
        onChangeExportFormat={setDatasetFormat}
        onChangeExportMode={setExportMode}
        onLoadDatasetFile={handleLoadDatasetFile}
        onImportStatementFile={handleImportStatementFile}
        onExport={handleExport}
        onLoadEmptyWorkspace={() => {
          setDataset(createEmptyDataset());
          setDatasetLoaded(true);
          setBanner({ kind: 'info', text: 'Started a fresh empty workspace.' });
        }}
        exportSummary={exportSummary}
      />

      {banner && (
        <div
          className={`banner banner-${banner.kind}`}
          role="status"
          data-testid="status-banner"
        >
          <span>{banner.text}</span>
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => setBanner(null)}
          >
            Dismiss
          </button>
        </div>
      )}

      <nav className="nav-tabs">
        <button
          type="button"
          className={`nav-tab ${activeTab === 'overview' ? 'active' : ''}`}
          onClick={() => setActiveTab('overview')}
        >
          Overview
        </button>
        <button
          type="button"
          className={`nav-tab ${activeTab === 'insights' ? 'active' : ''}`}
          data-testid="tab-insights"
          onClick={() => setActiveTab('insights')}
        >
          Insights
        </button>
        <button
          type="button"
          className={`nav-tab ${activeTab === 'review' ? 'active' : ''}`}
          onClick={() => setActiveTab('review')}
        >
          Review Queue
          {reviewTransactions.length > 0 && (
            <span className="badge badge-warn" data-testid="review-count-badge">
              {reviewTransactions.length}
            </span>
          )}
        </button>
        <button
          type="button"
          className={`nav-tab ${activeTab === 'transactions' ? 'active' : ''}`}
          onClick={() => setActiveTab('transactions')}
        >
          Transactions <span className="badge">{dataset.transactions.length}</span>
        </button>
        <button
          type="button"
          className={`nav-tab ${activeTab === 'rules' ? 'active' : ''}`}
          data-testid="tab-rules"
          onClick={() => setActiveTab('rules')}
        >
          Rules <span className="badge">{dataset.rules.length}</span>
        </button>
        <button
          type="button"
          className={`nav-tab ${activeTab === 'recurring' ? 'active' : ''}`}
          onClick={() => setActiveTab('recurring')}
        >
          Recurring <span className="badge">{dataset.recurring.length}</span>
        </button>
        <button
          type="button"
          className={`nav-tab ${activeTab === 'debts' ? 'active' : ''}`}
          onClick={() => setActiveTab('debts')}
        >
          EMIs / Debts <span className="badge">{dataset.debts.length}</span>
        </button>
        <button
          type="button"
          className={`nav-tab ${activeTab === 'wealth' ? 'active' : ''}`}
          onClick={() => setActiveTab('wealth')}
        >
          Wealth &amp; Accounts
        </button>
      </nav>

      {activeTab === 'overview' && (
        <OverviewStats
          insights={overviewInsights}
          dateRange={dateRange}
          preset={datePreset}
          comparePrevious={comparePrevious}
          onSelectPreset={handleSelectDatePreset}
          onChangeRange={(r) => {
            setDatePreset('custom');
            setDateRange(r);
          }}
          onToggleComparePrevious={() => setComparePrevious((v) => !v)}
          onDrillDown={handleDrillDownToTransactions}
          onOpenReview={handleOpenReview}
        />
      )}

      {activeTab === 'insights' && (
        <InsightsView
          insights={insightsData}
          dateRange={dateRange}
          preset={datePreset}
          comparePrevious={comparePrevious}
          previousRange={overviewInsights.previousRange}
          onSelectPreset={handleSelectDatePreset}
          onChangeRange={(r) => {
            setDatePreset('custom');
            setDateRange(r);
          }}
          onToggleComparePrevious={() => setComparePrevious((v) => !v)}
          onDrillDown={handleDrillDownToTransactions}
          onOpenReview={handleOpenReview}
        />
      )}

      {activeTab === 'review' && (
        <ReviewQueue
          reviewTransactions={reviewTransactions}
          categories={dataset.categories}
          accounts={dataset.accounts}
          debts={dataset.debts}
          recurring={dataset.recurring}
          initialReasonFilter={reviewReasonRequest}
          onUpdateTx={updateTransaction}
          onConfirmTx={confirmTransaction}
          onConfirmMany={confirmMany}
          onConfirmAndSaveRule={confirmAndSaveRule}
          onSaveRulesAndConfirmMany={saveRulesAndConfirmMany}
          onBulkUpdate={handleBulkUpdate}
          onMakeRecurring={handleMakeRecurring}
          onStartSavePresetFromTx={setSavingPresetTx}
          onDiscardTx={discardTransaction}
          onDiscardMany={discardMany}
          onLinkOwnAccountDigits={handleLinkOwnAccountDigits}
          onAddAccountForInstrument={handleAddAccountForInstrument}
          onQuickAddDebt={handleQuickAddDebt}
          onQuickAddRecurring={handleQuickAddRecurring}
          onQuickAddCategory={handleQuickAddCategory}
        />
      )}

      {activeTab === 'transactions' && (
        <TransactionsTable
          transactions={dataset.transactions}
          categories={dataset.categories}
          accounts={dataset.accounts}
          debts={dataset.debts}
          recurring={dataset.recurring}
          presets={dataset.presets ?? []}
          filters={txFilters}
          onChangeFilters={setTxFilters}
          sortField={txSortField}
          sortDir={txSortDir}
          onChangeSort={handleTxSortChange}
          page={txPage}
          onChangePage={setTxPage}
          pageSize={txPageSize}
          onChangePageSize={setTxPageSize}
          onAddTransaction={handleAddCustomTransaction}
          onUpdateTx={updateTransaction}
          onDeleteTx={discardTransaction}
          onMakeRecurring={handleMakeRecurring}
          onQuickAddDebt={handleQuickAddDebt}
          onQuickAddRecurring={handleQuickAddRecurring}
          onSavePreset={handleSavePreset}
          onDeletePreset={handleDeletePreset}
          onReorderPreset={handleReorderPreset}
          onStartSavePresetFromTx={setSavingPresetTx}
          onQuickAddCategory={handleQuickAddCategory}
        />
      )}

      {activeTab === 'rules' && (
        <RulesView
          rules={dataset.rules}
          transactions={dataset.transactions}
          categories={dataset.categories}
          accounts={Array.from(new Set(dataset.accounts.map((a) => a.name)))}
          debts={dataset.debts}
          recurring={dataset.recurring}
          onSaveRule={handleSaveRule}
          onDeleteRule={handleDeleteRule}
          onToggleRuleEnabled={handleToggleRuleEnabled}
          onReorderRule={handleReorderRule}
          onApplyRulesToReview={handleApplyRulesToReview}
          onQuickAddCategory={handleQuickAddCategory}
        />
      )}

      {activeTab === 'recurring' && (
        <RecurringView
          summaries={recurringSummaries}
          insights={recurringInsights}
          suggestions={recurringSuggestions}
          categories={dataset.categories}
          draftFromTx={recurringDraft}
          onClearDraft={() => setRecurringDraft(null)}
          onAddRecurring={handleAddRecurring}
          onUpdateRecurring={handleUpdateRecurring}
          onLinkMatching={handleLinkMatchingRecurring}
          onToggleStatus={handleToggleRecurringStatus}
          onQuickAddCategory={handleQuickAddCategory}
        />
      )}

      {activeTab === 'debts' && (
        <DebtsView
          summaries={debtSummaries}
          payoffTimeline={debtPayoffTimeline}
          monthlyIncomeInRange={monthlyIncomeInRange}
          onAddDebt={handleAddDebt}
          onUpdateDebt={handleUpdateDebt}
          onToggleCompleted={handleToggleDebtCompleted}
        />
      )}

      {activeTab === 'wealth' && (
        <WealthView
          dataset={dataset}
          wealth={wealth}
          timeline={wealthTimeline}
          totalRemainingDebt={totalRemainingDebt}
          accountUndoLabel={accountUndo?.label ?? null}
          onAddSnapshot={handleAddSnapshot}
          onAddAccount={handleAddAccount}
          onRenameAccount={handleRenameAccount}
          onMergeAccounts={handleMergeAccounts}
          onDeleteAccount={handleDeleteAccount}
          onBulkMoveFromUnknown={handleBulkMoveFromUnknown}
          onUndoAccountChange={handleUndoAccountChange}
          onDrillDown={handleDrillDownToTransactions}
        />
      )}

      {savingPresetTx && (
        <SavePresetModal
          tx={savingPresetTx}
          onSave={(preset) => handleSavePreset(preset)}
          onClose={() => setSavingPresetTx(null)}
        />
      )}
    </div>
  );
};
