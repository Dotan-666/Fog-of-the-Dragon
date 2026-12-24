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
   * product: credits_pouch | credits_chest | credits_hoard | credits_vault (one-time Gold Coin packs) | campaign_book (with
   * campaignId; the server picks the price). The plan_* keys still work for subscriptions bought before the free core,
   * but nothing on the site offers them any more.
   * Resolves { ok:true, transactionId }, { ok:true, changed:true } (the existing subscription was changed), or { ok:false, message }.
   */
  async function checkout(product, campaignId) {
    if (!enabled()) return { ok: false, message: 'Payments are not set up yet.' };
    var r = await invoke('payments-checkout', { product: product, campaignId: campaignId || null }, 'The checkout could not be started. Try again in a moment.');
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
  async function buy(product, campaignId, successUrl) {
    var res = await checkout(product, campaignId);
    if (!res.ok || res.changed) return res;
    var P = await loadPaddle();
    if (!P) return { ok: false, message: 'The secure checkout could not be loaded. Check your connection (or an ad blocker) and try again.' };
    var target = withSuccess(successUrl || global.location.href);
    onDone = function () { global.setTimeout(function () { global.location.href = target; }, 1500); };
    P.Checkout.open({ transactionId: res.transactionId, settings: { displayMode: 'overlay', variant: 'one-page' } });
    return { ok: true, opened: true };
  }

  /** "Manage subscription": Paddle's customer portal (cancel, payment method, invoices) in a new tab. */
  async function manage() {
    if (!enabled()) return { ok: false, message: 'Payments are not set up yet.' };
    var w = global.open('', '_blank');   // opened during the click, so it isn't blocked as a popup
    var r = await invoke('payments-portal', {}, 'The subscription page could not be opened. Try again in a moment.');
    var url = r.ok && r.data.url;
    if (typeof url !== 'string' || !/^https:\/\/([a-z0-9-]+\.)*paddle\.(com|io)\//i.test(url)) {
      if (w) w.close();
      return r.ok ? { ok: false, message: 'The payment provider returned an unexpected address, so nothing was opened.' } : r;
    }
    if (w) { w.opener = null; w.location.href = url; } else global.location.href = url;
    return { ok: true };
  }

  global.FogPayments = { enabled: enabled, coinPacksEnabled: coinPacksEnabled, checkout: checkout, buy: buy, manage: manage };
})(window);
