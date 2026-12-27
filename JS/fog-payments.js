/**
 * Payments, browser side (Paddle, through the Supabase Edge Functions payments-checkout and payments-portal).
 *
 * This file can only START a purchase: the server creates a Paddle transaction (it chooses the price and the buyer), and
 * Paddle's own checkout (Paddle.js, loaded only when a checkout opens) takes the payment. It never unlocks anything.
 * Plans and purchases are recorded by Paddle's signed webhook (supabase/functions/payments-webhook), and the interface
 * learns about them from the database afterwards.
 *
 * Switched on with FOG_PAYMENTS=true and PADDLE_CLIENT_TOKEN in .env (node tools/write-supabase-config.mjs); off by
 * default, in which case enabled() is false and the pages say that payments aren't set up.
 */
(function (global) {
  'use strict';

  var PADDLE_JS = 'https://cdn.paddle.com/paddle/v2/paddle.js';

  function cfg() { return global.FOG_SUPABASE_CONFIG || {}; }
  function enabled() {
    var c = cfg();
    return !!(c.payments && c.paddleClientToken) && !!(global.FogSupabase && global.FogSupabase.client);
  }

  /** Gold Coin packs are on sale: payments are on AND the owner switched the packs on (FOG_COIN_PACKS=true, after the
   *  four Paddle prices and the webhook secret are set on the server). The Campaign Book needs only enabled(). */
  function coinPacksEnabled() { return enabled() && cfg().coinPacks === true; }
  /** The three subscription tiers are on sale: payments on AND config.plans === true (after the six tier prices are in
   *  PADDLE_PRICES). Until then the page shows the tiers without a Choose button and says once that purchases open soon. */
  function plansEnabled() { return enabled() && cfg().plans === true; }
  /** Supporter cosmetics are on sale: payments on AND config.supporter === true (after the nine Supporter prices). */
  function supporterEnabled() { return enabled() && cfg().supporter === true; }

  // ---------------------------------------------------------------------------------------------------------------
  // What is sold, at what price (US$, before tax; Paddle shows the final price). The SERVER never reads these numbers:
  // Paddle holds the real prices (PADDLE_PRICES maps each key to a Paddle price) and the database decides what a plan or
  // a pack grants. This list is what the Gold Coins page shows, and what tests/billing-tiers.test.mjs checks against
  // the costs (docs/planning/pricing-matrix-2026-12-24.md): every price must stay profitable after Paddle's fee, with
  // the AI it can buy at most 30% of what is left.
  //   Plans: allowances = private.plan_limits (meter units: 20 = 1 Gold Coin = US$0.01 of AI; pictures are their own
  //   monthly pool). Yearly = 10 x monthly (two months free). planId = the database plan id; siteId = FogAccount.PLANS id.
  // ---------------------------------------------------------------------------------------------------------------
  var YEARLY_MONTHS = 10;
  function cents(n) { return Math.round(n * 100) / 100; }
  var CATALOG = {
    fee: { pct: 0.05, fixed: 0.50 },          // Paddle: 5% + US$0.50 per transaction
    unitUsd: 0.0005,                           // one meter unit (_shared/ai-cost.ts CREDIT_USD)
    coinUnits: 20,                             // one Gold Coin (private.coin_units)
    pictureUsd: 0.035,                         // one Foggie picture (70 units; the image model costs about US$0.034)
    yearlyMonths: YEARLY_MONTHS,
    plans: [
      { id: 'starter', name: 'Starter', rank: 1, planId: 'dungeon-master', siteId: 'adventurer', monthly: 5.99,
        keys: { monthly: 'plan_starter_monthly', yearly: 'plan_starter_yearly' },
        allowance: { textUnits: 1500, pictures: 10, listenUnits: 0, storageGb: 1 }, bookPrice: 19.99 },
      { id: 'print', name: 'Print & Prep', rank: 2, planId: 'fogger-of-the-dragons', siteId: 'dungeon-master', monthly: 19.99,
        keys: { monthly: 'plan_print_monthly', yearly: 'plan_print_yearly' },
        allowance: { textUnits: 2500, pictures: 20, listenUnits: 1200, storageGb: 3 }, bookPrice: 14.99 },
      { id: 'pro', name: 'DM Pro', rank: 3, planId: 'guildmaster', siteId: 'guildmaster', monthly: 24.99, featured: true,
        keys: { monthly: 'plan_pro_monthly', yearly: 'plan_pro_yearly' },
        allowance: { textUnits: 6000, pictures: 40, listenUnits: 2400, storageGb: 6 }, bookPrice: 0 },
    ],
    packs: [
      { key: 'credits_pouch', name: 'Pouch of Coins', coins: 120, price: 4.99 },
      { key: 'credits_chest', name: "Adventurer's Chest", coins: 260, price: 9.99 },
      { key: 'credits_hoard', name: "Dragon's Hoard", coins: 550, price: 19.99 },
      { key: 'credits_vault', name: "Dwarf's Vault", coins: 5300, price: 189.99 },
    ],
    // Supporter cosmetics: the same cosmetics at every level; the level is the badge on the account. once = kept for good.
    supporter: {
      levels: [
        { id: 'ember', name: 'Ember', title: 'Ember Supporter', monthly: 2.99, once: 14.99 },
        { id: 'flame', name: 'Flame', title: 'Flame Supporter', monthly: 5.99, once: 29.99 },
        { id: 'dragon', name: 'Dragonfire', title: 'Dragonfire Supporter', monthly: 11.99, once: 59.99 },
      ],
      cadences: ['once', 'monthly', 'yearly'],
    },
  };
  /** Coin floor (owner, 2026-12-27): 1 Gold Coin is US$0.01 of AI, so no pack may sell a coin for less than 3 cents
   *  (tools/economy-sim.mjs checks every price against it). A pack under the floor is never offered: packOnSale(p). */
  var COIN_FLOOR = 0.03;
  function perCoin(p) { return p && p.coins > 0 ? p.price / p.coins : 0; }
  function packOnSale(p) { return perCoin(p) >= COIN_FLOOR; }
  /** The price of a plan or Supporter level for a cadence ('monthly' | 'yearly' | 'once'). Yearly = 10 x monthly. */
  function priceOf(item, cadence) {
    if (cadence === 'yearly') return cents(item.monthly * YEARLY_MONTHS);
    if (cadence === 'once') return item.once;
    return item.monthly;
  }
  /** The product key the server sells for a Supporter level and cadence. */
  function supporterKey(level, cadence) { return 'supporter_' + level + '_' + cadence; }
  /** Support, any amount ('once' | 'monthly'): the smallest whole-dollar amount (Ember's price, rounded up) and the badge an
   *  amount reaches. Display only: the server decides both from Paddle's prices. */
  function supporterMinimum(cadence) { return Math.ceil(priceOf(CATALOG.supporter.levels[0], cadence)); }
  function supporterLevelFor(dollars, cadence) {
    var lv = CATALOG.supporter.levels.slice().reverse().find(function (l) { return dollars >= priceOf(l, cadence); });
    return lv || null;
  }

  async function invoke(name, body, fallback) {
    var res = await global.FogSupabase.client.functions.invoke(name, { body: body || {} });
    if (!res.error) return { ok: true, data: res.data || {} };
    var msg = fallback;
    try {
      if (res.error.context && res.error.context.json) msg = (await res.error.context.json()).error || msg;
    } catch (e) { /* keep the generic message */ }
    return { ok: false, message: msg };
  }

  // Paddle.js, once, on demand. Resolves the Paddle object or null.
  var paddleReady = null;
  var onDone = null;
  function loadPaddle() {
    if (paddleReady) return paddleReady;
    paddleReady = new Promise(function (resolve) {
      function init() {
        var P = global.Paddle;
        if (!P || !P.Initialize) { paddleReady = null; resolve(null); return; }
        if (cfg().paddleEnv === 'sandbox' && P.Environment) P.Environment.set('sandbox');
        P.Initialize({
          token: cfg().paddleClientToken,
          eventCallback: function (ev) { if (ev && ev.name === 'checkout.completed' && onDone) { var f = onDone; onDone = null; f(); } },
        });
        resolve(P);
      }
      if (global.Paddle && global.Paddle.Initialize) { init(); return; }
      var s = document.createElement('script');
      s.src = PADDLE_JS;
      s.async = true;
      s.onload = init;
      s.onerror = function () { paddleReady = null; resolve(null); };
      document.head.appendChild(s);
    });
    return paddleReady;
  }

  /**
   * product: plan_starter_* | plan_print_* | plan_pro_* (monthly / yearly; an account that already pays gets its
   * subscription changed instead of a second one) | supporter_<level>_<cadence> | credits_pouch | credits_chest |
   * credits_hoard | credits_vault (one-time Gold Coin packs) | campaign_book (with campaignId; the server picks the price)
   * | supporter_custom (Support, the buyer's own amount: extra = { amount: whole US dollars, cadence: 'once' | 'monthly' };
   * the server reads the level prices from Paddle, picks the badge the amount reaches and refuses less than Ember).
   * The older plan_adventurer_* / plan_dm_* / plan_guild_* keys still work for people who subscribed on them.
   * Resolves { ok:true, transactionId }, { ok:true, changed:true } (the existing subscription was changed), or { ok:false, message }.
   */
  async function checkout(product, campaignId, extra) {
    if (!enabled()) return { ok: false, message: 'Payments are not set up yet.' };
    var body = { product: product, campaignId: campaignId || null };
    if (product === 'supporter_custom' && extra) { body.amount = extra.amount; body.cadence = extra.cadence; }
    var r = await invoke('payments-checkout', body, 'The checkout could not be started, so try again in a moment.');
    if (!r.ok) return r;
    if (r.data.changed) return { ok: true, changed: true };
    var txn = r.data.transactionId;
    if (typeof txn !== 'string' || !/^txn_[a-z0-9]+$/.test(txn)) return { ok: false, message: 'The payment provider returned an unexpected answer, so nothing was opened.' };
    return { ok: true, transactionId: txn };
  }

  function withSuccess(href) {
    var u = new URL(href, global.location.href);
    u.searchParams.set('checkout', 'success');
    return u.toString();
  }

  /**
   * checkout + Paddle's checkout over the page. When Paddle reports the payment, the page reloads with ?checkout=success
   * (successUrl, or this page) and waits for the webhook. Resolves { ok:false, message } when nothing could be opened,
   * { ok:true, changed:true } for a plan change on an existing subscription, { ok:true, opened:true } otherwise.
   */
  async function buy(product, campaignId, successUrl, extra) {
    var res = await checkout(product, campaignId, extra);
    if (!res.ok || res.changed) return res;
    var P = await loadPaddle();
    if (!P) return { ok: false, message: 'The checkout could not be loaded, so check your connection or ad blocker and try again.' };
    var target = withSuccess(successUrl || global.location.href);
    onDone = function () { global.setTimeout(function () { global.location.href = target; }, 1500); };
    P.Checkout.open({ transactionId: res.transactionId, settings: { displayMode: 'overlay', variant: 'one-page' } });
    return { ok: true, opened: true };
  }

  /** "Manage subscription": Paddle's customer portal (cancel, payment method, invoices) in a new tab. */
  async function manage() {
    if (!enabled()) return { ok: false, message: 'Payments are not set up yet.' };
    var w = global.open('', '_blank');   // opened during the click, so it isn't blocked as a popup
    var r = await invoke('payments-portal', {}, 'The subscription page could not be opened, so try again in a moment.');
    var url = r.ok && r.data.url;
    if (typeof url !== 'string' || !/^https:\/\/([a-z0-9-]+\.)*paddle\.(com|io)\//i.test(url)) {
      if (w) w.close();
      return r.ok ? { ok: false, message: 'The payment provider returned an unexpected address, so nothing was opened.' } : r;
    }
    if (w) { w.opener = null; w.location.href = url; } else global.location.href = url;
    return { ok: true };
  }

  global.FogPayments = {
    enabled: enabled, coinPacksEnabled: coinPacksEnabled, plansEnabled: plansEnabled, supporterEnabled: supporterEnabled,
    checkout: checkout, buy: buy, manage: manage, CATALOG: CATALOG, priceOf: priceOf, supporterKey: supporterKey,
    supporterMinimum: supporterMinimum, supporterLevelFor: supporterLevelFor, COIN_FLOOR: COIN_FLOOR, perCoin: perCoin, packOnSale: packOnSale,
  };
})(window);
