/**
 * Support Us: the link to the external contribution page.
 *
 * The address comes from the site configuration (FOG_SUPPORT_URL, see .env.example and tools/write-supabase-config.mjs).
 * While it is empty, no "Support Us" link is shown anywhere and the Support Us page says it is not open yet. Only a plain
 * https:// address is ever used. Contributions never go through this site and never change a plan or an allowance.
 */
(function (global) {
  'use strict';

  /** { url, platform } when a valid https address is configured, otherwise null. */
  function config() {
    var c = global.FOG_SUPABASE_CONFIG || {};
    var url = typeof c.supportUrl === 'string' ? c.supportUrl.trim() : '';
    if (!/^https:\/\/[^\s"'<>]+$/i.test(url)) return null;
    var platform = typeof c.supportPlatform === 'string' ? c.supportPlatform.trim().slice(0, 40) : '';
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
    if (!give) return; // not the Support Us page
    var closed = document.getElementById('su-closed'), note = document.getElementById('su-note');
    if (!cfg) { give.hidden = true; if (note) note.hidden = true; if (closed) closed.hidden = false; return; }
    give.href = cfg.url;
    give.textContent = cfg.platform ? 'Contribute on ' + cfg.platform : 'Contribute';
    give.hidden = false;
    if (note) note.hidden = false;
    if (closed) closed.hidden = true;
  }

  global.FogSupport = { config: config, reveal: reveal };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})(window);
