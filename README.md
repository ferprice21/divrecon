# DivRecon — Dividend Reconciliation Tracker

COP 5818 Full Stack Development for FinTech · Final Project · Individual project (one-person group)
**Member:** Fernanda Price

DivRecon calculates the cash a portfolio account should receive from each dividend
(shares × rate per share, minus withholding tax), compares it with the payments actually
received, and lists every open break with its dollar amount. The user is an
asset-servicing analyst who needs to decide which custodian payments to chase.

All data is **fictional** and in **USD**. There is no login, no real custodian feed, and nothing to configure.

## Essential features

1. **Record a dividend event** for an account (ticker, shares, rate per share, withholding %, pay date). The server calculates gross, tax and expected net.
2. **Record a received payment** against an event. Partial payments are allowed.
3. **Event detail**: expected vs. received, the difference, and a derived status (Matched, Short, Over or Unpaid).
4. **Breaks dashboard**: events filterable by status, with totals for expected, received, outstanding and over-received.
5. **Correct mistakes**: edit or delete an event that has no payments, and delete a payment entered in error.

## Prerequisites

- **Node.js 22 or newer** (required by better-sqlite3 13; developed and tested with Node.js 22). Check with `node -v`.
- npm (installed with Node.js).
- A modern browser (Chrome, Edge, Firefox or Safari).

`better-sqlite3` ships prebuilt binaries for macOS, Windows and Linux, so no compiler is
normally needed. If `npm ci` stops with a `node-gyp` error, install the build tools
(macOS: `xcode-select --install`) and run `npm ci` again.

## Installation

```bash
cd divrecon
npm ci            # installs the exact versions from package-lock.json
```

(`npm install` also works if `npm ci` is unavailable.)

## Database initialization

The database is one SQLite file, `data/divrecon.db`. The schema is in `db/schema.sql`
and the fictional sample data is in `data/sample-data.json`.

| Command | Result |
|---|---|
| `npm run db:reset` | Deletes `data/divrecon.db` and recreates it with the schema and the 3 fictional accounts. **No events, no payments.** Use this before repeating the tests. |
| `npm run db:demo` | Same, then loads the 3 demo events and 2 payments (the end state of tests T1–T3), for a quick look. |

If no database exists, `npm start` creates it automatically with the schema and accounts.

## Start the application

```bash
npm start
```

Open **http://localhost:3000**. The terminal prints the URL and the database file path.
Stop the server with **Ctrl+C**.

Optional environment variables (no `.env` file is needed):

- `PORT` uses another port, for example `PORT=3001 npm start`.
- `DB_FILE` uses another database file, for example `DB_FILE=/tmp/other.db npm start`.

### Screens

| URL | Screen |
|---|---|
| `/` | Breaks dashboard: summary cards, status filter, events table |
| `/event-form.html` | New event (`?id=N` to edit an event with no payments) |
| `/event.html?id=N` | Event detail: calculation, payments, Record Payment form |

### API

| Method | Path | Purpose |
|---|---|---|
| GET | `/api/health` | `{"ok":true}` |
| GET | `/api/accounts` | Accounts for the form dropdown |
| GET | `/api/events?status=` | Events with expected, received, difference and status (optional filter: Unpaid, Short, Over, Matched) |
| POST | `/api/events` | Validate and create an event, then return the calculated amounts (201) |
| GET | `/api/events/:id` | Event detail with payments (404 if missing) |
| PUT | `/api/events/:id` | Edit an event with no payments (409 if it has payments) |
| DELETE | `/api/events/:id` | Delete an event with no payments (409 if it has payments) |
| POST | `/api/events/:id/payments` | Validate and record a payment (404 if the event is missing) |
| DELETE | `/api/payments/:id` | Remove a payment entered in error |
| GET | `/api/summary?status=` | Dashboard totals computed with SQL `SUM` |

Errors are JSON, for example `{"error":"Please correct the highlighted fields.","fields":{"ticker":"Ticker is required."}}`,
with status 400 (invalid input), 404 (missing record) or 409 (blocked edit/delete or duplicate event).

## Money handling and rounding

- Amounts are stored as **integer cents**. Rates per share are stored as **integer micro-dollars** (1 USD = 1,000,000), because dividend rates often have 4–6 decimals. Withholding is stored in **basis points** (15% = 1,500).
- User input is parsed from text with integer arithmetic, never `parseFloat`. Inputs with too many decimals are **rejected**, not rounded.
- `gross_cents = round(shares × rate_micros ÷ 10,000)` and `tax_cents = round(gross_cents × withholding_bps ÷ 10,000)`. Rounding is **half up, applied once per step**. `net_cents = gross_cents − tax_cents`.
- Example: 333 sh × $0.1234 = $41.0922 → **$41.09**; 15% tax = $6.1635 → **$6.16**; net **$34.93**.
- Status and totals are never stored. They are derived from the stored rows (the `event_status` view and `SUM` queries), so they cannot disagree with the payments.

## Tests

### Automated (no extra packages)

```bash
npm test
```

This runs 23 tests with Node's built-in test runner: calculation and rounding, validation and
boundaries, and API tests that run against a temporary database file and include a
restart/persistence check. They do not touch `data/divrecon.db`.

### Manual test script (same data as the report and demo)

Start from a clean database, then run these steps in the browser:

```bash
npm run db:reset
npm start          # then open http://localhost:3000
```

| ID | Steps | Expected result |
|---|---|---|
| T1 | Dashboard shows "No events yet". **+ New event**: ACC-01, AAPL, 1000, 0.45, 15, 2026-11-13, Save | Detail: gross $450.00, tax $67.50, expected net $382.50, Unpaid |
| T2 | On AAPL record payment 350.00, 2026-11-14. Create KO: ACC-02, 2500, 0.12, 0, 2026-11-14; record 300.00 | AAPL Short −$32.50; KO Matched; dashboard expected $682.50, received $650.00, outstanding $32.50 |
| T3 | New event: ACC-03, MSFT, 333, 0.1234, 15, 2026-11-20 | Gross $41.09, tax $6.16, net $34.93 |
| T4 | New event with Ticker left empty (ACC-01, blank, 100, 0.50, 15, 2026-12-01) | "Ticker is required." under the field; still 3 events |
| T5 | New event with shares -5 and rate abc; then on KO record payment 0 | Field messages for shares and rate; "Amount must be greater than $0.00."; nothing saved |
| T6 | New event ACC-03, TEST, 100, 1.00, withholding 100.01 → then change to 100 and save; then Delete event | 100.01 rejected; 100 accepted (net $0.00, Matched); delete works |
| T7 | Open `/event.html?id=999`; filter dashboard by Over; open AAPL | "Event not found."; "No events match the status “Over”."; no Delete button (has a payment; API answers 409) |
| T8 | Note the totals, stop the server (Ctrl+C), `npm start` again, reload | Same 3 events, same payment, totals $717.43 / $650.00 / $67.43 |

The full table with actual results and screenshots is in the final report.
`docs/evidence/` holds the screenshots from the test run.

## Project structure

```
server.js              starts Express on PORT (default 3000)
src/app.js             API routes and static file serving
src/calc.js            money calculation and status rule (pure functions)
src/validation.js      server-side validation and exact decimal parsing
src/db.js              opens SQLite, enables foreign keys, applies schema, seeds accounts
db/schema.sql          tables, CHECK constraints, foreign keys, event_status view
data/sample-data.json  fictional accounts and demo events
scripts/reset-db.js    db:reset / db:demo
public/                index.html, event-form.html, event.html, app.js, page scripts, styles.css
test/                  calc, validation and API tests (node:test)
docs/evidence/         screenshots from the manual test run
```

## Known limitations

- Whole shares only. Fractional share positions (for example from DRIP) are rejected.
- One currency (USD). There is no FX, tax reclaim or ex-date/record-date logic.
- Matching is exact to the cent. The optional ±$0.01 tolerance from the proposal was not built.
- There is no login or roles. Anyone who can reach the local server can change data, which is acceptable for a local classroom demo only.
- The payment received date is not checked against the pay date, so early or late dates are accepted.
- There is no CSV export or chart (optional features in the proposal were not built).

## Sources and libraries

- [Express 4](https://expressjs.com/) (MIT) for HTTP routing and static files.
- [better-sqlite3](https://github.com/WiseLibs/better-sqlite3) (MIT) as the SQLite driver.
- SQLite documentation: [foreign keys](https://sqlite.org/foreignkeys.html), [CREATE TABLE / CHECK](https://sqlite.org/lang_createtable.html), [CREATE VIEW](https://sqlite.org/lang_createview.html).
- Node.js [`node:test`](https://nodejs.org/api/test.html) for the automated tests.
- AI assistance (Claude, by Anthropic) was used. See the AI-use disclosure in the final report.
