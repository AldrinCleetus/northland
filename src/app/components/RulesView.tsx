import React, { useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, Play, Plus, Trash2 } from 'lucide-react';
import {
  Debt,
  findMatchingTransactionsForRule,
  RecurringEntry,
  Rule,
  Transaction,
  TransactionType,
  validateRulePattern,
} from '../../core';
import { formatINR } from './OverviewStats';
import { EntitySelectWithAdd } from './EntitySelectWithAdd';

interface RulesViewProps {
  rules: Rule[];
  transactions: Transaction[];
  categories: string[];
  accounts: string[];
  debts: Debt[];
  recurring: RecurringEntry[];
  onSaveRule: (rule: Rule, index?: number) => void;
  onDeleteRule: (index: number) => void;
  onToggleRuleEnabled: (index: number) => void;
  onReorderRule: (fromIndex: number, toIndex: number) => void;
  onApplyRulesToReview: () => void;
  onQuickAddCategory: (name: string) => void;
}

interface RuleDraft {
  match: string;
  name: string;
  category: string;
  confidence: Rule['confidence'];
  type: '' | TransactionType;
  debt: string;
  recurring: string;
  account: string;
  to_account: string;
  source: string;
  enabled: boolean;
}

function emptyDraft(defaultCategory: string): RuleDraft {
  return {
    match: '',
    name: '',
    category: defaultCategory,
    confidence: 'high',
    type: '',
    debt: '',
    recurring: '',
    account: '',
    to_account: '',
    source: '',
    enabled: true,
  };
}

function ruleToDraft(rule: Rule): RuleDraft {
  return {
    match: rule.match,
    name: rule.name,
    category: rule.category,
    confidence: rule.confidence,
    type: rule.type ?? '',
    debt: rule.debt ?? '',
    recurring: rule.recurring ?? '',
    account: rule.account ?? '',
    to_account: rule.to_account ?? '',
    source: rule.source ?? '',
    enabled: rule.enabled !== false,
  };
}

function draftToRule(draft: RuleDraft): Rule {
  return {
    match: draft.match.trim(),
    name: draft.name.trim(),
    category: draft.category,
    confidence: draft.confidence,
    ...(draft.type ? { type: draft.type } : {}),
    ...(draft.debt.trim() ? { debt: draft.debt.trim() } : {}),
    ...(draft.recurring.trim() ? { recurring: draft.recurring.trim() } : {}),
    ...(draft.account.trim() ? { account: draft.account.trim() } : {}),
    ...(draft.to_account.trim() ? { to_account: draft.to_account.trim() } : {}),
    ...(draft.source.trim() ? { source: draft.source.trim() } : {}),
    ...(draft.enabled === false ? { enabled: false } : {}),
  };
}

export const RulesView: React.FC<RulesViewProps> = ({
  rules,
  transactions,
  categories,
  accounts,
  debts,
  recurring,
  onSaveRule,
  onDeleteRule,
  onToggleRuleEnabled,
  onReorderRule,
  onApplyRulesToReview,
  onQuickAddCategory,
}) => {
  const defaultCategory = categories[0] ?? 'Unaccounted';
  const [editingIndex, setEditingIndex] = useState<number | 'new' | null>(null);
  const [draft, setDraft] = useState<RuleDraft>(() => emptyDraft(defaultCategory));
  const [deleteConfirmIndex, setDeleteConfirmIndex] = useState<number | null>(null);

  const regexError = useMemo(() => {
    if (editingIndex === null) return null;
    return validateRulePattern(draft.match);
  }, [editingIndex, draft.match]);

  const matchingTxns = useMemo(() => {
    if (editingIndex === null || regexError) return [];
    return findMatchingTransactionsForRule(draft.match, transactions);
  }, [editingIndex, regexError, draft.match, transactions]);

  const reviewCount = useMemo(
    () => transactions.filter((t) => t.status === 'review').length,
    [transactions]
  );

  const startNew = () => {
    setEditingIndex('new');
    setDraft(emptyDraft(defaultCategory));
    setDeleteConfirmIndex(null);
  };

  const startEdit = (index: number) => {
    setEditingIndex(index);
    setDraft(ruleToDraft(rules[index]));
    setDeleteConfirmIndex(null);
  };

  const cancelEdit = () => {
    setEditingIndex(null);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (regexError || !draft.name.trim()) return;
    const built = draftToRule(draft);
    onSaveRule(built, editingIndex === 'new' ? undefined : editingIndex ?? undefined);
    setEditingIndex(null);
  };

  return (
    <div>
      <div className="toolbar" style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 10 }}>
        <div>
          <h2 style={{ margin: 0, fontSize: '1.05rem' }}>
            Categorization Rules ({rules.length})
          </h2>
          <p className="muted" style={{ margin: '4px 0 0', fontSize: '0.82rem' }} data-testid="rules-config-note">
            Rules are stored in <code>_config/rules.md</code> (and the <code>Rules</code> sheet in Excel exports). Evaluated top-to-bottom — first enabled match wins.
          </p>
        </div>
        <div className="action-group">
          <button
            type="button"
            className="btn"
            data-testid="apply-rules-to-review-btn"
            disabled={reviewCount === 0}
            onClick={onApplyRulesToReview}
            title="Re-run enabled rules on existing review-queue rows only; confirmed rows are never modified"
          >
            <Play size={14} /> Apply rules to review queue ({reviewCount})
          </button>
          <button
            type="button"
            className="btn btn-primary"
            data-testid="add-rule-btn"
            onClick={startNew}
          >
            <Plus size={14} /> Add Rule
          </button>
        </div>
      </div>

      {editingIndex !== null && (
        <div className="card" style={{ marginBottom: 16 }} data-testid="rule-editor-card">
          <h3>{editingIndex === 'new' ? 'Add Rule' : `Edit Rule #${editingIndex + 1}`}</h3>
          <form onSubmit={handleSubmit}>
            <div className="form-row">
              <div className="field" style={{ flex: 2, minWidth: 200 }}>
                <label>Match Regex (case-insensitive)</label>
                <input
                  type="text"
                  data-testid="rule-match-input"
                  placeholder="e.g. swiggy|zomato"
                  value={draft.match}
                  onChange={(e) => setDraft((d) => ({ ...d, match: e.target.value }))}
                  required
                />
              </div>
              <div className="field" style={{ flex: 2, minWidth: 180 }}>
                <label>Clean Merchant Name</label>
                <input
                  type="text"
                  data-testid="rule-name-input"
                  placeholder="e.g. Food Delivery"
                  value={draft.name}
                  onChange={(e) => setDraft((d) => ({ ...d, name: e.target.value }))}
                  required
                />
              </div>
              <div className="field">
                <label>Category</label>
                <EntitySelectWithAdd
                  entityLabel="category"
                  ariaLabel="Rule category"
                  dataTestId="rule-category-select"
                  value={draft.category}
                  options={categories}
                  onChange={(val) => setDraft((d) => ({ ...d, category: val }))}
                  onCreateNew={onQuickAddCategory}
                />
              </div>
              <div className="field">
                <label>Confidence</label>
                <select
                  aria-label="Rule confidence"
                  data-testid="rule-confidence-select"
                  value={draft.confidence}
                  onChange={(e) =>
                    setDraft((d) => ({ ...d, confidence: e.target.value as Rule['confidence'] }))
                  }
                >
                  <option value="high">high</option>
                  <option value="medium">medium</option>
                  <option value="low">low</option>
                </select>
              </div>
              <div className="field">
                <label>Type Override</label>
                <select
                  aria-label="Rule type override"
                  value={draft.type}
                  onChange={(e) =>
                    setDraft((d) => ({ ...d, type: e.target.value as '' | TransactionType }))
                  }
                >
                  <option value="">Default (unchanged)</option>
                  <option value="expense">expense</option>
                  <option value="income">income</option>
                  <option value="transfer">transfer</option>
                  <option value="refund">refund</option>
                </select>
              </div>
            </div>

            <div className="form-row" style={{ marginTop: 8 }}>
              <div className="field">
                <label>Debt (optional)</label>
                <select
                  aria-label="Rule debt"
                  value={draft.debt}
                  onChange={(e) => setDraft((d) => ({ ...d, debt: e.target.value }))}
                >
                  <option value="">None</option>
                  {debts.map((d) => (
                    <option key={d.name} value={d.name}>
                      {d.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label>Recurring (optional)</label>
                <select
                  aria-label="Rule recurring"
                  value={draft.recurring}
                  onChange={(e) => setDraft((d) => ({ ...d, recurring: e.target.value }))}
                >
                  <option value="">None</option>
                  {recurring.map((r) => (
                    <option key={r.name} value={r.name}>
                      {r.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label>Account Override (optional)</label>
                <select
                  aria-label="Rule account override"
                  value={draft.account}
                  onChange={(e) => setDraft((d) => ({ ...d, account: e.target.value }))}
                >
                  <option value="">None</option>
                  {accounts.map((a) => (
                    <option key={a} value={a}>
                      {a}
                    </option>
                  ))}
                </select>
              </div>
              {draft.type === 'transfer' && (
                <div className="field">
                  <label>To Account (optional)</label>
                  <select
                    aria-label="Rule to account"
                    value={draft.to_account}
                    onChange={(e) => setDraft((d) => ({ ...d, to_account: e.target.value }))}
                  >
                    <option value="">None</option>
                    {accounts.map((a) => (
                      <option key={a} value={a}>
                        {a}
                      </option>
                    ))}
                  </select>
                </div>
              )}
              <div className="field">
                <label>Source (optional)</label>
                <input
                  type="text"
                  placeholder="For income"
                  value={draft.source}
                  onChange={(e) => setDraft((d) => ({ ...d, source: e.target.value }))}
                />
              </div>
              <label style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 18 }}>
                <input
                  type="checkbox"
                  checked={draft.enabled}
                  onChange={(e) => setDraft((d) => ({ ...d, enabled: e.target.checked }))}
                />
                Enabled
              </label>
            </div>

            {regexError && (
              <div className="banner banner-error" style={{ marginTop: 10 }} data-testid="rule-regex-error">
                {regexError}
              </div>
            )}

            <div
              style={{
                marginTop: 10,
                padding: '8px 10px',
                borderRadius: 6,
                background: 'var(--bg)',
                border: '1px solid var(--border)',
              }}
              data-testid="rule-match-preview"
            >
              <div style={{ fontSize: '0.84rem', fontWeight: 600 }}>
                Live match preview: {matchingTxns.length} existing transaction(s) match
              </div>
              {matchingTxns.length > 0 && (
                <ul style={{ margin: '6px 0 0', paddingLeft: 18, fontSize: '0.8rem' }}>
                  {matchingTxns.slice(0, 8).map((tx) => (
                    <li key={tx.id}>
                      {tx.date} · {tx.name}
                      {tx.counterparty ? ` (${tx.counterparty})` : ''} · {tx.category} ·{' '}
                      {formatINR(tx.amount)} [{tx.status}]
                    </li>
                  ))}
                  {matchingTxns.length > 8 && (
                    <li className="muted">...and {matchingTxns.length - 8} more</li>
                  )}
                </ul>
              )}
            </div>

            <div className="action-group" style={{ marginTop: 12 }}>
              <button
                type="submit"
                className="btn btn-primary"
                data-testid="save-rule-btn"
                disabled={Boolean(regexError) || !draft.name.trim()}
              >
                Save Rule
              </button>
              <button type="button" className="btn" onClick={cancelEdit}>
                Cancel
              </button>
            </div>
          </form>
        </div>
      )}

      {deleteConfirmIndex !== null && rules[deleteConfirmIndex] && (
        <div className="card" style={{ marginBottom: 16 }} data-testid="delete-rule-confirm">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
            <div>
              <strong>Delete rule #{deleteConfirmIndex + 1}?</strong>{' '}
              <code>{rules[deleteConfirmIndex].match}</code> → {rules[deleteConfirmIndex].name}
            </div>
            <div className="action-group">
              <button
                type="button"
                className="btn btn-danger"
                data-testid="confirm-delete-rule-btn"
                onClick={() => {
                  onDeleteRule(deleteConfirmIndex);
                  setDeleteConfirmIndex(null);
                  if (editingIndex === deleteConfirmIndex) setEditingIndex(null);
                }}
              >
                Confirm Delete
              </button>
              <button type="button" className="btn" onClick={() => setDeleteConfirmIndex(null)}>
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}

      <div className="table-wrap">
        <table data-testid="rules-table">
          <thead>
            <tr>
              <th>#</th>
              <th>Status</th>
              <th>Match Pattern</th>
              <th>Name</th>
              <th>Category</th>
              <th>Confidence</th>
              <th>Links / Overrides</th>
              <th className="num">Matches</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {rules.length === 0 ? (
              <tr>
                <td colSpan={9} className="muted" style={{ textAlign: 'center', padding: 20 }}>
                  No rules configured. Click Add Rule to create one.
                </td>
              </tr>
            ) : (
              rules.map((rule, idx) => {
                const enabled = rule.enabled !== false;
                const matchCount = findMatchingTransactionsForRule(rule.match, transactions).length;
                return (
                  <tr
                    key={`${idx}-${rule.match}`}
                    data-testid={`rule-row-${idx}`}
                    style={!enabled ? { opacity: 0.6 } : undefined}
                  >
                    <td>{idx + 1}</td>
                    <td>
                      <button
                        type="button"
                        className={`btn btn-sm ${enabled ? 'btn-success' : ''}`}
                        data-testid={`toggle-rule-${idx}`}
                        onClick={() => onToggleRuleEnabled(idx)}
                      >
                        {enabled ? 'Enabled' : 'Disabled'}
                      </button>
                    </td>
                    <td>
                      <code>{rule.match}</code>
                    </td>
                    <td>{rule.name}</td>
                    <td>{rule.category}</td>
                    <td>
                      <span
                        className={`badge ${
                          rule.confidence === 'high'
                            ? 'badge-ok'
                            : rule.confidence === 'medium'
                              ? 'badge-warn'
                              : ''
                        }`}
                      >
                        {rule.confidence}
                      </span>
                    </td>
                    <td>
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
                        {rule.type && <span className="badge">{rule.type}</span>}
                        {rule.debt && <span className="badge">Debt: {rule.debt}</span>}
                        {rule.recurring && <span className="badge">Rec: {rule.recurring}</span>}
                        {rule.account && <span className="badge">Acct: {rule.account}</span>}
                        {rule.to_account && <span className="badge">To: {rule.to_account}</span>}
                      </div>
                    </td>
                    <td className="num">{matchCount}</td>
                    <td>
                      <div className="action-group" style={{ flexWrap: 'nowrap' }}>
                        <button
                          type="button"
                          className="btn btn-sm"
                          title="Move up (higher priority)"
                          data-testid={`rule-up-${idx}`}
                          disabled={idx === 0}
                          onClick={() => onReorderRule(idx, idx - 1)}
                        >
                          <ArrowUp size={13} />
                        </button>
                        <button
                          type="button"
                          className="btn btn-sm"
                          title="Move down (lower priority)"
                          data-testid={`rule-down-${idx}`}
                          disabled={idx === rules.length - 1}
                          onClick={() => onReorderRule(idx, idx + 1)}
                        >
                          <ArrowDown size={13} />
                        </button>
                        <button
                          type="button"
                          className="btn btn-sm"
                          data-testid={`edit-rule-${idx}`}
                          onClick={() => startEdit(idx)}
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          className="btn btn-sm btn-danger"
                          data-testid={`delete-rule-${idx}`}
                          title="Delete rule"
                          onClick={() => setDeleteConfirmIndex(idx)}
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
};
