/**
 * Gold Coins pill in the header of both shells (Pages/dashboard.html, Pages/campaign.html): the coin, the balance and a
 * compact "+" that opens a small popover right under the pill (2026-12-27: the four one-time packs, one tap each, and a
 * link to the plans) instead of a dialog or the whole Gold Coins page; the balance itself still links to the page
 * (Dashboard #upgrade). Signed-in accounts only. The balance shows rounded down (FogAccount.formatCoins); the exact value
 * (Foggie can cost a tenth of a coin) is in its title and accessible name (FogAccount.exactCoins).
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
      '<a class="fod-coinpill-add" href="' + HREF + '" data-coin-add role="button" aria-haspopup="dialog" aria-expanded="false" aria-controls="fodCoinPop">' +
        '<span aria-hidden="true">+</span></a>';
    // Before the notifications bell (Dashboard), or before the campaign switcher (Campaign workspace).
    var before = right.querySelector('#campaignSwitch') || right.querySelector('#notificationMenu') || right.firstChild;
    right.insertBefore(el, before);
    el.querySelector('[data-coin-add]').addEventListener('click', function (e) {
      e.preventDefault();
      if (pop) closePop(true); else topUp();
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

  // ---- the popover ----
  var pop = null;
  function place() {
    if (!pop || !pill) return;
    var r = pill.getBoundingClientRect();
    var w = Math.min(320, global.innerWidth - 16);
    pop.style.width = w + 'px';
    pop.style.top = Math.round(r.bottom + 8) + 'px';
    pop.style.left = Math.round(Math.max(8, Math.min(r.right - w, global.innerWidth - w - 8))) + 'px';
  }
  function onDoc(e) { if (pop && !pop.contains(e.target) && !pill.contains(e.target)) closePop(false); }
  function onKey(e) { if (e.key === 'Escape' && pop) { e.preventDefault(); closePop(true); } }
  function closePop(refocus) {
    if (!pop) return;
    pop.remove();
    pop = null;
    var add = pill && pill.querySelector('[data-coin-add]');
    if (add) { add.setAttribute('aria-expanded', 'false'); if (refocus) add.focus(); }
    document.removeEventListener('pointerdown', onDoc, true);
    document.removeEventListener('keydown', onKey, true);
    global.removeEventListener('resize', place);
    global.removeEventListener('hashchange', closeQuiet);
  }
  function closeQuiet() { closePop(false); }

  async function topUp() {
    if (busy || pop) return;
    busy = true;
    var pay = await payments();
    busy = false;
    var packs = pay && pay.CATALOG ? pay.CATALOG.packs.filter(function (p) { return !pay.packOnSale || pay.packOnSale(p); }) : [];
    if (!packs.length) { if (HREF.charAt(0) === '#') global.location.hash = HREF; else global.location.href = HREF; return; }
    var sale = onSale();
    var A = global.FogAccount;
    var n = Number((A && A.getExtras ? A.getExtras() : {}).coins) || 0;
    var have = A && A.formatCoins ? A.formatCoins(n) : String(n);
    var exact = A && A.exactCoins ? A.exactCoins(n) : have;
    pop = document.createElement('div');
    pop.className = 'fod-coinpop';
    pop.id = 'fodCoinPop';
    pop.setAttribute('role', 'dialog');
    pop.setAttribute('aria-label', 'Buy Gold Coins');
    pop.innerHTML =
      '<p class="fod-coinpop-have" title="' + esc(exact) + ' Gold Coins">You have <strong>' + esc(have) + '</strong> <span class="fod-coin" aria-hidden="true"></span></p>' +
      '<ul class="fod-topup">' + packs.map(function (p) {
        return '<li><button type="button" class="fod-topup-pack" data-pack="' + esc(p.key) + '"' + (sale ? '' : ' disabled') + ' aria-label="' + esc(p.name + ': ' + p.coins.toLocaleString('en-US') + ' Gold Coins for ' + money(p.price)) + '">' +
          '<span class="fod-topup-coins"><span class="fod-coin" aria-hidden="true"></span> ' + esc(p.coins.toLocaleString('en-US')) + '</span>' +
          '<span class="fod-topup-price">' + money(p.price) + '</span></button></li>';
      }).join('') + '</ul>' +
      '<p class="fod-coinpop-foot">' + (sale ? 'One-time, never expire.' : 'Packs open soon.') + ' <a href="' + HREF + '" data-coin-page>Plans</a></p>' +
      '<p class="fod-coinpop-status" role="status" hidden></p>';
    document.body.appendChild(pop);
    place();
    var add = pill.querySelector('[data-coin-add]');
    add.setAttribute('aria-expanded', 'true');
    document.addEventListener('pointerdown', onDoc, true);
    document.addEventListener('keydown', onKey, true);
    global.addEventListener('resize', place);
    global.addEventListener('hashchange', closeQuiet);
    pop.querySelector('[data-coin-page]').addEventListener('click', function () { closePop(false); });
    var first = pop.querySelector('.fod-topup-pack:not([disabled])') || pop.querySelector('[data-coin-page]');
    if (first) first.focus();
    pop.addEventListener('click', async function (e) {
      var b = e.target.closest('[data-pack]');
      if (!b || b.disabled || busy || !sale) return;
      busy = true;
      var st = pop.querySelector('.fod-coinpop-status');
      st.hidden = false; st.textContent = 'Opening the checkout…';
      var r = await pay.buy(b.getAttribute('data-pack'), null, global.location.href);
      busy = false;
      if (!pop) return;
      if (r && !r.ok) st.textContent = r.message || 'The checkout could not be started, so try again in a moment.';
      else closePop(false);
    });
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
    var exact = A.exactCoins ? A.exactCoins(n) : shown;
    pill.querySelector('.fod-coinpill-n').textContent = shown;
    var bal = pill.querySelector('.fod-coinpill-bal');
    bal.title = exact + ' Gold Coin' + (n === 1 ? '' : 's');
    bal.setAttribute('aria-label', exact + ' Gold Coin' + (n === 1 ? '' : 's') + ', open the Gold Coins page');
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
