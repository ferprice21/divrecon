'use strict';
// Shared browser helpers for all three DivRecon pages.
// User-entered text is always inserted with textContent, never innerHTML.

const DivRecon = (() => {
  async function api(path, options = {}) {
    const init = { method: options.method || 'GET', headers: { Accept: 'application/json' } };
    if (options.body !== undefined) {
      init.headers['Content-Type'] = 'application/json';
      init.body = JSON.stringify(options.body);
    }
    let response;
    try {
      response = await fetch(path, init);
    } catch {
      // fetch rejects only when no HTTP response arrived at all.
      const err = new Error('Cannot reach the DivRecon server. Check that `npm start` is running, then try again.');
      err.status = 0;
      throw err;
    }
    let data = null;
    try { data = await response.json(); } catch { data = null; }
    if (!response.ok) {
      const err = new Error((data && data.error) || `Request failed (HTTP ${response.status}).`);
      err.status = response.status;
      err.fields = (data && data.fields) || {};
      throw err;
    }
    return data;
  }

  // Integer cents -> "$1,234.56" (negative -> "-$32.50"). No floating point.
  function money(cents) {
    const sign = cents < 0 ? '-' : '';
    const abs = Math.abs(cents);
    const dollars = Math.floor(abs / 100).toLocaleString('en-US');
    return `${sign}$${dollars}.${String(abs % 100).padStart(2, '0')}`;
  }

  // Signed difference for display: "+$5.00", "-$32.50", "$0.00".
  function signedMoney(cents) {
    return cents > 0 ? `+${money(cents)}` : money(cents);
  }

  // Integer micro-dollars -> "$0.45" / "$0.1234" (at least 2, at most 6 decimals).
  function rate(micros) {
    const whole = Math.floor(micros / 1e6).toLocaleString('en-US');
    let frac = String(micros % 1e6).padStart(6, '0').replace(/0+$/, '');
    if (frac.length < 2) frac = frac.padEnd(2, '0');
    return `$${whole}.${frac}`;
  }

  // Same as rate() but without "$" or thousands separators, for form inputs.
  function rateInput(micros) {
    return rate(micros).replace(/[$,]/g, '');
  }

  // Basis points -> "15%" / "15.25%".
  function percent(bps) {
    const whole = Math.floor(bps / 100);
    const frac = String(bps % 100).padStart(2, '0').replace(/0+$/, '');
    return frac ? `${whole}.${frac}%` : `${whole}%`;
  }

  function shares(n) { return Number(n).toLocaleString('en-US'); }

  function el(tag, attrs = {}, text) {
    const node = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (k === 'className') node.className = v;
      else node.setAttribute(k, v);
    }
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function statusBadge(status) {
    return el('span', { className: `badge badge-${status.toLowerCase()}` }, status);
  }

  // kind: 'info' | 'success' | 'error' | '' (hide)
  function showMessage(box, kind, text) {
    box.className = kind ? `message message-${kind}` : 'message hidden';
    box.textContent = text || '';
  }

  // Shows server field errors under each input; clears old ones.
  function showFieldErrors(form, fields = {}) {
    form.querySelectorAll('[data-error-for]').forEach((node) => {
      const name = node.getAttribute('data-error-for');
      node.textContent = fields[name] || '';
      const input = form.querySelector(`[name="${name}"]`);
      if (input) input.setAttribute('aria-invalid', fields[name] ? 'true' : 'false');
    });
  }

  function param(name) {
    return new URLSearchParams(window.location.search).get(name);
  }

  function today() {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }

  return { api, money, signedMoney, rate, rateInput, percent, shares, el, statusBadge, showMessage, showFieldErrors, param, today };
})();
