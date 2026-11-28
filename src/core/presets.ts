import { Dataset, Transaction, TransactionPreset } from './types';
import { sanitizeObsidianTag } from './markdown';

const SYSTEM_TXN_TAGS = new Set([
  'finance',
  'expense',
  'income',
  'transfer',
  'refund',
  'debt',
  'recurring',
]);

export type PresetSelectableField =
  | 'type'
  | 'name'
  | 'category'
  | 'account'
  | 'to_account'
  | 'source'
  | 'debt'
  | 'recurring'
  | 'notes'
  | 'amount'
  | 'tags';

export type PresetFieldSelection = Record<PresetSelectableField, boolean>;

/**
 * Return only user/extra tags (excluding structural finance/type/debt/recurring tags).
 */
export function extractPresetExtraTags(tags?: string[]): string[] {
  if (!tags || tags.length === 0) return [];
  const out: string[] = [];
  const seen = new Set<string>();
  for (const raw of tags) {
    const clean = sanitizeObsidianTag(raw);
    if (!clean || SYSTEM_TXN_TAGS.has(clean) || seen.has(clean)) continue;
    seen.add(clean);
    out.push(clean);
  }
  return out;
}

/**
 * Default field selection when saving an existing transaction as a preset:
 * include all populated fields except amount (and date is never stored on presets).
 */
export function getDefaultPresetFieldSelection(tx: Transaction): PresetFieldSelection {
  return {
    type: true,
    name: Boolean(tx.name?.trim()),
    category: Boolean(tx.category?.trim()),
    account: Boolean(tx.account?.trim()),
    to_account: Boolean(tx.to_account?.trim()),
    source: Boolean(tx.source?.trim()),
    debt: Boolean(tx.debt?.trim()),
    recurring: Boolean(tx.recurring?.trim()),
    notes: Boolean(tx.notes?.trim()),
    amount: false,
    tags: extractPresetExtraTags(tx.tags).length > 0,
  };
}

/**
 * Build a TransactionPreset from an existing transaction row using selected fields.
 */
export function buildPresetFromTransaction(
  tx: Transaction,
  label: string,
  selected: PresetFieldSelection
): TransactionPreset {
  const extraTags = extractPresetExtraTags(tx.tags);
  const preset: TransactionPreset = {
    label: label.trim() || tx.name || 'Preset',
  };
  if (selected.type) preset.type = tx.type;
  if (selected.name && tx.name?.trim()) preset.name = tx.name.trim();
  if (selected.category && tx.category?.trim()) preset.category = tx.category.trim();
  if (selected.account && tx.account?.trim()) preset.account = tx.account.trim();
  if (selected.to_account && tx.to_account?.trim()) preset.to_account = tx.to_account.trim();
  if (selected.source && tx.source?.trim()) preset.source = tx.source.trim();
  if (selected.debt && tx.debt?.trim()) preset.debt = tx.debt.trim();
  if (selected.recurring && tx.recurring?.trim()) preset.recurring = tx.recurring.trim();
  if (selected.notes && tx.notes?.trim()) preset.notes = tx.notes.trim();
  if (selected.amount && Number.isFinite(tx.amount)) preset.amount = tx.amount;
  if (selected.tags && extraTags.length > 0) preset.tags = extraTags;
  return preset;
}

/**
 * Validate references in a preset against the current dataset.
 * Never throws; returns human-readable warning labels for missing references.
 */
export function validatePreset(
  preset: TransactionPreset,
  dataset: Pick<Dataset, 'accounts' | 'categories' | 'debts' | 'recurring'>
): string[] {
  const warnings: string[] = [];
  const accountNames = new Set(dataset.accounts.map((a) => a.name));
  const categoryNames = new Set(dataset.categories);
  const debtNames = new Set(dataset.debts.map((d) => d.name));
  const recurringNames = new Set(dataset.recurring.map((r) => r.name));

  if (preset.account && !accountNames.has(preset.account)) {
    warnings.push(`Missing account: ${preset.account}`);
  }
  if (preset.to_account && !accountNames.has(preset.to_account)) {
    warnings.push(`Missing to_account: ${preset.to_account}`);
  }
  if (preset.category && !categoryNames.has(preset.category)) {
    warnings.push(`Missing category: ${preset.category}`);
  }
  if (preset.debt && !debtNames.has(preset.debt)) {
    warnings.push(`Missing debt: ${preset.debt}`);
  }
  if (preset.recurring && !recurringNames.has(preset.recurring)) {
    warnings.push(`Missing recurring: ${preset.recurring}`);
  }

  return warnings;
}
