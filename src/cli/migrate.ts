import fs from 'node:fs';
import path from 'node:path';
import {
  convertNotionExport,
  datasetToFileMap,
  datasetToXlsxBytes,
  datasetToZipBytes,
  ValidationReport,
} from '../core';

interface CliOptions {
  inDir: string;
  outDir: string;
  zip: boolean;
  xlsx: boolean;
}

function parseArgs(argv: string[]): CliOptions {
  let inDir = '';
  let outDir = '';
  let zip = false;
  let xlsx = false;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--in' && argv[i + 1]) {
      inDir = argv[++i];
    } else if (arg === '--out' && argv[i + 1]) {
      outDir = argv[++i];
    } else if (arg === '--zip') {
      zip = true;
    } else if (arg === '--xlsx') {
      xlsx = true;
    } else if (arg === '--help' || arg === '-h') {
      printUsageAndExit(0);
    }
  }

  if (!inDir || !outDir) {
    console.error('Error: --in <notion-export-dir> and --out <dir> are required.');
    printUsageAndExit(1);
  }

  return { inDir: path.resolve(inDir), outDir: path.resolve(outDir), zip, xlsx };
}

function printUsageAndExit(code: number): never {
  console.log(
    'Usage: npm run migrate -- --in <notion-export-dir> --out <dir> [--zip] [--xlsx]'
  );
  process.exit(code);
}

function collectCsvFiles(dir: string, root: string = dir, out = new Map<string, string>()): Map<string, string> {
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      collectCsvFiles(full, root, out);
    } else if (entry.isFile() && entry.name.toLowerCase().endsWith('.csv')) {
      const rel = path.relative(root, full).replace(/\\/g, '/');
      const content = fs.readFileSync(full, 'utf8');
      out.set(rel, content);
    }
  }
  return out;
}

function printReport(report: ValidationReport): void {
  console.log('\n=== Notion Migration Validation Report ===');
  console.log('Source CSVs read:');
  for (const f of report.sourceFiles) {
    console.log(`  - ${f}`);
  }
  console.log('\nRow counts:');
  console.log(`  Categories read:       ${report.counts.categoriesRead}`);
  console.log(`  Debts read:            ${report.counts.debtsRead}`);
  console.log(`  Sources read:          ${report.counts.sourcesRead}`);
  console.log(`  Expenses read:         ${report.counts.expensesRead}`);
  console.log(`  Income read:           ${report.counts.incomeRead}`);
  console.log(`  -----------------------------------------`);
  console.log(`  Transactions exported: ${report.counts.transactionsExported}`);
  console.log(`  Debts exported:        ${report.counts.debtsExported}`);
  console.log(`  Recurring exported:    ${report.counts.recurringExported}`);
  console.log(`  Categories exported:   ${report.counts.categoriesExported}`);
  console.log(`  Accounts exported:     ${report.counts.accountsExported}`);
  console.log(`  Rules exported:        ${report.counts.rulesExported}`);

  console.log('\nData quality & cleanup:');
  console.log(`  Dropped placeholders:  ${report.droppedPlaceholders.length}`);
  for (const p of report.droppedPlaceholders) {
    console.log(`    - [${p.table}] ${p.reason}: "${p.rawName}"`);
  }
  console.log(`  Deduped Notion rows:   ${report.dedupedNotionRows}`);
  console.log(`  Typo fixes:            ${report.typoFixes.length}`);
  for (const t of report.typoFixes) {
    console.log(`    - "${t.original}" -> "${t.fixed}"`);
  }
  console.log(`  Negative -> refunds:   ${report.refundRowsConverted}`);
  console.log(`  Missing amount->review:${report.missingAmountFlagged}`);
  console.log(`  Missing cat->fallback: ${report.missingCategoryFallback}`);
  console.log(`  Unmatched relations:   ${report.unmatchedRelations.length}`);
  for (const u of report.unmatchedRelations) {
    console.log(`    - ${u.rowName} (${u.relationType} -> ${u.target})`);
  }
  if (report.warnings.length > 0) {
    console.log('\nWarnings:');
    for (const w of report.warnings) {
      console.log(`  ! ${w}`);
    }
  }
  console.log('==========================================\n');
}

async function main(): Promise<void> {
  const opts = parseArgs(process.argv.slice(2));
  if (!fs.existsSync(opts.inDir)) {
    console.error(`Input directory does not exist: ${opts.inDir}`);
    process.exit(1);
  }

  const csvFiles = collectCsvFiles(opts.inDir);
  if (csvFiles.size === 0) {
    console.error(`No CSV files found under: ${opts.inDir}`);
    process.exit(1);
  }

  const { dataset, report } = convertNotionExport({ files: csvFiles });
  const fileMap = datasetToFileMap(dataset, 'everything');

  // Re-runnable output: clean previous <outDir>/Finance before writing fresh tree
  const financeOutDir = path.join(opts.outDir, 'Finance');
  if (fs.existsSync(financeOutDir)) {
    fs.rmSync(financeOutDir, { recursive: true, force: true });
  }

  for (const [relPath, content] of fileMap.entries()) {
    const dest = path.join(opts.outDir, relPath);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.writeFileSync(dest, content, 'utf8');
  }

  console.log(`Wrote ${fileMap.size} markdown files into ${financeOutDir}`);

  if (opts.zip) {
    const zipBytes = await datasetToZipBytes(dataset, 'everything');
    const zipPath = path.join(opts.outDir, 'Finance.zip');
    fs.writeFileSync(zipPath, zipBytes);
    console.log(`Wrote zip archive: ${zipPath}`);
  }

  if (opts.xlsx) {
    const xlsxBytes = await datasetToXlsxBytes(dataset, 'everything');
    const xlsxPath = path.join(opts.outDir, 'Finance.xlsx');
    fs.writeFileSync(xlsxPath, xlsxBytes);
    console.log(`Wrote Excel workbook: ${xlsxPath}`);
  }

  printReport(report);
}

main().catch((err) => {
  console.error('Migration failed:', err);
  process.exit(1);
});
