'use strict';
// Express application: JSON API under /api and the static browser files in /public.
// Every SQL statement is a prepared statement with ? placeholders; user input is
// never concatenated into SQL.
const path = require('path');
const express = require('express');
const { calculateDividend } = require('./calc');
const { validateEvent, validatePayment, parseId, STATUSES } = require('./validation');

function toEvent(row) {
  return {
    id: row.id,
    accountId: row.account_id,
    accountCode: row.account_code,
    accountName: row.account_name,
    ticker: row.ticker,
    shares: row.shares,
    rateMicros: row.rate_micros,
    withholdingBps: row.withholding_bps,
    payDate: row.pay_date,
    grossCents: row.gross_cents,
    taxCents: row.tax_cents,
    netCents: row.net_cents,
    receivedCents: row.received_cents,
    differenceCents: row.difference_cents,
    paymentCount: row.payment_count,
    status: row.status,
  };
}

function toPayment(row) {
  return { id: row.id, eventId: row.event_id, amountCents: row.amount_cents, receivedDate: row.received_date };
}

function createApp(db) {
  const app = express();
  app.use(express.json({ limit: '10kb' }));
  app.use(express.static(path.join(__dirname, '..', 'public')));

  const q = {
    accounts: db.prepare('SELECT id, code, name FROM accounts ORDER BY code'),
    accountIds: db.prepare('SELECT id FROM accounts'),
    listAll: db.prepare('SELECT * FROM event_status ORDER BY pay_date DESC, id DESC'),
    listByStatus: db.prepare('SELECT * FROM event_status WHERE status = ? ORDER BY pay_date DESC, id DESC'),
    eventById: db.prepare('SELECT * FROM event_status WHERE id = ?'),
    eventExists: db.prepare('SELECT id FROM dividend_events WHERE id = ?'),
    paymentsForEvent: db.prepare('SELECT * FROM payments WHERE event_id = ? ORDER BY received_date, id'),
    paymentById: db.prepare('SELECT * FROM payments WHERE id = ?'),
    insertEvent: db.prepare(`INSERT INTO dividend_events
      (account_id, ticker, shares, rate_micros, withholding_bps, pay_date, gross_cents, tax_cents, net_cents)
      VALUES (@accountId, @ticker, @shares, @rateMicros, @withholdingBps, @payDate, @grossCents, @taxCents, @netCents)`),
    updateEvent: db.prepare(`UPDATE dividend_events SET
      account_id = @accountId, ticker = @ticker, shares = @shares, rate_micros = @rateMicros,
      withholding_bps = @withholdingBps, pay_date = @payDate,
      gross_cents = @grossCents, tax_cents = @taxCents, net_cents = @netCents
      WHERE id = @id`),
    deleteEvent: db.prepare('DELETE FROM dividend_events WHERE id = ?'),
    insertPayment: db.prepare('INSERT INTO payments (event_id, amount_cents, received_date) VALUES (?, ?, ?)'),
    deletePayment: db.prepare('DELETE FROM payments WHERE id = ?'),
    summary: db.prepare(`SELECT COUNT(*) AS event_count,
        COALESCE(SUM(net_cents), 0)      AS expected_cents,
        COALESCE(SUM(received_cents), 0) AS received_cents,
        COALESCE(SUM(CASE WHEN difference_cents < 0 THEN -difference_cents ELSE 0 END), 0) AS outstanding_cents,
        COALESCE(SUM(CASE WHEN difference_cents > 0 THEN  difference_cents ELSE 0 END), 0) AS over_cents
      FROM event_status WHERE (? IS NULL OR status = ?)`),
    statusCounts: db.prepare('SELECT status, COUNT(*) AS n FROM event_status GROUP BY status'),
  };

  const validAccountIds = () => new Set(q.accountIds.all().map((r) => r.id));
  const fieldError = (res, errors) =>
    res.status(400).json({ error: 'Please correct the highlighted fields.', fields: errors });
  const notFound = (res, what = 'Event') => res.status(404).json({ error: `${what} not found.` });
  const isUniqueViolation = (err) => err && err.code === 'SQLITE_CONSTRAINT_UNIQUE';
  const duplicateEvent = (res) => res.status(409).json({
    error: 'An event for this account, ticker and pay date already exists.',
    fields: { ticker: 'Duplicate of an existing event (same account, ticker and pay date).' },
  });

  // Reads :id from the URL; answers 404 for ids that cannot exist (e.g. "abc").
  function idParam(req, res) {
    const id = parseId(req.params.id);
    if (id === null) { res.status(404).json({ error: 'Record not found.' }); return null; }
    return id;
  }

  function eventDetail(id) {
    const row = q.eventById.get(id);
    if (!row) return null;
    return { event: toEvent(row), payments: q.paymentsForEvent.all(id).map(toPayment) };
  }

  app.get('/api/health', (req, res) => res.json({ ok: true }));

  app.get('/api/accounts', (req, res) => res.json(q.accounts.all()));

  app.get('/api/events', (req, res) => {
    const { status } = req.query;
    if (status === undefined || status === '' || status === 'All') return res.json(q.listAll.all().map(toEvent));
    if (!STATUSES.includes(status)) {
      return res.status(400).json({ error: `Status must be one of: ${STATUSES.join(', ')}.` });
    }
    res.json(q.listByStatus.all(status).map(toEvent));
  });

  app.post('/api/events', (req, res) => {
    const result = validateEvent(req.body, validAccountIds());
    if (result.errors) return fieldError(res, result.errors);
    const v = result.value;
    const amounts = calculateDividend(v.shares, v.rateMicros, v.withholdingBps);
    try {
      const info = q.insertEvent.run({ ...v, ...amounts });
      res.status(201).json(eventDetail(Number(info.lastInsertRowid)));
    } catch (err) {
      if (isUniqueViolation(err)) return duplicateEvent(res);
      throw err;
    }
  });

  app.get('/api/events/:id', (req, res) => {
    const id = idParam(req, res); if (id === null) return;
    const detail = eventDetail(id);
    if (!detail) return notFound(res);
    res.json(detail);
  });

  app.put('/api/events/:id', (req, res) => {
    const id = idParam(req, res); if (id === null) return;
    const current = q.eventById.get(id);
    if (!current) return notFound(res);
    if (current.payment_count > 0) {
      return res.status(409).json({ error: 'This event has payments. Delete its payments before editing it.' });
    }
    const result = validateEvent(req.body, validAccountIds());
    if (result.errors) return fieldError(res, result.errors);
    const v = result.value;
    const amounts = calculateDividend(v.shares, v.rateMicros, v.withholdingBps);
    try {
      q.updateEvent.run({ id, ...v, ...amounts });
    } catch (err) {
      if (isUniqueViolation(err)) return duplicateEvent(res);
      throw err;
    }
    res.json(eventDetail(id));
  });

  app.delete('/api/events/:id', (req, res) => {
    const id = idParam(req, res); if (id === null) return;
    const current = q.eventById.get(id);
    if (!current) return notFound(res);
    if (current.payment_count > 0) {
      return res.status(409).json({ error: 'This event has payments. Delete its payments before deleting it.' });
    }
    q.deleteEvent.run(id);
    res.json({ deleted: true, id });
  });

  // Recording a payment runs in one transaction: the event check, the insert and the
  // re-read of the payment total either all happen or none do.
  const recordPayment = db.transaction((eventId, value) => {
    if (!q.eventExists.get(eventId)) return null;
    const info = q.insertPayment.run(eventId, value.amountCents, value.receivedDate);
    const row = q.eventById.get(eventId);
    return { paymentId: Number(info.lastInsertRowid), row };
  });

  app.post('/api/events/:id/payments', (req, res) => {
    const id = idParam(req, res); if (id === null) return;
    if (!q.eventExists.get(id)) return notFound(res);
    const result = validatePayment(req.body);
    if (result.errors) return fieldError(res, result.errors);
    const saved = recordPayment(id, result.value);
    if (!saved) return notFound(res);
    const { row } = saved;
    res.status(201).json({
      payment: toPayment(q.paymentById.get(saved.paymentId)),
      received: row.received_cents,
      expectedNet: row.net_cents,
      difference: row.difference_cents,
      status: row.status,
    });
  });

  app.delete('/api/payments/:id', (req, res) => {
    const id = idParam(req, res); if (id === null) return;
    const payment = q.paymentById.get(id);
    if (!payment) return notFound(res, 'Payment');
    q.deletePayment.run(id);
    res.json({ deleted: true, id, event: toEvent(q.eventById.get(payment.event_id)) });
  });

  app.get('/api/summary', (req, res) => {
    let { status } = req.query;
    if (status === '' || status === 'All') status = undefined;
    if (status !== undefined && !STATUSES.includes(status)) {
      return res.status(400).json({ error: `Status must be one of: ${STATUSES.join(', ')}.` });
    }
    const s = q.summary.get(status ?? null, status ?? null);
    const byStatus = Object.fromEntries(STATUSES.map((name) => [name, 0]));
    q.statusCounts.all().forEach((r) => { byStatus[r.status] = r.n; });
    res.json({
      status: status ?? 'All',
      eventCount: s.event_count,
      expectedCents: s.expected_cents,
      receivedCents: s.received_cents,
      outstandingCents: s.outstanding_cents,
      overCents: s.over_cents,
      byStatus,
    });
  });

  // Unknown API routes get JSON, not the HTML 404 page.
  app.use('/api', (req, res) => res.status(404).json({ error: 'API route not found.' }));

  // Malformed JSON bodies and unexpected errors: clear message, no stack trace.
  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'Request body must be valid JSON.' });
    if (err.type === 'entity.too.large') return res.status(413).json({ error: 'Request body is too large.' });
    console.error(err);
    res.status(500).json({ error: 'Unexpected server error. Please try again.' });
  });

  return app;
}

module.exports = { createApp };
