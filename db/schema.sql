-- DivRecon schema (SQLite). All money is integer cents; rates are integer
-- micro-dollars (1 USD = 1,000,000 micros); withholding is basis points (1% = 100 bps).
-- Foreign keys are OFF by default in SQLite, so db.js runs PRAGMA foreign_keys = ON
-- on every connection.

CREATE TABLE IF NOT EXISTS accounts (
  id   INTEGER PRIMARY KEY,
  code TEXT NOT NULL UNIQUE CHECK (length(code) BETWEEN 1 AND 20),
  name TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 100)
);

CREATE TABLE IF NOT EXISTS dividend_events (
  id              INTEGER PRIMARY KEY,
  account_id      INTEGER NOT NULL REFERENCES accounts(id),
  ticker          TEXT    NOT NULL CHECK (length(ticker) BETWEEN 1 AND 10),
  shares          INTEGER NOT NULL CHECK (shares > 0),
  rate_micros     INTEGER NOT NULL CHECK (rate_micros > 0),
  withholding_bps INTEGER NOT NULL CHECK (withholding_bps BETWEEN 0 AND 10000),
  pay_date        TEXT    NOT NULL CHECK (pay_date GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  -- Calculated by calc.js when the event is created or edited (never typed by the user).
  gross_cents     INTEGER NOT NULL CHECK (gross_cents >= 0),
  tax_cents       INTEGER NOT NULL CHECK (tax_cents BETWEEN 0 AND gross_cents),
  net_cents       INTEGER NOT NULL CHECK (net_cents = gross_cents - tax_cents),
  created_at      TEXT    NOT NULL DEFAULT (datetime('now')),
  UNIQUE (account_id, ticker, pay_date)
);

CREATE TABLE IF NOT EXISTS payments (
  id            INTEGER PRIMARY KEY,
  event_id      INTEGER NOT NULL REFERENCES dividend_events(id),
  amount_cents  INTEGER NOT NULL CHECK (amount_cents > 0),
  received_date TEXT    NOT NULL CHECK (received_date GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  created_at    TEXT    NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_payments_event ON payments(event_id);

-- One row per event with the amount received and the derived status.
-- Status is never stored, so it can never disagree with the payments table.
CREATE VIEW IF NOT EXISTS event_status AS
SELECT e.id, e.account_id, a.code AS account_code, a.name AS account_name,
       e.ticker, e.shares, e.rate_micros, e.withholding_bps, e.pay_date,
       e.gross_cents, e.tax_cents, e.net_cents,
       COALESCE(p.received_cents, 0)               AS received_cents,
       COALESCE(p.payment_count, 0)                AS payment_count,
       COALESCE(p.received_cents, 0) - e.net_cents AS difference_cents,
       CASE
         WHEN COALESCE(p.received_cents, 0) = e.net_cents THEN 'Matched'
         WHEN COALESCE(p.received_cents, 0) = 0           THEN 'Unpaid'
         WHEN COALESCE(p.received_cents, 0) < e.net_cents THEN 'Short'
         ELSE 'Over'
       END AS status
FROM dividend_events e
JOIN accounts a ON a.id = e.account_id
LEFT JOIN (
  SELECT event_id, SUM(amount_cents) AS received_cents, COUNT(*) AS payment_count
  FROM payments GROUP BY event_id
) p ON p.event_id = e.id;
