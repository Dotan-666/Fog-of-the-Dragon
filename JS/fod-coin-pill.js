/**
 * Gold Coins pill in the header of both shells (Pages/dashboard.html, Pages/campaign.html): the coin, the balance and a
 * compact "+" that opens a short top-up (the four one-time packs, one tap each) instead of the whole Gold Coins page;
 * the balance itself still links to the page (Dashboard #upgrade). Signed-in accounts only.
 *
 * The balance comes from FogAccount.getExtras().coins (my_entitlements, read by fog-account.js) and is redrawn on every
 * `fog:account` event. A pack is bought only through FogPayments.buy() (the same checkout as the Gold Coins page) and only
 * while FogPayments.coinPacksEnabled() (payments on AND FOG_COIN_PACKS=true). Until then the top-up shows the packs
 * without a way to buy them and says once that they open soon.
 */
(function (global) {
  'use strict';

  // The live host serves clean addresses (/Pages/campaign), localhost the file (/Pages/campaign.html).
  var inCampaign = /\/campaign(\.html)?$/i.test(global.location.pathname);
  var HREF = inCampaign ? 'dashboard.html#upgrade' : '#upgrade';
  var pill = null;

  // Same test as FogPayments.coinPacksEnabled(), read from the config because fog-payments.js loads only on payment pages.
  function onSale() {
    if (global.FogPayments && global.FogPayments.coinPacksEnabled) return global.FogPayments.coinPacksEnabled();
    var c = global.FOG_SUPABASE_CONFIG || {};
    return !!(c.payments && c.paddleClientToken && c.coinPacks === true);
  }

  function build() {
    var right = document.querySelector('.dashboard-header .header-right');
    if (!right || document.getElementById('fodCoinPill')) return null;
    var el = document.createElement('div');
    el.className = 'fod-coinpill';
    el.id = 'fodCoinPill';
    el.hidden = true;
    el.innerHTML =
      '<a class="fod-coinpill-bal" href="' + HREF + '">' +
        '<span class="fod-coin" aria-hidden="true"></span><span class="fod-coinpill-n">0</span>' +
        '<span class="fod-coinpill-sr"> Gold Coins</span></a>' +
      '<a class="fod-coinpill-add" href="' + HREF + '" data-coin-add>' +
        '<span aria-hidden="true">+</span></a>';
    // Before the notifications bell (Dashboard), or before the campaign switcher (Campaign workspace).
    var before = right.querySelector('#campaignSwitch') || right.querySelector('#notificationMenu') || right.firstChild;
    right.insertBefore(el, before);
    el.querySelector('[data-coin-add]').addEventListener('click', function (e) {
      if (!global.FodUI || !global.FodUI.dialog) {
        // no dialog helper: the "+" lands on the packs of the Gold Coins page (upgrade.js reads this once)
        try { global.sessionStorage.setItem('fod_coin_packs', '1'); } catch (err) { /* storage blocked */ }
        return;
      }
      e.preventDefault();
      topUp();
    });
    return el;
  }

  // ---- top-up: the four packs, one tap each ----
  var busy = false;
  function esc(s) { return String(s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function money(n) { return '$' + Number(n).toFixed(2); }

  /** FogPayments (prices and checkout) loads only on payment pages: fetch it the first time the top-up opens. */
  function payments() {
    if (global.FogPayments) return Promise.resolve(global.FogPayments);
    var R = global.FogDashboardRouter;
    if (R && R.loadScripts) return R.loadScripts(['fog-payments.js']).then(function () { return global.FogPayments || null; }, function () { return null; });
    return new Promise(function (resolve) {
      var s = document.createElement('script');
      s.src = '../JS/fog-payments.js';
      s.onload = function () { resolve(global.FogPayments || null); };
      s.onerror = function () { resolve(null); };
      document.head.appendChild(s);
    });
  }

  async function topUp() {
    if (busy) return;
    busy = true;
    var pay = await payments();
    busy = false;
    var packs = pay && pay.CATALOG ? pay.CATALOG.packs : [];
    if (!packs.length) { if (HREF.charAt(0) === '#') global.location.hash = HREF; else global.location.href = HREF; return; }
    var sale = onSale();
    var A = global.FogAccount;
    var n = Number((A && A.getExtras ? A.getExtras() : {}).coins) || 0;
    var have = A && A.formatCoins ? A.formatCoins(n) : String(n);
    var value = await global.FodUI.dialog(
      '<div class="fod-dialog-body">' +
        '<h2 class="fod-dialog-title">Get Gold Coins</h2>' +
        '<p class="fod-dialog-text">You have <strong>' + esc(have) + '</strong> Gold Coin' + (n === 1 ? '' : 's') + ', and pack coins never expire.</p>' +
        '<ul class="fod-topup">' + packs.map(function (p) {
          return '<li><button type="button" class="fod-topup-pack" data-fod-value="' + esc(p.key) + '"' + (sale ? '' : ' disabled') + '>' +
            '<span class="fod-topup-name">' + esc(p.name) + '</span>' +
            '<span class="fod-topup-coins"><span class="fod-coin" aria-hidden="true"></span> ' + esc(p.coins.toLocaleString('en-US')) + '</span>' +
            '<span class="fod-topup-price">' + money(p.price) + '</span></button></li>';
        }).join('') + '</ul>' +
        (sale ? '' : '<p class="fod-dialog-text fod-topup-note">Gold Coin packs open soon.</p>') +
      '</div>' +
      '<div class="fod-dialog-actions">' +
        '<a class="btn btn-secondary" href="' + HREF + '" data-fod-value="page">See all plans</a>' +
        '<button type="button" class="btn btn-secondary" data-fod-cancel>Close</button>' +
      '</div>', 'Get Gold Coins');
    if (!value || value === 'page' || !sale) return;
    busy = true;
    var r = await pay.buy(value, null, global.location.href);
    busy = false;
    if (r && !r.ok && r.message && global.FodUI.toast) global.FodUI.toast(r.message, { kind: 'error' });
  }

  function draw() {
    if (!pill) pill = build();
    if (!pill) return;
    var A = global.FogAccount;
    var signedIn = !!(A && A.isSignedIn && A.isSignedIn());
    pill.hidden = !signedIn;
    if (!signedIn) return;
    var ex = A.getExtras ? A.getExtras() : { coins: 0 };
    var n = Number(ex.coins) || 0;
    var shown = A.formatCoins ? A.formatCoins(n) : String(n);
    pill.querySelector('.fod-coinpill-n').textContent = shown;
    var bal = pill.querySelector('.fod-coinpill-bal');
    bal.title = shown + ' Gold Coin' + (n === 1 ? '' : 's');
    var add = pill.querySelector('[data-coin-add]');
    var label = 'Get more Gold Coins';
    add.title = label;
    add.setAttribute('aria-label', label);
  }

  function start() {
    draw();
    global.addEventListener('fog:account', draw);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();

  global.FodCoinPill = { refresh: draw };
})(window);
