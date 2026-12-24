/**
 * Gold Coins pill in the header of both shells (Pages/dashboard.html, Pages/campaign.html): the coin, the balance and a
 * compact "+" that opens the Gold Coins page (Dashboard #upgrade). Signed-in accounts only.
 *
 * The balance comes from FogAccount.getExtras().coins (my_entitlements, read by fog-account.js) and is redrawn on every
 * `fog:account` event. The "+" never starts a checkout itself: the Gold Coins page decides whether packs can be bought
 * (FogPayments.coinPacksEnabled(): payments on AND FOG_COIN_PACKS=true, i.e. the four Paddle prices and the webhook
 * secret are set). Until then the "+" says that packs are coming soon and the page shows the packs without Buy buttons.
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
    // "+" lands on the packs, not the top of the page (upgrade.js reads this once).
    el.querySelector('[data-coin-add]').addEventListener('click', function () {
      try { global.sessionStorage.setItem('fod_coin_packs', '1'); } catch (e) { /* storage blocked */ }
    });
    return el;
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
    var label = onSale() ? 'Get more Gold Coins' : 'Gold Coins: packs coming soon';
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
