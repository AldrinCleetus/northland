import React, { useEffect, useMemo, useState } from 'react';
import { Bookmark, BookmarkPlus, Check, CheckCheck, Landmark, PlusCircle, Repeat, Trash2 } from 'lucide-react';
import {
  Account,
  AccountKind,
  Debt,
  matchesTransactionSearch,
  RecurringEntry,
  resolveTransferTargetByDigits,
  Transaction,
  TransactionType,
} from '../../core';
import { EntitySelectWithAdd } from './EntitySelectWithAdd';

interface ReviewQueueProps {
  reviewTransactions: Transaction[];
  categories: string[];
  accounts: Account[];
  debts: Debt[];
  recurring: RecurringEntry[];
  onUpdateTx: (id: string, patch: Partial<Transaction>) => void;
  onConfirmTx: (id: string) => void;
  onConfirmMany: (ids: string[]) => void;
  onConfirmAndSaveRule: (tx: Transaction) => void;
  onSaveRulesAndConfirmMany: (ids: string[]) => void;
  onBulkUpdate: (ids: string[], patch: Partial<Transaction>) => void;
  onMakeRecurring: (tx: Transaction) => void;
  onStartSavePresetFromTx: (tx: Transaction) => void;
  onDiscardTx: (id: string) => void;
  onDiscardMany: (ids: string[]) => void;
  onLinkOwnAccountDigits: (accountName: string, digits: string) => void;
  onAddAccountForInstrument: (rawInstrument: string, newAccount: Account) => void;
  onQuickAddDebt: (name: string) => void;
  onQuickAddRecurring: (name: string, hint?: { amount?: number; category?: string; date?: string }) => void;
  onQuickAddCategory: (name: string) => void;
  initialReasonFilter?: { reason: string; seq: number };
}

export const REASON_LABELS: Record<string, string> = {
  high_confidence: 'High confidence (ready to approve)',
  possible_duplicate: 'Possible duplicate',
  over_5000: 'Over ₹5,000',
  ultima_review: 'Ultima (needs rule)',
  charged_after_ended: 'Charged after ended',
  credit_review: 'Credit review',
  unclassified_credit: 'Unclassified credit',
  transfer_review: 'Transfer review',
  unresolved_transfer: 'Unresolved transfer',
  ambiguous_transfer_pair: 'Ambiguous transfer pair',
  self_transfer_after_merge: 'Self-transfer after merge',
  unknown_account: 'Unknown account',
  ambiguous_account: 'Ambiguous account',
  personal_small_transport: 'Personal ₹20-300 (Uber?)',
  personal_payee: 'Personal payee',
  medium_confidence: 'Medium confidence',
  unknown_merchant: 'Unknown merchant',
  rule_review: 'Rule review',
};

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

interface ReviewRowProps {
  tx: Transaction;
  selected: boolean;
  categories: string[];
  accountNames: string[];
  debts: Debt[];
  recurring: RecurringEntry[];
  onToggleSelect: (id: string) => void;
  onUpdateTx: (id: string, patch: Partial<Transaction>) => void;
  onConfirmTx: (id: string) => void;
  onConfirmAndSaveRule: (tx: Transaction) => void;
  onMakeRecurring: (tx: Transaction) => void;
  onStartSavePresetFromTx: (tx: Transaction) => void;
  onDiscardTx: (id: string) => void;
  onStartLinkDigits: (tx: Transaction, digits: string) => void;
  onStartAddAccountForInstrument: (rawInstrument: string) => void;
  onQuickAddDebt: (name: string) => void;
  onQuickAddRecurring: (name: string, hint?: { amount?: number; category?: string; date?: string }) => void;
  onQuickAddCategory: (name: string) => void;
  initialReasonFilter?: { reason: string; seq: number };
}

const ReviewRow: React.FC<ReviewRowProps> = React.memo(
  ({
    tx,
    selected,
    categories,
    accountNames,
    debts,
    recurring,
    onToggleSelect,
    onUpdateTx,
    onConfirmTx,
    onConfirmAndSaveRule,
    onMakeRecurring,
    onStartSavePresetFromTx,
    onDiscardTx,
    onStartLinkDigits,
    onStartAddAccountForInstrument,
    onQuickAddDebt,
    onQuickAddRecurring,
    onQuickAddCategory,
  }) => {
    const [draftName, setDraftName] = useState(tx.name);
    const [draftAmount, setDraftAmount] = useState(String(tx.amount));
    const [draftSource, setDraftSource] = useState(tx.source ?? '');

    useEffect(() => {
      setDraftName(tx.name);
    }, [tx.name]);

    useEffect(() => {
      setDraftAmount(String(tx.amount));
    }, [tx.amount]);

    useEffect(() => {
      setDraftSource(tx.source ?? '');
    }, [tx.source]);

    const commitName = () => {
      const trimmed = draftName.trim();
      if (trimmed && trimmed !== tx.name) {
        onUpdateTx(tx.id, { name: trimmed });
      }
    };

    const commitAmount = () => {
      const n = Math.max(0, Number(draftAmount) || 0);
      if (n !== tx.amount) {
        onUpdateTx(tx.id, { amount: n });
      }
    };

    const commitSource = () => {
      const trimmed = draftSource.trim();
      if ((trimmed || undefined) !== tx.source) {
        onUpdateTx(tx.id, { source: trimmed || undefined });
      }
    };

    const isUnclassifiedCredit =
      tx.reviewReason === 'unclassified_credit' ||
      (tx.type === 'income' && tx.status === 'review');

    const digitMatch = resolveTransferTargetByDigits(
      tx.counterparty || tx.name,
      tx.account,
      []
    );
    const isDangerBadge =
      tx.reviewReason === 'possible_duplicate' ||
      tx.reviewReason === 'charged_after_ended' ||
      tx.reviewReason === 'ambiguous_transfer_pair' ||
      tx.reviewReason === 'unresolved_transfer' ||
      tx.reviewReason === 'unknown_account' ||
      tx.reviewReason === 'ambiguous_account';

    return (
      <tr data-testid={`review-row-${tx.id}`}>
        <td>
          <input
            type="checkbox"
            aria-label={`Select ${tx.name}`}
            checked={selected}
            onChange={() => onToggleSelect(tx.id)}
          />
        </td>
        <td style={{ whiteSpace: 'nowrap' }}>{tx.date}</td>
        <td>
          <span className={`badge ${isDangerBadge ? 'badge-danger' : 'badge-warn'}`}>
            {REASON_LABELS[tx.reviewReason ?? ''] ?? tx.reviewReason ?? 'Needs review'}
          </span>
          {tx.counterparty && (
            <div className="muted" style={{ fontSize: '0.76rem', marginTop: 3 }}>
              {tx.counterparty}
            </div>
          )}
          {tx.instrument && tx.account === 'unknown' && (
            <div className="muted" style={{ fontSize: '0.75rem', marginTop: 2 }}>
              Instrument: <code>{tx.instrument}</code>
            </div>
          )}
          {tx.possibleDuplicateOf && (
            <div style={{ fontSize: '0.75rem', color: '#fca5a5', marginTop: 2 }}>
              Matches: {tx.possibleDuplicateOf}
            </div>
          )}
          {tx.reviewReason === 'unresolved_transfer' && digitMatch.digits && (
            <div style={{ marginTop: 4 }}>
              <button
                type="button"
                className="btn btn-sm"
                data-testid={`own-account-btn-${tx.id}`}
                onClick={() => onStartLinkDigits(tx, digitMatch.digits!)}
              >
                <Landmark size={12} /> This is my account
              </button>
            </div>
          )}
          {(tx.reviewReason === 'unknown_account' ||
            tx.reviewReason === 'ambiguous_account' ||
            (tx.account === 'unknown' && tx.instrument)) &&
            tx.instrument && (
              <div style={{ marginTop: 4 }}>
                <button
                  type="button"
                  className="btn btn-sm"
                  data-testid={`add-acc-instr-btn-${tx.id}`}
                  onClick={() => onStartAddAccountForInstrument(tx.instrument!)}
                >
                  <PlusCircle size={12} /> Add account for this instrument
                </button>
              </div>
            )}
          {isUnclassifiedCredit && (
            <div
              style={{
                display: 'flex',
                flexWrap: 'wrap',
                gap: 4,
                marginTop: 6,
                alignItems: 'center',
              }}
              data-testid={`credit-actions-${tx.id}`}
            >
              <button
                type="button"
                className={`btn btn-sm ${tx.type === 'income' ? 'btn-primary' : ''}`}
                onClick={() => onUpdateTx(tx.id, { type: 'income' })}
              >
                Income
              </button>
              <button
                type="button"
                className={`btn btn-sm ${tx.type === 'refund' ? 'btn-primary' : ''}`}
                onClick={() => onUpdateTx(tx.id, { type: 'refund' })}
              >
                Refund
              </button>
              <button
                type="button"
                className={`btn btn-sm ${tx.type === 'transfer' ? 'btn-primary' : ''}`}
                onClick={() => onUpdateTx(tx.id, { type: 'transfer' })}
              >
                Transfer
              </button>
              {tx.type === 'income' && (
                <input
                  type="text"
                  aria-label={`Source for ${tx.id}`}
                  placeholder="Source (e.g. Family)"
                  value={draftSource}
                  onChange={(e) => setDraftSource(e.target.value)}
                  onBlur={commitSource}
                  style={{ width: 130 }}
                />
              )}
              <button
                type="button"
                className="btn btn-sm btn-primary"
                title="Always do this for this payer"
                data-testid={`always-payer-btn-${tx.id}`}
                onClick={() => {
                  const name = draftName.trim() || tx.name;
                  const amount = Math.max(0, Number(draftAmount) || 0);
                  const source =
                    tx.type === 'income' ? draftSource.trim() || tx.source : undefined;
                  onConfirmAndSaveRule({ ...tx, name, amount, source });
                }}
              >
                <BookmarkPlus size={12} /> Always do this for this payer
              </button>
            </div>
          )}
        </td>
        <td>
          <input
            type="text"
            aria-label={`Name for ${tx.id}`}
            value={draftName}
            onChange={(e) => setDraftName(e.target.value)}
            onBlur={commitName}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                commitName();
                (e.target as HTMLInputElement).blur();
              }
            }}
            style={{ width: '100%', minWidth: 140 }}
          />
        </td>
        <td>
          <select
            aria-label={`Type for ${tx.id}`}
            value={tx.type}
            onChange={(e) => onUpdateTx(tx.id, { type: e.target.value as TransactionType })}
          >
            <option value="expense">expense</option>
            <option value="income">income</option>
            <option value="transfer">transfer</option>
            <option value="refund">refund</option>
          </select>
        </td>
        <td>
          <EntitySelectWithAdd
            entityLabel="category"
            ariaLabel={`Category for ${tx.id}`}
            value={tx.category}
            options={categories}
            onChange={(val) => onUpdateTx(tx.id, { category: val })}
            onCreateNew={onQuickAddCategory}
          />
        </td>
        <td>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            <select
              aria-label={`Account for ${tx.id}`}
              value={tx.account}
              onChange={(e) => onUpdateTx(tx.id, { account: e.target.value })}
            >
              {accountNames.includes(tx.account)
                ? accountNames.map((acc) => (
                    <option key={acc} value={acc}>
                      {acc}
                    </option>
                  ))
                : [tx.account, ...accountNames].map((acc) => (
                    <option key={acc} value={acc}>
                      {acc}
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
                {accountNames
                  .filter((a) => a !== 'unknown' && a !== tx.account)
                  .map((acc) => (
                    <option key={acc} value={acc}>
                      → {acc}
                    </option>
                  ))}
              </select>
            )}
          </div>
        </td>
        <td>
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
          </div>
        </td>
        <td className="num">
          <input
            type="number"
            aria-label={`Amount for ${tx.id}`}
            value={draftAmount}
            onChange={(e) => setDraftAmount(e.target.value)}
            onBlur={commitAmount}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                commitAmount();
                (e.target as HTMLInputElement).blur();
              }
            }}
            style={{ width: 90, textAlign: 'right' }}
          />
        </td>
        <td>
          <div className="action-group" style={{ flexWrap: 'nowrap' }}>
            <button
              type="button"
              className="btn btn-sm btn-success"
              title="Confirm row"
              onClick={() => {
                commitName();
                commitAmount();
                onConfirmTx(tx.id);
              }}
            >
              <Check size={13} /> Confirm
            </button>
            <button
              type="button"
              className="btn btn-sm btn-primary"
              title="Confirm and save rule for this payee"
              onClick={() => {
                const name = draftName.trim() || tx.name;
                const amount = Math.max(0, Number(draftAmount) || 0);
                onConfirmAndSaveRule({ ...tx, name, amount });
              }}
            >
              <BookmarkPlus size={13} /> Save Rule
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
              data-testid={`review-save-preset-${tx.id}`}
              onClick={() => onStartSavePresetFromTx(tx)}
            >
              <Bookmark size={13} />
            </button>
            <span className="action-sep" aria-hidden="true" />
            <button
              type="button"
              className="btn btn-sm btn-danger"
              title="Discard row"
              onClick={() => onDiscardTx(tx.id)}
            >
              <Trash2 size={13} />
            </button>
          </div>
        </td>
      </tr>
    );
  }
);

type ReviewSortField = 'date' | 'name' | 'type' | 'category' | 'account' | 'amount';
type ReviewSortDir = 'asc' | 'desc';

export const ReviewQueue: React.FC<ReviewQueueProps> = ({
  reviewTransactions,
  categories,
  accounts,
  debts,
  recurring,
  onUpdateTx,
  onConfirmTx,
  onConfirmMany,
  onConfirmAndSaveRule,
  onSaveRulesAndConfirmMany,
  onBulkUpdate,
  onMakeRecurring,
  onStartSavePresetFromTx,
  onDiscardTx,
  onDiscardMany,
  onLinkOwnAccountDigits,
  onAddAccountForInstrument,
  onQuickAddDebt,
  onQuickAddRecurring,
  onQuickAddCategory,
  initialReasonFilter,
}) => {
  const [search, setSearch] = useState('');
  const [monthFilter, setMonthFilter] = useState('all');
  const [reasonFilter, setReasonFilter] = useState(initialReasonFilter?.reason || 'all');

  useEffect(() => {
    if (initialReasonFilter) {
      setReasonFilter(initialReasonFilter.reason || 'all');
      setPage(1);
    }
  }, [initialReasonFilter]);
  const [typeFilter, setTypeFilter] = useState('all');
  const [sortField, setSortField] = useState<ReviewSortField>('date');
  const [sortDir, setSortDir] = useState<ReviewSortDir>('desc');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(50);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [bulkCategory, setBulkCategory] = useState('');
  const [bulkAccount, setBulkAccount] = useState('');

  // Inline modal/panel state for "This is my account" and "Add account for this instrument"
  const [linkDigitsPrompt, setLinkDigitsPrompt] = useState<{
    digits: string;
    targetAccount: string;
  } | null>(null);

  const [addAccPrompt, setAddAccPrompt] = useState<{
    rawInstrument: string;
    name: string;
    kind: AccountKind;
    instrument_match: string;
  } | null>(null);

  const toggleSort = (field: ReviewSortField) => {
    if (sortField === field) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortField(field);
      setSortDir(field === 'date' || field === 'amount' ? 'desc' : 'asc');
    }
  };

  const sortIndicator = (field: ReviewSortField) => {
    if (sortField !== field) return ' ↕';
    return sortDir === 'asc' ? ' ▲' : ' ▼';
  };

  const availableMonths = useMemo(
    () =>
      Array.from(new Set(reviewTransactions.map((t) => t.date.slice(0, 7))))
        .filter(Boolean)
        .sort()
        .reverse(),
    [reviewTransactions]
  );

  const availableReasons = useMemo(
    () =>
      Array.from(new Set(reviewTransactions.map((t) => t.reviewReason ?? 'needs_review'))).sort(),
    [reviewTransactions]
  );

  const accountNames = useMemo(
    () => Array.from(new Set(['unknown', ...accounts.map((a) => a.name)])),
    [accounts]
  );

  const filtered = useMemo(() => {
    const list = reviewTransactions.filter((tx) => {
      if (monthFilter !== 'all' && !tx.date.startsWith(monthFilter)) return false;
      if (typeFilter !== 'all' && tx.type !== typeFilter) return false;
      if (reasonFilter !== 'all' && (tx.reviewReason ?? 'needs_review') !== reasonFilter) {
        return false;
      }
      return matchesTransactionSearch(tx, search);
    });
    const mult = sortDir === 'asc' ? 1 : -1;
    return list.slice().sort((a, b) => {
      let cmp = 0;
      if (sortField === 'date') {
        cmp = a.date.localeCompare(b.date) || (a.time ?? '').localeCompare(b.time ?? '');
      } else if (sortField === 'amount') {
        cmp = a.amount - b.amount;
      } else {
        cmp = String(a[sortField] ?? '').localeCompare(String(b[sortField] ?? ''), undefined, {
          sensitivity: 'base',
        });
      }
      return cmp * mult;
    });
  }, [reviewTransactions, search, monthFilter, reasonFilter, typeFilter, sortField, sortDir]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const paged = useMemo(
    () => filtered.slice((safePage - 1) * pageSize, safePage * pageSize),
    [filtered, safePage, pageSize]
  );

  useEffect(() => {
    setPage(1);
  }, [search, monthFilter, reasonFilter, typeFilter, sortField, sortDir, pageSize]);

  const activeSelectedIds = useMemo(() => {
    const valid = new Set(reviewTransactions.map((t) => t.id));
    return Array.from(selectedIds).filter((id) => valid.has(id));
  }, [selectedIds, reviewTransactions]);

  const allPageSelected =
    paged.length > 0 && paged.every((tx) => selectedIds.has(tx.id));

  const toggleSelectOne = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleSelectPage = () => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (allPageSelected) {
        paged.forEach((tx) => next.delete(tx.id));
      } else {
        paged.forEach((tx) => next.add(tx.id));
      }
      return next;
    });
  };

  const selectAllFiltered = () => {
    setSelectedIds(new Set(filtered.map((t) => t.id)));
  };

  if (reviewTransactions.length === 0) {
    return (
      <div className="card empty-state">
        No transactions waiting in the review queue.
      </div>
    );
  }

  return (
    <div>
      {/* Unresolved transfer -> link digits to own account */}
      {linkDigitsPrompt && (
        <div className="card" style={{ marginBottom: 12 }} data-testid="link-own-account-panel">
          <h4 style={{ margin: '0 0 8px' }}>
            Save digits <code>{linkDigitsPrompt.digits}</code> to your own account
          </h4>
          <form
            className="form-row"
            onSubmit={(e) => {
              e.preventDefault();
              if (!linkDigitsPrompt.targetAccount) return;
              onLinkOwnAccountDigits(linkDigitsPrompt.targetAccount, linkDigitsPrompt.digits);
              setLinkDigitsPrompt(null);
            }}
          >
            <div className="field">
              <label>Destination account</label>
              <select
                aria-label="Target own account"
                value={linkDigitsPrompt.targetAccount}
                onChange={(e) =>
                  setLinkDigitsPrompt((p) => (p ? { ...p, targetAccount: e.target.value } : p))
                }
              >
                {accounts
                  .filter((a) => a.name !== 'unknown')
                  .map((a) => (
                    <option key={a.name} value={a.name}>
                      {a.name} ({a.kind})
                    </option>
                  ))}
              </select>
            </div>
            <button type="submit" className="btn btn-primary btn-sm">
              Save &amp; Resolve Matching Transfers
            </button>
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => setLinkDigitsPrompt(null)}
            >
              Cancel
            </button>
          </form>
        </div>
      )}

      {/* Unknown instrument -> Add account & remap */}
      {addAccPrompt && (
        <div className="card" style={{ marginBottom: 12 }} data-testid="add-account-instrument-panel">
          <h4 style={{ margin: '0 0 8px' }}>
            Add Account for Instrument: <code>{addAccPrompt.rawInstrument}</code>
          </h4>
          <form
            className="form-row"
            onSubmit={(e) => {
              e.preventDefault();
              if (!addAccPrompt.name.trim()) return;
              onAddAccountForInstrument(addAccPrompt.rawInstrument, {
                name: addAccPrompt.name.trim(),
                kind: addAccPrompt.kind,
                instrument_match: addAccPrompt.instrument_match.trim() || undefined,
              });
              setAddAccPrompt(null);
            }}
          >
            <div className="field">
              <label>Account Name</label>
              <input
                type="text"
                aria-label="New account name for instrument"
                value={addAccPrompt.name}
                onChange={(e) =>
                  setAddAccPrompt((p) => (p ? { ...p, name: e.target.value } : p))
                }
                required
              />
            </div>
            <div className="field">
              <label>Kind</label>
              <select
                aria-label="New account kind for instrument"
                value={addAccPrompt.kind}
                onChange={(e) =>
                  setAddAccPrompt((p) =>
                    p ? { ...p, kind: e.target.value as AccountKind } : p
                  )
                }
              >
                {ACCOUNT_KINDS.map((k) => (
                  <option key={k} value={k}>
                    {k}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label>Instrument Match</label>
              <input
                type="text"
                aria-label="New account instrument match"
                value={addAccPrompt.instrument_match}
                onChange={(e) =>
                  setAddAccPrompt((p) => (p ? { ...p, instrument_match: e.target.value } : p))
                }
              />
            </div>
            <button type="submit" className="btn btn-primary btn-sm">
              Save &amp; Remap Rows
            </button>
            <button type="button" className="btn btn-sm" onClick={() => setAddAccPrompt(null)}>
              Cancel
            </button>
          </form>
        </div>
      )}

      {/* Filter & Confirm All Bar */}
      <div className="toolbar">
        <input
          type="text"
          aria-label="Filter review queue"
          placeholder="Search payee, name, category, amount..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          style={{ minWidth: 210 }}
        />
        <select
          aria-label="Filter by month"
          value={monthFilter}
          onChange={(e) => setMonthFilter(e.target.value)}
        >
          <option value="all">All months ({reviewTransactions.length})</option>
          {availableMonths.map((m) => (
            <option key={m} value={m}>
              {m}
            </option>
          ))}
        </select>
        <select
          aria-label="Filter by reason"
          value={reasonFilter}
          onChange={(e) => setReasonFilter(e.target.value)}
        >
          <option value="all">All reasons</option>
          {availableReasons.map((r) => (
            <option key={r} value={r}>
              {REASON_LABELS[r] ?? r}
            </option>
          ))}
        </select>
        <select
          aria-label="Filter by type"
          value={typeFilter}
          onChange={(e) => setTypeFilter(e.target.value)}
        >
          <option value="all">All types</option>
          <option value="expense">expense</option>
          <option value="income">income</option>
          <option value="transfer">transfer</option>
          <option value="refund">refund</option>
        </select>
        <select
          aria-label="Rows per page"
          value={pageSize}
          onChange={(e) => setPageSize(Number(e.target.value))}
        >
          <option value={25}>25 / page</option>
          <option value={50}>50 / page</option>
          <option value={100}>100 / page</option>
        </select>

        <div style={{ marginLeft: 'auto', display: 'flex', gap: 8, alignItems: 'center' }}>
          {filtered.some((t) => t.reviewReason === 'high_confidence') && (
            <button
              type="button"
              className="btn btn-sm btn-success"
              data-testid="approve-high-confidence-btn"
              onClick={() => {
                const hiIds = filtered
                  .filter((t) => t.reviewReason === 'high_confidence')
                  .map((t) => t.id);
                onConfirmMany(hiIds);
                setSelectedIds((prev) => {
                  const next = new Set(prev);
                  hiIds.forEach((id) => next.delete(id));
                  return next;
                });
              }}
            >
              <Check size={14} /> Approve High-Confidence (
              {filtered.filter((t) => t.reviewReason === 'high_confidence').length})
            </button>
          )}
          {filtered.length > paged.length && (
            <button type="button" className="btn btn-sm" onClick={selectAllFiltered}>
              Select all {filtered.length} filtered
            </button>
          )}
          <button
            type="button"
            className="btn btn-sm btn-success"
            data-testid="confirm-all-filtered-btn"
            disabled={filtered.length === 0}
            onClick={() => {
              onConfirmMany(filtered.map((t) => t.id));
              setSelectedIds(new Set());
            }}
          >
            <CheckCheck size={14} /> Confirm All ({filtered.length})
          </button>
        </div>
      </div>

      {/* Multi-select Bulk Actions Bar */}
      {activeSelectedIds.length > 0 && (
        <div className="bulk-bar" data-testid="review-bulk-bar">
          <strong>{activeSelectedIds.length} selected</strong>
          <button
            type="button"
            className="btn btn-sm btn-success"
            onClick={() => {
              onConfirmMany(activeSelectedIds);
              setSelectedIds(new Set());
            }}
          >
            <Check size={13} /> Confirm Selected
          </button>
          <button
            type="button"
            className="btn btn-sm btn-primary"
            onClick={() => {
              onSaveRulesAndConfirmMany(activeSelectedIds);
              setSelectedIds(new Set());
            }}
          >
            <BookmarkPlus size={13} /> Save Rules &amp; Confirm
          </button>

          <div style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
            <select
              aria-label="Bulk category"
              value={bulkCategory}
              onChange={(e) => setBulkCategory(e.target.value)}
            >
              <option value="">Set category...</option>
              {categories.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
            <button
              type="button"
              className="btn btn-sm"
              disabled={!bulkCategory}
              onClick={() => {
                onBulkUpdate(activeSelectedIds, { category: bulkCategory });
                setBulkCategory('');
              }}
            >
              Apply
            </button>
          </div>

          <div style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
            <select
              aria-label="Bulk account"
              value={bulkAccount}
              onChange={(e) => setBulkAccount(e.target.value)}
            >
              <option value="">Set account...</option>
              {accountNames.map((a) => (
                <option key={a} value={a}>
                  {a}
                </option>
              ))}
            </select>
            <button
              type="button"
              className="btn btn-sm"
              disabled={!bulkAccount}
              onClick={() => {
                onBulkUpdate(activeSelectedIds, { account: bulkAccount });
                setBulkAccount('');
              }}
            >
              Apply
            </button>
          </div>

          <button
            type="button"
            className="btn btn-sm"
            onClick={() => setSelectedIds(new Set())}
          >
            Clear selection
          </button>

          <button
            type="button"
            className="btn btn-sm btn-danger"
            style={{ marginLeft: 'auto' }}
            onClick={() => {
              onDiscardMany(activeSelectedIds);
              setSelectedIds(new Set());
            }}
          >
            <Trash2 size={13} /> Discard Selected
          </button>
        </div>
      )}

      <div className="table-wrap">
        <table data-testid="review-table">
          <thead>
            <tr>
              <th style={{ width: 34 }}>
                <input
                  type="checkbox"
                  aria-label="Select all on page"
                  checked={allPageSelected}
                  onChange={toggleSelectPage}
                />
              </th>
              <th className="sortable" onClick={() => toggleSort('date')}>
                Date{sortIndicator('date')}
              </th>
              <th>Reason / Payee</th>
              <th className="sortable" onClick={() => toggleSort('name')}>
                Name{sortIndicator('name')}
              </th>
              <th className="sortable" onClick={() => toggleSort('type')}>
                Type{sortIndicator('type')}
              </th>
              <th className="sortable" onClick={() => toggleSort('category')}>
                Category{sortIndicator('category')}
              </th>
              <th className="sortable" onClick={() => toggleSort('account')}>
                Account / To{sortIndicator('account')}
              </th>
              <th>Debt / Recurring</th>
              <th className="num sortable" onClick={() => toggleSort('amount')}>
                Amount{sortIndicator('amount')}
              </th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {paged.map((tx) => (
              <ReviewRow
                key={tx.id}
                tx={tx}
                selected={selectedIds.has(tx.id)}
                categories={categories}
                accountNames={accountNames}
                debts={debts}
                recurring={recurring}
                onToggleSelect={toggleSelectOne}
                onUpdateTx={onUpdateTx}
                onConfirmTx={onConfirmTx}
                onConfirmAndSaveRule={onConfirmAndSaveRule}
                onMakeRecurring={onMakeRecurring}
                onStartSavePresetFromTx={onStartSavePresetFromTx}
                onDiscardTx={onDiscardTx}
                onStartLinkDigits={(row, digits) => {
                  const firstOther =
                    accounts.find((a) => a.name !== 'unknown' && a.name !== row.account)?.name ??
                    '';
                  setLinkDigitsPrompt({ digits: digits.slice(-4), targetAccount: firstOther });
                }}
                onStartAddAccountForInstrument={(rawInstrument) => {
                  const escaped = rawInstrument.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
                  const suggested = rawInstrument.replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '');
                  setAddAccPrompt({
                    rawInstrument,
                    name: suggested || 'NewAccount',
                    kind: 'bank',
                    instrument_match: escaped,
                  });
                }}
                onQuickAddDebt={onQuickAddDebt}
                onQuickAddRecurring={onQuickAddRecurring}
                onQuickAddCategory={onQuickAddCategory}
              />
            ))}
          </tbody>
        </table>
      </div>

      {totalPages > 1 && (
        <div className="pagination-bar">
          <span className="muted">
            Showing {(safePage - 1) * pageSize + 1}–{Math.min(safePage * pageSize, filtered.length)} of{' '}
            {filtered.length}
          </span>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <button
              type="button"
              className="btn btn-sm"
              disabled={safePage <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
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
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
            >
              Next
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
