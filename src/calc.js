'use strict';
// Money calculation for DivRecon. Pure functions, no database access.
//
// Representation:
//   cents           integer, 1 USD = 100
//   rate_micros     integer, 1 USD = 1,000,000 (dividend rates often have 4-6 decimals)
//   withholding_bps integer basis points, 1% = 100, 100% = 10,000
//
// Rounding rule: round half up, applied once per step (gross, then tax).
//   gross_cents = round(shares x rate_micros / 10,000)
//   tax_cents   = round(gross_cents x withholding_bps / 10,000)
//   net_cents   = gross_cents - tax_cents
// BigInt keeps the products exact even for the largest allowed inputs.

function roundHalfUpDiv(numerator, denominator) {
  // Inputs are non-negative BigInts: (n + d/2) / d with integer division.
  return (numerator * 2n + denominator) / (2n * denominator);
}

function calculateDividend(shares, rateMicros, withholdingBps) {
  const gross = roundHalfUpDiv(BigInt(shares) * BigInt(rateMicros), 10000n);
  const tax = roundHalfUpDiv(gross * BigInt(withholdingBps), 10000n);
  return {
    grossCents: Number(gross),
    taxCents: Number(tax),
    netCents: Number(gross - tax),
  };
}

// Status rule (mirrors the event_status view in schema.sql).
function deriveStatus(netCents, receivedCents) {
  if (receivedCents === netCents) return 'Matched';
  if (receivedCents === 0) return 'Unpaid';
  return receivedCents < netCents ? 'Short' : 'Over';
}

module.exports = { calculateDividend, deriveStatus, roundHalfUpDiv };
