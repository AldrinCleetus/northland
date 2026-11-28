import React, { useMemo, useState } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Pencil, Plus, RotateCcw, Trash2, GitMerge, ArrowRightLeft } from 'lucide-react';
import {
  Account,
  AccountKind,
  CATEGORY_COLOR_PALETTE,
  createDefaultTransactionFilters,
  Dataset,
  filterAndSortTransactions,
  previewDeleteAccount,
  previewMergeAccount,
  Snapshot,
  todayIso,
  TransactionFilterState,
  TransactionType,
  WealthSummary,
  WealthTimeline,
} from '../../core';
import { DARK_TOOLTIP_PROPS, formatINR } from './OverviewStats';

interface WealthViewProps {
  dataset: Dataset;
  wealth: WealthSummary;
  timeline: WealthTimeline;
  totalRemainingDebt: number;
  accountUndoLabel: string | null;
  onAddSnapshot: (snapshot: Snapshot) => void;
  onAddAccount: (account: Account) => void;
  onRenameAccount: (oldName: string, updated: Account) => void;
  onMergeAccounts: (sourceName: string, targetName: string) => void;
  onDeleteAccount: (accountName: string, reassignTo?: string) => void;
  onBulkMoveFromUnknown: (filters: TransactionFilterState, targetAccount: string) => number;
  onUndoAccountChange: () => void;
  onDrillDown?: (patch: Partial<TransactionFilterState>) => void;
}

const ACCOUNT_KINDS: AccountKind[] = [
  'bank',
  'credit_card',
  'wallet',
  'savings',
  'earmarked',
  'investment',
  'lent',
  'other',
];

const KIND_COLORS: Record<string, string> = {
  bank: '#4f8cff',
  credit_card: '#ef4444',
  wallet: '#f59e0b',
  savings: '#22c55e',
  earmarked: '#ec4899',
  investment: '#8b5cf6',
  lent: '#14b8a6',
  other: '#94a3b8',
};

export const WealthView: React.FC<WealthViewProps> = ({
  dataset,
  wealth,
  timeline,
  totalRemainingDebt,
  accountUndoLabel,
  onAddSnapshot,
  onAddAccount,
  onRenameAccount,
  onMergeAccounts,
  onDeleteAccount,
  onBulkMoveFromUnknown,
  onUndoAccountChange,
  onDrillDown,
}) => {
  const drillKind = (kind: AccountKind) => {
    if (!onDrillDown) return;
    const matching = accounts.filter((a) => a.kind === kind).map((a) => a.name);
    if (matching.length === 1) {
      onDrillDown({ account: matching[0] });
    } else {
      onDrillDown({ accountKind: kind });
    }
  };
  const accounts = dataset.accounts;
  const snapshotAccountOptions = useMemo(() => {
    const set = new Set<string>(accounts.map((a) => a.name));
    for (const w of wealth.accounts) set.add(w.account);
    if (dataset.transactions.some((t) => t.account === 'unknown' || t.to_account === 'unknown')) {
      set.add('unknown');
    }
    return Array.from(set);
  }, [accounts, wealth.accounts, dataset.transactions]);

  const [snapDate, setSnapDate] = useState(todayIso());
  const [snapAccount, setSnapAccount] = useState(snapshotAccountOptions[0] ?? 'HDFC-UPI');
  const [snapBalance, setSnapBalance] = useState('');

  const [acctName, setAcctName] = useState('');
  const [acctKind, setAcctKind] = useState<AccountKind>('bank');
  const [acctMatch, setAcctMatch] = useState('');

  // Account edit state
  const [editingAccountName, setEditingAccountName] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [editKind, setEditKind] = useState<AccountKind>('bank');
  const [editMatch, setEditMatch] = useState('');
  const [editError, setEditError] = useState<string | null>(null);

  // Merge state
  const [mergeSource, setMergeSource] = useState<string | null>(null);
  const [mergeTarget, setMergeTarget] = useState<string>('');

  // Delete state
  const [deleteTarget, setDeleteTarget] = useState<string | null>(null);
  const [deleteReassignTo, setDeleteReassignTo] = useState<string>('');

  // Bulk move from unknown state
  const [showBulkMove, setShowBulkMove] = useState(false);
  const [bulkFilters, setBulkFilters] = useState<TransactionFilterState>(() => ({
    ...createDefaultTransactionFilters(),
    account: 'unknown',
  }));
  const [bulkTargetAccount, setBulkTargetAccount] = useState<string>(
    accounts.find((a) => a.name !== 'unknown')?.name ?? ''
  );

  const effectiveSnapAccount = snapshotAccountOptions.includes(snapAccount)
    ? snapAccount
    : (snapshotAccountOptions[0] ?? 'unknown');

  const handleSaveSnapshot = (e: React.FormEvent) => {
    e.preventDefault();
    if (snapBalance.trim() === '') return;
    const val = Number(snapBalance);
    if (Number.isNaN(val)) return;
    onAddSnapshot({
      date: snapDate,
      account: effectiveSnapAccount,
      balance: val,
    });
    setSnapBalance('');
  };

  const handleAddAccount = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = acctName.trim();
    if (!trimmed) return;
    onAddAccount({
      name: trimmed,
      kind: acctKind,
      ...(acctMatch.trim() ? { instrument_match: acctMatch.trim() } : {}),
    });
    setAcctName('');
    setAcctMatch('');
  };

  const startEditAccount = (accountName: string) => {
    const existing = accounts.find((a) => a.name === accountName);
    setEditingAccountName(accountName);
    setEditName(accountName);
    setEditKind(existing?.kind ?? 'other');
    setEditMatch(existing?.instrument_match ?? '');
    setEditError(null);
    setMergeSource(null);
    setDeleteTarget(null);
  };

  const handleSaveAccountEdit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingAccountName) return;
    const trimmed = editName.trim();
    if (!trimmed) {
      setEditError('Account name cannot be empty.');
      return;
    }
    if (trimmed !== editingAccountName && accounts.some((a) => a.name === trimmed)) {
      setEditError(`Account "${trimmed}" already exists. Use Merge into... instead.`);
      return;
    }
    onRenameAccount(editingAccountName, {
      name: trimmed,
      kind: editKind,
      ...(editMatch.trim() ? { instrument_match: editMatch.trim() } : {}),
    });
    setEditingAccountName(null);
    setEditError(null);
  };

  const openMerge = (sourceName: string) => {
    const firstTarget = snapshotAccountOptions.find((n) => n !== sourceName) ?? '';
    setMergeSource(sourceName);
    setMergeTarget(firstTarget);
    setEditingAccountName(null);
    setDeleteTarget(null);
  };

  const mergePreview = useMemo(() => {
    if (!mergeSource || !mergeTarget || mergeSource === mergeTarget) return null;
    return previewMergeAccount(dataset, mergeSource, mergeTarget);
  }, [dataset, mergeSource, mergeTarget]);

  const openDelete = (accountName: string) => {
    const otherChoices = snapshotAccountOptions.filter((n) => n !== accountName);
    const defaultReassign =
      accountName !== 'unknown'
        ? otherChoices.includes('unknown')
          ? 'unknown'
          : (otherChoices[0] ?? '')
        : (otherChoices[0] ?? '');
    setDeleteTarget(accountName);
    setDeleteReassignTo(defaultReassign);
    setEditingAccountName(null);
    setMergeSource(null);
  };

  const deletePreview = useMemo(() => {
    if (!deleteTarget) return null;
    return previewDeleteAccount(dataset, deleteTarget);
  }, [dataset, deleteTarget]);

  const unknownTxnsMatched = useMemo(() => {
    if (!showBulkMove) return { rows: [], totalAmount: 0 };
    return filterAndSortTransactions(dataset.transactions, {
      ...bulkFilters,
      account: 'unknown',
    });
  }, [showBulkMove, dataset.transactions, bulkFilters]);

  const nonUnknownAccounts = snapshotAccountOptions.filter((n) => n !== 'unknown');

  return (
    <div>
      {accountUndoLabel && (
        <div className="banner banner-info" data-testid="undo-account-banner">
          <span>{accountUndoLabel}</span>
          <button
            type="button"
            className="btn btn-sm"
            data-testid="undo-account-change-btn"
            onClick={onUndoAccountChange}
          >
            <RotateCcw size={13} /> Undo last account change
          </button>
        </div>
      )}

      <div className="kpi-grid">
        <div className="kpi-card">
          <div className="kpi-label">Net Worth</div>
          <div
            className={`kpi-value ${wealth.netWorth >= 0 ? 'positive' : 'negative'}`}
            data-testid="net-worth-value"
          >
            {formatINR(wealth.netWorth)}
          </div>
          <div className="kpi-sub">
            {wealth.accounts.length} active account(s) (before EMIs/debts)
          </div>
        </div>
        <div className="kpi-card" data-testid="net-worth-after-debts-card">
          <div className="kpi-label">Net Worth After Debts</div>
          <div
            className={`kpi-value ${wealth.netWorth - totalRemainingDebt >= 0 ? 'positive' : 'negative'}`}
            data-testid="net-worth-after-debts-value"
          >
            {formatINR(wealth.netWorth - totalRemainingDebt)}
          </div>
          <div className="kpi-sub">
            After subtracting {formatINR(totalRemainingDebt)} remaining debts
          </div>
        </div>
        {wealth.byKind.map((k) => (
          <div
            key={k.kind}
            className="kpi-card"
            style={onDrillDown ? { cursor: 'pointer' } : undefined}
            title={onDrillDown ? `View transactions for ${k.kind} accounts` : undefined}
            data-testid={`wealth-kind-card-${k.kind}`}
            onClick={() => drillKind(k.kind)}
          >
            <div className="kpi-label">{k.kind}</div>
            <div className={`kpi-value ${k.total < 0 ? 'negative' : ''}`}>{formatINR(k.total)}</div>
          </div>
        ))}
      </div>

      <div className="two-col" style={{ marginBottom: 16 }}>
        <div className="card">
          <h3>Enter Balance Snapshot</h3>
          <form onSubmit={handleSaveSnapshot} className="form-row">
            <div className="field">
              <label>Date</label>
              <input
                type="date"
                aria-label="Snapshot date"
                data-testid="snapshot-date-input"
                value={snapDate}
                onChange={(e) => setSnapDate(e.target.value)}
                required
              />
            </div>
            <div className="field">
              <label>Account</label>
              <select
                aria-label="Snapshot account"
                data-testid="snapshot-account-select"
                value={effectiveSnapAccount}
                onChange={(e) => setSnapAccount(e.target.value)}
              >
                {snapshotAccountOptions.map((name) => {
                  const k = accounts.find((a) => a.name === name)?.kind ?? 'other';
                  return (
                    <option key={name} value={name}>
                      {name} ({k})
                    </option>
                  );
                })}
              </select>
            </div>
            <div className="field">
              <label>Balance (INR, negative ok)</label>
              <input
                type="number"
                step="any"
                aria-label="Snapshot balance"
                data-testid="snapshot-balance-input"
                placeholder="-5000 or 50000"
                value={snapBalance}
                onChange={(e) => setSnapBalance(e.target.value)}
                required
              />
            </div>
            <button type="submit" className="btn btn-primary" data-testid="save-snapshot-btn">
              Save Snapshot
            </button>
          </form>
        </div>

        <div className="card">
          <h3>Add Account</h3>
          <form onSubmit={handleAddAccount} className="form-row">
            <div className="field">
              <label>Name</label>
              <input
                type="text"
                aria-label="New account name"
                data-testid="new-account-name"
                placeholder="e.g. Groww-Stocks"
                value={acctName}
                onChange={(e) => setAcctName(e.target.value)}
                required
              />
            </div>
            <div className="field">
              <label>Kind</label>
              <select
                aria-label="New account kind"
                data-testid="new-account-kind"
                value={acctKind}
                onChange={(e) => setAcctKind(e.target.value as AccountKind)}
              >
                {ACCOUNT_KINDS.map((k) => (
                  <option key={k} value={k}>
                    {k}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label>Statement match</label>
              <input
                type="text"
                aria-label="New account statement match"
                data-testid="new-account-match"
                placeholder="Optional regex"
                value={acctMatch}
                onChange={(e) => setAcctMatch(e.target.value)}
              />
            </div>
            <button type="submit" className="btn btn-primary" data-testid="add-account-btn">
              <Plus size={14} /> Add Account
            </button>
          </form>
        </div>
      </div>

      {editingAccountName && (
        <div className="card" style={{ marginBottom: 16 }} data-testid="edit-account-panel">
          <h3>Edit Account: {editingAccountName}</h3>
          <form onSubmit={handleSaveAccountEdit} className="form-row">
            <div className="field">
              <label>Name</label>
              <input
                type="text"
                data-testid="edit-account-name-input"
                value={editName}
                onChange={(e) => setEditName(e.target.value)}
                required
              />
            </div>
            <div className="field">
              <label>Kind</label>
              <select
                aria-label="Edit account kind"
                data-testid="edit-account-kind-select"
                value={editKind}
                onChange={(e) => setEditKind(e.target.value as AccountKind)}
              >
                {ACCOUNT_KINDS.map((k) => (
                  <option key={k} value={k}>
                    {k}
                  </option>
                ))}
              </select>
            </div>
            <div className="field" style={{ flex: 2 }}>
              <label>Statement match (instrument_match)</label>
              <input
                type="text"
                data-testid="edit-account-match-input"
                placeholder="e.g. XXXXXX5842|1234"
                value={editMatch}
                onChange={(e) => setEditMatch(e.target.value)}
              />
            </div>
            <button type="submit" className="btn btn-primary" data-testid="save-account-edit-btn">
              Save Account
            </button>
            <button
              type="button"
              className="btn"
              onClick={() => setEditingAccountName(null)}
            >
              Cancel
            </button>
          </form>
          {editError && (
            <div className="banner banner-error" style={{ marginTop: 8 }}>
              {editError}
            </div>
          )}
          <div className="muted" style={{ fontSize: '0.8rem', marginTop: 6 }}>
            Renaming updates every transaction (`account`, `to_account`), balance snapshot, and rule referencing this account.
          </div>
        </div>
      )}

      {mergeSource && (
        <div className="card" style={{ marginBottom: 16 }} data-testid="merge-account-panel">
          <h3>Merge Account "{mergeSource}" into...</h3>
          <div className="form-row">
            <div className="field">
              <label>Target Account</label>
              <select
                aria-label="Merge target account"
                data-testid="merge-target-select"
                value={mergeTarget}
                onChange={(e) => setMergeTarget(e.target.value)}
              >
                {snapshotAccountOptions
                  .filter((n) => n !== mergeSource)
                  .map((n) => (
                    <option key={n} value={n}>
                      {n}
                    </option>
                  ))}
              </select>
            </div>
            <button
              type="button"
              className="btn btn-primary"
              data-testid="confirm-merge-account-btn"
              disabled={!mergeTarget || mergeTarget === mergeSource}
              onClick={() => {
                onMergeAccounts(mergeSource, mergeTarget);
                setMergeSource(null);
              }}
            >
              Confirm Merge
            </button>
            <button type="button" className="btn" onClick={() => setMergeSource(null)}>
              Cancel
            </button>
          </div>
          {mergePreview && (
            <div className="muted" style={{ fontSize: '0.84rem', marginTop: 10 }} data-testid="merge-preview-details">
              Will move <strong>{mergePreview.txSourceCount}</strong> transaction source ref(s),{' '}
              <strong>{mergePreview.txDestCount}</strong> transfer destination ref(s),{' '}
              <strong>{mergePreview.snapshotCount}</strong> snapshot(s), and{' '}
              <strong>{mergePreview.rulesCount}</strong> rule(s) into <strong>{mergeTarget}</strong>,
              and combine statement match pattern.
              {mergePreview.selfTransferCount > 0 && (
                <div style={{ color: '#fcd34d', marginTop: 4 }}>
                  {mergePreview.selfTransferCount} transfer(s) will have the same source and destination and will be flagged for review (self_transfer_after_merge).
                </div>
              )}
              {mergePreview.snapshotConflictDates.length > 0 && (
                <div style={{ color: '#fcd34d', marginTop: 4 }} data-testid="merge-snapshot-conflicts">
                  Snapshot date conflict(s) (keeping target "{mergeTarget}", discarding "{mergeSource}"):{' '}
                  {mergePreview.snapshotConflictDates.join(', ')}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {deleteTarget && deletePreview && (
        <div className="card" style={{ marginBottom: 16 }} data-testid="delete-account-panel">
          <h3>Delete Account "{deleteTarget}"</h3>
          <div style={{ fontSize: '0.85rem', marginBottom: 10 }} data-testid="delete-preview-details">
            References found: <strong>{deletePreview.txCount}</strong> transaction(s),{' '}
            <strong>{deletePreview.snapshotCount}</strong> snapshot(s) (deleted with account),{' '}
            <strong>{deletePreview.rulesCount}</strong> rule(s).
          </div>
          <div className="form-row">
            {(deletePreview.txCount > 0 || deletePreview.rulesCount > 0) && (
              <div className="field">
                <label>Reassign transactions & rules to (required)</label>
                <select
                  aria-label="Delete reassign target"
                  data-testid="delete-reassign-select"
                  value={deleteReassignTo}
                  onChange={(e) => setDeleteReassignTo(e.target.value)}
                >
                  {snapshotAccountOptions
                    .filter((n) => n !== deleteTarget)
                    .map((n) => (
                      <option key={n} value={n}>
                        {n}
                      </option>
                    ))}
                </select>
              </div>
            )}
            <button
              type="button"
              className="btn btn-danger"
              data-testid="confirm-delete-account-btn"
              disabled={
                (deletePreview.txCount > 0 || deletePreview.rulesCount > 0) && !deleteReassignTo
              }
              onClick={() => {
                onDeleteAccount(deleteTarget, deleteReassignTo || undefined);
                setDeleteTarget(null);
              }}
            >
              Confirm Delete
            </button>
            <button type="button" className="btn" onClick={() => setDeleteTarget(null)}>
              Cancel
            </button>
          </div>
        </div>
      )}

      {showBulkMove && (
        <div className="card" style={{ marginBottom: 16 }} data-testid="bulk-move-unknown-panel">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
            <h3 style={{ margin: 0 }}>Move transactions from "unknown" to account...</h3>
            <button type="button" className="btn btn-sm" onClick={() => setShowBulkMove(false)}>
              Close
            </button>
          </div>
          <div className="form-row" style={{ marginBottom: 8 }}>
            <div className="field">
              <label>Search</label>
              <input
                type="text"
                data-testid="bulk-move-search"
                placeholder="Name / counterparty / notes"
                value={bulkFilters.search}
                onChange={(e) => setBulkFilters((f) => ({ ...f, search: e.target.value }))}
              />
            </div>
            <div className="field">
              <label>From date</label>
              <input
                type="date"
                data-testid="bulk-move-date-from"
                value={bulkFilters.dateFrom}
                onChange={(e) => setBulkFilters((f) => ({ ...f, dateFrom: e.target.value }))}
              />
            </div>
            <div className="field">
              <label>To date</label>
              <input
                type="date"
                data-testid="bulk-move-date-to"
                value={bulkFilters.dateTo}
                onChange={(e) => setBulkFilters((f) => ({ ...f, dateTo: e.target.value }))}
              />
            </div>
            <div className="field">
              <label>Category</label>
              <select
                aria-label="Bulk move category"
                data-testid="bulk-move-category"
                value={bulkFilters.category}
                onChange={(e) => setBulkFilters((f) => ({ ...f, category: e.target.value }))}
              >
                <option value="all">All categories</option>
                {dataset.categories.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label>Type</label>
              <select
                aria-label="Bulk move type"
                data-testid="bulk-move-type"
                value={bulkFilters.type}
                onChange={(e) =>
                  setBulkFilters((f) => ({ ...f, type: e.target.value as 'all' | TransactionType }))
                }
              >
                <option value="all">All types</option>
                <option value="expense">expense</option>
                <option value="income">income</option>
                <option value="transfer">transfer</option>
                <option value="refund">refund</option>
              </select>
            </div>
            <div className="field">
              <label>Status</label>
              <select
                aria-label="Bulk move status"
                value={bulkFilters.status}
                onChange={(e) => setBulkFilters((f) => ({ ...f, status: e.target.value }))}
              >
                <option value="all">All status</option>
                <option value="review">review</option>
                <option value="auto">auto</option>
                <option value="confirmed">confirmed</option>
              </select>
            </div>
          </div>
          <div className="form-row">
            <div className="field">
              <label>Debt</label>
              <select
                aria-label="Bulk move debt"
                value={bulkFilters.debt}
                onChange={(e) => setBulkFilters((f) => ({ ...f, debt: e.target.value }))}
              >
                <option value="all">All debts</option>
                {dataset.debts.map((d) => (
                  <option key={d.name} value={d.name}>
                    {d.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label>Recurring</label>
              <select
                aria-label="Bulk move recurring"
                value={bulkFilters.recurring}
                onChange={(e) => setBulkFilters((f) => ({ ...f, recurring: e.target.value }))}
              >
                <option value="all">All recurring</option>
                {dataset.recurring.map((r) => (
                  <option key={r.name} value={r.name}>
                    {r.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label>Min ₹</label>
              <input
                type="number"
                value={bulkFilters.amountMin}
                onChange={(e) => setBulkFilters((f) => ({ ...f, amountMin: e.target.value }))}
              />
            </div>
            <div className="field">
              <label>Max ₹</label>
              <input
                type="number"
                value={bulkFilters.amountMax}
                onChange={(e) => setBulkFilters((f) => ({ ...f, amountMax: e.target.value }))}
              />
            </div>
            <div className="field">
              <label>Destination Account</label>
              <select
                aria-label="Bulk move target account"
                data-testid="bulk-move-target-select"
                value={
                  nonUnknownAccounts.includes(bulkTargetAccount)
                    ? bulkTargetAccount
                    : (nonUnknownAccounts[0] ?? '')
                }
                onChange={(e) => setBulkTargetAccount(e.target.value)}
              >
                {nonUnknownAccounts.map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </select>
            </div>
            <button
              type="button"
              className="btn btn-primary"
              data-testid="confirm-bulk-move-btn"
              disabled={unknownTxnsMatched.rows.length === 0 || nonUnknownAccounts.length === 0}
              onClick={() => {
                const target = nonUnknownAccounts.includes(bulkTargetAccount)
                  ? bulkTargetAccount
                  : (nonUnknownAccounts[0] ?? '');
                if (!target) return;
                onBulkMoveFromUnknown({ ...bulkFilters, account: 'unknown' }, target);
                setShowBulkMove(false);
              }}
            >
              Move {unknownTxnsMatched.rows.length} txns ({formatINR(unknownTxnsMatched.totalAmount)})
            </button>
          </div>
        </div>
      )}

      <div className="charts-grid" style={{ marginBottom: 16 }}>
        <div className="card" data-testid="wealth-net-worth-timeline">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: 8 }}>
            <h3 style={{ margin: 0 }}>Net Worth Over Time</h3>
            {timeline.earliestSnapshotDate && (
              <span className="muted" style={{ fontSize: '0.74rem' }}>
                Only dates ≥ earliest snapshot ({timeline.earliestSnapshotDate})
              </span>
            )}
          </div>
          {timeline.points.length === 0 ? (
            <div className="empty-state">
              Enter at least one balance snapshot to plot net worth over time (only dates on or after the earliest snapshot are shown).
            </div>
          ) : (
            <ResponsiveContainer width="100%" height={240}>
              <LineChart data={timeline.points}>
                <CartesianGrid strokeDasharray="3 3" stroke="#262c3d" />
                <XAxis dataKey="date" stroke="#8d96ab" fontSize={11} />
                <YAxis stroke="#8d96ab" fontSize={11} />
                <Tooltip {...DARK_TOOLTIP_PROPS} formatter={(val) => formatINR(Number(val))} />
                <Line
                  type="monotone"
                  dataKey="netWorth"
                  name="Net Worth"
                  stroke="#4f8cff"
                  strokeWidth={2.5}
                  dot={{ r: 2 }}
                />
              </LineChart>
            </ResponsiveContainer>
          )}
        </div>

        <div className="card" data-testid="wealth-accounts-timeline">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: 8 }}>
            <h3 style={{ margin: 0 }}>Account Balances Stacked Over Time</h3>
            {timeline.earliestSnapshotDate && (
              <span className="muted" style={{ fontSize: '0.74rem' }}>
                From {timeline.earliestSnapshotDate} (negative = owed)
              </span>
            )}
          </div>
          {timeline.points.length === 0 || timeline.accountNames.length === 0 ? (
            <div className="empty-state">No snapshot history yet to stack account balances.</div>
          ) : (
            <ResponsiveContainer width="100%" height={240}>
              <AreaChart data={timeline.points}>
                <CartesianGrid strokeDasharray="3 3" stroke="#262c3d" />
                <XAxis dataKey="date" stroke="#8d96ab" fontSize={11} />
                <YAxis stroke="#8d96ab" fontSize={11} />
                <Tooltip {...DARK_TOOLTIP_PROPS} formatter={(val) => formatINR(Number(val))} />
                <Legend />
                {timeline.accountNames.map((acc, idx) => {
                  const color = CATEGORY_COLOR_PALETTE[idx % CATEGORY_COLOR_PALETTE.length];
                  return (
                    <Area
                      key={acc}
                      type="monotone"
                      dataKey={acc}
                      stackId="acc"
                      stroke={color}
                      fill={color}
                      fillOpacity={0.35}
                    />
                  );
                })}
              </AreaChart>
            </ResponsiveContainer>
          )}
        </div>
      </div>

      <div className="two-col">
        <div className="card" data-testid="wealth-kind-chart">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: 8 }}>
            <h3 style={{ margin: 0 }}>Distribution by Account Kind</h3>
            {onDrillDown && (
              <span className="muted" style={{ fontSize: '0.75rem' }}>
                Click a bar to view transactions
              </span>
            )}
          </div>
          <ResponsiveContainer width="100%" height={260}>
            <BarChart
              data={wealth.byKind}
              style={{ cursor: 'pointer' }}
              onClick={(state) => {
                if (state?.activeLabel) {
                  drillKind(String(state.activeLabel) as AccountKind);
                }
              }}
            >
              <CartesianGrid strokeDasharray="3 3" stroke="#262c3d" />
              <XAxis dataKey="kind" stroke="#8d96ab" fontSize={12} />
              <YAxis stroke="#8d96ab" fontSize={11} />
              <Tooltip
                {...DARK_TOOLTIP_PROPS}
                formatter={(val) => formatINR(Number(val))}
              />
              <Bar
                dataKey="total"
                name="Total"
                radius={[4, 4, 0, 0]}
                cursor="pointer"
                onClick={(entry) => {
                  const kind =
                    (entry as unknown as { kind?: AccountKind; payload?: { kind?: AccountKind } })
                      ?.payload?.kind ?? (entry as unknown as { kind?: AccountKind })?.kind;
                  if (kind) drillKind(kind);
                }}
              >
                {wealth.byKind.map((entry) => (
                  <Cell key={entry.kind} fill={KIND_COLORS[entry.kind] ?? '#4f8cff'} />
                ))}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>

        <div className="table-wrap">
          <table data-testid="wealth-accounts-table">
            <thead>
              <tr>
                <th>Account</th>
                <th>Kind</th>
                <th>Snapshot Date</th>
                <th className="num">Snapshot</th>
                <th className="num">Flows Since</th>
                <th className="num">Current</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {wealth.accounts.map((a) => (
                <tr key={a.account} data-testid={`account-row-${a.account}`}>
                  <td>
                    <button
                      type="button"
                      data-testid={`drill-account-${a.account}`}
                      title={`View transactions for ${a.account}`}
                      onClick={() => onDrillDown?.({ account: a.account })}
                      style={{
                        background: 'none',
                        border: 'none',
                        padding: 0,
                        color: 'var(--accent)',
                        fontWeight: 700,
                        cursor: 'pointer',
                        textAlign: 'left',
                      }}
                    >
                      {a.account}
                    </button>
                  </td>
                  <td>
                    <span className="badge">{a.kind}</span>
                  </td>
                  <td className="muted">{a.snapshotDate ?? 'None'}</td>
                  <td className="num">{formatINR(a.snapshotBalance)}</td>
                  <td
                    className="num"
                    style={{ color: a.flowSinceSnapshot >= 0 ? 'var(--ok)' : 'var(--danger)' }}
                  >
                    {formatINR(a.flowSinceSnapshot)}
                  </td>
                  <td className="num">
                    <strong>{formatINR(a.currentBalance)}</strong>
                  </td>
                  <td>
                    <div className="action-group" style={{ flexWrap: 'nowrap' }}>
                      <button
                        type="button"
                        className="btn btn-sm"
                        title="Edit account"
                        data-testid={`edit-account-${a.account}`}
                        onClick={() => startEditAccount(a.account)}
                      >
                        <Pencil size={13} />
                      </button>
                      <button
                        type="button"
                        className="btn btn-sm"
                        title="Merge into another account"
                        data-testid={`merge-account-${a.account}`}
                        disabled={snapshotAccountOptions.length < 2}
                        onClick={() => openMerge(a.account)}
                      >
                        <GitMerge size={13} />
                      </button>
                      {a.account === 'unknown' && (
                        <button
                          type="button"
                          className="btn btn-sm"
                          title="Move transactions from unknown to account"
                          data-testid="move-unknown-txns-btn"
                          onClick={() => {
                            setBulkFilters({ ...createDefaultTransactionFilters(), account: 'unknown' });
                            setShowBulkMove((v) => !v);
                          }}
                        >
                          <ArrowRightLeft size={13} /> Move txns...
                        </button>
                      )}
                      <button
                        type="button"
                        className="btn btn-sm btn-danger"
                        title="Delete account"
                        data-testid={`delete-account-${a.account}`}
                        disabled={snapshotAccountOptions.length < 2 && dataset.transactions.some((t) => t.account === a.account || t.to_account === a.account)}
                        onClick={() => openDelete(a.account)}
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
