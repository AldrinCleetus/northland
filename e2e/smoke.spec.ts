import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {
  datasetToZipBytes,
  xlsxBytesToDataset,
  zipBytesToDataset,
} from '../src/core';
import { createSyntheticDataset } from '../src/test/fixtures';

test('import -> review -> export (new_only + everything zip & xlsx) with zero network requests', async ({
  page,
}) => {
  const consoleErrors: string[] = [];
  const pageErrors: string[] = [];
  const externalRequests: string[] = [];

  page.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(msg.text());
  });
  page.on('pageerror', (err) => pageErrors.push(err.message));
  page.on('request', (req) => {
    const url = req.url();
    if (!url.startsWith('http://127.0.0.1:4173/') && !url.startsWith('blob:') && !url.startsWith('data:')) {
      externalRequests.push(url);
    }
  });

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'northland-e2e-'));
  try {
    const initialDs = createSyntheticDataset();
    initialDs.accounts.push({
      name: 'Family',
      kind: 'earmarked',
      instrument_match: 'XX5678',
    });
    const initialZipPath = path.join(tmpDir, 'initial.zip');
    const initialBytes = await datasetToZipBytes(initialDs, 'everything');
    fs.writeFileSync(initialZipPath, initialBytes);

    const phonepeCsvPath = path.join(tmpDir, 'PhonePe_Nov2026.csv');
    fs.writeFileSync(
      phonepeCsvPath,
      [
        'Date,Time,Transaction Details,Transaction ID,UTR,Transaction Type,Credit/debit instrument,Amount',
        // Duplicate UTR from initial dataset -> skipped
        '2026-10-05,13:15,DISTRICT DINING,T26100501,UTR1001,DEBIT,HDFC Bank,320',
        // High confidence auto
        '2026-11-04,09:00,SPOTIFY INDIA,T26110401,UTR7001,DEBIT,HDFC Bank,119',
        // Dual-leg transfer: HDFC-UPI -> Family (merges into 1 transfer!)
        '2026-11-05,10:00,Self Transfer,T26110501,UTR7002,DEBIT,HDFC Bank,2500',
        '2026-11-05,10:02,Received from HDFC,T26110502,UTR7003,CREDIT,Family Bank XX5678,2500',
        // Ultima -> review
        '2026-11-05,11:30,ULTIMA AEROSKY,T26110503,UTR7004,DEBIT,HDFC Bank,2200',
        // Unmatched instrument on high-confidence merchant -> unknown_account review!
        '2026-11-06,09:30,SPOTIFY INDIA,T26110601,UTR7005,DEBIT,NewWallet XX9999,119',
        // ATM cash -> skipped
        '2026-11-06,15:00,ATM Cash Withdrawal,T26110602,UTR7006,DEBIT,HDFC Bank,2000',
      ].join('\n'),
      'utf8'
    );

    await page.goto('/');
    await expect(page.getByText('Northland Personal Finance')).toBeVisible();

    // 1. Load existing zip dataset
    await page.getByTestId('dataset-file-input').setInputFiles(initialZipPath);
    await expect(page.getByTestId('status-banner')).toContainText('Loaded 5 transactions');

    // 2. Import PhonePe CSV statement (all new PhonePe rows enter Review Queue including high-confidence)
    await page.getByTestId('statement-file-input').setInputFiles(phonepeCsvPath);
    await expect(page.getByTestId('status-banner')).toContainText(
      'Read 7 rows · 4 new · 1 duplicates skipped · 4 in review · 1 cash skipped'
    );
    await expect(page.getByTestId('status-banner')).toContainText('1 dual-leg transfer(s) paired');

    // 3. Review Queue should have all 4 PhonePe rows (paired transfer + SPOTIFY + Ultima + unknown_account SPOTIFY)
    await expect(page.getByTestId('review-count-badge')).toHaveText('4');
    await page.getByRole('button', { name: 'Add account for this instrument' }).click();
    await page.getByLabel('New account name for instrument').fill('NewWallet');
    await page.getByRole('button', { name: 'Save & Remap Rows' }).click();
    // Remapping keeps PhonePe rows in review as high-confidence ready to approve
    await expect(page.getByTestId('review-count-badge')).toHaveText('4');
    await page.getByTestId('approve-high-confidence-btn').click();
    await expect(page.getByTestId('review-count-badge')).toHaveText('1');
    await page.getByRole('button', { name: 'Save Rule' }).click();
    await expect(page.getByTestId('review-count-badge')).toHaveCount(0);

    // 4. Add a custom transaction in Transactions tab (via Blank transaction, including quick-adding a new debt & category from dropdown) and test sorting
    await page.getByRole('button', { name: /Transactions/ }).click();
    await page.getByTestId('toggle-add-tx-btn').click();
    await page.getByTestId('blank-tx-btn').click();
    await page.getByLabel('New transaction name').fill('Cash Coffee');
    await page.getByLabel('New transaction amount').fill('80');
    await page.getByTestId('new-tx-category-select').selectOption('__add_new__');
    await page.getByLabel('New category name').fill('Custom Snacks');
    await page.getByRole('button', { name: 'Add', exact: true }).click();
    await page.getByLabel('New transaction debt').selectOption('__add_new__');
    await page.getByLabel('New debt name').fill('Quick E2E Loan');
    await page.getByRole('button', { name: 'Add', exact: true }).click();
    await page.getByTestId('save-custom-tx-btn').click();
    await expect(page.getByText('Added custom transaction "Cash Coffee"')).toBeVisible();
    await page.getByTestId('sort-tx-amount').click();
    await expect(page.getByTestId('transactions-table')).toContainText('Cash Coffee');
    await expect(page.getByTestId('transactions-table')).toContainText('Custom Snacks');
    await expect(page.getByTestId('transactions-table')).toContainText('Quick E2E Loan');

    // 5. Edit & End an existing recurring entry so _updated/ is populated in new_only export
    await page.getByRole('button', { name: /Recurring/ }).click();
    await page.getByRole('button', { name: 'Edit' }).first().click();
    await page.getByLabel('Recurring amount').fill('149');
    await page.getByTestId('save-recurring-btn').click();
    await page.getByRole('button', { name: 'End' }).first().click();

    // 6. Export mode: New only (zip)
    await page.getByTestId('export-mode-select').selectOption('new_only');
    await page.getByTestId('export-format-select').selectOption('zip');
    const [newOnlyDownload] = await Promise.all([
      page.waitForEvent('download'),
      page.getByTestId('export-button').click(),
    ]);
    const newOnlyPath = path.join(tmpDir, 'out-new.zip');
    await newOnlyDownload.saveAs(newOnlyPath);
    const newOnlyZip = await zipBytesToDataset(fs.readFileSync(newOnlyPath));
    expect(newOnlyZip.transactions).toHaveLength(5); // 4 imported (incl. paired transfer) + 1 custom

    // Also inspect raw zip keys for _updated/
    const JSZip = (await import('jszip')).default;
    const rawZip = await JSZip.loadAsync(fs.readFileSync(newOnlyPath));
    const keys = Object.keys(rawZip.files);
    expect(keys.some((k) => k.startsWith('Finance/_updated/Recurring/'))).toBe(true);
    expect(keys.some((k) => k === 'Finance/Debts/Quick E2E Loan.md')).toBe(true);
    expect(keys.some((k) => k.includes('2026-10'))).toBe(false);

    // 7. Export mode: Everything (zip)
    await page.getByTestId('export-mode-select').selectOption('everything');
    const [allZipDownload] = await Promise.all([
      page.waitForEvent('download'),
      page.getByTestId('export-button').click(),
    ]);
    const allZipPath = path.join(tmpDir, 'out-all.zip');
    await allZipDownload.saveAs(allZipPath);
    const allZip = await zipBytesToDataset(fs.readFileSync(allZipPath));
    expect(allZip.transactions).toHaveLength(10); // 5 initial + 4 imported + 1 custom (no duplicate!)

    // 8. Export mode: Everything (xlsx)
    await page.getByTestId('export-format-select').selectOption('xlsx');
    const [allXlsxDownload] = await Promise.all([
      page.waitForEvent('download'),
      page.getByTestId('export-button').click(),
    ]);
    const allXlsxPath = path.join(tmpDir, 'out-all.xlsx');
    await allXlsxDownload.saveAs(allXlsxPath);
    const allXlsx = await xlsxBytesToDataset(fs.readFileSync(allXlsxPath));
    expect(allXlsx.transactions).toHaveLength(10);

    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
    expect(externalRequests).toEqual([]);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('account merge, account delete, negative balance snapshot, and rule edit workflow', async ({
  page,
}) => {
  const consoleErrors: string[] = [];
  const pageErrors: string[] = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(msg.text());
  });
  page.on('pageerror', (err) => pageErrors.push(err.message));

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'northland-e2e-acct-'));
  try {
    const ds = createSyntheticDataset();
    ds.accounts.push(
      { name: 'Card-X', kind: 'credit_card', instrument_match: 'XXXX1111' },
      { name: 'Temp-Wallet', kind: 'wallet', instrument_match: 'XXXX2222' }
    );
    ds.snapshots.push(
      { date: '2026-10-01', account: 'HDFC-UPI', balance: 5000 },
      { date: '2026-10-01', account: 'Temp-Wallet', balance: 999 }
    );
    ds.transactions.push({
      id: 'e2e-merge-tx',
      tags: [],
      date: '2026-10-06',
      amount: 450,
      type: 'transfer',
      name: 'Topup Temp',
      category: 'Savings',
      account: 'HDFC-UPI',
      to_account: 'Temp-Wallet',
      origin: 'manual',
      status: 'confirmed',
    });

    const zipPath = path.join(tmpDir, 'acct-test.zip');
    fs.writeFileSync(zipPath, await datasetToZipBytes(ds, 'everything'));

    await page.goto('/');
    await page.getByTestId('dataset-file-input').setInputFiles(zipPath);

    // 1. Enter negative snapshot on Card-X in Wealth & Accounts
    await page.getByRole('button', { name: /Wealth & Accounts/ }).click();
    await page.getByTestId('snapshot-account-select').selectOption('Card-X');
    await page.getByTestId('snapshot-balance-input').fill('-1500');
    await page.getByTestId('save-snapshot-btn').click();
    await expect(page.getByTestId('account-row-Card-X')).toContainText('₹-1,500');

    // 2. Merge Temp-Wallet into HDFC-UPI (sees conflict date + self-transfer warning)
    await page.getByTestId('merge-account-Temp-Wallet').click();
    await page.getByTestId('merge-target-select').selectOption('HDFC-UPI');
    await expect(page.getByTestId('merge-snapshot-conflicts')).toContainText('2026-10-01');
    await page.getByTestId('confirm-merge-account-btn').click();
    await expect(page.getByTestId('account-row-Temp-Wallet')).toHaveCount(0);
    await expect(page.getByTestId('account-edited-export-warning')).toContainText(
      'existing notes changed by account edits, consider exporting everything'
    );

    // 3. Delete Card-X
    await page.getByTestId('delete-account-Card-X').click();
    await page.getByTestId('confirm-delete-account-btn').click();
    await expect(page.getByTestId('account-row-Card-X')).toHaveCount(0);

    // 4. Edit a rule in the Rules tab and check filter persistence on Transactions tab
    await page.getByTestId('tab-rules').click();
    await page.getByTestId('edit-rule-0').click();
    await page.getByTestId('rule-name-input').fill('Ather EV Topup');
    await page.getByTestId('save-rule-btn').click();
    await expect(page.getByTestId('rules-table')).toContainText('Ather EV Topup');

    await page.getByRole('button', { name: /Transactions/ }).click();
    await page.getByTestId('tx-search-input').fill('Topup Temp');
    await expect(page.getByTestId('tx-filtered-summary')).toContainText('1 matching');
    await page.getByTestId('tab-rules').click();
    await page.getByRole('button', { name: /Transactions/ }).click();
    await expect(page.getByTestId('tx-search-input')).toHaveValue('Topup Temp');

    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('quick-add presets flow: save from row, keyboard shortcuts, transfer/debt preset, warning badge, and export', async ({
  page,
}) => {
  const consoleErrors: string[] = [];
  const pageErrors: string[] = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(msg.text());
  });
  page.on('pageerror', (err) => pageErrors.push(err.message));

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'northland-e2e-presets-'));
  try {
    const ds = createSyntheticDataset();
    ds.accounts.push({ name: 'Card-Z', kind: 'credit_card', instrument_match: 'XXXX3333' });
    ds.presets = [
      {
        label: 'Pay Card-Z Bill',
        type: 'transfer',
        name: 'Card-Z Bill',
        category: 'Bank',
        account: 'HDFC-UPI',
        to_account: 'Card-Z',
      },
      {
        label: 'Stale Cat Preset',
        type: 'expense',
        name: 'Old Item',
        category: 'NonExistentCategory',
        account: 'HDFC-UPI',
        amount: 250,
      },
    ];

    const zipPath = path.join(tmpDir, 'presets-test.zip');
    fs.writeFileSync(zipPath, await datasetToZipBytes(ds, 'everything'));

    await page.goto('/');
    await page.getByTestId('dataset-file-input').setInputFiles(zipPath);

    // 1. Go to Transactions tab and open Quick-Add picker
    await page.getByRole('button', { name: /Transactions/ }).click();
    await page.getByTestId('toggle-add-tx-btn').click();
    await expect(page.getByTestId('presets-grid')).toBeVisible();
    await expect(page.getByTestId('picker-preset-warn-1')).toBeVisible();

    // 2. Click transfer preset without amount -> focuses amount input; Shift+Enter adds & reopens
    await page.getByTestId('preset-btn-0').click();
    await expect(page.getByTestId('preset-form-amount')).toBeFocused();
    await page.getByTestId('preset-form-amount').fill('1200');
    await page.getByTestId('preset-form-amount').press('Shift+Enter');
    // Stays open on the same preset with empty amount ready
    await expect(page.getByTestId('preset-quick-form')).toBeVisible();
    await expect(page.getByTestId('preset-form-amount')).toHaveValue('');
    await page.getByTestId('preset-form-amount').fill('300');
    await page.getByTestId('preset-form-amount').press('Enter');
    await expect(page.getByTestId('preset-quick-form')).toHaveCount(0);

    // 3. Click fixed-amount preset -> focuses date input, Escape cancels
    await page.getByTestId('toggle-add-tx-btn').click();
    await page.getByTestId('preset-btn-1').click();
    await expect(page.getByTestId('preset-form-date')).toBeFocused();
    await page.getByTestId('preset-form-date').press('Escape');
    await expect(page.getByTestId('preset-quick-form')).toHaveCount(0);

    // 4. Save an existing row as preset (defaults: amount unchecked) and manage it
    await page.locator('[data-testid^="tx-save-preset-"]').first().click();
    await expect(page.getByTestId('save-preset-modal')).toBeVisible();
    await expect(page.getByTestId('preset-field-amount')).not.toBeChecked();
    await page.getByTestId('save-preset-label-input').fill('Quick Saved Row');
    await page.getByTestId('confirm-save-preset-btn').click();

    await page.getByTestId('toggle-add-tx-btn').click();
    await page.getByTestId('open-presets-manager-btn').click();
    await expect(page.getByTestId('presets-manager-table')).toContainText('Quick Saved Row');
    await expect(page.getByTestId('preset-warning-1')).toContainText('Missing category');

    // 5. Export zip Everything and confirm presets + created transfer persisted
    await page.getByTestId('export-mode-select').selectOption('everything');
    await page.getByTestId('export-format-select').selectOption('zip');
    const [dl] = await Promise.all([
      page.waitForEvent('download'),
      page.getByTestId('export-button').click(),
    ]);
    const outPath = path.join(tmpDir, 'out-presets.zip');
    await dl.saveAs(outPath);
    const reloaded = await zipBytesToDataset(fs.readFileSync(outPath));
    expect(reloaded.presets?.some((p) => p.label === 'Quick Saved Row')).toBe(true);
    expect(
      reloaded.transactions.filter(
        (t) => t.type === 'transfer' && t.account === 'HDFC-UPI' && t.to_account === 'Card-Z'
      )
    ).toHaveLength(2);

    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('chart & KPI drill-down opens Transactions with matching filters applied', async ({ page }) => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'northland-e2e-drill-'));
  try {
    const ds = createSyntheticDataset();
    ds.accounts.push({ name: 'FamilyBank', kind: 'earmarked', instrument_match: 'XXXX7777' });
    ds.transactions.push({
      id: 'drill-earmarked',
      tags: ['finance', 'expense'],
      date: '2026-10-15',
      amount: 640,
      type: 'expense',
      name: 'Family Groceries',
      category: 'Food',
      account: 'FamilyBank',
      origin: 'manual',
      status: 'confirmed',
    });

    const zipPath = path.join(tmpDir, 'drill-test.zip');
    fs.writeFileSync(zipPath, await datasetToZipBytes(ds, 'everything'));

    await page.goto('/');
    await page.getByTestId('dataset-file-input').setInputFiles(zipPath);

    // 1. Click Spending by Category chart bar -> switches to Transactions filtered to category
    const catBar = page.getByTestId('spending-by-category-chart').locator('.recharts-bar-rectangle').first();
    await catBar.click();
    await expect(page.getByTestId('transactions-table')).toBeVisible();
    await expect(page.getByTestId('tx-filter-category')).not.toHaveValue('all');

    // 2. Back to Overview -> click Income KPI card -> filters Transactions to type=income
    await page.getByRole('button', { name: 'Overview' }).click();
    await page.getByTestId('kpi-income-card').click();
    await expect(page.getByTestId('tx-filter-type')).toHaveValue('income');

    // 3. Back to Overview -> click Income vs Expense Over Time expense bar -> filters to month + expense
    await page.getByRole('button', { name: 'Overview' }).click();
    const monthExpBar = page
      .getByTestId('income-expense-time-chart')
      .locator('.recharts-bar')
      .nth(1)
      .locator('.recharts-bar-rectangle')
      .first();
    await monthExpBar.click();
    await expect(page.getByTestId('tx-filter-type')).toHaveValue('expense');
    await expect(page.getByTestId('tx-date-from')).not.toHaveValue('');
    await expect(page.getByTestId('tx-date-to')).not.toHaveValue('');

    // 4. Wealth -> click account name link -> filters Transactions to FamilyBank
    await page.getByRole('button', { name: /Wealth & Accounts/ }).click();
    await page.getByTestId('drill-account-FamilyBank').click();
    await expect(page.getByTestId('tx-filter-account')).toHaveValue('FamilyBank');
    await expect(page.getByTestId('tx-filtered-summary')).toContainText('1 matching');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('date range update refreshes Overview & Insights and category click drills down to Transactions', async ({
  page,
}) => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'northland-e2e-insights-'));
  try {
    const ds = createSyntheticDataset();
    ds.transactions.push(
      {
        id: 'nov-income',
        tags: ['finance', 'income'],
        date: '2026-11-10',
        time: '10:00',
        amount: 25000,
        type: 'income',
        name: 'Nov Salary',
        category: 'Income',
        source: 'Acme',
        account: 'HDFC-UPI',
        origin: 'manual',
        status: 'confirmed',
      },
      {
        id: 'nov-food',
        tags: ['finance', 'expense'],
        date: '2026-11-12',
        time: '12:30',
        amount: 1200,
        type: 'expense',
        name: 'Team Bistro',
        category: 'Food',
        account: 'HDFC-UPI',
        origin: 'manual',
        status: 'confirmed',
      }
    );

    const zipPath = path.join(tmpDir, 'insights-test.zip');
    fs.writeFileSync(zipPath, await datasetToZipBytes(ds, 'everything'));

    await page.goto('/');
    await page.getByTestId('dataset-file-input').setInputFiles(zipPath);

    // Filter date range to November only
    await page.getByTestId('overview-date-from').fill('2026-11-01');
    await page.getByTestId('overview-date-to').fill('2026-11-30');
    await expect(page.getByTestId('kpi-income-card')).toContainText('₹25,000');
    await expect(page.getByTestId('kpi-expense-card')).toContainText('₹1,200');
    await expect(page.getByTestId('spending-by-category-chart')).toContainText('Food');

    // Toggle compare to previous period
    await page.getByTestId('compare-prev-toggle').check();
    await expect(page.getByTestId('kpi-income-card')).toContainText('vs prev');

    // Visit Insights tab & verify sections render cleanly
    await page.getByTestId('tab-insights').click();
    await expect(page.getByTestId('insights-category-trend')).toBeVisible();
    await expect(page.getByTestId('insights-calendar-heatmap')).toBeVisible();
    await expect(page.getByTestId('insights-account-usage')).toBeVisible();

    // Return to Overview, click category bar -> lands on Transactions with Food + Nov range
    await page.getByRole('button', { name: 'Overview' }).click();
    await page
      .getByTestId('spending-by-category-chart')
      .locator('.recharts-bar-rectangle')
      .first()
      .click();
    await expect(page.getByTestId('tx-filter-category')).toHaveValue('Food');
    await expect(page.getByTestId('tx-date-from')).toHaveValue('2026-11-01');
    await expect(page.getByTestId('tx-date-to')).toHaveValue('2026-11-30');
    await expect(page.getByTestId('tx-filtered-summary')).toContainText('1 matching');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
