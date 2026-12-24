/**
 * Foggie panel frame: the parts every page's own Foggie shares (Adventures, Homebrew, Music).
 *
 *   FogFoggie.panel({ root, variant, title, eyebrow, lead, navigate, ready }) → panel
 *     root      the page's root element (the drawer lives inside it, so it goes away with the page)
 *     variant   'adventures' | 'homebrew' | 'music' (a class on the drawer; each page styles its own content)
 *     navigate  function (hash), used by "See the plans"
 *     ready     function (panel, access): builds the page's Foggie once the plan and the owner's switch allow it
 *
 *   panel.open(opener) · close() · destroy()
 *   panel.work        the element the page fills
 *   panel.foot(html)  the drawer's action row (one primary per state)
 *   panel.busy(text)  loading line; the work area and actions are inert meanwhile. busy(null) ends it
 *   panel.alert(msg, kind?)  inline error above the work area (kind 'limit' | 'setup' styles it); alert(null) clears it
 *   panel.fail(res)   a failed server answer: plan → the lock, not_enabled → the switch notice, daily_limit → the limit
 *                     notice, not_configured → "not set up on the server", anything else → alert
 *   panel.note(msg)   a neutral line under the work area (saved, few requests left…); note(null) clears it
 *   panel.remaining(n, credits?) the wording for "few requests of this size left today", or ''
 *
 * Access follows the studio exactly (FogFoggy.access → public.foggy_access): no Foggie in the plan shows the lock and
 * "See the plans"; the owner's switch off shows why; nothing is sent to the server until both allow it. The browser
 * never calls an AI service: every page's Foggie generates through FogFoggy (foggy-service.js → Edge Functions).
 */
(function (global) {
  'use strict';

  var F = function () { return global.FogFoggy; };
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  /** Escaped text with paragraphs and line breaks. */
  function para(t) { var h = esc(String(t || '').trim()); return h ? '<p>' + h.replace(/\n{2,}/g, '</p><p>').replace(/\n/g, '<br>') + '</p>' : ''; }

  var MARK = '<svg viewBox="0 0 48 48" width="28" height="28" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M8 30c4-6 10-6 14 0s10 6 14 0"/><path d="M6 22c5-6 11-6 16 0s11 6 16 0" opacity=".65"/><path d="M10 38c4-4 9-4 13 0s9 4 13 0" opacity=".4"/><circle cx="34" cy="13" r="4"/></svg>';
  var LOCK = '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg>';
  var PAUSE = '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="9"/><path d="M10 9v6M14 9v6"/></svg>';
  var CLOSE = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg>';
  var uid = 0;

  function panel(o) {
    var n = ++uid;
    var acc = null;          // last access answer
    var built = false;       // the page's Foggie is built (ready() ran)
    var opener = null;
    var el = document.createElement('dialog');
    el.className = 'foggie-drawer foggie-drawer--' + (o.variant || 'page');
    el.setAttribute('aria-labelledby', 'foggie-title-' + n);
    el.innerHTML =
      '<div class="foggie-shell">' +
        '<header class="foggie-head">' +
          '<span class="foggie-mark" aria-hidden="true">' + MARK + '</span>' +
          '<div class="foggie-headtext"><p class="foggie-eyebrow"><span>' + esc(o.eyebrow || 'Foggie') + '</span><span class="foggie-tier" hidden></span></p>' +
          '<h2 class="foggie-title" id="foggie-title-' + n + '">' + esc(o.title) + '</h2></div>' +
          '<button type="button" class="foggie-close" data-foggie="close" aria-label="Close ' + esc(o.title) + '">' + CLOSE + '</button>' +
        '</header>' +
        (o.lead ? '<p class="foggie-lead">' + esc(o.lead) + '</p>' : '') +
        '<div class="foggie-body">' +
          '<p class="foggie-alert" role="alert" hidden></p>' +
          '<p class="foggie-busy" role="status" aria-live="polite" hidden></p>' +
          '<div class="foggie-gate" role="status" aria-live="polite"></div>' +
          '<div class="foggie-work" hidden></div>' +
          '<p class="foggie-note" role="status" hidden></p>' +
        '</div>' +
        '<footer class="foggie-foot" hidden></footer>' +
      '</div>';
    (o.root || document.body).appendChild(el);
    var $ = function (s) { return el.querySelector(s); };
    var work = $('.foggie-work');

    function gate(html, kind) {
      var g = $('.foggie-gate');
      g.className = 'foggie-gate' + (kind ? ' is-' + kind : '');
      g.innerHTML = html || '';
      g.hidden = !html;
      work.hidden = !!html;
      if (html) { $('.foggie-foot').hidden = true; }
    }
    function checking() { gate('<p class="foggie-wait"><span class="foggie-spin" aria-hidden="true"></span> Checking your Gold Coins…</p>', 'checking'); }
    function locked() {
      gate('<div class="foggie-lock">' + LOCK + '<div><p class="foggie-lock-title">Foggie isn\'t available for this account right now.</p>' +
        '<p>Nothing here is sent anywhere. Foggie is paid with Gold Coins: every account gets 150 once, and packs add more.</p>' +
        '<button type="button" class="btn btn-secondary btn-sm" data-foggie="plans">Gold Coins</button></div></div>', 'locked');
    }
    function off() {
      var T = acc && acc.ok && acc.access.tier && F().TIERS[acc.access.tier];
      gate('<div class="foggie-lock">' + PAUSE + '<div><p class="foggie-lock-title">Foggie isn\'t switched on yet.</p>' +
        '<p>Your plan includes it' + (T ? ' (' + esc(T.name) + ')' : '') + '. Writing new drafts will start once it is switched on; until then nothing is sent to any AI service.</p>' +
        (acc && acc.source === 'local' ? '<p class="foggie-fine">Checked from your plan in this browser; the server will confirm once Foggie is set up there.</p>' : '') + '</div></div>', 'off');
    }
    function errored(msg) {
      gate('<div class="foggie-lock">' + PAUSE + '<div><p class="foggie-lock-title">' + esc(msg || 'Foggie\'s access could not be checked.') + '</p>' +
        '<button type="button" class="btn btn-secondary btn-sm" data-foggie="retry">Try again</button></div></div>', 'error');
    }
    function showTier() {
      var t = $('.foggie-tier');
      var T = acc && acc.ok && acc.access.tier && F().TIERS[acc.access.tier];
      t.hidden = !T;
      if (T) t.textContent = T.name;
    }

    async function check() {
      checking();
      if (!F()) { errored('Foggie isn\'t available on this page.'); return; }
      var r = await F().access(null);
      acc = r;
      showTier();
      if (!r.ok) { errored(r.message); return; }
      var a = r.access;
      if (!a.dashboard) { locked(); return; }
      if (!a.enabled || !a.canGenerate) { off(); return; }
      gate('');
      if (!built) { built = true; o.ready(api, a); }
      else $('.foggie-foot').hidden = !$('.foggie-foot').innerHTML;
      focusFirst();
    }
    function focusFirst() {
      var f = work.hidden ? $('.foggie-gate button') : work.querySelector('textarea, input:not([type=hidden]):not([type=checkbox]), select, button');
      (f || $('.foggie-close')).focus();
    }

    function open(from) {
      opener = from || document.activeElement;
      if (!el.open) { if (typeof el.showModal === 'function') el.showModal(); else el.setAttribute('open', ''); }
      if (!built || !acc || !acc.ok) check(); else focusFirst();
    }
    function close() {
      if (el.open) { try { el.close(); } catch (e) { el.removeAttribute('open'); } }
      if (opener && typeof opener.focus === 'function' && document.contains(opener)) opener.focus();
    }
    function destroy() { close(); el.remove(); }

    var api = {
      el: el, work: work, esc: esc, para: para,
      open: open, close: close, destroy: destroy,
      foot: function (html) { var f = $('.foggie-foot'); f.innerHTML = html || ''; f.hidden = !html; },
      busy: function (text) {
        var b = $('.foggie-busy');
        b.hidden = !text;
        b.innerHTML = text ? '<span class="foggie-spin" aria-hidden="true"></span> ' + esc(text) : '';
        el.classList.toggle('is-busy', !!text);
        [work, $('.foggie-foot')].forEach(function (x) { if (text) x.setAttribute('inert', ''); else x.removeAttribute('inert'); });
        work.setAttribute('aria-busy', String(!!text));
        if (text) api.scrollTop();
      },
      alert: function (msg, kind) { var a = $('.foggie-alert'); a.textContent = msg || ''; a.hidden = !msg; a.className = 'foggie-alert' + (msg && kind ? ' is-' + kind : ''); },
      note: function (msg) { var a = $('.foggie-note'); a.textContent = msg || ''; a.hidden = !msg; },
      fail: function (res) {
        api.busy(null);
        var code = res && res.code;
        // The server's wording says "Foggy"; this page's assistant is "Foggie".
        var msg = String((res && res.message) || 'Foggie couldn\'t answer. Try again.').replace(/\bFoggy\b/g, 'Foggie');
        // Out of Gold Coins: say so and keep the work on screen (the last task already finished, server grace rule).
        if (code === 'plan' && /Gold Coins/.test(msg)) { api.alert(msg + ' What you have so far is kept.', 'limit'); return; }
        if (code === 'plan') { locked(); return; }
        if (code === 'not_enabled') { off(); return; }
        if (code === 'daily_limit') { api.alert(msg + ' Nothing was written, and what you have so far is kept.', 'limit'); return; }
        if (code === 'not_configured' || code === 'not_set_up') { api.alert('Foggie isn\'t set up on the server yet (no AI service is configured there), so nothing was written.', 'setup'); return; }
        api.alert(msg);
      },
      // remainingToday is "requests of this size left" (the server charges Gold Coins by real cost), so the wording says so.
      remaining: function (n, credits) {
        if (typeof n !== 'number' || n > 5) return '';
        var FA = global.FogAccount || {};
        var c = function (u) { return FA.formatCoins && FA.coins ? FA.formatCoins(FA.coins(u)) : String(u); };
        // Gold Coins (credits.coins, meter units) never reset; only an old subscription's allowance is "today".
        var coinsOnly = credits && typeof credits.coins === 'number' && !(typeof credits.monthly === 'number' && credits.monthly > 0);
        var left = credits && typeof credits.coins === 'number' ? ' (' + c(credits.coins) + ' Gold Coins left)' : '';
        var when = coinsOnly ? '' : ' today';
        if (n === 0) return 'Not enough Gold Coins left for another request this size' + left + '.';
        return 'About ' + n + ' more Foggie request' + (n === 1 ? '' : 's') + ' this size left' + when + left + '.';
      },
      scrollTop: function () { var b = $('.foggie-body'); if (b) b.scrollTop = 0; },
    };

    el.addEventListener('click', function (e) {
      if (e.target === el) { close(); return; } // the backdrop
      var b = e.target.closest('[data-foggie]');
      if (!b || !el.contains(b)) return;
      var a = b.getAttribute('data-foggie');
      if (a === 'close') close();
      else if (a === 'retry') check();
      else if (a === 'plans') { close(); if (o.navigate) o.navigate('#upgrade'); }
    });
    el.addEventListener('cancel', function (e) { e.preventDefault(); close(); });
    return api;
  }

  /** Wires a page's "… with Foggie" button to its panel, built on first use. Returns cleanup. */
  function bind(button, make) {
    if (!button) return function () {};
    var p = null;
    function onClick(e) { e.preventDefault(); if (!p) p = make(); p.open(button); }
    button.addEventListener('click', onClick);
    return function () { button.removeEventListener('click', onClick); if (p) p.destroy(); };
  }

  global.FogFoggie = Object.assign(global.FogFoggie || {}, { panel: panel, bind: bind, esc: esc, para: para });
})(window);
