'use strict';
// Dashboard: summary cards (GET /api/summary) and the events table (GET /api/events).
(() => {
  const D = DivRecon;
  const filter = document.getElementById('status-filter');
  const message = document.getElementById('message');
  const state = document.getElementById('list-state');
  const table = document.getElementById('events-table');
  const body = document.getElementById('events-body');

  function renderSummary(s) {
    document.getElementById('total-expected').textContent = D.money(s.expectedCents);
    document.getElementById('total-received').textContent = D.money(s.receivedCents);
    document.getElementById('total-outstanding').textContent = D.money(s.outstandingCents);
    document.getElementById('total-over').textContent = D.money(s.overCents);
    document.getElementById('totals-scope').textContent = s.status === 'All'
      ? `Totals for all ${s.eventCount} event(s).`
      : `Totals for ${s.eventCount} ${s.status} event(s).`;
    // Show counts next to each status option.
    for (const option of filter.options) {
      const name = option.value;
      const total = Object.values(s.byStatus).reduce((a, b) => a + b, 0);
      option.textContent = name === 'All' ? `All (${total})` : `${name} (${s.byStatus[name]})`;
    }
  }

  function renderEvents(events, status) {
    body.replaceChildren();
    if (events.length === 0) {
      table.classList.add('hidden');
      state.classList.remove('hidden');
      state.textContent = status === 'All'
        ? 'No events yet. Use “+ New event” to record the first dividend.'
        : `No events match the status “${status}”.`;
      return;
    }
    state.classList.add('hidden');
    table.classList.remove('hidden');
    for (const e of events) {
      const tr = document.createElement('tr');
      tr.append(
        D.el('td', {}, e.payDate),
        D.el('td', { title: e.accountName }, e.accountCode),
        D.el('td', { className: 'ticker' }, e.ticker),
        D.el('td', { className: 'num' }, D.shares(e.shares)),
        D.el('td', { className: 'num' }, D.money(e.netCents)),
        D.el('td', { className: 'num' }, D.money(e.receivedCents)),
        D.el('td', { className: `num diff ${e.differenceCents < 0 ? 'neg' : e.differenceCents > 0 ? 'pos' : ''}` }, D.signedMoney(e.differenceCents)),
      );
      const statusCell = document.createElement('td');
      statusCell.append(D.statusBadge(e.status));
      const linkCell = document.createElement('td');
      linkCell.append(D.el('a', { href: `/event.html?id=${e.id}` }, 'View'));
      tr.append(statusCell, linkCell);
      body.append(tr);
    }
  }

  async function load() {
    const status = filter.value;
    const qs = status === 'All' ? '' : `?status=${encodeURIComponent(status)}`;
    state.classList.remove('hidden');
    state.textContent = 'Loading events…';
    table.classList.add('hidden');
    try {
      const [summary, events] = await Promise.all([D.api(`/api/summary${qs}`), D.api(`/api/events${qs}`)]);
      renderSummary(summary);
      renderEvents(events, status);
    } catch (err) {
      state.textContent = 'Events could not be loaded.';
      D.showMessage(message, 'error', err.message);
    }
  }

  const flash = { deleted: 'Event deleted.' }[D.param('msg')];
  if (flash) D.showMessage(message, 'success', flash);
  filter.addEventListener('change', () => { D.showMessage(message, ''); load(); });
  load();
})();
