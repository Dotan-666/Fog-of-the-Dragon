/**
 * The #support page (Pages/Dashboard/support.html), 2026-12-27: Support has its own page, apart from Gold Coins and plans.
 *
 *   Amount   the three Supporter levels at their Paddle prices (FogPayments.CATALOG.supporter), or any other amount
 *   How often  one-time or monthly (no yearly offer here)
 *
 * Everything goes through Paddle, like every other purchase, while FogPayments.supporterEnabled(): a level amount with
 * FogPayments.buy(FogPayments.supporterKey(level, cadence)), and Any amount with FogPayments.buy('supporter_custom', …,
 * { amount, cadence }) (2026-12-27): the server reads the level prices from Paddle, gives the badge the amount reaches and
 * refuses less than Ember's price (shown here as the smallest amount). Paddle's signed webhook records it, never this page.
 * Only while Paddle's Supporter checkout is off does the page fall back to the contribution platform configured as
 * FOG_SUPPORT_URL (FogSupport.config(), JS/support.js). Which path each choice takes:
 *   Supporter checkout on             the three amounts and Any amount through Paddle
 *   Supporter checkout off, URL set   every choice continues on the contribution page (the amount is a suggestion there)
 *   Supporter checkout off, no URL    no Any amount choice; the three amounts say "Support opens soon."
 * A second Supporter subscription is refused by the server.
 */
(function (global) {
  'use strict';

  function money(n) { return '$' + Number(n).toFixed(2).replace(/\.00$/, ''); }
  function money2(n) { return '$' + Number(n).toFixed(2); }

  function init(container) {
    const account = global.FogAccount;
    const pay = global.FogPayments;
    const C = pay && pay.CATALOG;
    const $ = (s) => container.querySelector(s);
    const $$ = (s) => Array.from(container.querySelectorAll(s));
    const say = (el, t) => { if (el) { el.textContent = t; el.hidden = !t; } };
    const extras = () => (account && account.getExtras ? account.getExtras() : {}) || {};
    const external = () => (global.FogSupport && global.FogSupport.config ? global.FogSupport.config() : null);
    const supOn = !!(pay && pay.supporterEnabled && pay.supporterEnabled());

    let cadence = 'once';
    let pick = 'ember';      // a level id, or 'other'
    let busy = false;
    const PER = { once: 'one time', monthly: 'a month' };

    const amounts = $('#su-amounts');
    const otherWrap = $('#su-other-wrap');
    const other = $('#su-other');
    const give = $('#su-give');
    const note = $('#su-note');
    const status = $('#su-status');

    function levels() { return C ? C.supporter.levels : []; }
    function minimum() { return supOn && pay.supporterMinimum ? pay.supporterMinimum(cadence) : 1; }
    function otherAmount() {
      const v = Number(other.value);
      return Number.isInteger(v) && v >= minimum() && v <= 1000 ? v : 0;
    }

    function drawAmounts() {
      amounts.innerHTML = levels().map((l) =>
        '<button type="button" role="radio" data-pick="' + l.id + '"><span class="gc-level-name">' + l.name + '</span>' +
        '<span class="gc-level-price">' + money2(pay.priceOf(l, cadence)) + '</span></button>'
      ).join('') + (supOn || external() ? '<button type="button" role="radio" data-pick="other"><span class="gc-level-name">Any amount</span><span class="gc-level-price">You choose</span></button>' : '');
    }

    /** True when this choice goes to the external contribution page instead of the Paddle checkout (Paddle off only). */
    function viaExternal() { return !supOn && !!external(); }
    function openExternal() { const ext = external(); if (ext) global.open(ext.url, '_blank', 'noopener'); }
    function continueLabel() { const ext = external(); return 'Continue on ' + ((ext && ext.platform) || 'the contribution page'); }

    function draw() {
      $$('#su-cadence [data-cadence]').forEach((b) => b.setAttribute('aria-pressed', String(b.getAttribute('data-cadence') === cadence)));
      $$('#su-amounts [data-pick]').forEach((b) => {
        const on = b.getAttribute('data-pick') === pick;
        b.setAttribute('aria-checked', String(on));
        b.tabIndex = on ? 0 : -1;
      });
      otherWrap.hidden = pick !== 'other';
      $$('#su-other-wrap [data-quick]').forEach((b) => b.setAttribute('aria-pressed', String(other.value === b.getAttribute('data-quick'))));

      const ex = extras();
      const per = PER[cadence];
      const lv = levels().find((l) => l.id === pick);
      let label = 'Support';
      let enabled = false;
      let msg = '';
      if (lv && viaExternal()) {
        $('#su-total').textContent = money2(pay.priceOf(lv, cadence));
        $('#su-per').textContent = per;
        label = continueLabel();
        enabled = true;
        msg = 'The contribution page opens in a new tab, where you confirm the amount.';
      } else if (lv) {
        const price = pay.priceOf(lv, cadence);
        $('#su-total').textContent = money2(price);
        $('#su-per').textContent = per;
        label = 'Support with ' + money2(price) + (cadence === 'monthly' ? ' a month' : '');
        if (!supOn) msg = 'Support opens soon.';
        else if (cadence === 'monthly' && ex.supporterRecurring) msg = 'You already support monthly, and you can change it under Billing.';
        else enabled = true;
      } else {
        const v = otherAmount();
        $('#su-total').textContent = v ? money(v) : '$ —';
        $('#su-per').textContent = per;
        const min = minimum();
        other.min = String(min);
        other.placeholder = String(Math.max(min, 10));
        if (viaExternal()) {
          label = continueLabel();
          enabled = !!v;
          msg = v ? 'The contribution page opens in a new tab, where you confirm the amount.' : 'Type an amount from $1 to $1,000.';
        } else {
          const badge = v && pay.supporterLevelFor ? pay.supporterLevelFor(v, cadence) : null;
          label = v ? 'Support with ' + money(v) + (cadence === 'monthly' ? ' a month' : '') : 'Support';
          if (cadence === 'monthly' && ex.supporterRecurring) msg = 'You already support monthly, and you can change it under Billing.';
          else if (!v) msg = 'Type a whole amount from ' + money(min) + ' to $1,000.';
          else { enabled = true; msg = badge ? 'This gives your account the ' + badge.title + ' badge.' : ''; }
        }
      }
      give.textContent = label;
      give.disabled = !enabled || busy;
      say(note, msg);
    }

    async function support() {
      if (busy) return;
      const lv = levels().find((l) => l.id === pick);
      if (viaExternal()) {
        if (lv || otherAmount()) openExternal();
        return;
      }
      if (!supOn) return;
      const amount = lv ? 0 : otherAmount();
      if (!lv && !amount) return;
      busy = true; draw();
      say(status, 'Opening the checkout…');
      const r = lv
        ? await pay.buy(pay.supporterKey(lv.id, cadence), null, global.location.href)
        : await pay.buy('supporter_custom', null, global.location.href, { amount: amount, cadence: cadence });
      busy = false; draw();
      say(status, r.ok ? '' : r.message);
    }

    function onClick(e) {
      const t = e.target.closest ? e.target : null;
      if (!t) return;
      const cad = t.closest('#su-cadence [data-cadence]');
      if (cad) { cadence = cad.getAttribute('data-cadence'); say(status, ''); drawAmounts(); draw(); return; }
      const p = t.closest('#su-amounts [data-pick]');
      if (p) { pick = p.getAttribute('data-pick'); say(status, ''); draw(); if (pick === 'other') other.focus(); return; }
      // Larger amounts in one tap (2026-12-28): fills "Any amount"; any whole amount up to $1,000 can still be typed.
      const q = t.closest('[data-quick]');
      if (q) { other.value = q.getAttribute('data-quick'); say(status, ''); draw(); return; }
      if (t.closest('#su-give')) support();
    }
    function onKey(e) {
      const b = e.target.closest && e.target.closest('#su-amounts [data-pick]');
      if (!b || !/^Arrow(Left|Right|Up|Down)$/.test(e.key)) return;
      e.preventDefault();
      const all = $$('#su-amounts [data-pick]');
      const next = all[(all.indexOf(b) + (/Right|Down/.test(e.key) ? 1 : all.length - 1)) % all.length];
      pick = next.getAttribute('data-pick');
      draw();
      next.focus();
    }

    if (!C) { say(status, 'Support could not load, so please reload the page.'); return function () {}; }
    const own = extras().supporterLevel;
    if (levels().some((l) => l.id === own)) pick = own;
    drawAmounts();
    draw();
    if (/[?&]checkout=success\b/.test(global.location.search) && account && account.refreshPlan) {
      say(status, 'Thank you, and your Supporter badge appears as soon as Paddle confirms the payment.');
      global.setTimeout(() => { account.refreshPlan(); }, 4000);
    }
    container.addEventListener('click', onClick);
    container.addEventListener('keydown', onKey);
    other.addEventListener('input', draw);
    global.addEventListener('fog:account', draw);
    return function cleanup() {
      container.removeEventListener('click', onClick);
      container.removeEventListener('keydown', onKey);
      other.removeEventListener('input', draw);
      global.removeEventListener('fog:account', draw);
    };
  }

  global.FogPageInits = global.FogPageInits || {};
  global.FogPageInits.support = init;
})(window);
