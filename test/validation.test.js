'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { validateEvent, validatePayment, parseScaled } = require('../src/validation');

const accounts = new Set([1, 2, 3]);
const good = { accountId: '1', ticker: ' aapl ', shares: '1000', rate: '0.45', withholding: '15', payDate: '2026-11-13' };

test('valid event is normalised to integers', () => {
  assert.deepEqual(validateEvent(good, accounts).value,
    { accountId: 1, ticker: 'AAPL', shares: 1000, rateMicros: 450000, withholdingBps: 1500, payDate: '2026-11-13' });
});

test('decimal text is parsed exactly, without floating point', () => {
  assert.equal(parseScaled('0.1234', 6), 123400);
  assert.equal(parseScaled('350', 2), 35000);
  assert.equal(parseScaled('0.1', 2), 10);
  assert.equal(parseScaled('1.005', 2), null);   // 3 decimals rejected, not rounded
  assert.equal(parseScaled('-1', 2), null);
  assert.equal(parseScaled('1e3', 2), null);
});

test('required fields', () => {
  const r = validateEvent({}, accounts);
  assert.deepEqual(Object.keys(r.errors).sort(), ['accountId', 'payDate', 'rate', 'shares', 'ticker', 'withholding']);
  assert.match(validateEvent({ ...good, ticker: '   ' }, accounts).errors.ticker, /required/);
});

test('invalid values', () => {
  const r = validateEvent({ ...good, shares: '-5', rate: 'abc', accountId: '99', payDate: '2026-02-30' }, accounts);
  assert.ok(r.errors.shares && r.errors.rate && r.errors.accountId && r.errors.payDate);
  assert.ok(validateEvent({ ...good, shares: '10.5' }, accounts).errors.shares);
  assert.ok(validateEvent({ ...good, rate: '0' }, accounts).errors.rate);
  assert.ok(validateEvent({ ...good, ticker: 'TOOLONGTICKER' }, accounts).errors.ticker);
});

test('boundaries: withholding 100 accepted, 100.01 rejected; rate 6 decimals accepted, 7 rejected', () => {
  assert.equal(validateEvent({ ...good, withholding: '100' }, accounts).value.withholdingBps, 10000);
  assert.ok(validateEvent({ ...good, withholding: '100.01' }, accounts).errors.withholding);
  assert.equal(validateEvent({ ...good, withholding: '0' }, accounts).value.withholdingBps, 0);
  assert.equal(validateEvent({ ...good, rate: '0.123456' }, accounts).value.rateMicros, 123456);
  assert.ok(validateEvent({ ...good, rate: '0.1234567' }, accounts).errors.rate);
  assert.equal(validateEvent({ ...good, shares: '100000000' }, accounts).value.shares, 100000000);
  assert.ok(validateEvent({ ...good, shares: '100000001' }, accounts).errors.shares);
});

test('payments', () => {
  assert.deepEqual(validatePayment({ amount: '350.00', receivedDate: '2026-11-14' }).value,
    { amountCents: 35000, receivedDate: '2026-11-14' });
  assert.equal(validatePayment({ amount: '0.01', receivedDate: '2026-11-14' }).value.amountCents, 1);
  assert.match(validatePayment({ amount: '0', receivedDate: '2026-11-14' }).errors.amount, /greater than/);
  assert.ok(validatePayment({ amount: 'abc', receivedDate: '2026-11-14' }).errors.amount);
  assert.ok(validatePayment({ amount: '', receivedDate: '' }).errors.receivedDate);
});
