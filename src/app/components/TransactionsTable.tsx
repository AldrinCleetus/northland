import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, Bookmark, Plus, Repeat, Settings2, Trash2 } from 'lucide-react';
import {
  Account,
  createDefaultTransactionFilters,
  Debt,
  filterAndSortTransactions,
  RecurringEntry,
  sanitizeObsidianTag,
  SortDirection,
  todayIso,
  Transaction,
  TransactionFilterState,
  TransactionPreset,
  TransactionSortField,
  TransactionType,
  validatePreset,
} from '../../core';
import { formatINR } from './OverviewStats';
import { EntitySelectWithAdd } from './EntitySelectWithAdd';
import { PresetsManager } from './PresetsManager';

export interface NewTransactionInput {
  date: string;
  time?: string;
  name: string;
  amount: number;
  type: TransactionType;
  category: string;
  account: string;
  to_account?: string;
  debt?: string;
  recurring?: string;
  source?: string;
  notes?: string;
  tags?: string[];
}

interface TransactionsTableProps {
  transactions: Transaction[];
  categories: string[];
  accounts: Account[];
  debts: Debt[];
  recurring: RecurringEntry[];
  presets: TransactionPreset[];
  filters: TransactionFilterState;
  onChangeFilters: (next: TransactionFilterState) => void;
  sortField: TransactionSortField;
  sortDir: SortDirection;
  onChangeSort: (field: TransactionSortField) => void;
  page: number;
  onChangePage: (page: number) => void;
  pageSize: number;
  onChangePageSize: (size: number) => void;
  onAddTransaction: (input: NewTransactionInput) => void;
  onUpdateTx: (id: string, patch: Partial<Transaction>) => void;
  onDeleteTx: (id: string) => void;
  onMakeRecurring: (tx: Transaction) => void;
  onQuickAddDebt: (name: string) => void;
  onQuickAddRecurring: (name: string, hint?: { amount?: number; category?: string; date?: string }) => void;
  onSavePreset: (preset: TransactionPreset, index?: number) => void;
  onDeletePreset: (index: number) => void;
  onReorderPreset: (fromIndex: number, toIndex: number) => void;
  onStartSavePresetFromTx: (tx: Transaction) => void;
  onQuickAddCategory: (name: string) => void;
}

export const TransactionsTable: React.FC<TransactionsTableProps> = ({
  transactions,
  categories,
  accounts,
  debts,
  recurring,
  presets,
  filters,
  onChangeFilters,
  sortField,
  sortDir,
  onChangeSort,
  page,
  onChangePage,
  pageSize,
  onChangePageSize,
  onAddTransaction,
  onUpdateTx,
  onDeleteTx,
  onMakeRecurring,
  onQuickAddDebt,
  onQuickAddRecurring,
  onSavePreset,
  onDeletePreset,
  onReorderPreset,
  onStartSavePresetFromTx,
  onQuickAddCategory,
}) => {
  const [editingId, setEditingId] = useState<string | null>(null);

  // Add transaction panel mode: closed -> picker (presets grid + blank) -> preset form | blank form | manage presets
  const [addPanelMode, setAddPanelMode] = useState<'closed' | 'picker' | 'preset' | 'blank' | 'manage'>('closed');
  const [activePresetIndex, setActivePresetIndex] = useState<number | null>(null);
  const [presetFocusNonce, setPresetFocusNonce] = useState(0);
  const presetAmountRef = useRef<HTMLInputElement | null>(null);
  const presetDateRef = useRef<HTMLInputElement | null>(null);

  // Compact preset quick-add state
  const [pDate, setPDate] = useState(todayIso());
  const [pAmount, setPAmount] = useState('');
  const [pName, setPName] = useState('');
  const [pType, setPType] = useState<TransactionType>('expense');
  const [pCategory, setPCategory] = useState(categories[0] ?? 'Food');
  const [pAccount, setPAccount] = useState(accounts[0]?.name ?? 'HDFC-UPI');
  const [pToAccount, setPToAccount] = useState('');
  const [pDebt, setPDebt] = useState('');
  const [pRecurring, setPRecurring] = useState('');
  const [pSource, setPSource] = useState('');
  const [pNotes, setPNotes] = useState('');
  const [pTags, setPTags] = useState('');

  // Add custom transaction form state (Blank transaction)
  const [newDate, setNewDate] = useState(todayIso());
  const [newTime, setNewTime] = useState('');
  const [newName, setNewName] = useState('');
  const [newAmount, setNewAmount] = useState('');
  const [newType, setNewType] = useState<TransactionType>('expense');
  const [newCategory, setNewCategory] = useState(categories[0] ?? 'Food');
  const [newAccount, setNewAccount] = useState(accounts[0]?.name ?? 'HDFC-UPI');
  const [newToAccount, setNewToAccount] = useState('');
  const [newDebt, setNewDebt] = useState('');
  const [newRecurring, setNewRecurring] = useState('');
  const [newSource, setNewSource] = useState('');
  const [newNotes, setNewNotes] = useState('');

  // Inline edit draft for text/number fields
  const [editDraft, setEditDraft] = useState<Partial<Transaction>>({});

  const accountOptions = useMemo(
    () =>
      Array.from(
        new Set([
          ...accounts.map((a) => a.name),
          ...transactions.map((t) => t.account).filter(Boolean),
          ...transactions.map((t) => t.to_account ?? '').filter(Boolean),
        ])
      ).sort(),
    [accounts, transactions]
  );

  const toggleSort = (field: TransactionSortField) => {
    onChangeSort(field);
  };

  const sortIndicator = (field: TransactionSortField) => {
    if (sortField !== field) return ' ↕';
    return sortDir === 'asc' ? ' ▲' : ' ▼';
  };

  const { rows: sortedAndFiltered, totalAmount } = useMemo(
    () => filterAndSortTransactions(transactions, filters, sortField, sortDir, accounts),
    [transactions, filters, sortField, sortDir, accounts]
  );

  const updateFilter = (patch: Partial<TransactionFilterState>) => {
    onChangeFilters({ ...filters, ...patch });
    onChangePage(1);
  };

  const hasActiveFilters = useMemo(() => {
    const def = createDefaultTransactionFilters();
    return (
      filters.search !== def.search ||
      filters.dateFrom !== def.dateFrom ||
      filters.dateTo !== def.dateTo ||
      filters.category !== def.category ||
      filters.account !== def.account ||
      (filters.accountKind ?? 'all') !== 'all' ||
      filters.type !== def.type ||
      filters.status !== def.status ||
      filters.debt !== def.debt ||
      filters.recurring !== def.recurring ||
      filters.amountMin !== def.amountMin ||
      filters.amountMax !== def.amountMax
    );
  }, [filters]);

  const effectiveSize = pageSize === 0 ? Math.max(1, sortedAndFiltered.length) : pageSize;
  const totalPages = Math.max(1, Math.ceil(sortedAndFiltered.length / effectiveSize));
  const safePage = Math.min(page, totalPages);
  const visible = sortedAndFiltered.slice(
    (safePage - 1) * effectiveSize,
    safePage * effectiveSize
  );

  const activePreset =
    activePresetIndex !== null && presets[activePresetIndex] ? presets[activePresetIndex] : null;

  useEffect(() => {
    if (addPanelMode !== 'preset' || !activePreset) return;
    if (activePreset.amount !== undefined) {
      presetDateRef.current?.focus();
    } else {
      presetAmountRef.current?.focus();
    }
  }, [addPanelMode, activePresetIndex, presetFocusNonce, activePreset]);

  const applyPresetToQuickForm = (preset: TransactionPreset) => {
    setPDate(todayIso());
    setPAmount(preset.amount !== undefined ? String(preset.amount) : '');
    setPName(preset.name ?? preset.label);
    setPType(preset.type ?? 'expense');
    setPCategory(preset.category ?? categories[0] ?? 'Unaccounted');
    setPAccount(preset.account ?? accounts[0]?.name ?? 'unknown');
    setPToAccount(preset.to_account ?? '');
    setPDebt(preset.debt ?? '');
    setPRecurring(preset.recurring ?? '');
    setPSource(preset.source ?? '');
    setPNotes(preset.notes ?? '');
    setPTags((preset.tags ?? []).join(', '));
  };

  const selectPreset = (idx: number) => {
    const preset = presets[idx];
    if (!preset) return;
    setActivePresetIndex(idx);
    applyPresetToQuickForm(preset);
    setAddPanelMode('preset');
    setPresetFocusNonce((n) => n + 1);
  };

  const submitPresetForm = (addAnother: boolean) => {
    if (!pName.trim() || !pDate || pAmount.trim() === '') return;
    const amtNum = Number(pAmount);
    if (!Number.isFinite(amtNum) || amtNum < 0) return;
    const extraTags = pTags
      .split(',')
      .map((s) => sanitizeObsidianTag(s))
      .filter(Boolean);

    onAddTransaction({
      date: pDate,
      name: pName.trim(),
      amount: amtNum,
      type: pType,
      category: pCategory,
      account: pAccount,
      to_account: pType === 'transfer' ? pToAccount || undefined : undefined,
      debt: pDebt || undefined,
      recurring: pRecurring || undefined,
      source: pType === 'income' ? pSource.trim() || undefined : undefined,
      notes: pNotes.trim() || undefined,
      tags: extraTags.length > 0 ? extraTags : undefined,
    });

    if (addAnother && activePreset) {
      applyPresetToQuickForm(activePreset);
      setPresetFocusNonce((n) => n + 1);
    } else {
      setAddPanelMode('closed');
      setActivePresetIndex(null);
    }
  };

  const handleCreateTx = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim() || !newDate) return;
    onAddTransaction({
      date: newDate,
      time: newTime.trim() || undefined,
      name: newName.trim(),
      amount: Math.max(0, Number(newAmount) || 0),
      type: newType,
      category: newCategory,
      account: newAccount,
      to_account: newType === 'transfer' ? newToAccount || undefined : undefined,
      debt: newDebt || undefined,
      recurring: newRecurring || undefined,
      source: newType === 'income' ? newSource.trim() || undefined : undefined,
      notes: newNotes.trim() || undefined,
    });
    setNewName('');
    setNewAmount('');
    setNewToAccount('');
    setNewNotes('');
    setNewDebt('');
    setNewRecurring('');
    setNewSource('');
    setAddPanelMode('closed');
  };

  const startEditing = (tx: Transaction) => {
    setEditingId(tx.id);
    setEditDraft({
      date: tx.date,
      name: tx.name,
      amount: tx.amount,
      notes: tx.notes ?? '',
      source: tx.source ?? '',
    });
  };

  const finishEditing = (tx: Transaction) => {
    onUpdateTx(tx.id, {
      date: editDraft.date || tx.date,
      name: (editDraft.name ?? tx.name).trim() || tx.name,
      amount: Math.max(0, Number(editDraft.amount ?? tx.amount) || 0),
      notes: editDraft.notes?.trim() || undefined,
      source: tx.type === 'income' ? editDraft.source?.trim() || undefined : undefined,
    });
    setEditingId(null);
    setEditDraft({});
  };

  return (
    <div>
      <div className="toolbar" style={{ flexWrap: 'wrap', gap: 8 }}>
        <button
          type="button"
          className="btn btn-primary btn-sm"
          data-testid="toggle-add-tx-btn"
          onClick={() => setAddPanelMode((m) => (m === 'closed' ? 'picker' : 'closed'))}
        >
          <Plus size={14} /> {addPanelMode === 'closed' ? 'Add transaction' : 'Close Add Panel'}
        </button>
        <input
          type="text"
          aria-label="Search transactions"
          data-testid="tx-search-input"
          placeholder="Search name, payee, notes, amount..."
          value={filters.search}
          onChange={(e) => updateFilter({ search: e.target.value })}
          style={{ minWidth: 210 }}
        />
        <input
          type="date"
          aria-label="Filter from date"
          data-testid="tx-date-from"
          title="From date"
          value={filters.dateFrom}
          onChange={(e) => updateFilter({ dateFrom: e.target.value })}
        />
        <input
          type="date"
          aria-label="Filter to date"
          data-testid="tx-date-to"
          title="To date"
          value={filters.dateTo}
          onChange={(e) => updateFilter({ dateTo: e.target.value })}
        />
        <select
          aria-label="Filter transactions by type"
          data-testid="tx-filter-type"
          value={filters.type}
          onChange={(e) => updateFilter({ type: e.target.value as 'all' | TransactionType })}
        >
          <option value="all">All types</option>
          <option value="expense">Expense</option>
          <option value="income">Income</option>
          <option value="transfer">Transfer</option>
          <option value="refund">Refund</option>
        </select>
        <select
          aria-label="Filter transactions by category"
          data-testid="tx-filter-category"
          value={filters.category}
          onChange={(e) => updateFilter({ category: e.target.value })}
        >
          <option value="all">All categories</option>
          {categories.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
        <select
          aria-label="Filter transactions by account"
          data-testid="tx-filter-account"
          value={filters.account}
          onChange={(e) => updateFilter({ account: e.target.value })}
        >
          <option value="all">All accounts</option>
          {accountOptions.map((a) => (
            <option key={a} value={a}>
              {a}
            </option>
          ))}
        </select>
        <select
          aria-label="Filter transactions by status"
          data-testid="tx-filter-status"
          value={filters.status}
          onChange={(e) => updateFilter({ status: e.target.value })}
        >
          <option value="all">All status</option>
          <option value="confirmed">confirmed</option>
          <option value="auto">auto</option>
          <option value="review">review</option>
        </select>
        <select
          aria-label="Filter transactions by debt"
          data-testid="tx-filter-debt"
          value={filters.debt}
          onChange={(e) => updateFilter({ debt: e.target.value })}
        >
          <option value="all">All debts</option>
          {debts.map((d) => (
            <option key={d.name} value={d.name}>
              {d.name}
            </option>
          ))}
        </select>
        <select
          aria-label="Filter transactions by recurring"
          data-testid="tx-filter-recurring"
          value={filters.recurring}
          onChange={(e) => updateFilter({ recurring: e.target.value })}
        >
          <option value="all">All recurring</option>
          {recurring.map((r) => (
            <option key={r.name} value={r.name}>
              {r.name}
            </option>
          ))}
        </select>
        <input
          type="number"
          aria-label="Minimum amount"
          data-testid="tx-amount-min"
          placeholder="Min ₹"
          value={filters.amountMin}
          onChange={(e) => updateFilter({ amountMin: e.target.value })}
          style={{ width: 90 }}
        />
        <input
          type="number"
          aria-label="Maximum amount"
          data-testid="tx-amount-max"
          placeholder="Max ₹"
          value={filters.amountMax}
          onChange={(e) => updateFilter({ amountMax: e.target.value })}
          style={{ width: 90 }}
        />
        <select
          aria-label="Transactions per page"
          value={pageSize}
          onChange={(e) => {
            onChangePageSize(Number(e.target.value));
            onChangePage(1);
          }}
        >
          <option value={25}>25 / page</option>
          <option value={50}>50 / page</option>
          <option value={100}>100 / page</option>
          <option value={0}>All ({sortedAndFiltered.length})</option>
        </select>
        {filters.accountKind && filters.accountKind !== 'all' && (
          <button
            type="button"
            className="badge"
            data-testid="tx-kind-filter-chip"
            title="Clear account kind filter"
            style={{ cursor: 'pointer', border: '1px solid var(--border)' }}
            onClick={() => updateFilter({ accountKind: 'all' })}
          >
            Account kind: {filters.accountKind} ×
          </button>
        )}
        {hasActiveFilters && (
          <button
            type="button"
            className="btn btn-sm"
            data-testid="tx-reset-filters-btn"
            onClick={() => {
              onChangeFilters(createDefaultTransactionFilters());
              onChangePage(1);
            }}
          >
            Reset
          </button>
        )}
        <span
          className="muted"
          style={{ marginLeft: 'auto', fontSize: '0.84rem' }}
          data-testid="tx-filtered-summary"
        >
          {sortedAndFiltered.length} matching · Total: <strong>{formatINR(totalAmount)}</strong>
        </span>
      </div>

      {addPanelMode === 'picker' && (
        <div className="card" style={{ marginBottom: 16 }} data-testid="add-tx-panel">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
            <h3 style={{ margin: 0, fontSize: '0.96rem' }}>Quick-Add Transaction</h3>
            <div className="action-group">
              <button
                type="button"
                className="btn btn-sm"
                data-testid="open-presets-manager-btn"
                onClick={() => setAddPanelMode('manage')}
              >
                <Settings2 size={13} /> Manage presets
              </button>
              <button
                type="button"
                className="btn btn-primary btn-sm"
                data-testid="blank-tx-btn"
                onClick={() => setAddPanelMode('blank')}
              >
                <Plus size={13} /> Blank transaction
              </button>
            </div>
          </div>

          {presets.length === 0 ? (
            <div className="muted" style={{ fontSize: '0.84rem' }}>
              No presets saved yet. Choose <strong>Blank transaction</strong>, click{' '}
              <strong>Manage presets</strong>, or use <strong>Save as preset</strong> on any row.
            </div>
          ) : (
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fill, minmax(175px, 1fr))',
                gap: 8,
              }}
              data-testid="presets-grid"
            >
              {presets.map((preset, idx) => {
                const warnings = validatePreset(preset, { accounts, categories, debts, recurring });
                return (
                  <button
                    key={`${idx}-${preset.label}`}
                    type="button"
                    className="btn"
                    data-testid={`preset-btn-${idx}`}
                    style={{
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: 'flex-start',
                      textAlign: 'left',
                      padding: '8px 10px',
                      gap: 4,
                    }}
                    onClick={() => selectPreset(idx)}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, width: '100%' }}>
                      <strong style={{ fontSize: '0.88rem' }}>{preset.label}</strong>
                      {warnings.length > 0 && (
                        <span
                          className="badge badge-warn"
                          title={warnings.join('; ')}
                          data-testid={`picker-preset-warn-${idx}`}
                          style={{ marginLeft: 'auto', fontSize: '0.72rem' }}
                        >
                          <AlertTriangle size={11} />
                        </span>
                      )}
                    </div>
                    <span className="muted" style={{ fontSize: '0.75rem' }}>
                      {[
                        preset.type ?? 'expense',
                        preset.amount !== undefined ? formatINR(preset.amount) : 'Enter ₹',
                        preset.to_account
                          ? `${preset.account ?? '?'} → ${preset.to_account}`
                          : preset.account,
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}

      {addPanelMode === 'manage' && (
        <PresetsManager
          presets={presets}
          accounts={accounts}
          categories={categories}
          debts={debts}
          recurring={recurring}
          onSavePreset={onSavePreset}
          onDeletePreset={onDeletePreset}
          onReorderPreset={onReorderPreset}
          onQuickAddCategory={onQuickAddCategory}
          onClose={() => setAddPanelMode('picker')}
        />
      )}

      {addPanelMode === 'preset' && activePreset && (
        <div className="card" style={{ marginBottom: 16 }} data-testid="preset-quick-form">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <h3 style={{ margin: 0, fontSize: '0.96rem' }}>Quick Add: {activePreset.label}</h3>
              {(() => {
                const warnings = validatePreset(activePreset, { accounts, categories, debts, recurring });
                return warnings.length > 0 ? (
                  <span className="badge badge-warn" data-testid="preset-form-warning">
                    <AlertTriangle size={12} /> {warnings.join(', ')}
                  </span>
                ) : null;
              })()}
            </div>
            <div className="action-group">
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => setAddPanelMode('picker')}
              >
                All presets
              </button>
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => setAddPanelMode('closed')}
              >
                Cancel (Esc)
              </button>
            </div>
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              submitPresetForm(false);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.preventDefault();
                setAddPanelMode('closed');
              } else if (e.key === 'Enter' && e.shiftKey) {
                e.preventDefault();
                submitPresetForm(true);
              }
            }}
            className="form-row"
          >
            <div className="field">
              <label>Amount (INR)</label>
              <input
                ref={presetAmountRef}
                type="number"
                step="0.01"
                min="0"
                required
                aria-label="Preset amount"
                data-testid="preset-form-amount"
                placeholder="0.00"
                value={pAmount}
                onChange={(e) => setPAmount(e.target.value)}
                style={{ width: 120 }}
              />
            </div>
            <div className="field">
              <label>Date</label>
              <input
                ref={presetDateRef}
                type="date"
                required
                aria-label="Preset date"
                data-testid="preset-form-date"
                value={pDate}
                onChange={(e) => setPDate(e.target.value)}
              />
            </div>
            <div className="field">
              <label>Name</label>
              <input
                type="text"
                required
                aria-label="Preset transaction name"
                data-testid="preset-form-name"
                value={pName}
                onChange={(e) => setPName(e.target.value)}
              />
            </div>
            <div className="field">
              <label>Type</label>
              <select
                aria-label="Preset transaction type"
                data-testid="preset-form-type"
                value={pType}
                onChange={(e) => setPType(e.target.value as TransactionType)}
              >
                <option value="expense">expense</option>
                <option value="income">income</option>
                <option value="transfer">transfer</option>
                <option value="refund">refund</option>
              </select>
            </div>
            <div className="field">
              <label>Category</label>
              <EntitySelectWithAdd
                entityLabel="category"
                ariaLabel="Preset transaction category"
                dataTestId="preset-form-category"
                value={pCategory}
                options={categories}
                onChange={setPCategory}
                onCreateNew={onQuickAddCategory}
              />
            </div>
            <div className="field">
              <label>Account</label>
              <select
                aria-label="Preset transaction account"
                data-testid="preset-form-account"
                value={pAccount}
                onChange={(e) => setPAccount(e.target.value)}
              >
                {Array.from(
                  new Set(['unknown', ...accounts.map((a) => a.name), ...(pAccount ? [pAccount] : [])])
                ).map((a) => (
                  <option key={a} value={a}>
                    {a}
                  </option>
                ))}
              </select>
            </div>
            {pType === 'transfer' && (
              <div className="field">
                <label>To Account</label>
                <select
                  aria-label="Preset transaction to account"
                  data-testid="preset-form-to-account"
                  value={pToAccount}
                  onChange={(e) => setPToAccount(e.target.value)}
                >
                  <option value="">Select destination...</option>
                  {Array.from(
                    new Set([
                      ...accounts.filter((a) => a.name !== 'unknown' && a.name !== pAccount).map((a) => a.name),
                      ...(pToAccount ? [pToAccount] : []),
                    ])
                  ).map((a) => (
                    <option key={a} value={a}>
                      {a}
                    </option>
                  ))}
                </select>
              </div>
            )}
            {pType === 'income' && (
              <div className="field">
                <label>Source</label>
                <input
                  type="text"
                  aria-label="Preset transaction source"
                  data-testid="preset-form-source"
                  value={pSource}
                  onChange={(e) => setPSource(e.target.value)}
                />
              </div>
            )}
            <div className="field">
              <label>Debt (optional)</label>
              <select
                aria-label="Preset transaction debt"
                data-testid="preset-form-debt"
                value={pDebt}
                onChange={(e) => setPDebt(e.target.value)}
              >
                <option value="">None</option>
                {Array.from(new Set([...debts.map((d) => d.name), ...(pDebt ? [pDebt] : [])])).map(
                  (d) => (
                    <option key={d} value={d}>
                      {d}
                    </option>
                  )
                )}
              </select>
            </div>
            <div className="field">
              <label>Recurring (optional)</label>
              <select
                aria-label="Preset transaction recurring"
                data-testid="preset-form-recurring"
                value={pRecurring}
                onChange={(e) => setPRecurring(e.target.value)}
              >
                <option value="">None</option>
                {Array.from(
                  new Set([...recurring.map((r) => r.name), ...(pRecurring ? [pRecurring] : [])])
                ).map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label>Notes</label>
              <input
                type="text"
                aria-label="Preset transaction notes"
                data-testid="preset-form-notes"
                value={pNotes}
                onChange={(e) => setPNotes(e.target.value)}
              />
            </div>
            <div className="field">
              <label>Extra Tags</label>
              <input
                type="text"
                aria-label="Preset transaction tags"
                placeholder="comma-separated"
                value={pTags}
                onChange={(e) => setPTags(e.target.value)}
              />
            </div>
            <div className="action-group" style={{ marginTop: 18 }}>
              <button
                type="submit"
                className="btn btn-primary"
                data-testid="save-preset-tx-btn"
              >
                Save (Enter)
              </button>
              <button
                type="button"
                className="btn"
                data-testid="save-and-add-another-btn"
                onClick={() => submitPresetForm(true)}
              >
                Save &amp; add another (Shift+Enter)
              </button>
            </div>
          </form>
        </div>
      )}

      {addPanelMode === 'blank' && (
        <div className="card" style={{ marginBottom: 16 }} data-testid="add-tx-form">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
            <h3 style={{ margin: 0, fontSize: '0.96rem' }}>Add Custom Transaction</h3>
            <button type="button" className="btn btn-sm" onClick={() => setAddPanelMode('picker')}>
              Back to presets
            </button>
          </div>
          <form onSubmit={handleCreateTx} className="form-row">
            <div className="field">
              <label>Date</label>
              <input
                type="date"
                aria-label="New transaction date"
                value={newDate}
                onChange={(e) => setNewDate(e.target.value)}
                required
              />
            </div>
            <div className="field">
              <label>Time</label>
              <input
                type="text"
                aria-label="New transaction time"
                placeholder="14:30"
                value={newTime}
                onChange={(e) => setNewTime(e.target.value)}
                style={{ width: 80 }}
              />
            </div>
            <div className="field">
              <label>Name</label>
              <input
                type="text"
                aria-label="New transaction name"
                placeholder="e.g. Cash Lunch"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                required
              />
            </div>
            <div className="field">
              <label>Amount (INR)</label>
              <input
                type="number"
                step="0.01"
                aria-label="New transaction amount"
                placeholder="250"
                value={newAmount}
                onChange={(e) => setNewAmount(e.target.value)}
                style={{ width: 110 }}
                required
              />
            </div>
            <div className="field">
              <label>Type</label>
              <select
                aria-label="New transaction type"
                value={newType}
                onChange={(e) => setNewType(e.target.value as TransactionType)}
              >
                <option value="expense">expense</option>
                <option value="income">income</option>
                <option value="transfer">transfer</option>
                <option value="refund">refund</option>
              </select>
            </div>
            <div className="field">
              <label>Category</label>
              <EntitySelectWithAdd
                entityLabel="category"
                ariaLabel="New transaction category"
                dataTestId="new-tx-category-select"
                value={newCategory}
                options={categories}
                onChange={setNewCategory}
                onCreateNew={onQuickAddCategory}
              />
            </div>
            <div className="field">
              <label>Account</label>
              <select
                aria-label="New transaction account"
                value={newAccount}
                onChange={(e) => setNewAccount(e.target.value)}
              >
                {Array.from(new Set(['unknown', ...accounts.map((a) => a.name)])).map((a) => (
                  <option key={a} value={a}>
                    {a}
                  </option>
                ))}
              </select>
            </div>
            {newType === 'transfer' && (
              <div className="field">
                <label>To Account</label>
                <select
                  aria-label="New transaction to account"
                  value={newToAccount}
                  onChange={(e) => setNewToAccount(e.target.value)}
                >
                  <option value="">Select destination...</option>
                  {accounts
                    .filter((a) => a.name !== 'unknown' && a.name !== newAccount)
                    .map((a) => (
                      <option key={a.name} value={a.name}>
                        {a.name}
                      </option>
                    ))}
                </select>
              </div>
            )}
            <div className="field">
              <label>Debt (optional)</label>
              <EntitySelectWithAdd
                entityLabel="debt"
                emptyLabel="None"
                ariaLabel="New transaction debt"
                value={newDebt}
                options={debts.map((d) => d.name)}
                onChange={setNewDebt}
                onCreateNew={onQuickAddDebt}
              />
            </div>
            <div className="field">
              <label>Recurring (optional)</label>
              <EntitySelectWithAdd
                entityLabel="recurring"
                emptyLabel="None"
                ariaLabel="New transaction recurring"
                value={newRecurring}
                options={recurring.map((r) => r.name)}
                onChange={setNewRecurring}
                onCreateNew={(name) =>
                  onQuickAddRecurring(name, {
                    amount: Number(newAmount) || 0,
                    category: newCategory,
                    date: newDate,
                  })
                }
              />
            </div>
            {newType === 'income' && (
              <div className="field">
                <label>Source</label>
                <input
                  type="text"
                  placeholder="e.g. Netstratum"
                  value={newSource}
                  onChange={(e) => setNewSource(e.target.value)}
                />
              </div>
            )}
            <div className="field">
              <label>Notes</label>
              <input
                type="text"
                placeholder="Optional note"
                value={newNotes}
                onChange={(e) => setNewNotes(e.target.value)}
              />
            </div>
            <button type="submit" className="btn btn-primary" data-testid="save-custom-tx-btn">
              Add Transaction
            </button>
          </form>
        </div>
      )}

      <div className="table-wrap">
        <table data-testid="transactions-table">
          <thead>
            <tr>
              <th className="sortable" onClick={() => toggleSort('date')} data-testid="sort-tx-date">
                Date{sortIndicator('date')}
              </th>
              <th className="sortable" onClick={() => toggleSort('name')} data-testid="sort-tx-name">
                Name / Notes{sortIndicator('name')}
              </th>
              <th className="sortable" onClick={() => toggleSort('type')}>
                Type{sortIndicator('type')}
              </th>
              <th className="sortable" onClick={() => toggleSort('category')}>
                Category{sortIndicator('category')}
              </th>
              <th className="sortable" onClick={() => toggleSort('account')}>
                Account{sortIndicator('account')}
              </th>
              <th>Links</th>
              <th className="sortable" onClick={() => toggleSort('status')}>
                Status{sortIndicator('status')}
              </th>
              <th className="num sortable" onClick={() => toggleSort('amount')} data-testid="sort-tx-amount">
                Amount{sortIndicator('amount')}
              </th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {visible.map((tx) => {
              const isEditing = editingId === tx.id;
              return (
                <tr key={tx.id}>
                  <td style={{ whiteSpace: 'nowrap' }}>
                    {isEditing ? (
                      <input
                        type="date"
                        value={editDraft.date ?? tx.date}
                        onChange={(e) => setEditDraft((d) => ({ ...d, date: e.target.value }))}
                      />
                    ) : (
                      <>
                        {tx.date} {tx.time ? <span className="muted">{tx.time}</span> : null}
                      </>
                    )}
                  </td>
                  <td>
                    {isEditing ? (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                        <input
                          type="text"
                          value={editDraft.name ?? tx.name}
                          onChange={(e) => setEditDraft((d) => ({ ...d, name: e.target.value }))}
                        />
                        <input
                          type="text"
                          placeholder="Notes..."
                          value={editDraft.notes ?? ''}
                          onChange={(e) => setEditDraft((d) => ({ ...d, notes: e.target.value }))}
                        />
                      </div>
                    ) : (
                      <div>
                        <div>{tx.name}</div>
                        {tx.notes && (
                          <div className="muted" style={{ fontSize: '0.76rem' }}>
                            {tx.notes}
                          </div>
                        )}
                      </div>
                    )}
                  </td>
                  <td>
                    {isEditing ? (
                      <select
                        value={tx.type}
                        onChange={(e) =>
                          onUpdateTx(tx.id, { type: e.target.value as TransactionType })
                        }
                      >
                        <option value="expense">expense</option>
                        <option value="income">income</option>
                        <option value="transfer">transfer</option>
                        <option value="refund">refund</option>
                      </select>
                    ) : (
                      <span className="badge">{tx.type}</span>
                    )}
                  </td>
                  <td>
                    {isEditing ? (
                      <EntitySelectWithAdd
                        entityLabel="category"
                        ariaLabel={`Category for ${tx.id}`}
                        value={tx.category}
                        options={categories}
                        onChange={(val) => onUpdateTx(tx.id, { category: val })}
                        onCreateNew={onQuickAddCategory}
                      />
                    ) : (
                      tx.category
                    )}
                  </td>
                  <td>
                    {isEditing ? (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                        <select
                          value={tx.account}
                          onChange={(e) => onUpdateTx(tx.id, { account: e.target.value })}
                        >
                          {Array.from(
                            new Set(['unknown', ...accounts.map((a) => a.name), tx.account])
                          ).map((a) => (
                            <option key={a} value={a}>
                              {a}
                            </option>
                          ))}
                        </select>
                        {tx.type === 'transfer' && (
                          <select
                            aria-label={`To account for ${tx.id}`}
                            value={tx.to_account ?? ''}
                            onChange={(e) =>
                              onUpdateTx(tx.id, { to_account: e.target.value || undefined })
                            }
                          >
                            <option value="">→ To account...</option>
                            {accounts
                              .filter((a) => a.name !== 'unknown' && a.name !== tx.account)
                              .map((a) => (
                                <option key={a.name} value={a.name}>
                                  → {a.name}
                                </option>
                              ))}
                          </select>
                        )}
                      </div>
                    ) : tx.type === 'transfer' ? (
                      <span>
                        {tx.account} → {tx.to_account ?? <span className="badge badge-danger">unresolved</span>}
                      </span>
                    ) : (
                      tx.account
                    )}
                  </td>
                  <td>
                    {isEditing ? (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                        <EntitySelectWithAdd
                          entityLabel="debt"
                          emptyLabel="No debt"
                          ariaLabel={`Debt for ${tx.id}`}
                          value={tx.debt ?? ''}
                          options={debts.map((d) => d.name)}
                          onChange={(val) => onUpdateTx(tx.id, { debt: val || undefined })}
                          onCreateNew={onQuickAddDebt}
                        />
                        <EntitySelectWithAdd
                          entityLabel="recurring"
                          emptyLabel="No recurring"
                          ariaLabel={`Recurring for ${tx.id}`}
                          value={tx.recurring ?? ''}
                          options={recurring.map((r) => r.name)}
                          onChange={(val) => onUpdateTx(tx.id, { recurring: val || undefined })}
                          onCreateNew={(name) =>
                            onQuickAddRecurring(name, {
                              amount: tx.amount,
                              category: tx.category,
                              date: tx.date,
                            })
                          }
                        />
                        {tx.type === 'income' && (
                          <input
                            type="text"
                            placeholder="Source"
                            value={editDraft.source ?? ''}
                            onChange={(e) =>
                              setEditDraft((d) => ({ ...d, source: e.target.value }))
                            }
                          />
                        )}
                      </div>
                    ) : (
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
                        {tx.debt && <span className="badge">Debt: {tx.debt}</span>}
                        {tx.recurring && <span className="badge">Rec: {tx.recurring}</span>}
                        {tx.source && <span className="badge">Src: {tx.source}</span>}
                      </div>
                    )}
                  </td>
                  <td>
                    <span
                      className={`badge ${
                        tx.status === 'review'
                          ? 'badge-warn'
                          : tx.status === 'confirmed'
                            ? 'badge-ok'
                            : ''
                      }`}
                    >
                      {tx.status}
                    </span>
                  </td>
                  <td className="num">
                    {isEditing ? (
                      <input
                        type="number"
                        step="0.01"
                        value={editDraft.amount ?? tx.amount}
                        onChange={(e) =>
                          setEditDraft((d) => ({
                            ...d,
                            amount: Math.max(0, Number(e.target.value) || 0),
                          }))
                        }
                        style={{ width: 90, textAlign: 'right' }}
                      />
                    ) : (
                      formatINR(tx.amount)
                    )}
                  </td>
                  <td>
                    <div className="action-group" style={{ flexWrap: 'nowrap' }}>
                      <button
                        type="button"
                        className="btn btn-sm"
                        onClick={() => (isEditing ? finishEditing(tx) : startEditing(tx))}
                      >
                        {isEditing ? 'Save' : 'Edit'}
                      </button>
                      <button
                        type="button"
                        className="btn btn-sm"
                        title="Make recurring"
                        onClick={() => onMakeRecurring(tx)}
                      >
                        <Repeat size={13} />
                      </button>
                      <button
                        type="button"
                        className="btn btn-sm"
                        title="Save as preset"
                        data-testid={`tx-save-preset-${tx.id}`}
                        onClick={() => onStartSavePresetFromTx(tx)}
                      >
                        <Bookmark size={13} />
                      </button>
                      <span className="action-sep" aria-hidden="true" />
                      <button
                        type="button"
                        className="btn btn-sm btn-danger"
                        title="Delete transaction"
                        onClick={() => onDeleteTx(tx.id)}
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {totalPages > 1 && (
        <div className="pagination-bar">
          <span className="muted">
            Showing {(safePage - 1) * effectiveSize + 1}–
            {Math.min(safePage * effectiveSize, sortedAndFiltered.length)} of{' '}
            {sortedAndFiltered.length}
          </span>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <button
              type="button"
              className="btn btn-sm"
              disabled={safePage <= 1}
              onClick={() => onChangePage(Math.max(1, safePage - 1))}
            >
              Prev
            </button>
            <span>
              Page {safePage} / {totalPages}
            </span>
            <button
              type="button"
              className="btn btn-sm"
              disabled={safePage >= totalPages}
              onClick={() => onChangePage(Math.min(totalPages, safePage + 1))}
            >
              Next
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
