import Papa from 'papaparse';
import {
  Account,
  Dataset,
  Debt,
  RecurringEntry,
  Transaction,
  ValidationReport,
} from './types';
import {
  buildDebtTags,
  buildRecurringTags,
  buildTransactionTags,
  sanitizeObsidianTag,
  shortHash6,
} from './markdown';
import { DEFAULT_RECURRING_SEED, DEFAULT_SEED_RULES } from './rules';
import { parseFlexibleDate } from './adapters/phonepe';

export interface NotionCsvInputs {
  files: Map<string, string>; // filename -> csv content
}

const PLACEHOLDER_NAMES = new Set([
  'new category',
  'new source',
  'new debt',
  'new expense',
  'new income',
  'untitled',
]);

const TYPO_REPLACEMENTS: Array<[RegExp, string]> = [
  [/\bAamzon\b/gi, 'Amazon'],
];

/**
 * Strip Notion 32-char hex UUIDs from text/relation titles.
 */
export function stripNotionUuid(raw: string): string {
  return raw
    .replace(/\s+[0-9a-f]{32}\b/gi, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Extract clean display name from a Notion relation value like:
 * `Education Loan (Expense%20Tracker/Debt/Education%20Loan%2095b6ccaf...md)`
 */
export function parseNotionRelation(raw: string | undefined): string | undefined {
  if (!raw || !raw.trim()) return undefined;
  let val = raw.trim();
  // Remove trailing Notion file path ` (Expense%20Tracker/...md)`, allowing nested parens like `(EMI)` inside the path
  const parenPath = val.match(/^(.*)\s+\((?:[^()]*|\([^()]*\))*\.md\)\s*$/i);
  if (parenPath) {
    val = parenPath[1].trim();
  }
  val = stripNotionUuid(val);
  return val || undefined;
}

export function fixObviousTypos(
  raw: string,
  report: ValidationReport
): string {
  let out = raw.trim();
  for (const [pattern, replacement] of TYPO_REPLACEMENTS) {
    if (pattern.test(out)) {
      const fixed = out.replace(pattern, replacement);
      if (fixed !== out) {
        report.typoFixes.push({ original: out, fixed });
        out = fixed;
      }
    }
  }
  return out;
}

function parseNotionAmount(raw: string | undefined): { value: number | null; isNegative: boolean } {
  const s = String(raw ?? '').trim();
  if (!s) return { value: null, isNegative: false };
  const isNegative = s.startsWith('-');
  const cleaned = s.replace(/[₹$,\s+-]/g, '');
  if (!cleaned) return { value: null, isNegative: false };
  const num = Number(cleaned);
  if (!Number.isFinite(num)) return { value: null, isNegative: false };
  return { value: Math.abs(num), isNegative };
}

function parseCsvRows(csvText: string): Array<Record<string, string>> {
  const cleaned = csvText.replace(/^\uFEFF/, '');
  const parsed = Papa.parse<Record<string, string>>(cleaned, {
    header: true,
    skipEmptyLines: true,
    transformHeader: (h) => h.trim(),
  });
  return parsed.data;
}

function findCsvByPrefix(files: Map<string, string>, prefix: string): { name: string; content: string } | undefined {
  // Prefer shallowest path depth first so nested backup folders never shadow top-level export CSVs
  const entries = Array.from(files.entries()).sort((a, b) => {
    const depthA = a[0].replace(/\\/g, '/').split('/').length;
    const depthB = b[0].replace(/\\/g, '/').split('/').length;
    return depthA - depthB || a[0].localeCompare(b[0]);
  });
  // Prefer *_all.csv first per spec section 11
  const allMatch = entries.find(([name]) => {
    const base = name.replace(/^.*[\\/]/, '').toLowerCase();
    return base.startsWith(prefix.toLowerCase()) && base.endsWith('_all.csv');
  });
  if (allMatch) return { name: allMatch[0], content: allMatch[1] };

  const fallback = entries.find(([name]) => {
    const base = name.replace(/^.*[\\/]/, '').toLowerCase();
    return base.startsWith(prefix.toLowerCase()) && base.endsWith('.csv');
  });
  return fallback ? { name: fallback[0], content: fallback[1] } : undefined;
}

/**
 * Convert a Notion export (map of CSV filenames -> CSV text) into a Dataset and ValidationReport.
 */
export function convertNotionExport(inputs: NotionCsvInputs): {
  dataset: Dataset;
  report: ValidationReport;
} {
  const report: ValidationReport = {
    sourceFiles: [],
    counts: {
      expensesRead: 0,
      incomeRead: 0,
      categoriesRead: 0,
      debtsRead: 0,
      sourcesRead: 0,
      transactionsExported: 0,
      debtsExported: 0,
      recurringExported: 0,
      categoriesExported: 0,
      accountsExported: 0,
      rulesExported: 0,
    },
    droppedPlaceholders: [],
    dedupedNotionRows: 0,
    typoFixes: [],
    refundRowsConverted: 0,
    missingAmountFlagged: 0,
    missingCategoryFallback: 0,
    unmatchedRelations: [],
    warnings: [],
  };

  // Check for empty Untitled database
  for (const [name, content] of inputs.files.entries()) {
    const base = name.replace(/^.*[\\/]/, '');
    if (/^untitled/i.test(base) && base.endsWith('.csv')) {
      const rows = parseCsvRows(content);
      if (rows.length === 0) {
        report.droppedPlaceholders.push({
          table: base,
          reason: 'empty Untitled database',
          rawName: base,
        });
      }
    }
  }

  // 1. Categories
  const categoriesSet = new Set<string>();
  const catCsv = findCsvByPrefix(inputs.files, 'Categories');
  if (catCsv) {
    report.sourceFiles.push(catCsv.name);
    const rows = parseCsvRows(catCsv.content);
    report.counts.categoriesRead = rows.length;
    for (const row of rows) {
      const name = stripNotionUuid(String(row.Name ?? '')).trim();
      if (!name || PLACEHOLDER_NAMES.has(name.toLowerCase())) {
        report.droppedPlaceholders.push({
          table: 'Categories',
          reason: 'placeholder name',
          rawName: name || '(empty)',
        });
        continue;
      }
      categoriesSet.add(name);
    }
  }

  // 2. Debts
  const debts: Debt[] = [];
  const debtNameSet = new Set<string>();
  const debtCsv = findCsvByPrefix(inputs.files, 'Debt');
  if (debtCsv) {
    report.sourceFiles.push(debtCsv.name);
    const rows = parseCsvRows(debtCsv.content);
    report.counts.debtsRead = rows.length;
    for (const row of rows) {
      const name = stripNotionUuid(String(row.Name ?? '')).trim();
      if (!name || PLACEHOLDER_NAMES.has(name.toLowerCase())) {
        report.droppedPlaceholders.push({
          table: 'Debt',
          reason: 'placeholder name',
          rawName: name || '(empty)',
        });
        continue;
      }
      const parsedTotal = parseNotionAmount(row['Debt Amount'] ?? row.Total ?? row.Amount);
      const parsedRemaining = parseNotionAmount(row.Remaining);
      const progressStr = String(row.Progress ?? '').trim();
      const notes = String(row.Notes ?? '').trim();

      // Earliest date from Date rollup if available
      const dateTokens = String(row.Date ?? '')
        .split(/(?<=\d{4}),/)
        .map((d) => parseFlexibleDate(d.trim()))
        .filter((d): d is string => Boolean(d))
        .sort();

      const completed =
        progressStr === '100%' ||
        (parsedRemaining.value !== null && parsedRemaining.value === 0);

      debts.push({
        name,
        total: parsedTotal.value ?? 0,
        start_date: dateTokens[0],
        completed,
        tags: buildDebtTags(),
        body: notes || undefined,
      });
      debtNameSet.add(name);
    }
  }

  // 3. Sources (read for validation count)
  const srcCsv = findCsvByPrefix(inputs.files, 'Sources');
  if (srcCsv) {
    report.sourceFiles.push(srcCsv.name);
    const rows = parseCsvRows(srcCsv.content);
    report.counts.sourcesRead = rows.length;
    for (const row of rows) {
      const name = stripNotionUuid(String(row.Name ?? '')).trim();
      if (!name || PLACEHOLDER_NAMES.has(name.toLowerCase())) {
        report.droppedPlaceholders.push({
          table: 'Sources',
          reason: 'placeholder name',
          rawName: name || '(empty)',
        });
      }
    }
  }

  // 4. Expenses
  const transactions: Transaction[] = [];
  const seenExpenseKeys = new Set<string>();
  const expCsv = findCsvByPrefix(inputs.files, 'Expenses');
  if (expCsv) {
    report.sourceFiles.push(expCsv.name);
    const rows = parseCsvRows(expCsv.content);
    report.counts.expensesRead = rows.length;

    rows.forEach((row, idx) => {
      const rawName = stripNotionUuid(String(row.Name ?? '')).trim();
      const parsedAmt = parseNotionAmount(row.Amount);
      const isoDate = parseFlexibleDate(row.Date ?? '');

      // Exclude placeholder rows
      if (!rawName || PLACEHOLDER_NAMES.has(rawName.toLowerCase())) {
        report.droppedPlaceholders.push({
          table: 'Expenses',
          reason: !rawName ? 'empty row' : 'placeholder name',
          rawName: rawName || '(empty)',
        });
        return;
      }

      if (!isoDate) {
        report.droppedPlaceholders.push({
          table: 'Expenses',
          reason: 'missing date',
          rawName,
        });
        return;
      }

      const name = fixObviousTypos(rawName, report);

      // Dedupe Notion rows only when date, amount and name all match
      const dedupeKey = `${isoDate}|${parsedAmt.isNegative ? '-' : ''}${parsedAmt.value ?? 'NULL'}|${name.toLowerCase()}`;
      if (seenExpenseKeys.has(dedupeKey)) {
        report.dedupedNotionRows++;
        return;
      }
      seenExpenseKeys.add(dedupeKey);

      let category = parseNotionRelation(row.Categories);
      if (!category) {
        category = 'Unaccounted';
        report.missingCategoryFallback++;
      }
      categoriesSet.add(category);

      let debt = parseNotionRelation(row.Expenses);
      if (debt) {
        if (!debtNameSet.has(debt)) {
          report.unmatchedRelations.push({
            rowName: name,
            relationType: 'debt',
            target: debt,
          });
        }
      }

      let amount = parsedAmt.value ?? 0;
      let type: Transaction['type'] = 'expense';
      let status: Transaction['status'] = 'confirmed';

      if (parsedAmt.value === null) {
        report.missingAmountFlagged++;
        status = 'review';
        report.warnings.push(`Expense "${name}" on ${isoDate} had no amount; imported as 0 with status review.`);
      } else if (parsedAmt.isNegative) {
        type = 'refund';
        report.refundRowsConverted++;
      }

      const rawTags = String(row.tags ?? '')
        .split(',')
        .map((t) => sanitizeObsidianTag(t))
        .filter(Boolean);

      const notes = String(row.Notes ?? '').trim() || undefined;
      const hashId = shortHash6(`notion:exp:${isoDate}:${name}:${amount}:${idx}`);

      const tx: Transaction = {
        id: `notion:exp:${hashId}`,
        tags: [],
        date: isoDate,
        amount,
        type,
        name,
        category,
        account: 'unknown',
        origin: 'notion',
        debt,
        status,
        notes,
      };
      tx.tags = buildTransactionTags({ ...tx, tags: rawTags });
      transactions.push(tx);
    });
  }

  // 5. Income
  const incCsv = findCsvByPrefix(inputs.files, 'Income');
  if (incCsv) {
    report.sourceFiles.push(incCsv.name);
    const rows = parseCsvRows(incCsv.content);
    report.counts.incomeRead = rows.length;

    rows.forEach((row, idx) => {
      const rawName = stripNotionUuid(String(row.Name ?? '')).trim();
      const parsedAmt = parseNotionAmount(row.Amount);
      const isoDate = parseFlexibleDate(row.Date ?? '');

      if (!rawName || PLACEHOLDER_NAMES.has(rawName.toLowerCase())) {
        report.droppedPlaceholders.push({
          table: 'Income',
          reason: !rawName ? 'empty row' : 'placeholder name',
          rawName: rawName || '(empty)',
        });
        return;
      }

      if (!isoDate || parsedAmt.value === null) {
        report.droppedPlaceholders.push({
          table: 'Income',
          reason: 'missing date or amount',
          rawName,
        });
        return;
      }

      const name = fixObviousTypos(rawName, report);
      const source = parseNotionRelation(row.Sources);
      const category = source && categoriesSet.has(source) ? source : 'Income';
      categoriesSet.add(category);

      const hashId = shortHash6(`notion:inc:${isoDate}:${name}:${parsedAmt.value}:${idx}`);
      const tx: Transaction = {
        id: `notion:inc:${hashId}`,
        tags: [],
        date: isoDate,
        amount: parsedAmt.value,
        type: 'income',
        name,
        category,
        account: 'unknown',
        origin: 'notion',
        source,
        status: 'confirmed',
      };
      tx.tags = buildTransactionTags(tx);
      transactions.push(tx);
    });
  }

  // Sort transactions chronologically
  transactions.sort((a, b) => a.date.localeCompare(b.date) || a.name.localeCompare(b.name));

  // Seed Accounts
  const accounts: Account[] = [
    { name: 'HDFC-UPI', kind: 'bank', instrument_match: 'HDFC|UPI' },
    { name: 'unknown', kind: 'other' },
  ];

  // Seed Recurring list per spec section 7 and link matching Notion expenses
  const recurring: RecurringEntry[] = DEFAULT_RECURRING_SEED.map((r) => ({
    ...r,
    tags: buildRecurringTags(r.tags),
  }));

  for (const tx of transactions) {
    if (tx.type !== 'expense' || tx.debt || tx.recurring) continue;
    const target = `${tx.name} ${tx.notes ?? ''}`.trim();
    for (const rec of recurring) {
      const pattern = rec.match || rec.name;
      let matched = false;
      try {
        matched = new RegExp(pattern, 'i').test(tx.name) || new RegExp(pattern, 'i').test(target);
      } catch {
        matched = tx.name.toLowerCase().includes(pattern.toLowerCase());
      }
      if (!matched && tx.name.toLowerCase().includes(rec.name.toLowerCase())) {
        matched = true;
      }
      if (matched) {
        tx.recurring = rec.name;
        tx.tags = buildTransactionTags(tx);
        break;
      }
    }
  }

  // Populate default amount=0 on seeded recurring entries from latest linked transaction when available
  for (const rec of recurring) {
    if (rec.amount > 0) continue;
    const linked = transactions.filter((tx) => tx.recurring === rec.name && tx.amount > 0);
    if (linked.length > 0) {
      rec.amount = linked[linked.length - 1].amount;
    }
  }

  categoriesSet.add('Income');
  const categories = Array.from(categoriesSet).sort((a, b) => a.localeCompare(b));
  const rules = [...DEFAULT_SEED_RULES];

  const dataset: Dataset = {
    transactions,
    accounts,
    categories,
    debts,
    recurring,
    rules,
    snapshots: [],
  };

  report.counts.transactionsExported = dataset.transactions.length;
  report.counts.debtsExported = dataset.debts.length;
  report.counts.recurringExported = dataset.recurring.length;
  report.counts.categoriesExported = dataset.categories.length;
  report.counts.accountsExported = dataset.accounts.length;
  report.counts.rulesExported = dataset.rules.length;

  return { dataset, report };
}
