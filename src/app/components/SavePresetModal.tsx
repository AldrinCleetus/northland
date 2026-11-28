import React, { useEffect, useState } from 'react';
import {
  buildPresetFromTransaction,
  extractPresetExtraTags,
  getDefaultPresetFieldSelection,
  PresetFieldSelection,
  PresetSelectableField,
  Transaction,
  TransactionPreset,
} from '../../core';
import { formatINR } from './OverviewStats';

interface SavePresetModalProps {
  tx: Transaction;
  onSave: (preset: TransactionPreset) => void;
  onClose: () => void;
}

export const SavePresetModal: React.FC<SavePresetModalProps> = ({ tx, onSave, onClose }) => {
  const [label, setLabel] = useState(tx.name || 'Custom Preset');
  const [selected, setSelected] = useState<PresetFieldSelection>(() =>
    getDefaultPresetFieldSelection(tx)
  );
  const extraTags = extractPresetExtraTags(tx.tags);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const toggleField = (field: PresetSelectableField) => {
    setSelected((prev) => ({ ...prev, [field]: !prev[field] }));
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!label.trim()) return;
    onSave(buildPresetFromTransaction(tx, label, selected));
    onClose();
  };

  const fieldRows: Array<{ key: PresetSelectableField; label: string; value: string; show: boolean }> = [
    { key: 'type', label: 'Type', value: tx.type, show: true },
    { key: 'name', label: 'Name', value: tx.name, show: Boolean(tx.name) },
    { key: 'category', label: 'Category', value: tx.category, show: Boolean(tx.category) },
    { key: 'account', label: 'Account', value: tx.account, show: Boolean(tx.account) },
    { key: 'to_account', label: 'To Account', value: tx.to_account ?? '', show: Boolean(tx.to_account) },
    { key: 'source', label: 'Source', value: tx.source ?? '', show: Boolean(tx.source) },
    { key: 'debt', label: 'Debt', value: tx.debt ?? '', show: Boolean(tx.debt) },
    { key: 'recurring', label: 'Recurring', value: tx.recurring ?? '', show: Boolean(tx.recurring) },
    { key: 'notes', label: 'Notes', value: tx.notes ?? '', show: Boolean(tx.notes) },
    { key: 'tags', label: 'Extra Tags', value: extraTags.join(', '), show: extraTags.length > 0 },
    { key: 'amount', label: 'Fixed Amount', value: formatINR(tx.amount), show: true },
  ];

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        background: 'rgba(6, 9, 15, 0.72)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        zIndex: 1000,
        padding: 16,
      }}
      data-testid="save-preset-modal"
    >
      <div className="card" style={{ width: '100%', maxWidth: 460 }}>
        <h3 style={{ margin: '0 0 10px' }}>Save Transaction as Preset</h3>
        <form onSubmit={handleSubmit}>
          <div className="field" style={{ marginBottom: 12 }}>
            <label>Preset Button Label</label>
            <input
              type="text"
              autoFocus
              required
              data-testid="save-preset-label-input"
              placeholder="e.g. Monthly Rent, Card Bill, Groceries"
              value={label}
              onChange={(e) => setLabel(e.target.value)}
            />
          </div>

          <div style={{ marginBottom: 12 }}>
            <div className="muted" style={{ fontSize: '0.82rem', marginBottom: 6 }}>
              Select fields to store in the preset (date is always today when used):
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              {fieldRows
                .filter((r) => r.show)
                .map((row) => (
                  <label
                    key={row.key}
                    style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: '0.86rem' }}
                  >
                    <input
                      type="checkbox"
                      data-testid={`preset-field-${row.key}`}
                      checked={selected[row.key]}
                      onChange={() => toggleField(row.key)}
                    />
                    <strong>{row.label}:</strong>
                    <span className="muted">{row.value}</span>
                  </label>
                ))}
            </div>
          </div>

          <div className="action-group" style={{ justifyContent: 'flex-end' }}>
            <button type="button" className="btn" onClick={onClose}>
              Cancel
            </button>
            <button
              type="submit"
              className="btn btn-primary"
              data-testid="confirm-save-preset-btn"
              disabled={!label.trim()}
            >
              Save Preset
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
