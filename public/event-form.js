'use strict';
// New / Edit Event form. POST /api/events (new) or PUT /api/events/:id (edit).
(() => {
  const D = DivRecon;
  const form = document.getElementById('event-form');
  const message = document.getElementById('message');
  const saveButton = document.getElementById('save-button');
  const accountSelect = document.getElementById('accountId');
  const editId = D.param('id');

  async function loadAccounts() {
    const accounts = await D.api('/api/accounts');
    accountSelect.replaceChildren(D.el('option', { value: '' }, 'Choose an account…'));
    for (const a of accounts) accountSelect.append(D.el('option', { value: String(a.id) }, `${a.code} — ${a.name}`));
  }

  async function loadForEdit() {
    document.getElementById('form-title').textContent = 'Edit dividend event';
    document.title = 'DivRecon · Edit event';
    document.getElementById('cancel-link').href = `/event.html?id=${encodeURIComponent(editId)}`;
    const { event } = await D.api(`/api/events/${encodeURIComponent(editId)}`);
    if (event.paymentCount > 0) {
      [...form.elements].forEach((f) => { f.disabled = true; });
      D.showMessage(message, 'error', 'This event has payments and cannot be edited. Delete its payments first.');
    }
    form.accountId.value = String(event.accountId);
    form.ticker.value = event.ticker;
    form.shares.value = String(event.shares);
    form.rate.value = D.rateInput(event.rateMicros);
    form.withholding.value = D.percent(event.withholdingBps).replace('%', '');
    form.payDate.value = event.payDate;
  }

  form.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    D.showFieldErrors(form, {});
    const body = {
      accountId: form.accountId.value,
      ticker: form.ticker.value,
      shares: form.shares.value,
      rate: form.rate.value,
      withholding: form.withholding.value,
      payDate: form.payDate.value,
    };
    saveButton.disabled = true;
    D.showMessage(message, 'info', 'Saving…');
    try {
      const result = editId
        ? await D.api(`/api/events/${encodeURIComponent(editId)}`, { method: 'PUT', body })
        : await D.api('/api/events', { method: 'POST', body });
      window.location.href = `/event.html?id=${result.event.id}&msg=${editId ? 'updated' : 'created'}`;
    } catch (err) {
      D.showFieldErrors(form, err.fields);
      D.showMessage(message, 'error', err.message);
      saveButton.disabled = false;
    }
  });

  (async () => {
    try {
      await loadAccounts();
      if (editId) await loadForEdit();
    } catch (err) {
      D.showMessage(message, 'error', err.message);
      if (err.status === 404) [...form.elements].forEach((f) => { f.disabled = true; });
    }
  })();
})();
