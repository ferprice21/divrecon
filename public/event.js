'use strict';
// Event detail: GET /api/events/:id, POST /api/events/:id/payments,
// DELETE /api/payments/:id and DELETE /api/events/:id.
(() => {
  const D = DivRecon;
  const id = D.param('id');
  const message = document.getElementById('message');
  const state = document.getElementById('detail-state');
  const detail = document.getElementById('detail');
  const payForm = document.getElementById('payment-form');
  const payButton = document.getElementById('pay-button');

  function render({ event: e, payments }) {
    document.title = `DivRecon · ${e.ticker} ${e.payDate}`;
    document.getElementById('event-title').textContent = `${e.ticker} · ${e.accountCode}`;
    document.getElementById('event-status').replaceChildren(D.statusBadge(e.status));
    document.getElementById('event-sub').textContent = `${e.accountName} · pay date ${e.payDate} · event #${e.id}`;
    document.getElementById('calc-formula').textContent = `${D.shares(e.shares)} sh × ${D.rate(e.rateMicros)}`;
    document.getElementById('calc-gross').textContent = D.money(e.grossCents);
    document.getElementById('calc-tax-rate').textContent = D.percent(e.withholdingBps);
    document.getElementById('calc-tax').textContent = `−${D.money(e.taxCents)}`;
    document.getElementById('calc-net').textContent = D.money(e.netCents);
    document.getElementById('calc-count').textContent = `${e.paymentCount} payment(s)`;
    document.getElementById('calc-received').textContent = D.money(e.receivedCents);
    const diff = document.getElementById('calc-diff');
    diff.textContent = D.signedMoney(e.differenceCents);
    diff.className = `num diff ${e.differenceCents < 0 ? 'neg' : e.differenceCents > 0 ? 'pos' : ''}`;

    const locked = e.paymentCount > 0;
    const editLink = document.getElementById('edit-link');
    editLink.href = `/event-form.html?id=${e.id}`;
    editLink.classList.toggle('hidden', locked);
    document.getElementById('delete-event').classList.toggle('hidden', locked);
    document.getElementById('locked-note').textContent = locked
      ? 'Edit and delete are available only while the event has no payments.' : '';

    const body = document.getElementById('payments-body');
    body.replaceChildren();
    document.getElementById('payments-empty').classList.toggle('hidden', payments.length > 0);
    document.getElementById('payments-table').classList.toggle('hidden', payments.length === 0);
    for (const p of payments) {
      const tr = document.createElement('tr');
      const del = D.el('button', { type: 'button', className: 'link-danger' }, 'Delete');
      del.addEventListener('click', () => deletePayment(p));
      const cell = document.createElement('td');
      cell.append(del);
      tr.append(D.el('td', {}, p.receivedDate), D.el('td', { className: 'num' }, D.money(p.amountCents)), cell);
      body.append(tr);
    }
    if (!payForm.receivedDate.value) payForm.receivedDate.value = e.payDate;
  }

  async function load() {
    const data = await D.api(`/api/events/${encodeURIComponent(id)}`);
    state.classList.add('hidden');
    detail.classList.remove('hidden');
    render(data);
  }

  async function deletePayment(p) {
    if (!window.confirm(`Delete the ${D.money(p.amountCents)} payment received ${p.receivedDate}?`)) return;
    try {
      await D.api(`/api/payments/${p.id}`, { method: 'DELETE' });
      await load();
      D.showMessage(message, 'success', 'Payment deleted.');
    } catch (err) {
      D.showMessage(message, 'error', err.message);
    }
  }

  document.getElementById('delete-event').addEventListener('click', async () => {
    if (!window.confirm('Delete this dividend event? This cannot be undone.')) return;
    try {
      await D.api(`/api/events/${encodeURIComponent(id)}`, { method: 'DELETE' });
      window.location.href = '/?msg=deleted';
    } catch (err) {
      D.showMessage(message, 'error', err.message);
    }
  });

  payForm.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    D.showFieldErrors(payForm, {});
    payButton.disabled = true;
    D.showMessage(message, 'info', 'Recording payment…');
    try {
      const r = await D.api(`/api/events/${encodeURIComponent(id)}/payments`, {
        method: 'POST',
        body: { amount: payForm.amount.value, receivedDate: payForm.receivedDate.value },
      });
      payForm.amount.value = '';
      await load();
      D.showMessage(message, 'success',
        `Payment recorded. Status: ${r.status} (difference ${D.signedMoney(r.difference)}).`);
    } catch (err) {
      D.showFieldErrors(payForm, err.fields);
      D.showMessage(message, 'error', err.message);
    } finally {
      payButton.disabled = false;
    }
  });

  if (!id) {
    state.textContent = 'No event selected.';
    D.showMessage(message, 'error', 'Event not found.');
    return;
  }
  const flash = { created: 'Event saved. Expected net calculated by the server.', updated: 'Event updated.' }[D.param('msg')];
  load()
    .then(() => { if (flash) D.showMessage(message, 'success', flash); })
    .catch((err) => {
      state.textContent = err.status === 404 ? 'This event does not exist or was deleted.' : 'The event could not be loaded.';
      D.showMessage(message, 'error', err.message);
    });
})();
