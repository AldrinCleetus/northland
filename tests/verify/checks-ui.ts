import { chromium } from '@playwright/test';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  datasetToZipBytes,
  Dataset,
  DEFAULT_SEED_RULES,
  xlsxBytesToDataset,
  zipBytesToDataset,
} from '../../src/core';

async function waitForServer(url: string, timeoutMs = 15000): Promise<void> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`Preview server did not start at ${url}`);
}

async function run(): Promise<void> {
  const port = 4174;
  const baseUrl = `http://127.0.0.1:${port}`;
  const server = spawn('npx', ['vite', 'preview', '--host', '127.0.0.1', '--port', String(port)], {
    shell: true,
    stdio: 'ignore',
  });

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'northland-verify-'));
  try {
    await waitForServer(baseUrl);
    const browser = await chromium.launch();
    const context = await browser.newContext({ acceptDownloads: true });
    const page = await context.newPage();

    // Build Check A.7 dataset
    const dsA7: Dataset = {
      accounts: [
        { name: 'Main', kind: 'bank', instrument_match: 'MAIN|1111' },
        { name: 'Family', kind: 'earmarked', instrument_match: 'FAM|5678' },
      ],
      categories: ['Food', 'Bank'],
      debts: [],
      recurring: [],
      rules: [...DEFAULT_SEED_RULES],
      snapshots: [
        { date: '2026-10-01', account: 'Main', balance: 10000 },
        { date: '2026-10-01', account: 'Family', balance: 0 },
      ],
      transactions: [
        {
          id: 'tx:1',
          tags: ['finance', 'transfer'],
          date: '2026-10-02',
          amount: 5000,
          type: 'transfer',
          name: 'Monthly Allowance',
          category: 'Bank',
          account: 'Main',
          to_account: 'Family',
          origin: 'manual',
          status: 'confirmed',
        },
        {
          id: 'tx:2',
          tags: ['finance', 'expense'],
          date: '2026-10-03',
          amount: 1200,
          type: 'expense',
          name: 'Groceries',
          category: 'Food',
          account: 'Family',
          origin: 'manual',
          status: 'confirmed',
        },
        {
          id: 'tx:3',
          tags: ['finance', 'expense'],
          date: '2026-10-04',
          amount: 300,
          type: 'expense',
          name: 'Lunch',
          category: 'Food',
          account: 'Main',
          origin: 'manual',
          status: 'confirmed',
        },
      ],
    };

    const zipPath = path.join(tmpDir, 'checkA7.zip');
    fs.writeFileSync(zipPath, await datasetToZipBytes(dsA7, 'everything'));

    await page.goto(baseUrl);
    await page.getByTestId('dataset-file-input').setInputFiles(zipPath);

    // Check A.7: Wealth view shows Family at 3,800 and Main at 4,700 and Net Worth 8,500
    await page.getByRole('button', { name: /Wealth & Accounts/ }).click();
    const wealthText = await page.locator('body').innerText();
    const a7Pass =
      wealthText.includes('Family') &&
      wealthText.includes('₹3,800') &&
      wealthText.includes('₹4,700') &&
      wealthText.includes('₹8,500');
    console.log('CHECK A.7 (Wealth UI shows Family=3800, Main=4700, Net=8500):', a7Pass ? 'PASS' : 'FAIL');

    // Check B.3: Add an account with kind and instrument_match in the UI and verify persistence in zip and xlsx
    const addAccForm = page.locator('form').filter({ hasText: 'Add Account' });
    await addAccForm.locator('input[placeholder="e.g. Groww-Stocks"]').fill('FamilyCard');
    await addAccForm.locator('select').selectOption('credit_card');
    await addAccForm.locator('input[placeholder="Optional regex"]').fill('XX9090');
    await addAccForm.getByRole('button', { name: 'Add Account' }).click();

    await page.getByTestId('export-mode-select').selectOption('everything');
    await page.getByTestId('export-format-select').selectOption('zip');
    const [zipDl] = await Promise.all([
      page.waitForEvent('download'),
      page.getByTestId('export-button').click(),
    ]);
    const outZipPath = path.join(tmpDir, 'out-b3.zip');
    await zipDl.saveAs(outZipPath);
    const exportedZipDs = await zipBytesToDataset(fs.readFileSync(outZipPath));
    const accZip = exportedZipDs.accounts.find((a) => a.name === 'FamilyCard');

    await page.getByTestId('export-format-select').selectOption('xlsx');
    const [xlsxDl] = await Promise.all([
      page.waitForEvent('download'),
      page.getByTestId('export-button').click(),
    ]);
    const outXlsxPath = path.join(tmpDir, 'out-b3.xlsx');
    await xlsxDl.saveAs(outXlsxPath);
    const exportedXlsxDs = await xlsxBytesToDataset(fs.readFileSync(outXlsxPath));
    const accXlsx = exportedXlsxDs.accounts.find((a) => a.name === 'FamilyCard');

    const b3Pass =
      accZip?.kind === 'credit_card' &&
      accZip?.instrument_match === 'XX9090' &&
      accXlsx?.kind === 'credit_card' &&
      accXlsx?.instrument_match === 'XX9090';
    console.log('CHECK B.3 (Add Account persists kind & instrument_match in zip & xlsx):', b3Pass ? 'PASS' : 'FAIL');

    await browser.close();
    if (!a7Pass || !b3Pass) {
      process.exitCode = 1;
    }
  } finally {
    server.kill();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
