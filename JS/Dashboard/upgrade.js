/**
 * The #upgrade page (Gold Coins and plans), 2026-12-24. Three things are sold here, each with its own switch:
 *
 *   Subscriptions  Starter / Print & Prep / DM Pro, monthly or yearly (10 x monthly)   FogPayments.plansEnabled()
 *   Coin packs     four one-time Gold Coin packs                                        FogPayments.coinPacksEnabled()
 *   Supporter      cosmetics only: level x (one-time | monthly | yearly)                FogPayments.supporterEnabled()
 *
 * Prices come from FogPayments.CATALOG (the server never reads them: Paddle holds the real prices and the database
 * decides what a purchase grants). Nothing is granted by this page: plans, packs and Supporter purchases are recorded only
 * by Paddle's signed webhook. An account that already pays for a plan gets its subscription changed (prorated, after a
 * confirmation) instead of a second one; a second Supporter subscription is refused by the server.
 */
(function (global) {
  'use strict';

  function money(n) { return '$' + Number(n).toFixed(2); }

  function init(container) {
    const account = global.FogAccount;
    const pay = global.FogPayments;
    const C = pay && pay.CATALOG;
    const $ = (s) => container.querySelector(s);
    const $$ = (s) => Array.from(container.querySelectorAll(s));
    const say = (el, t) => { if (el) { el.textContent = t; el.hidden = !t; } };
    const extras = () => (account && account.getExtras ? account.getExtras() : {}) || {};
    const planRank = () => { const p = account && account.getPlan ? account.getPlan() : null; return p && p.rank ? p.rank : 0; };
    let busy = false;   // one checkout at a time, whichever section started it (no double charges from double clicks)
    const allBuy = () => $$('[data-plan], [data-pack], #gc-sup-buy');
    function lock(on) { busy = on; allBuy().forEach((b) => { b.disabled = on; }); }

    // ---------------------------------------------------------------------------------------------------------------
    // 1. Subscriptions
    // ---------------------------------------------------------------------------------------------------------------
    const plansOn = !!(pay && pay.plansEnabled && pay.plansEnabled());
    const planStatus = $('#gc-plan-status');
    let period = 'monthly';

    function drawPrices() {
      if (!C) return;
      $$('#gc-period [data-period]').forEach((b) => b.setAttribute('aria-pressed', String(b.getAttribute('data-period') === period)));
      C.plans.forEach((p) => {
        const card = $('[data-tier="' + p.id + '"]');
        if (!card) return;
        const yearly = period === 'yearly';
        const price = pay.priceOf(p, period);
        card.querySelector('[data-price]').textContent = money(price);
        card.querySelector('[data-per]').textContent = yearly ? '/ year' : '/ month';
        card.querySelector('[data-sub]').textContent = yearly ? money(Math.round((price / 12) * 100) / 100) + ' a month, billed yearly' : 'Billed monthly';
      });
    }

    function drawPlanButtons() {
      if (!C) return;
      const rank = planRank();
      C.plans.forEach((p) => {
        const card = $('[data-tier="' + p.id + '"]');
        if (!card) return;
        const btn = card.querySelector('[data-plan]');
        const state = card.querySelector('[data-state]');
        const mine = rank === p.rank;
        card.classList.toggle('is-current', mine);
        if (mine) { btn.hidden = true; state.hidden = false; state.textContent = 'Your plan'; return; }
        if (!plansOn) { btn.hidden = true; state.hidden = true; state.textContent = ''; return; }
        btn.hidden = false; state.hidden = true;
        btn.textContent = (rank > 0 ? 'Switch to ' : 'Choose ') + p.name;
      });
    }

    async function choosePlan(id) {
      const p = C.plans.find((x) => x.id === id);
      if (!p || !plansOn || busy) return;
      const key = p.keys[period];
      const price = pay.priceOf(p, period);
      if (planRank() > 0) {
        lock(true); // held while the question is open, so a second click can't open a second one
        // A change on the subscription they already pay for: say what happens before it happens.
        const ok = global.FodUI && global.FodUI.confirm ? await global.FodUI.confirm({
          title: 'Switch to ' + p.name + '?',
          message: 'Your subscription changes now to ' + p.name + ' at ' + money(price) + (period === 'yearly' ? ' a year' : ' a month') + ', and Paddle charges or credits the difference for the rest of this billing period.',
          confirmLabel: 'Switch plan', cancelLabel: 'Keep my plan',
        }) : false;
        if (!ok) { lock(false); return; }
      }
      lock(true);
      say(planStatus, 'Opening the secure checkout…');
      const r = await pay.buy(key, null, global.location.href);
      lock(false);
      if (r.ok && r.changed) {
        say(planStatus, 'Your plan is changing and shows here as soon as Paddle confirms it.');
        global.setTimeout(() => { if (account && account.refreshPlan) account.refreshPlan(); }, 4000);
      } else say(planStatus, r.ok ? '' : r.message);
    }

    // ---------------------------------------------------------------------------------------------------------------
    // 2. Gold Coin packs
    // ---------------------------------------------------------------------------------------------------------------
    const packButtons = $$('[data-pack]');
    const packNote = $('#fc-pack-note');
    const packStatus = $('#fc-pack-status');
    const balance = $('#fc-pack-balance');
    const onSale = !!(pay && pay.coinPacksEnabled && pay.coinPacksEnabled());
    packButtons.forEach((b) => { b.hidden = !onSale; });
    say(packNote, onSale ? 'Pack coins are spent after a plan\'s monthly allowance, and checkout shows the final price with tax.' : '');
    function showBalance() {
      const n = Number(extras().coins) || 0;
      // The same number as the header pill (both read FogAccount.getExtras().coins), zero included.
      const signedIn = !!(account && account.isSignedIn && account.isSignedIn());
      balance.hidden = !signedIn;
      if (signedIn) balance.innerHTML = `<span class="fod-coin" aria-hidden="true"></span> You have <strong>${account.formatCoins(n)} Gold Coin${n === 1 ? '' : 's'}</strong>`;
    }

    async function buyPack(key) {
      if (!onSale || busy) return;
      lock(true);
      say(packStatus, 'Opening the secure checkout…');
      const r = await pay.buy(key, null, global.location.href);
      lock(false);
      say(packStatus, r.ok ? '' : r.message);
    }

    // ---------------------------------------------------------------------------------------------------------------
    // 3. Supporter (cosmetics only)
    // ---------------------------------------------------------------------------------------------------------------
    const supOn = !!(pay && pay.supporterEnabled && pay.supporterEnabled());
    const supBuy = $('#gc-sup-buy');
    const supNote = $('#gc-sup-note');
    const supStatus = $('#gc-sup-status');
    const ownLevel = () => (['ember', 'flame', 'dragon'].indexOf(extras().supporterLevel) >= 0 ? extras().supporterLevel : null);
    let level = ownLevel() || 'ember'; // start on their own level (until they pick one)
    let levelPicked = false;
    let cadence = 'monthly';
    const PER = { once: 'one time, kept for good', monthly: 'a month', yearly: 'a year' };

    function drawSupporter() {
      if (!C) return;
      const lv = C.supporter.levels.find((x) => x.id === level) || C.supporter.levels[0];
      $$('#gc-levels [data-level]').forEach((b) => {
        const l = C.supporter.levels.find((x) => x.id === b.getAttribute('data-level'));
        const on = b.getAttribute('data-level') === level;
        b.setAttribute('aria-checked', String(on));
        b.tabIndex = on ? 0 : -1;
        if (l) b.querySelector('[data-level-price]').textContent = money(pay.priceOf(l, cadence));
      });
      $$('#gc-cadence [data-cadence]').forEach((b) => b.setAttribute('aria-pressed', String(b.getAttribute('data-cadence') === cadence)));
      const price = pay.priceOf(lv, cadence);
      $('#gc-sup-price').textContent = money(price);
      $('#gc-sup-per').textContent = PER[cadence];

      const ex = extras();
      const recurringTaken = !!ex.supporterRecurring && cadence !== 'once';
      const viaPlan = planRank() > 0;
      // One note at a time, one sentence (Stage 3): purchases being closed is said once, in the page's status line.
      const title = ex.supporterLevel && account.SUPPORTER_TITLES ? account.SUPPORTER_TITLES[ex.supporterLevel] : '';
      say(supNote, supOn && recurringTaken ? 'You already have a Supporter subscription, which you can change under Manage subscription.'
        : title ? 'Your level is ' + title + '.'
        : viaPlan ? 'Your plan includes the cosmetics, and a Supporter purchase adds your level badge.'
        : '');
      supBuy.hidden = !supOn || recurringTaken;
      supBuy.textContent = 'Support for ' + money(price) + (cadence === 'once' ? '' : cadence === 'monthly' ? ' a month' : ' a year');
    }

    async function buySupporter() {
      if (!supOn || busy || !C) return;
      if (extras().supporterRecurring && cadence !== 'once') return;
      lock(true);
      say(supStatus, 'Opening the secure checkout…');
      const r = await pay.buy(pay.supporterKey(level, cadence), null, global.location.href);
      lock(false);
      say(supStatus, r.ok ? '' : r.message);
    }

    // Arrow keys move between the three levels (radio group).
    function onLevelKey(e) {
      const b = e.target.closest && e.target.closest('#gc-levels [data-level]');
      if (!b || !/^Arrow(Left|Right|Up|Down)$/.test(e.key)) return;
      e.preventDefault();
      const all = $$('#gc-levels [data-level]');
      const i = all.indexOf(b);
      const next = all[(i + (/Right|Down/.test(e.key) ? 1 : all.length - 1)) % all.length];
      level = next.getAttribute('data-level'); levelPicked = true;
      drawSupporter();
      next.focus();
    }

    // ---------------------------------------------------------------------------------------------------------------
    // Your subscription (a plan, or a Supporter subscription): Paddle's portal
    // ---------------------------------------------------------------------------------------------------------------
    const box = $('#fc-free-sub');
    const text = $('#fc-free-sub-text');
    const status = $('#fc-free-status');
    function describe() {
      const plan = account && account.getPlan ? account.getPlan() : null;
      const paid = !!(plan && plan.rank > 0);
      const supSub = !!extras().supporterRecurring;
      box.hidden = !(paid || supSub);
      const what = paid && supSub ? `the ${plan.name} plan and a Supporter subscription` : paid ? `the ${plan.name} plan` : 'a Supporter subscription';
      text.textContent = `You have ${what}, which you can cancel or change in Paddle's customer portal.`;
    }
    async function manage() {
      const info = account && account.getPlanInfo && account.getPlanInfo();
      if (pay && pay.enabled()) {
        say(status, 'Opening your subscription…');
        const m = await pay.manage();
        say(status, m.ok ? '' : m.message);
      } else if (info && info.portalUrl) {
        global.open(info.portalUrl, '_blank', 'noopener');
      } else {
        say(status, 'To manage your subscription, write to support@fogofthedragon.com.');
      }
    }

    // ---------------------------------------------------------------------------------------------------------------
    // Wiring
    // ---------------------------------------------------------------------------------------------------------------
    function redraw() { if (!levelPicked && ownLevel()) level = ownLevel(); drawPlanButtons(); drawSupporter(); describe(); showBalance(); }
    // While a part is switched off its buttons stay hidden (above) and the page says so once, here, in one sentence.
    const closed = [[plansOn, 'Subscriptions'], [onSale, 'Gold Coin packs'], [supOn, 'Supporter']].filter((x) => !x[0]).map((x) => x[1]);
    say($('#gc-status'), closed.length === 3 ? 'Purchases open soon.' : closed.length ? closed.join(' and ') + (closed.join() === 'Supporter' ? ' opens soon.' : ' open soon.') : '');
    drawPrices();
    redraw();
    global.addEventListener('fog:account', redraw);

    const onClick = (e) => {
      const t = e.target.closest ? e.target : null;
      if (!t) return;
      const per = t.closest('#gc-period [data-period]');
      if (per) { period = per.getAttribute('data-period'); drawPrices(); return; }
      const plan = t.closest('[data-plan]');
      if (plan) { choosePlan(plan.getAttribute('data-plan')); return; }
      const pack = t.closest('[data-pack]');
      if (pack) { buyPack(pack.getAttribute('data-pack')); return; }
      const lv = t.closest('#gc-levels [data-level]');
      if (lv) { level = lv.getAttribute('data-level'); levelPicked = true; drawSupporter(); return; }
      const cad = t.closest('#gc-cadence [data-cadence]');
      if (cad) { cadence = cad.getAttribute('data-cadence'); drawSupporter(); return; }
      if (t.closest('#gc-sup-buy')) { buySupporter(); return; }
      if (t.closest('#fc-free-manage')) manage();
    };
    container.addEventListener('click', onClick);
    container.addEventListener('keydown', onLevelKey);

    // The header's "+" (JS/fod-coin-pill.js) lands here on the packs.
    try {
      if (global.sessionStorage.getItem('fod_coin_packs') === '1') {
        global.sessionStorage.removeItem('fod_coin_packs');
        const packsEl = $('#fc-packs');
        if (packsEl) global.requestAnimationFrame(() => packsEl.scrollIntoView({ block: 'center', behavior: 'smooth' }));
      }
    } catch (e) { /* storage blocked */ }
    // Back from Paddle (?checkout=success): the webhook may take a few seconds; read the account again.
    if (/[?&]checkout=success\b/.test(global.location.search) && account && account.refreshPlan) {
      say($('#gc-status'), 'Your purchase appears here as soon as Paddle confirms the payment.');
      global.setTimeout(() => { account.refreshPlan(); }, 4000);
    }

    return function cleanup() {
      global.removeEventListener('fog:account', redraw);
      container.removeEventListener('click', onClick);
      container.removeEventListener('keydown', onLevelKey);
    };
  }

  global.FogPageInits = global.FogPageInits || {};
  global.FogPageInits.upgrade = init;
})(window);
