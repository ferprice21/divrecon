'use strict';
// Unit tests for the money calculation. Expected values were worked out by hand
// (see the "Financial result" section of the report), not copied from the app.
const test = require('node:test');
const assert = require('node:assert/strict');
const { calculateDividend, deriveStatus } = require('../src/calc');

test('AAPL: 1,000 sh x $0.45, 15% -> gross 450.00, tax 67.50, net 382.50', () => {
  assert.deepEqual(calculateDividend(1000, 450000, 1500), { grossCents: 45000, taxCents: 6750, netCents: 38250 });
});

test('KO: 2,500 sh x $0.12, 0% -> net 300.00', () => {
  assert.deepEqual(calculateDividend(2500, 120000, 0), { grossCents: 30000, taxCents: 0, netCents: 30000 });
});

test('rounding: 333 sh x $0.1234 = $41.0922 -> 41.09; 15% tax = 6.1635 -> 6.16; net 34.93', () => {
  assert.deepEqual(calculateDividend(333, 123400, 1500), { grossCents: 4109, taxCents: 616, netCents: 3493 });
});

test('round half up: exactly half a cent rounds up', () => {
  // 1 sh x $0.005 = 0.5 cent -> 1 cent; 10% of 5 cents = 0.5 cent -> 1 cent
  assert.equal(calculateDividend(1, 5000, 0).grossCents, 1);
  assert.equal(calculateDividend(1, 50000, 1000).taxCents, 1);
  // just below half rounds down: 1 sh x $0.004999 = 0.4999 cent -> 0
  assert.equal(calculateDividend(1, 4999, 0).grossCents, 0);
});

test('100% withholding leaves net 0; largest inputs stay exact', () => {
  assert.deepEqual(calculateDividend(1000, 450000, 10000), { grossCents: 45000, taxCents: 45000, netCents: 0 });
  // 100,000,000 sh x $1,000 = $100,000,000,000.00
  assert.equal(calculateDividend(100000000, 1000000000, 0).grossCents, 10000000000000);
});

test('status rule', () => {
  assert.equal(deriveStatus(38250, 0), 'Unpaid');
  assert.equal(deriveStatus(38250, 35000), 'Short');
  assert.equal(deriveStatus(38250, 38250), 'Matched');
  assert.equal(deriveStatus(38250, 40000), 'Over');
  assert.equal(deriveStatus(0, 0), 'Matched');
});
