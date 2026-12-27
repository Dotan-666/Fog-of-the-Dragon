/**
 * The #upgrade page (Gold Coins and plans), 2026-12-24. Two things are sold here, each with its own switch:
 *
 *   Subscriptions  Starter / Print & Prep / DM Pro, monthly or yearly (10 x monthly)   FogPayments.plansEnabled()
 *   Coin packs     four one-time Gold Coin packs                                        FogPayments.coinPacksEnabled()
 *
 * Supporter (cosmetics only) has its own page since 2026-12-27: #support, JS/Dashboard/support-page.js.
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
    const allBuy = () => $$('[data-plan], [data-pack]');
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
      say(planStatus, 'Opening the checkout…');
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
    // The coin floor (FogPayments.COIN_FLOOR): a pack that would sell a coin for less is never offered, and each row
    // shows its price per coin from the catalog.
    const packOf = (key) => (pay && pay.CATALOG ? pay.CATALOG.packs.find((p) => p.key === key) : null);
    const floorOk = (key) => { const p = packOf(key); return !!p && (!pay.packOnSale || pay.packOnSale(p)); };
    packButtons.forEach((b) => {
      const key = b.getAttribute('data-pack');
      b.hidden = !onSale || !floorOk(key);
      const p = packOf(key), rate = b.closest('.fc-pack') && b.closest('.fc-pack').querySelector('[data-rate]');
      if (p && rate && pay.perCoin) rate.textContent = (Math.round(pay.perCoin(p) * 1000) / 10).toLocaleString('en-US') + '¢ a coin';
    });
    say(packNote, onSale ? 'Checkout shows the final price with tax.' : '');
    function showBalance() {
      const n = Number(extras().coins) || 0;
      // The same number as the header pill (both read FogAccount.getExtras().coins), zero included.
      const signedIn = !!(account && account.isSignedIn && account.isSignedIn());
      balance.hidden = !signedIn;
      if (signedIn) balance.innerHTML = `<span class="fod-coin" aria-hidden="true"></span> You have <strong>${account.formatCoins(n)} Gold Coin${n === 1 ? '' : 's'}</strong>`;
    }

    async function buyPack(key) {
      if (!onSale || busy || !floorOk(key)) return;
      lock(true);
      say(packStatus, 'Opening the checkout…');
      const r = await pay.buy(key, null, global.location.href);
      lock(false);
      say(packStatus, r.ok ? '' : r.message);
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
    function redraw() { drawPlanButtons(); describe(); showBalance(); }
    // While a part is switched off its buttons stay hidden (above) and the page says so once, here, in one sentence.
    const closed = [[plansOn, 'Subscriptions'], [onSale, 'Gold Coin packs']].filter((x) => !x[0]).map((x) => x[1]);
    say($('#gc-status'), closed.length === 2 ? 'Purchases open soon.' : closed.length ? closed[0] + ' open soon.' : '');
    drawPrices();
    redraw();
    global.addEventListener('fog:account', redraw);

    const onClick = (e) => {
      const t = e.target.closest ? e.target : null;
      if (!t) return;
      const tab = t.closest('[data-gc-tab]');
      if (tab) { showTab(tab.getAttribute('data-gc-tab'), true); return; }
      const per = t.closest('#gc-period [data-period]');
      if (per) { period = per.getAttribute('data-period'); drawPrices(); return; }
      const plan = t.closest('[data-plan]');
      if (plan) { choosePlan(plan.getAttribute('data-plan')); return; }
      const pack = t.closest('[data-pack]');
      if (pack) { buyPack(pack.getAttribute('data-pack')); return; }
      if (t.closest('#fc-free-manage')) manage();
    };
    container.addEventListener('click', onClick);

    // Subscriptions | Gold Coin packs (2026-12-27): one tab at a time, arrow keys move between them; the choice is kept for
    // this visit (sessionStorage 'fod_gc_tab'), and 'fod_coin_packs' (an older "+" link) opens the packs.
    function showTab(name, focus) {
      const coins = name === 'coins';
      $$('[data-gc-tab]').forEach((b) => {
        const on = b.getAttribute('data-gc-tab') === name;
        b.setAttribute('aria-selected', String(on));
        b.tabIndex = on ? 0 : -1;
        if (on && focus) b.focus();
      });
      const plans = $('#gc-panel-plans'), packs = $('#gc-coins');
      if (plans) plans.hidden = coins;
      if (packs) packs.hidden = !coins;
      try { global.sessionStorage.setItem('fod_gc_tab', name); } catch (e) { /* storage blocked */ }
    }
    const tabs = $('#gc-tabs');
    if (tabs) tabs.addEventListener('keydown', (e) => {
      if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
      e.preventDefault();
      const cur = tabs.querySelector('[aria-selected="true"]');
      showTab(cur && cur.getAttribute('data-gc-tab') === 'coins' ? 'plans' : 'coins', true);
    });
    let startTab = 'plans';
    try {
      if (global.sessionStorage.getItem('fod_coin_packs') === '1') { global.sessionStorage.removeItem('fod_coin_packs'); startTab = 'coins'; }
      else if (global.sessionStorage.getItem('fod_gc_tab') === 'coins') startTab = 'coins';
    } catch (e) { /* storage blocked */ }
    showTab(startTab, false);
    // Back from Paddle (?checkout=success): the webhook may take a few seconds; read the account again.
    if (/[?&]checkout=success\b/.test(global.location.search) && account && account.refreshPlan) {
      say($('#gc-status'), 'Your purchase appears here as soon as Paddle confirms the payment.');
      global.setTimeout(() => { account.refreshPlan(); }, 4000);
    }

    return function cleanup() {
      global.removeEventListener('fog:account', redraw);
      container.removeEventListener('click', onClick);
    };
  }

  global.FogPageInits = global.FogPageInits || {};
  global.FogPageInits.upgrade = init;
})(window);
