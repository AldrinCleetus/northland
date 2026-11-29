import { describe, expect, it } from 'vitest';
import {
  datasetToFileMap,
  datasetToXlsxBytes,
  datasetToZipBytes,
  fileMapToDataset,
  parseMarkdown,
  parseTransactionMarkdown,
  parseWikilink,
  serializeTransactionMarkdown,
  xlsxBytesToDataset,
  zipBytesToDataset,
} from '../core';
import { createSyntheticDataset } from './fixtures';

describe('Zip <-> Excel lossless round-trip, wikilinks, and tags', () => {
  it('round-trips Dataset -> Zip -> Dataset -> Excel -> Dataset -> Zip with no loss', async () => {
    const initial = createSyntheticDataset();

    const zip1 = await datasetToZipBytes(initial, 'everything');
    const fromZip1 = await zipBytesToDataset(zip1);

    expect(fromZip1.transactions).toHaveLength(initial.transactions.length);
    expect(fromZip1.debts).toHaveLength(initial.debts.length);
    expect(fromZip1.recurring).toHaveLength(initial.recurring.length);
    expect(fromZip1.accounts).toEqual(initial.accounts);
    expect(fromZip1.categories).toEqual(initial.categories);
    expect(fromZip1.snapshots).toEqual(initial.snapshots);
    expect(fromZip1.configBodies?.rules).toContain('Rules config note body.');

    const xlsxBytes = await datasetToXlsxBytes(fromZip1, 'everything');
    const fromXlsx = await xlsxBytesToDataset(xlsxBytes);

    expect(fromXlsx.transactions).toHaveLength(initial.transactions.length);
    expect(fromXlsx.debts.map((d) => d.name).sort()).toEqual(initial.debts.map((d) => d.name).sort());
    expect(fromXlsx.recurring.map((r) => r.name).sort()).toEqual(initial.recurring.map((r) => r.name).sort());
    expect(fromXlsx.rules).toHaveLength(initial.rules.length);

    const zip2 = await datasetToZipBytes(fromXlsx, 'everything');
    const fromZip2 = await zipBytesToDataset(zip2);

    const lunch2 = fromZip2.transactions.find((t) => t.utr === 'UTR1001')!;
    expect(lunch2.body).toContain('Markdown body should survive round-trip!');
    expect(lunch2.tags).toEqual(['finance', 'expense', 'custom-tag', 'team-lunch']);
    expect(lunch2.notes).toBe('Office canteen');

    const emi2 = fromZip2.transactions.find((t) => t.name === 'Gadget EMI Payment')!;
    expect(emi2.debt).toBe('Gadget EMI');
    expect(emi2.tags).toEqual(['finance', 'expense', 'debt']);
  });

  it('parses both [[Name]] and plain Name wikilinks and always writes quoted [[Name]] in md', () => {
    expect(parseWikilink('[[Education Loan]]')).toBe('Education Loan');
    expect(parseWikilink('[[Education Loan|Edu]]')).toBe('Education Loan');
    expect(parseWikilink('Education Loan')).toBe('Education Loan');

    const mdWithPlain = `---
tags: [finance, expense, debt]
date: 2026-10-01
amount: 1500
type: expense
name: EMI
category: Debt
account: HDFC-UPI
origin: manual
debt: Gadget EMI
recurring: Spotify Premium
status: confirmed
---
`;
    const parsed = parseTransactionMarkdown(mdWithPlain, 'Transactions/2026/2026-10/test.md');
    expect(parsed.debt).toBe('Gadget EMI');
    expect(parsed.recurring).toBe('Spotify Premium');

    const serialized = serializeTransactionMarkdown(parsed);
    expect(serialized).toContain('debt: "[[Gadget EMI]]"');
    expect(serialized).toContain('recurring: "[[Spotify Premium]]"');
    expect(serialized).toContain('tags: [finance, expense, recurring, debt]');

    // Also verify valid YAML frontmatter parsing
    const reparsed = parseMarkdown(serialized);
    expect(reparsed.frontmatter.debt).toBe('[[Gadget EMI]]');
  });

  it('auto-creates missing Debts/ and Recurring/ notes so no wikilink is unresolved', () => {
    const ds = createSyntheticDataset();
    ds.transactions.push({
      id: 'manual:1',
      tags: ['finance', 'expense', 'debt'],
      date: '2026-10-25',
      amount: 500,
      type: 'expense',
      name: 'Unlinked Debt Tx',
      category: 'Debt',
      account: 'HDFC-UPI',
      origin: 'manual',
      debt: 'Brand New Loan',
      status: 'confirmed',
    });

    const files = datasetToFileMap(ds, 'everything');
    expect(files.has('Finance/Debts/Brand New Loan.md')).toBe(true);
    const roundtripped = fileMapToDataset(files);
    expect(roundtripped.debts.some((d) => d.name === 'Brand New Loan')).toBe(true);
  });

  it('preserves user-added tags while enforcing mandatory finance + system tags order', () => {
    const md = `---
tags: [trip, finance, custom-vacation, expense]
date: 2026-11-01
amount: 450
type: expense
name: Cafe
category: Food
account: HDFC-UPI
origin: manual
status: confirmed
---
Had coffee with friends.
`;
    const parsed = parseTransactionMarkdown(md, 'Transactions/2026/2026-11/2026-11-01 0000 Cafe abcdef.md');
    expect(parsed.tags[0]).toBe('finance');
    expect(parsed.tags[1]).toBe('expense');
    expect(parsed.tags).toContain('trip');
    expect(parsed.tags).toContain('custom-vacation');

    const out = serializeTransactionMarkdown(parsed);
    expect(out).toContain('tags: [finance, expense, trip, custom-vacation]');
    expect(out).toContain('Had coffee with friends.');
    expect(out.endsWith('\n\n## Auto Reference\n\n- [[2026-11-01]]\n')).toBe(true);
  });

  it('appends ## Auto Reference with the appropriate date to every generated .md file without duplicating on round-trips', () => {
    const ds = createSyntheticDataset();
    const files1 = datasetToFileMap(ds, 'everything');
    expect(files1.size).toBeGreaterThan(0);

    for (const [path, content] of files1.entries()) {
      expect(content, `${path} must end with ## Auto Reference`).toMatch(
        /\n\n## Auto Reference\n\n- \[\[\d{4}-\d{2}-\d{2}\]\]\n$/
      );
      const count = (content.match(/## Auto Reference/g) ?? []).length;
      expect(count, `${path} must have exactly one Auto Reference block`).toBe(1);
    }

    // Specific date checks per note type
    const oct5Tx = ds.transactions.find((t) => t.utr === 'UTR1001')!;
    const lunchEntry = Array.from(files1.entries()).find(([p]) => p.includes(oct5Tx.name))!;
    expect(lunchEntry[1].endsWith(`\n\n## Auto Reference\n\n- [[${oct5Tx.date}]]\n`)).toBe(true);

    const snapEntry = files1.get('Finance/_config/snapshots.md')!;
    expect(snapEntry.endsWith('\n\n## Auto Reference\n\n- [[2026-10-01]]\n')).toBe(true);

    // Round-trip back and re-serialize: still exactly 1 Auto Reference block per file
    const parsed = fileMapToDataset(files1);
    const files2 = datasetToFileMap(parsed, 'everything');
    for (const [path, content] of files2.entries()) {
      const count = (content.match(/## Auto Reference/g) ?? []).length;
      expect(count, `${path} after round-trip`).toBe(1);
    }
  });
});
