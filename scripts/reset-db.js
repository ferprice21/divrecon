'use strict';
// npm run db:reset  -> deletes the database file and recreates it with the schema
//                      and the three fictional accounts (no events, no payments).
// npm run db:demo   -> same, then loads the fictional demo events and payments
//                      from data/sample-data.json through the same calculation code.
const fs = require('fs');
const { openDatabase, resolveDbFile, loadSampleData } = require('../src/db');
const { calculateDividend } = require('../src/calc');
const { validateEvent, validatePayment } = require('../src/validation');

const file = resolveDbFile();
for (const f of [file, `${file}-wal`, `${file}-shm`, `${file}-journal`]) {
  if (fs.existsSync(f)) fs.unlinkSync(f);
}
const db = openDatabase(file);
console.log(`Created clean database: ${file}`);

if (process.argv.includes('--demo')) {
  const { demoEvents } = loadSampleData();
  const accountIds = new Map(db.prepare('SELECT code, id FROM accounts').all().map((a) => [a.code, a.id]));
  const insertEvent = db.prepare(`INSERT INTO dividend_events
    (account_id, ticker, shares, rate_micros, withholding_bps, pay_date, gross_cents, tax_cents, net_cents)
    VALUES (@accountId, @ticker, @shares, @rateMicros, @withholdingBps, @payDate, @grossCents, @taxCents, @netCents)`);
  const insertPayment = db.prepare('INSERT INTO payments (event_id, amount_cents, received_date) VALUES (?, ?, ?)');
  db.transaction(() => {
    for (const e of demoEvents) {
      const ev = validateEvent({ ...e, accountId: accountIds.get(e.account) }, new Set(accountIds.values()));
      if (ev.errors) throw new Error(`Bad demo event ${e.ticker}: ${JSON.stringify(ev.errors)}`);
      const v = ev.value;
      const eventId = insertEvent.run({ ...v, ...calculateDividend(v.shares, v.rateMicros, v.withholdingBps) }).lastInsertRowid;
      for (const p of e.payments) {
        const pv = validatePayment(p);
        if (pv.errors) throw new Error(`Bad demo payment: ${JSON.stringify(pv.errors)}`);
        insertPayment.run(eventId, pv.value.amountCents, pv.value.receivedDate);
      }
    }
  })();
  console.log(`Loaded ${demoEvents.length} demo events.`);
}
db.close();
