import React, { useState } from 'react';
import { AlertTriangle, ArrowDown, ArrowUp, Pencil, Plus, Trash2 } from 'lucide-react';
import {
  Account,
  Debt,
  RecurringEntry,
  sanitizeObsidianTag,
  TransactionPreset,
  TransactionType,
  validatePreset,
} from '../../core';
import { formatINR } from './OverviewStats';
import { EntitySelectWithAdd } from './EntitySelectWithAdd';

interface PresetsManagerProps {
  presets: TransactionPreset[];
  accounts: Account[];
  categories: string[];
  debts: Debt[];
  recurring: RecurringEntry[];
  onSavePreset: (preset: TransactionPreset, index?: number) => void;
  onDeletePreset: (index: number) => void;
  onReorderPreset: (fromIndex: number, toIndex: number) => void;
  onQuickAddCategory: (name: string) => void;
  onClose: () => void;
}

interface PresetDraft {
  label: string;
  type: '' | TransactionType;
  name: string;
  category: string;
  account: string;
  to_account: string;
  source: string;
  debt: string;
  recurring: string;
  amount: string;
  notes: string;
  tags: string;
}

function emptyPresetDraft(): PresetDraft {
  return {
    label: '',
    type: 'expense',
    name: '',
    category: '',
    account: '',
    to_account: '',
    source: '',
    debt: '',
    recurring: '',
    amount: '',
    notes: '',
    tags: '',
  };
}

function presetToDraft(p: TransactionPreset): PresetDraft {
  return {
    label: p.label,
    type: p.type ?? '',
    name: p.name ?? '',
    category: p.category ?? '',
    account: p.account ?? '',
    to_account: p.to_account ?? '',
    source: p.source ?? '',
    debt: p.debt ?? '',
    recurring: p.recurring ?? '',
    amount: p.amount !== undefined ? String(p.amount) : '',
    notes: p.notes ?? '',
    tags: (p.tags ?? []).join(', '),
  };
}

function draftToPreset(d: PresetDraft): TransactionPreset {
  const tags = d.tags
    .split(',')
    .map((s) => sanitizeObsidianTag(s))
    .filter(Boolean);
  const amtTrim = d.amount.trim();
  const parsedAmt = amtTrim !== '' && Number.isFinite(Number(amtTrim)) ? Math.abs(Number(amtTrim)) : undefined;

  return {
    label: d.label.trim(),
    ...(d.type ? { type: d.type } : {}),
    ...(d.name.trim() ? { name: d.name.trim() } : {}),
    ...(d.category.trim() ? { category: d.category.trim() } : {}),
    ...(d.account.trim() ? { account: d.account.trim() } : {}),
    ...(d.to_account.trim() ? { to_account: d.to_account.trim() } : {}),
    ...(d.source.trim() ? { source: d.source.trim() } : {}),
    ...(d.debt.trim() ? { debt: d.debt.trim() } : {}),
    ...(d.recurring.trim() ? { recurring: d.recurring.trim() } : {}),
    ...(parsedAmt !== undefined ? { amount: parsedAmt } : {}),
    ...(d.notes.trim() ? { notes: d.notes.trim() } : {}),
    ...(tags.length > 0 ? { tags } : {}),
  };
}

export const PresetsManager: React.FC<PresetsManagerProps> = ({
  presets,
  accounts,
  categories,
  debts,
  recurring,
  onSavePreset,
  onDeletePreset,
  onReorderPreset,
  onQuickAddCategory,
  onClose,
}) => {
  const [editingIndex, setEditingIndex] = useState<number | 'new' | null>(null);
  const [draft, setDraft] = useState<PresetDraft>(emptyPresetDraft);

  const accountNames = Array.from(new Set(['unknown', ...accounts.map((a) => a.name)]));

  const startNew = () => {
    setEditingIndex('new');
    setDraft(emptyPresetDraft());
  };

  const startEdit = (idx: number) => {
    setEditingIndex(idx);
    setDraft(presetToDraft(presets[idx]));
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!draft.label.trim()) return;
    onSavePreset(draftToPreset(draft), editingIndex === 'new' ? undefined : editingIndex ?? undefined);
    setEditingIndex(null);
  };

  const catOptions = Array.from(
    new Set([...categories, ...(draft.category ? [draft.category] : [])])
  );
  const accOptions = Array.from(
    new Set([
      ...accountNames,
      ...(draft.account ? [draft.account] : []),
      ...(draft.to_account ? [draft.to_account] : []),
    ])
  );
  const debtOptions = Array.from(
    new Set([...debts.map((d) => d.name), ...(draft.debt ? [draft.debt] : [])])
  );
  const recOptions = Array.from(
    new Set([...recurring.map((r) => r.name), ...(draft.recurring ? [draft.recurring] : [])])
  );

  return (
    <div className="card" style={{ marginBottom: 16 }} data-testid="presets-manager">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
        <div>
          <h3 style={{ margin: 0, fontSize: '0.98rem' }}>Manage Quick-Add Presets ({presets.length})</h3>
          <div className="muted" style={{ fontSize: '0.8rem' }}>
            Stored in <code>_config/presets.md</code> and the <code>Presets</code> Excel sheet.
          </div>
        </div>
        <div className="action-group">
          <button type="button" className="btn btn-primary btn-sm" data-testid="manager-add-preset-btn" onClick={startNew}>
            <Plus size={14} /> New Preset
          </button>
          <button type="button" className="btn btn-sm" onClick={onClose}>
            Done
          </button>
        </div>
      </div>

      {editingIndex !== null && (
        <form
          onSubmit={handleSubmit}
          style={{
            padding: 12,
            borderRadius: 8,
            background: 'var(--bg)',
            border: '1px solid var(--border)',
            marginBottom: 12,
          }}
          data-testid="preset-editor-form"
        >
          <div className="form-row">
            <div className="field">
              <label>Label (required)</label>
              <input
                type="text"
                required
                data-testid="mgr-preset-label"
                placeholder="e.g. Groceries - Blinkit"
                value={draft.label}
                onChange={(e) => setDraft((d) => ({ ...d, label: e.target.value }))}
              />
            </div>
            <div className="field">
              <label>Type</label>
              <select
                aria-label="Preset type"
                data-testid="mgr-preset-type"
                value={draft.type}
                onChange={(e) => setDraft((d) => ({ ...d, type: e.target.value as '' | TransactionType }))}
              >
                <option value="">Default (expense)</option>
                <option value="expense">expense</option>
                <option value="income">income</option>
                <option value="transfer">transfer</option>
                <option value="refund">refund</option>
              </select>
            </div>
            <div className="field">
              <label>Name (optional)</label>
              <input
                type="text"
                data-testid="mgr-preset-name"
                value={draft.name}
                onChange={(e) => setDraft((d) => ({ ...d, name: e.target.value }))}
              />
            </div>
            <div className="field">
              <label>Fixed Amount (optional)</label>
              <input
                type="number"
                step="0.01"
                data-testid="mgr-preset-amount"
                placeholder="Leave blank"
                value={draft.amount}
                onChange={(e) => setDraft((d) => ({ ...d, amount: e.target.value }))}
                style={{ width: 120 }}
              />
            </div>
            <div className="field">
              <label>Category</label>
              <EntitySelectWithAdd
                entityLabel="category"
                emptyLabel="(None / choose later)"
                ariaLabel="Preset category"
                dataTestId="mgr-preset-category"
                value={draft.category}
                options={catOptions}
                onChange={(val) => setDraft((d) => ({ ...d, category: val }))}
                onCreateNew={onQuickAddCategory}
              />
            </div>
            <div className="field">
              <label>Account</label>
              <select
                aria-label="Preset account"
                data-testid="mgr-preset-account"
                value={draft.account}
                onChange={(e) => setDraft((d) => ({ ...d, account: e.target.value }))}
              >
                <option value="">(None / default)</option>
                {accOptions.map((a) => (
                  <option key={a} value={a}>
                    {a}
                  </option>
                ))}
              </select>
            </div>
            {(draft.type === 'transfer' || draft.to_account) && (
              <div className="field">
                <label>To Account</label>
                <select
                  aria-label="Preset to account"
                  data-testid="mgr-preset-to-account"
                  value={draft.to_account}
                  onChange={(e) => setDraft((d) => ({ ...d, to_account: e.target.value }))}
                >
                  <option value="">(None)</option>
                  {accOptions.map((a) => (
                    <option key={a} value={a}>
                      {a}
                    </option>
                  ))}
                </select>
              </div>
            )}
            {(draft.type === 'income' || draft.source) && (
              <div className="field">
                <label>Source</label>
                <input
                  type="text"
                  data-testid="mgr-preset-source"
                  value={draft.source}
                  onChange={(e) => setDraft((d) => ({ ...d, source: e.target.value }))}
                />
              </div>
            )}
            <div className="field">
              <label>Debt (optional)</label>
              <select
                aria-label="Preset debt"
                data-testid="mgr-preset-debt"
                value={draft.debt}
                onChange={(e) => setDraft((d) => ({ ...d, debt: e.target.value }))}
              >
                <option value="">None</option>
                {debtOptions.map((d) => (
                  <option key={d} value={d}>
                    {d}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label>Recurring (optional)</label>
              <select
                aria-label="Preset recurring"
                data-testid="mgr-preset-recurring"
                value={draft.recurring}
                onChange={(e) => setDraft((d) => ({ ...d, recurring: e.target.value }))}
              >
                <option value="">None</option>
                {recOptions.map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label>Notes (optional)</label>
              <input
                type="text"
                value={draft.notes}
                onChange={(e) => setDraft((d) => ({ ...d, notes: e.target.value }))}
              />
            </div>
            <div className="field">
              <label>Extra Tags (comma-sep)</label>
              <input
                type="text"
                placeholder="e.g. urgent, home"
                value={draft.tags}
                onChange={(e) => setDraft((d) => ({ ...d, tags: e.target.value }))}
              />
            </div>
          </div>
          <div className="action-group" style={{ marginTop: 10 }}>
            <button type="submit" className="btn btn-primary btn-sm" data-testid="mgr-save-preset-btn">
              Save Preset
            </button>
            <button type="button" className="btn btn-sm" onClick={() => setEditingIndex(null)}>
              Cancel
            </button>
          </div>
        </form>
      )}

      {presets.length === 0 ? (
        <div className="muted" style={{ fontSize: '0.85rem' }}>
          No presets yet. Click "New Preset" or use "Save as preset" on any transaction row.
        </div>
      ) : (
        <div className="table-wrap">
          <table data-testid="presets-manager-table">
            <thead>
              <tr>
                <th>#</th>
                <th>Label</th>
                <th>Prefill Details</th>
                <th>Status</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {presets.map((p, idx) => {
                const warnings = validatePreset(p, { accounts, categories, debts, recurring });
                return (
                  <tr key={`${idx}-${p.label}`} data-testid={`mgr-preset-row-${idx}`}>
                    <td>{idx + 1}</td>
                    <td>
                      <strong>{p.label}</strong>
                    </td>
                    <td className="muted" style={{ fontSize: '0.82rem' }}>
                      {[
                        p.type,
                        p.name,
                        p.category,
                        p.account && (p.to_account ? `${p.account} -> ${p.to_account}` : p.account),
                        p.amount !== undefined ? formatINR(p.amount) : null,
                        p.debt ? `Debt: ${p.debt}` : null,
                        p.recurring ? `Rec: ${p.recurring}` : null,
                        p.source ? `Src: ${p.source}` : null,
                        p.tags?.length ? `Tags: ${p.tags.join(', ')}` : null,
                      ]
                        .filter(Boolean)
                        .join(' · ') || 'Empty'}
                    </td>
                    <td>
                      {warnings.length > 0 ? (
                        <span
                          className="badge badge-warn"
                          title={warnings.join('; ')}
                          data-testid={`preset-warning-${idx}`}
                        >
                          <AlertTriangle size={12} /> {warnings.join(', ')}
                        </span>
                      ) : (
                        <span className="badge badge-ok">OK</span>
                      )}
                    </td>
                    <td>
                      <div className="action-group" style={{ flexWrap: 'nowrap' }}>
                        <button
                          type="button"
                          className="btn btn-sm"
                          title="Move up"
                          disabled={idx === 0}
                          onClick={() => onReorderPreset(idx, idx - 1)}
                        >
                          <ArrowUp size={13} />
                        </button>
                        <button
                          type="button"
                          className="btn btn-sm"
                          title="Move down"
                          disabled={idx === presets.length - 1}
                          onClick={() => onReorderPreset(idx, idx + 1)}
                        >
                          <ArrowDown size={13} />
                        </button>
                        <button
                          type="button"
                          className="btn btn-sm"
                          data-testid={`mgr-edit-preset-${idx}`}
                          onClick={() => startEdit(idx)}
                        >
                          <Pencil size={13} />
                        </button>
                        <button
                          type="button"
                          className="btn btn-sm btn-danger"
                          data-testid={`mgr-delete-preset-${idx}`}
                          onClick={() => onDeletePreset(idx)}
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
      )}
    </div>
  );
};
