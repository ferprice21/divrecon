'use strict';
// Server-side validation. The browser also checks some fields, but these rules are
// the authoritative ones: every API write goes through them.
//
// Each validator returns { value } when the input is valid, or { errors } with one
// message per field. Decimal input is parsed from text with a regular expression and
// integer arithmetic, never with parseFloat, so "0.1234" becomes exactly 123400 micros.

const LIMITS = {
  tickerMaxLength: 10,
  sharesMax: 100000000,           // 100 million whole shares
  rateMaxMicros: 1000000000,      // $1,000.000000 per share
  rateDecimals: 6,
  withholdingMaxBps: 10000,       // 100.00 %
  withholdingDecimals: 2,
  amountMaxCents: 10000000000,    // $100,000,000.00
};

function isBlank(v) {
  return v === undefined || v === null || String(v).trim() === '';
}

// Parse a non-negative decimal string into an integer scaled by 10^decimals.
// Returns null if the text is not a plain decimal with at most `decimals` places.
function parseScaled(input, decimals) {
  const text = String(input).trim();
  const match = /^(\d{1,12})(?:\.(\d+))?$/.exec(text);
  if (!match) return null;
  const fraction = match[2] || '';
  if (fraction.length > decimals) return null;
  const scaled = match[1] + fraction.padEnd(decimals, '0');
  return Number(BigInt(scaled)); // safe: callers cap the size well below 2^53
}

function parseDate(input) {
  const text = String(input).trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return null;
  const [y, m, d] = text.split('-').map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  const real = date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d;
  if (!real || y < 2000 || y > 2100) return null;
  return text;
}

function parseId(input) {
  const text = String(input ?? '').trim();
  if (!/^\d{1,9}$/.test(text)) return null;
  const n = Number(text);
  return n >= 1 ? n : null;
}

function validateEvent(body, validAccountIds) {
  const b = body && typeof body === 'object' ? body : {};
  const errors = {};
  const value = {};

  // Account
  if (isBlank(b.accountId)) errors.accountId = 'Account is required.';
  else {
    const id = parseId(b.accountId);
    if (id === null || !validAccountIds.has(id)) errors.accountId = 'Choose an existing account.';
    else value.accountId = id;
  }

  // Ticker
  if (isBlank(b.ticker)) errors.ticker = 'Ticker is required.';
  else {
    const t = String(b.ticker).trim().toUpperCase();
    if (t.length > LIMITS.tickerMaxLength || !/^[A-Z0-9][A-Z0-9.\-]*$/.test(t)) {
      errors.ticker = `Ticker must be 1-${LIMITS.tickerMaxLength} letters or digits (. and - allowed).`;
    } else value.ticker = t;
  }

  // Shares
  if (isBlank(b.shares)) errors.shares = 'Shares held is required.';
  else {
    const text = String(b.shares).trim();
    const n = /^\d{1,12}$/.test(text) ? Number(text) : NaN;
    if (!Number.isInteger(n) || n < 1 || n > LIMITS.sharesMax) {
      errors.shares = `Shares must be a whole number from 1 to ${LIMITS.sharesMax.toLocaleString('en-US')}.`;
    } else value.shares = n;
  }

  // Rate per share
  if (isBlank(b.rate)) errors.rate = 'Rate per share is required.';
  else {
    const micros = parseScaled(b.rate, LIMITS.rateDecimals);
    if (micros === null || micros < 1 || micros > LIMITS.rateMaxMicros) {
      errors.rate = 'Rate must be a positive amount up to $1,000 with at most 6 decimals (e.g. 0.4500).';
    } else value.rateMicros = micros;
  }

  // Withholding %
  if (isBlank(b.withholding)) errors.withholding = 'Withholding % is required (enter 0 if none).';
  else {
    const bps = parseScaled(b.withholding, LIMITS.withholdingDecimals);
    if (bps === null || bps > LIMITS.withholdingMaxBps) {
      errors.withholding = 'Withholding must be a percentage from 0 to 100 with at most 2 decimals.';
    } else value.withholdingBps = bps;
  }

  // Pay date
  if (isBlank(b.payDate)) errors.payDate = 'Pay date is required.';
  else {
    const d = parseDate(b.payDate);
    if (d === null) errors.payDate = 'Pay date must be a real date (YYYY-MM-DD) between 2000 and 2100.';
    else value.payDate = d;
  }

  return Object.keys(errors).length ? { errors } : { value };
}

function validatePayment(body) {
  const b = body && typeof body === 'object' ? body : {};
  const errors = {};
  const value = {};

  if (isBlank(b.amount)) errors.amount = 'Amount is required.';
  else {
    const cents = parseScaled(b.amount, 2);
    if (cents === null) errors.amount = 'Amount must be a number with at most 2 decimals (e.g. 350.00).';
    else if (cents < 1) errors.amount = 'Amount must be greater than $0.00.';
    else if (cents > LIMITS.amountMaxCents) errors.amount = 'Amount cannot exceed $100,000,000.00.';
    else value.amountCents = cents;
  }

  if (isBlank(b.receivedDate)) errors.receivedDate = 'Received date is required.';
  else {
    const d = parseDate(b.receivedDate);
    if (d === null) errors.receivedDate = 'Received date must be a real date (YYYY-MM-DD) between 2000 and 2100.';
    else value.receivedDate = d;
  }

  return Object.keys(errors).length ? { errors } : { value };
}

const STATUSES = ['Matched', 'Short', 'Over', 'Unpaid'];

module.exports = { validateEvent, validatePayment, parseScaled, parseDate, parseId, LIMITS, STATUSES };
