/**
 * Support Us. Since 2026-12-27 Support has its own page in the Dashboard (#support, JS/Dashboard/support-page.js): the
 * three Supporter levels through Paddle, or any amount on the external contribution page. That address comes from the
 * site configuration (FOG_SUPPORT_URL, see .env.example and tools/write-supabase-config.mjs); only a plain https://
 * address is ever used. The public page (Pages/support.html) sends signed-in visitors to #support and the others to Log
 * in first. Links marked data-support-link still show only while an external contribution page is configured.
 *
 * Supporters (owner, 2026-12-22): Patreon supporters are marked by hand in public.supporters. They get the Supporter
 * badge, run as many campaigns as they like, and one optional extra in Settings → Supporter cosmetics: the "Dragon Attack"
 * look (JS/fod-perks.js, Styles/supporter.css).
 */
(function (global) {
  'use strict';

  // PLACEHOLDER: the Patreon page, used when the site configuration has no FOG_SUPPORT_URL. Paste the real address here
  // (for example 'https://www.patreon.com/<your-page>') when the page exists. While it is empty, no Support link shows.
  var PATREON_URL = '';

  /** { url, platform } when a valid https address is configured, otherwise null. */
  function config() {
    var c = global.FOG_SUPABASE_CONFIG || {};
    var url = typeof c.supportUrl === 'string' ? c.supportUrl.trim() : '';
    var platform = typeof c.supportPlatform === 'string' ? c.supportPlatform.trim().slice(0, 40) : '';
    if (!url && PATREON_URL) { url = PATREON_URL; platform = platform || 'Patreon'; }
    if (!/^https:\/\/[^\s"'<>]+$/i.test(url)) return null;
    return { url: url, platform: platform };
  }

  /** Shows the Support Us links inside root (default: the whole page) when a contribution page is configured. */
  function reveal(root) {
    var cfg = config();
    (root || document).querySelectorAll('[data-support-link]').forEach(function (a) { a.hidden = !cfg; });
    return !!cfg;
  }

  function init() {
    var cfg = config();
    reveal();
    var give = document.getElementById('su-give');
    if (!give || !give.hasAttribute('data-su-app')) return; // not the public Support Us page
    // A browser that keeps a sign-in goes straight to the Support page (the Dashboard still checks the session itself).
    var signedIn = false;
    try {
      var ls = global.localStorage;
      signedIn = Object.keys(ls).some(function (k) { return /^sb-.+-auth-token$/.test(k); }) &&
        !(ls.getItem('fog_session_ephemeral') === '1' && global.sessionStorage.getItem('fog_session_active') !== '1' && !/(?:^|;\s*)fog_session_active=1/.test(document.cookie));
    } catch (e) { /* storage blocked */ }
    if (!signedIn) return;
    give.href = 'dashboard.html#support';
    var closed = document.getElementById('su-closed');
    if (closed) closed.textContent = 'Choose your amount on the Support page.';
  }

  global.FogSupport = { config: config, reveal: reveal };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})(window);
