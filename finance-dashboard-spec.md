# Finance Dashboard + Notion Migration — Agent Spec

This is the working spec. The owner edits it directly. When this file and chat history disagree, **this file wins**.
This spec is meant for an unsupervised build. Every previously open question now has a decided default (section 13). Where reality differs from the spec (for example a real file has different headers), follow section 14: adapt, log the assumption, keep going.

---

## 1. Goal

Replace a Notion expense tracker with an Obsidian-compatible dataset plus a small dashboard app.

- No manual creation or tagging of transactions. Transactions come from UPI app statements.
- The user can still edit any transaction to fix details.
- Stay simple. Notion was frictionless apart from manual entry of thousands of rows.

## 2. Hard constraints

1. **The app stores no data.** No backend, no database, no cloud. Everything runs client-side in the browser. All state lives in the user's exported zip or Excel file.
2. **Input:** drag in a zip (of md files) or an Excel file (the existing dataset), plus a new statement (PhonePe or GPay, CSV or Excel).
3. **Output:** export in the same format as the input. Merging a new month must produce the existing dataset plus the new rows. Nothing is lost and nothing is reordered unnecessarily. Export can be the full dataset or only the new rows (see section 4).
4. **Zip and Excel are lossless equivalents.** The same schema is used in both. In Excel, the sheets are Transactions, Accounts, Categories, Debts, Recurring, Rules, Snapshots.
5. Keep it simple. Prefer one small concept over a flexible framework.

## 3. Data model

### 3.1 Transaction (one `.md` per transaction in zip mode, one row in Excel)

Empty fields are omitted from the md frontmatter.

```yaml
tags: [finance, expense]  # see 3.4
date: 2026-11-03          # ISO. Display formatting is the app's job.
time: "14:32"
amount: 240               # raw number, INR, always positive
type: expense             # expense | income | transfer | refund
name: Lunch               # user-style label, see section 6
category: Food
account: HDFC-UPI         # which account/instrument paid or received
to_account: Family      # optional, destination account for transfers
instrument: HDFC XX1234 # optional, raw payment instrument text from statement
paired_ids: []          # optional, counter-leg ids dropped during dual-leg transfer pairing
counterparty: KIRAN P GEORGE   # raw merchant/payee text from the statement
origin: phonepe           # phonepe | gpay | notion | manual
txn_id: T2611031432...    # source app's transaction id
utr: "..."                # bank reference, when available
debt: "[[Air Fryer EMI]]"      # optional, wikilink to a note in Debts/
recurring: "[[Spotify Premium]]"  # optional, wikilink to a note in Recurring/
source: Netstratum        # income only
status: auto              # auto | review | confirmed
notes: ""
```

Filename: `YYYY-MM-DD <name>.md` (sanitized, capped at 80 chars, fallback `Transaction`; collisions append ` 2`, ` 3`, ... checked case-insensitively against all existing + new notes). Existing files keep their paths forever. Strip all Notion UUIDs.
Body of the md preserves any user free text and appends the required footer at the bottom of every generated `.md` note (`## Auto Reference\n\n- [[YYYY-MM-DD]]` using each note's appropriate date).

### 3.2 Config files (`_config/` in the zip, one sheet each in Excel)

- **accounts**: `name`, `kind` (bank | credit_card | wallet | savings | earmarked | investment | lent | other), `instrument_match` (pattern matching the statement's payment instrument text)
- **categories**: list of names. Seed from the Notion export (see section 9).
- **debts** (EMIs and loans): one note per debt in `Debts/` (see 3.3). Fields: `total`, `emi_amount`, `interest_rate`, `start_date`, `tenure_months`, `completed`
- **recurring**: one note per entry in `Recurring/` (see 3.3 and section 7)
- **rules**: see section 5
- **snapshots**: `date`, `account`, `balance`. Used for wealth distribution.
- **presets**: quick-add manual transaction templates in `_config/presets.md` (`tags: [finance, config]`) and the Excel `Presets` sheet (`label`, plus optional `type`, `name`, `category`, `account`, `to_account`, `source`, `debt`, `recurring`, `amount`, `notes`, `tags` for extra tags). Missing references warn cleanly on load without dropping the preset.

### 3.3 Folder structure (zip root / Obsidian vault folder)

```
Finance/
├── _config/
│   ├── accounts.md
│   ├── categories.md
│   ├── rules.md
│   └── snapshots.md
├── Debts/
│   ├── Air Fryer EMI.md
│   ├── Education Loan.md
│   ├── Jumbo Loan.md
│   └── Nothing Phone 2 (EMI).md
├── Recurring/
│   ├── Spotify Premium.md
│   └── Family Tax.md
└── Transactions/
    ├── 2023/
    │   ├── 2023-08/
    │   │   ├── 2023-08-25 1432 Lunch a1b2c3.md
    │   │   └── 2023-08-25 1951 Dinner - Swiggy 9f8e7d.md
    │   └── 2023-09/
    ├── 2024/
    ├── 2025/
    └── 2026/
        └── 2026-11/
            └── 2026-11-03 Lunch.md
```

- **Transactions** are grouped `year/year-month/`. Month folders keep each folder to roughly 60-100 files, so Obsidian's file explorer and search stay fast with thousands of notes.
- **Wikilinks:** `debt` and `recurring` on a transaction are `[[wikilinks]]` to a note in `Debts/` or `Recurring/`. Always quoted in frontmatter (`debt: "[[Education Loan]]"`). Each debt or recurring note's backlinks pane lists every linked payment, and graph view works.
- **Debts and recurring are one note per entry** (not a single config file), because a wikilink needs a note to point at. The entry's fields live in that note's frontmatter. The body is free text and preserved.
- **Names must be unique** across Debts/ and Recurring/, because the note name is the link target. The app reads both `[[Name]]` and plain `Name` on import, always writes `[[Name]]` on export, and creates the note whenever it creates a debt or recurring entry, so no link is left unresolved.
- **Still plain strings:** `category`, `account` and `source` (and the `_config` lists), to keep things simple. Decided: no wikilinks for these.
- **`_config` files** are single md files. Each holds its list as a YAML list in the frontmatter (for example `rules.md` has a `rules:` list). Body text is free and preserved.
- **Collision numbering (no short id in new filenames):** Newly created notes use `YYYY-MM-DD <name>.md`. When another note with the same date and name already exists (checked case-insensitively across loaded dataset notes and notes added in the session), the new note appends ` 2`, ` 3`, etc. before `.md`. Existing notes never get renamed or moved even when `name` is edited.
- **Identity comes from frontmatter, not the filename or folder.** Renaming or moving a transaction note in Obsidian is safe. On export, new transactions are written into the folder matching their date. Existing files are never moved or renamed.
- **Excel equivalent:** one workbook with sheets Transactions, Accounts, Categories, Debts, Recurring, Rules, Snapshots. Cells hold plain names (no brackets), and the app adds `[[ ]]` when writing a zip. There are no year/month folders there, and the `date` column carries the same information.

### 3.4 Tags

Every md file the app writes has a `tags` list in its frontmatter (plain names, no `#`). `finance` is mandatory on all of them.

| File | Tags |
|---|---|
| Transaction | `finance` + its type: `expense`, `income`, `transfer` or `refund`. Add `recurring` if it links to a recurring entry and `debt` if it links to a debt. |
| `Debts/` note | `finance`, `debt` |
| `Recurring/` note | `finance`, `recurring` |
| `_config/` file | `finance`, `config` |

```yaml
# a transaction paying an EMI
tags: [finance, expense, debt]
```

- Tags are always written in this order: `finance` first, then the rest.
- The app **always writes** the tags above on every file it creates or updates, and **never removes** any other tag the user added in Obsidian. User-added tags round-trip untouched.
- The app does **not** use tags for its own logic. The `type`, `debt` and `recurring` fields are the source of truth. Tags exist for Obsidian search, graph filters and Bases/Dataview.
- Migration: Notion `tags` values are kept as extra tags, sanitized for Obsidian (spaces become hyphens, invalid characters removed). Migrated files get the default tags too.
- Excel: the Transactions sheet has a `tags` column (comma-separated). Config and entry sheets get their default tags added when a zip is written.

## 4. Import flow

1. User drops the existing dataset (zip or Excel) and then a new statement (CSV or Excel).
2. The matching **source adapter** parses the statement into internal rows.
3. **Dedupe:** key is `utr` when present, otherwise `origin + txn_id`. Existing rows are never overwritten. Rows already present are skipped.
4. Apply **rules** (section 5). Each row ends as `auto` (high confidence) or `review`.
5. The **review queue** lists `review` rows in an inline-editable table. Editing a row can optionally save a new rule ("always map this payee to X").
6. Export, with a choice of mode (see **Export modes** below).

### Export modes

The user adds files to Obsidian manually and does not want duplicates anywhere, so export has two modes:

- **Everything:** the full merged dataset, same format as the input.
- **New only (default for zip):** only what this session added. That means new transactions, plus any newly created `Debts/` and `Recurring/` notes. "New" means not matched by the dedupe key against the dataset that was loaded.
  - The zip keeps the same layout (`Finance/Transactions/year/year-month/...`), so extracting it over the vault's `Finance/` folder merges cleanly. Filenames use `YYYY-MM-DD <name>.md` and avoid collisions case-insensitively (` 2`, ` 3`, ...), so nothing collides or overwrites existing notes.
  - Existing notes that were *changed* in the session (for example a recurring entry ended, a debt completed) are not mixed in. They go in a separate `_updated/` folder using the same relative paths, so the user overwrites them deliberately. If nothing changed, the folder is not created.
- Excel has the same two modes: all rows, or new rows only.

**Rules that keep duplicates out:**
- "New" is only as accurate as the loaded dataset. The user zips the vault's current `Finance/` folder to load it, which also picks up edits made in Obsidian.
- If a statement is imported with no dataset loaded, show a warning ("no existing data loaded, all N rows will be treated as new") before export.
- Overlapping statements dedupe by `utr` (leading zeros stripped for dedupe keys only, stored `utr` preserved verbatim), else `origin + txn_id`.
- Rows with no ID (old Notion or manual rows) that match a statement row on date and amount go to the review queue as "possible duplicate". They are never silently dropped or silently imported.
- The import summary displays: `Read N rows · X new · Y duplicates skipped · Z in review · C cash skipped`.
- The export shows a summary before download: N new, N skipped as duplicates, N possible duplicates left in review.

### Source adapters

- Pluggable. One small adapter per source. Each outputs the same internal row shape. Everything after parsing is shared.
- **PhonePe** (CSV or Excel): columns are Date, Time, Transaction Details, Transaction ID, UTR, Transaction Type (DEBIT/CREDIT), Credit/debit instrument, Amount. CSV and Excel are two readers behind one adapter. Skips preamble rows (e.g., `Duration` banner + blank row) before the header row. Strips detail prefixes (`Paid to`, `Payment to`, `Received from`) and collapses double spaces into `counterparty`; strips instrument prefixes (`Paid by`, `Credited to`) into `instrument`. Direction comes strictly from `Transaction Type` (`DEBIT`/`CREDIT`). Header matching is tolerant (trim, case-insensitive, known aliases). Reports `totalRowsRead`.
- **GPay**: format not yet seen. Build the adapter interface and a registered stub adapter that gives a clear "GPay format not supported yet" message. Do not guess the format. A real adapter comes once the user supplies a sample. If a GPay export lacks UTR or instrument, set `account: unknown` and let the review queue resolve it once.
- Every row records `origin`.

## 5. Rules engine

Rules live in the `_config/rules.md` config (and the Excel `Rules` sheet) so they travel with the data. Matching is case-insensitive regex or keyword against cleaned `counterparty` / transaction details. First enabled match wins (`enabled: false` disables a rule without deleting it), ordered top-to-bottom. A dedicated Rules tab lets the user add, edit (with regex validation and live matching preview), delete, enable/disable, reorder rules, and apply rules retroactively to existing `status: review` rows only.

```yaml
- match: "ather"                       # any Ather variant
  name: Ather Wallet
  category: EV Charging
  confidence: high
- match: "spotify"
  name: Spotify Premium
  category: Digital Assets and Services
  recurring: "[[Spotify Premium]]"
  confidence: high
- match: "valve corporation"
  name: Steam Game
  category: Gaming
  confidence: high
- match: "jio prepaid"
  name: Jio Recharge
  category: Utilities
  confidence: high
- match: "broadband|landline"
  name: Internet Bill
  category: Utilities
  confidence: high
- match: "electricity bill"
  name: Electricity
  category: Utilities
  confidence: high
- match: "loan installment"
  name: Education Loan
  category: Debt
  debt: "[[Education Loan]]"
  confidence: high
- match: "^pappa$"
  name: Family Tax
  category: Family
  confidence: high
- match: "friends motor driving school"
  name: Driving Training
  category: Education
  confidence: high
- match: "bigtree entertainment|pvr inox|bookmyshow"
  name: Movie Ticket
  category: Entertainment
  confidence: high

# medium: create, mark status review
- match: "zepto"
  name: Zepto Order
  category: Shopping
  confidence: medium            # could be food or apparel
- match: "blinkit"
  name: Groceries - Blinkit
  category: Shopping
  confidence: medium
- match: "swiggy"
  name: Dinner - Swiggy
  category: Food
  confidence: medium            # could be lunch
- match: "zomato"
  name: Zomato - Dinner
  category: Food
  confidence: medium
- match: "apollo pharmacy"
  name: Apollo Pharmacy
  category: Health
  confidence: medium
- match: "amazon"
  name: Amazon Order
  category: Shopping
  confidence: medium            # electronics/other: user fixes in review
- match: "confirmtkt"
  name: Train Ticket
  category: Transport
  confidence: medium
- match: "max retail|zudio"
  name: <title-cased merchant>
  category: Apparel
  confidence: medium
- match: "zerodha"
  name: Zerodha
  category: Stocks
  confidence: medium
- match: "district dining"
  name: Lunch
  category: Food
  confidence: medium            # workplace cafeteria, amounts vary a lot
```

**Heuristics (medium confidence):**
- Payment to a personal-name payee, amount ₹20–₹300, one-off: `Uber` / Transport (local auto rides).
- Unknown merchant: title-case the merchant name, replace `AND` with `and`, category from the decision tree below, status `review`.

**Always `review` (low confidence):**
- Unrecognized personal-name payees (could be lending, food split, transport, family).
- Any single payment over ₹5,000.
- `Ultima` / `ULTIMA AEROSKY`: apartment maintenance. Suggest Utilities, but always send to review until the user saves a rule for it.
- Amazon/Flipkart orders: needs item to pick the category (default Shopping).

**Ask once per payee:** when the user resolves a review row, offer to save a rule so that payee never asks again.

**Category decision tree (fallback):** restaurant/cafe/food delivery → Food; pharmacy/hospital/clinic → Health; ride/auto/metro → Transport; online retail → Shopping (unless electronics/clothing/furniture); grocery quick-commerce → Shopping (unless food to eat or clothes); digital service/domain → Digital Assets and Services; movie → Entertainment; exam/university/driving school → Education; bills/recharge → Utilities; loan/EMI → Debt; family member → Family; Zerodha → Stocks; unknown → Shopping, status `review`.

## 6. Naming conventions (for generated `name`)

- Names are short and descriptive, not the raw merchant. About 48% are one word, 33% two words, 20% three or more.
- Patterns: `<What>` (Lunch, Groceries), `<Merchant>` (Apollo Pharmacy), `<What> - <Platform/Place>` (Dinner - Swiggy), `<Platform> Order` (Amazon Order), `<Item> EMI` (Air Fryer EMI), `<Service> Premium`, `Family Tax`.
- Meal naming: Breakfast / Lunch / Dinner / Tea Break / Snacks / Coffee.
- Notes are optional and rare (~7%). Names carry the meaning.
- Tags are not used.

## 7. Recurring (subscriptions and bills) and EMIs

### Recurring (one list, each entry is a note in `Recurring/` with a `kind`)

```yaml
tags: [finance, recurring]
name: Gym
kind: subscription        # subscription | bill
amount: 1500
cadence: monthly          # monthly | yearly | ...
match: "GOLDS GYM"        # auto-links future transactions
status: active            # active | ended
started: 2026-12-01
ended:                    # empty while active; no required end date
```

- **Start:** (a) auto-detected: the same payee at a similar amount across 3+ months appears in the review queue as "looks recurring, add it?"; (b) "Make recurring" button on any transaction pre-fills the entry; (c) manual add form.
- **End:** per-entry enable/disable toggle. Ending sets `status: ended` and `ended` (default: last charge date, editable). Re-enable by toggling back.
- **Missed charge:** if an active entry misses its expected charge by more than a cycle plus a few days, flag "no charge since X, still active?" with one-click End.
- **Charged after ending:** flag it in the review queue.
- Past transactions keep their links and history. Ending only changes forecasts.
- Seed the Recurring list with: Spotify Premium (`subscription`), and Family Tax, Ultima, Jio Recharge, Internet Bill (`bill`). Detection suggests more over time.

### EMIs / Debts

- One note per debt in `Debts/`. Transactions link via `debt: "[[Name]]"`.
- Dashboard computes paid (sum of linked transactions), remaining (`total - paid`), months left, next due, and ongoing vs completed.

## 8. Transfers, credit cards, cash, refunds

- **Transfers between the user's own accounts** model both ends explicitly using `account` (source) and `to_account` (destination). They are excluded from income and expense totals, subtract from `account` and add to `to_account` in wealth distribution. Never guess `to_account` from transaction name/counterparty substrings; if `to_account` is missing on a transfer, only subtract from `account` and keep it in `review` (`unresolved_transfer`).
- **Dual-leg transfer pairing (on import, before rules):** pair a DEBIT and CREDIT row into one `transfer` (`account` = debit's account, `to_account` = credit's account) when amount matches, opposite directions, different configured accounts (neither `unknown`), and timestamps are within 10 minutes (or same date when time is absent), matching 1-to-1 (also against existing unmerged rows). If >1 candidate is eligible, leave both unmerged in `review` (`ambiguous_transfer_pair`). Store the dropped credit leg's identifiers in `paired_ids` and use direction-aware dedupe keys so shared-UTR legs pair cleanly and re-importing never resurrects the dropped credit leg as income.
- **Credit card:** spending is an expense at the time of the swipe. Paying the card bill is a `transfer` (bank → card). Never count both.
- **`Transfer to XXXXXXXX1234` (single sending leg):** extract trailing digits (4+) and match against configured accounts' `instrument_match`. If exactly one account matches, set `type: transfer` and `to_account`. If 0 or >1 match, keep `type: expense` and route to `review` (`unresolved_transfer`).
- **Instrument matching:** `matchAccountInstrument` collects all configured accounts whose `instrument_match` matches the cleaned `instrument` string and picks the unique longest `instrument_match`. Ties return `account: unknown` with `status: review` (`ambiguous_account`). No match returns `account: unknown` with `status: review` (`unknown_account`) while preserving raw `instrument`, regardless of merchant rule confidence.
- **Cash:** ignore cash transactions. Current interpretation: ATM withdrawals are ignored because the spending is counted as expenses. Decided default: this is correct. ATM/cash withdrawals are not imported as expenses, and the import summary shows how many were skipped.
- **Credits (money in):**
  - Salary (Netstratum) or rule-classified credits → `income` with `status: auto` (or `review` for medium-confidence rules).
  - Unruled `CREDIT` rows (e.g., `Received from <person>`, splits/reimbursements) → `status: review` (`unclassified_credit`), never silently dropped, and **excluded from `totalIncome`** until resolved. The dashboard displays `Unconfirmed Credits` (count and amount), and the review queue offers resolution as `income` (with `source`), `refund` (netted against a category), or `transfer` (with `to_account`), plus one-click rule saving ("Always do this for this payer").
  - Refunds → `type: refund`, netted against the original category.
  - Never silently drop a credit. Default by rule, and ask once per payee otherwise.

## 9. Wealth distribution

- PhonePe and GPay cover only part of the money flow (salary lands in the bank directly), so balances are **not** computed purely from transactions.
- User enters occasional **balance snapshots** per account (bank, card, savings, earmarked, investments, money lent out, and `unknown`). Negative and zero balances (e.g., credit cards owed) are supported and round-trip through zip and Excel.
- Accounts can be added, edited (name, kind, `instrument_match` — renaming propagates across transactions, transfers, snapshots, and rules), merged (combining `instrument_match`, keeping target snapshot on same-date conflicts after preview, and flagging resulting `account === to_account` transfers as `self_transfer_after_merge`), or deleted (removing snapshots and reassigning referenced transactions/rules). `unknown` also supports filtered bulk move of transactions to a chosen account. All account mutations provide a single-step session undo (cleared on next account change or export) and warn on export when existing notes were modified.
- Dashboard shows the latest snapshot per account plus flows since, as a breakdown of where the money sits.
- Accounts have a `kind` for grouping. Old Notion entries have `account: unknown` unless backfilled.

## 10. Dashboard

- Overview tab with global date-range filtering, compare-to-previous-period deltas, summary KPIs (income, spending, net saved, savings rate, avg/day, projected current month-end), monthly income vs spending + net line, category top 8 + Other, cumulative this-month vs last-month spending, and top 10 payees with click-to-drill-down.
- Insights tab: category trend (top 6 + Other stacked by month), category change comparison (vs previous period & 3-month average), calendar spending heatmap, weekday & hour spending (skipping rows without time), largest 10 & unusual spending (>3× payee median with ≥3 priors), income by source & monthly income/spending ratio, account usage donut, and data quality cards linking to review queue.
- All Transactions view with persistent session filters (date range, category, account, account kind, type, status, debt, recurring, min/max amount, free-text search), sorting, pagination, filtered result count and total, quick-add presets, and inline editing.
- Rules tab for managing `_config/rules.md` rules and re-applying rules to `review` rows.
- Wealth distribution (section 9), Net worth after debts KPI, Net worth over time & stacked account balances from earliest snapshot, and account management.
- Ongoing EMIs: paid, remaining, next due, projected payoff date, total monthly EMI burden (% of income), and combined payoff timeline chart.
- Recurring: monthly committed split by subscription/bill, annualized cost, % of income, next-30-days upcoming timeline, missed/changed-amount flags.
- Review queue (section 4).
- Drag-and-drop import and export.
- Stack: see section 14.

## 11. Migration script (Notion export → new format)

- Input: Notion `_all.csv` files. Do not trust the per-row md files over the CSVs.
- **Read CSV headers, don't assume the schema.** The two reference docs disagree, so inspect the real export in the working folder and follow what is actually there. One describes Expenses with Source/Category/Debt relations and 845 rows. The other describes `Name, Amount, Categories, Date, Expenses (debt link), Notes, tags` and 1,112 rows.
- Strip Notion 32-char hex UUIDs from all names.
- Exclude placeholder rows: "New Category", "New Source", "New Debt", "Untitled", and the empty Untitled database.
- Fix obvious typos (for example "Aamzon" → "Amazon"). Dedupe rows only when date, amount and name all match.
- Generate `categories`, `accounts` and a seed `rules` config, plus one note per debt in `Debts/`.
- Convert dates (`August 25, 2023`) to ISO and amounts (`₹2,762.84`) to raw numbers.
- Set `origin: notion`, `account: unknown`, `status: confirmed`.
- Where Notion rows overlap with an imported PhonePe period, dedupe by date and amount. Notion rows have no UTR.
- Map the Notion `Expenses` relation column to a `debt: "[[Name]]"` wikilink when it points at a Debt entry.
- Notion Debt rollup/formula values (Paid, Remaining) are not migrated. They are recomputed.

### Notion categories (seed)
Apparel, Bank, Debt, Digital Assets and Services, Education, Electronics, Entertainment, EV Charging, Family, Food, Furniture, Gamble, Gaming, Health, Lending, Savings, Shopping, Stocks, Transport, Unaccounted, Utilities.

Note: Education Loan was previously under `Bank`. In the new rules it is `Debt`. Existing Notion rows keep their old category unless the user remaps.

### Notion debts (seed)
Acer Nitro Monitor, Air Fryer EMI, Education Loan, Jumbo Loan, Nothing Phone 2 (EMI).

### Notion income sources (seed)
Bank, Borrow, External, Family, Netstratum.

## 12. Build order

1. Shared core: schema, serializers (md and Excel), parsers, rules, dedupe. Tests first for the round-trips.
2. Migration CLI, run against the real Notion export in the working folder, with a validation report (row counts per table, dropped placeholders, unmatched relations).
3. Dashboard core: load zip/Excel, stats, date filter, export modes.
4. PhonePe adapter, rules engine, review queue.
5. Recurring and EMI views.
6. Wealth distribution and snapshots.
7. GPay stub adapter (real adapter later).

## 13. Decisions (previously open)

- Wikilinks only for `debt` and `recurring`. `category`, `account`, `source` stay plain strings.
- Cash: ATM/cash withdrawals are ignored (section 8).
- Recurring seed list and kinds: section 7.
- `Ultima`: always goes to review until a rule exists.
- Notion export: the real files in the working folder are the source of truth, not the two reference docs.
- PhonePe headers: match the real sample if present, otherwise the headers in section 4.
- GPay: interface and stub only.
- Stack: section 14.
- "Only new" export: changed existing notes go to `_updated/` (section 4).

## 14. Deliverables, stack and working rules

### Deliverables

1. **Migration tool (CLI).** Reads the Notion export in the working folder (the `_all.csv` files) and writes the dataset in the format of this spec: `Finance/` folder tree, optionally zipped, optionally an Excel workbook as well. Command shape: `npm run migrate -- --in <notion-export-dir> --out <dir> [--zip] [--xlsx]`. It must be re-runnable and print a validation report. It uses the same core code as the dashboard, so both always agree on the format.
2. **Dashboard app.** A static single-page app, client-side only. Features: section 10. Builds to a plain `dist/` folder.
3. **Tests.** Automated tests with synthetic fixtures (never real data) for: zip ↔ Excel round-trip with no loss, wikilink parsing (both `[[Name]]` and plain), tag preservation, dedupe by UTR and by `origin + txn_id`, possible-duplicate detection, rules (high / medium / review), transfers and credit-card bill handling, recurring detection and end flags, EMI math, and both export modes (everything vs new only, including `_updated/`).
4. **README.** How to run the migration, how to run and build the app, and deploy steps for Cloudflare Pages, Netlify and GitHub Pages. Include a short "how to use" for the monthly flow.
5. **DECISIONS.md.** Every assumption or deviation, one line each, with the reason.

### Stack (decided)

- TypeScript throughout. One repo, with a shared `core` module used by both the app and the CLI.
- App: Vite + React + TypeScript. Charts: a lightweight library (Recharts or similar). Styling: plain CSS or Tailwind, the agent's choice. Keep dependencies small.
- Zip: JSZip. Excel: SheetJS (use a currently maintained distribution) or ExcelJS. CSV: PapaParse or equivalent.
- Tests: Vitest. Add a Playwright smoke test of the import → review → export flow if practical.
- The built app must make no network requests at all. Add a restrictive Content-Security-Policy (`connect-src 'none'`) so this is enforced, and no analytics or external fonts.
- Deployable by uploading `dist/` to any static host.

### Working rules

- Do not stop to ask questions. When something is ambiguous, pick the documented default, or the simplest option that matches the goals in section 1, and write it in `DECISIONS.md`.
- Only stop if a required input genuinely does not exist and cannot be replaced by a synthetic fixture. Say exactly what is missing.
- **Privacy:** the real financial data in the working folder must never be committed, copied into fixtures, uploaded or sent over the network. Add the real data paths to `.gitignore`. Use synthetic data for tests and demos.
- Verify your own work: run the migration on the real export and check the report, run all tests, build the app, and exercise the import → review → export flow yourself.
- Keep it simple (section 1). No accounts, no backend, no features outside this spec.

### Definition of done

- The migration runs on the real export with a clean report (counts match the source, placeholders excluded, no unresolved links).
- The output opens correctly in Obsidian: valid frontmatter, quoted wikilinks resolve, tags present.
- The app loads that output, merges a PhonePe statement, and exports in both modes with no duplicates.
- Tests pass, the build succeeds, and the README and DECISIONS.md are written.
