import React, { useState } from 'react';

interface EntitySelectWithAddProps {
  entityLabel: 'debt' | 'recurring' | 'category';
  emptyLabel?: string;
  ariaLabel?: string;
  dataTestId?: string;
  value: string;
  options: string[];
  onChange: (value: string) => void;
  onCreateNew: (name: string) => void;
}

const ADD_NEW_SENTINEL = '__add_new__';

/**
 * Dropdown for Debt, Recurring, or Category entries with an inline
 * "+ Add new ..." option so users can create and select a new item in place.
 */
export const EntitySelectWithAdd: React.FC<EntitySelectWithAddProps> = ({
  entityLabel,
  emptyLabel,
  ariaLabel,
  dataTestId,
  value,
  options,
  onChange,
  onCreateNew,
}) => {
  const [adding, setAdding] = useState(false);
  const [draftName, setDraftName] = useState('');

  const commitNew = () => {
    const clean = draftName.trim();
    if (!clean) return;
    onCreateNew(clean);
    onChange(clean);
    setDraftName('');
    setAdding(false);
  };

  if (adding) {
    return (
      <div style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
        <input
          type="text"
          autoFocus
          aria-label={`New ${entityLabel} name`}
          placeholder={`New ${entityLabel} name...`}
          value={draftName}
          onChange={(e) => setDraftName(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              e.stopPropagation();
              commitNew();
            } else if (e.key === 'Escape') {
              setAdding(false);
              setDraftName('');
            }
          }}
          style={{ width: 130 }}
        />
        <button
          type="button"
          className="btn btn-sm btn-primary"
          onClick={commitNew}
          disabled={!draftName.trim()}
        >
          Add
        </button>
        <button
          type="button"
          className="btn btn-sm"
          onClick={() => {
            setAdding(false);
            setDraftName('');
          }}
        >
          ×
        </button>
      </div>
    );
  }

  const allOptions = value && !options.includes(value) ? [value, ...options] : options;

  return (
    <select
      aria-label={ariaLabel}
      data-testid={dataTestId}
      value={value}
      onChange={(e) => {
        if (e.target.value === ADD_NEW_SENTINEL) {
          setAdding(true);
        } else {
          onChange(e.target.value);
        }
      }}
    >
      {emptyLabel !== undefined && <option value="">{emptyLabel}</option>}
      {allOptions.map((opt) => (
        <option key={opt} value={opt}>
          {opt}
        </option>
      ))}
      <option value={ADD_NEW_SENTINEL}>+ Add new {entityLabel}...</option>
    </select>
  );
};
