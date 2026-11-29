'use strict';
// API tests: start the real Express app on a temporary SQLite file, call it over HTTP,
// then close and reopen the same file to check persistence.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { openDatabase } = require('../src/db');
const { createApp } = require('../src/app');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'divrecon-test-'));
const dbFile = path.join(dir, 'test.db');
let db; let server; let base;

function start() {
  db = openDatabase(dbFile);
  return new Promise((resolve) => {
    server = createApp(db).listen(0, () => { base = `http://127.0.0.1:${server.address().port}`; resolve(); });
  });
}
function stop() {
  return new Promise((resolve) => server.close(() => { db.close(); resolve(); }));
}
async function call(method, url, body) {
  const res = await fetch(base + url, {
    method, headers: body ? { 'Content-Type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, body: await res.json() };
}

test.before(start);
test.after(async () => { await stop(); fs.rmSync(dir, { recursive: true, force: true }); });

let aaplId; let koId; let paymentId;

test('clean database: accounts seeded, no events, summary zero', async () => {
  assert.equal((await call('GET', '/api/accounts')).body.length, 3);
  assert.deepEqual((await call('GET', '/api/events')).body, []);
  const s = (await call('GET', '/api/summary')).body;
  assert.equal(s.expectedCents, 0); assert.equal(s.outstandingCents, 0);
});

test('create AAPL event -> 201 with server-calculated amounts, Unpaid', async () => {
  const r = await call('POST', '/api/events', { accountId: 1, ticker: 'AAPL', shares: '1000', rate: '0.45', withholding: '15', payDate: '2026-11-13' });
  assert.equal(r.status, 201);
  const e = r.body.event; aaplId = e.id;
  assert.deepEqual([e.grossCents, e.taxCents, e.netCents, e.status], [45000, 6750, 38250, 'Unpaid']);
});

test('record $350.00 -> Short by $32.50', async () => {
  const r = await call('POST', `/api/events/${aaplId}/payments`, { amount: '350.00', receivedDate: '2026-11-14' });
  assert.equal(r.status, 201);
  paymentId = r.body.payment.id;
  assert.deepEqual([r.body.received, r.body.expectedNet, r.body.difference, r.body.status], [35000, 38250, -3250, 'Short']);
});

test('KO matched; dashboard totals 682.50 / 650.00 / outstanding 32.50', async () => {
  const r = await call('POST', '/api/events', { accountId: 2, ticker: 'KO', shares: '2500', rate: '0.12', withholding: '0', payDate: '2026-11-14' });
  koId = r.body.event.id;
  const p = await call('POST', `/api/events/${koId}/payments`, { amount: '300.00', receivedDate: '2026-11-14' });
  assert.equal(p.body.status, 'Matched');
  const s = (await call('GET', '/api/summary')).body;
  assert.deepEqual([s.expectedCents, s.receivedCents, s.outstandingCents, s.overCents], [68250, 65000, 3250, 0]);
  assert.deepEqual(s.byStatus, { Matched: 1, Short: 1, Over: 0, Unpaid: 0 });
});

test('status filter and empty filter result', async () => {
  const short = (await call('GET', '/api/events?status=Short')).body;
  assert.deepEqual(short.map((e) => e.ticker), ['AAPL']);
  assert.deepEqual((await call('GET', '/api/events?status=Over')).body, []);
  assert.equal((await call('GET', '/api/events?status=Bogus')).status, 400);
  assert.equal((await call('GET', '/api/summary?status=Short')).body.expectedCents, 38250);
});

test('invalid input -> 400 with field messages and no row inserted', async () => {
  const before = (await call('GET', '/api/events')).body.length;
  const r = await call('POST', '/api/events', { accountId: 1, ticker: '', shares: '-5', rate: 'abc', withholding: '15', payDate: '2026-11-13' });
  assert.equal(r.status, 400);
  assert.ok(r.body.fields.ticker && r.body.fields.shares && r.body.fields.rate);
  assert.equal((await call('GET', '/api/events')).body.length, before);
  const p = await call('POST', `/api/events/${aaplId}/payments`, { amount: '0', receivedDate: '2026-11-14' });
  assert.equal(p.status, 400);
  assert.equal((await call('GET', `/api/events/${aaplId}`)).body.payments.length, 1);
});

test('boundary: withholding 100% accepted (net $0.00, Matched); 100.01% rejected', async () => {
  const ok = await call('POST', '/api/events', { accountId: 3, ticker: 'TEST', shares: '100', rate: '1', withholding: '100', payDate: '2026-12-01' });
  assert.equal(ok.status, 201);
  assert.deepEqual([ok.body.event.netCents, ok.body.event.status], [0, 'Matched']);
  const bad = await call('POST', '/api/events', { accountId: 3, ticker: 'TEST2', shares: '100', rate: '1', withholding: '100.01', payDate: '2026-12-01' });
  assert.equal(bad.status, 400);
  // feature 5: an event with no payments can be deleted
  assert.equal((await call('DELETE', `/api/events/${ok.body.event.id}`)).status, 200);
});

test('duplicate event -> 409', async () => {
  const r = await call('POST', '/api/events', { accountId: 1, ticker: 'aapl', shares: '1', rate: '1', withholding: '0', payDate: '2026-11-13' });
  assert.equal(r.status, 409);
});

test('missing records -> 404', async () => {
  assert.deepEqual(await call('GET', '/api/events/999'), { status: 404, body: { error: 'Event not found.' } });
  assert.equal((await call('POST', '/api/events/999/payments', { amount: '1.00', receivedDate: '2026-11-14' })).status, 404);
  assert.equal((await call('DELETE', '/api/payments/999')).status, 404);
  assert.equal((await call('PUT', '/api/events/999', {})).status, 404);
});

test('edit/delete blocked while payments exist (409); allowed after deleting the payment', async () => {
  const edit = { accountId: 1, ticker: 'AAPL', shares: '1000', rate: '0.46', withholding: '15', payDate: '2026-11-13' };
  assert.equal((await call('PUT', `/api/events/${aaplId}`, edit)).status, 409);
  assert.equal((await call('DELETE', `/api/events/${aaplId}`)).status, 409);
  const del = await call('DELETE', `/api/payments/${paymentId}`);
  assert.equal(del.body.event.status, 'Unpaid');
  const put = await call('PUT', `/api/events/${aaplId}`, edit);
  assert.equal(put.status, 200);
  assert.equal(put.body.event.netCents, 39100); // 1000 x 0.46 = 460.00; 15% = 69.00; net 391.00
  // restore the original AAPL state for the persistence check
  await call('PUT', `/api/events/${aaplId}`, { ...edit, rate: '0.45' });
  await call('POST', `/api/events/${aaplId}/payments`, { amount: '350.00', receivedDate: '2026-11-14' });
});

test('persistence: close the database and server, reopen the same file, data and totals unchanged', async () => {
  const before = (await call('GET', '/api/summary')).body;
  await stop();
  await start();
  const after = (await call('GET', '/api/summary')).body;
  assert.deepEqual(after, before);
  assert.equal((await call('GET', `/api/events/${koId}`)).body.event.status, 'Matched');
});
