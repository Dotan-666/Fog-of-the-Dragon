/**
 * Fog of the Dragon — public pages (Pages/library.html; Pages/home.html now forwards to index.html).
 * Loaded in <head>, before the page paints.
 *
 * - Applies the Dark or Light Mode chosen in Settings on this browser (fog_settings_v1), so the public pages match the app.
 * - Remembers that this browser has visited Fog of the Dragon (fod_visited, kept across browser sessions). index.html
 *   reads it: first visit → the introduction; returning and signed out → this home page; signed in → the Dashboard.
 * - When this browser holds a sign-in, "Log in" buttons become "Open Dashboard" and "Create account" links are hidden.
 *   This is a convenience only: the Dashboard still checks the session itself and sends anyone signed out to Log in.
 * - Buttons with data-fod-next send the visitor to Log in with ?next=<hash>, so they land where they were going.
 */
(function (global) {
  'use strict';

  var VISITED_KEY = 'fod_visited';
  var SETTINGS_KEY = 'fog_settings_v1';

  function storage(name) {
    try { return global[name]; } catch (e) { return null; }
  }
  var ls = storage('localStorage');
  var ss = storage('sessionStorage');

  // ---- theme (same rule as JS/fog-account.js applySettings) ----
  var theme = 'dark';
  try {
    var s = JSON.parse((ls && ls.getItem(SETTINGS_KEY)) || '{}');
    if (s.theme === 'light') theme = 'light';
    else if (s.theme === 'system' && global.matchMedia && global.matchMedia('(prefers-color-scheme: light)').matches) theme = 'light';
  } catch (e) { /* default: dark */ }
  document.documentElement.setAttribute('data-theme', theme);

  // ---- first visit flag ----
  try { if (ls) ls.setItem(VISITED_KEY, '1'); } catch (e) { /* private mode */ }

  /** True when this browser keeps a Supabase sign-in that is still meant to be used (see "Remember me" in fog-account.js). */
  function hasSignIn() {
    if (!ls) return false;
    try {
      var token = Object.keys(ls).some(function (k) { return /^sb-.+-auth-token$/.test(k); });
      if (!token) return false;
      var browserSession = (ss && ss.getItem('fog_session_active') === '1') || /(?:^|;\s*)fog_session_active=1/.test(document.cookie);
      var ephemeralGone = ls.getItem('fog_session_ephemeral') === '1' && !browserSession;
      return !ephemeralGone;
    } catch (e) {
      return false;
    }
  }

  function apply() {
    var signedIn = hasSignIn();
    document.querySelectorAll('[data-fod-login]').forEach(function (a) {
      var next = a.getAttribute('data-fod-next');
      if (signedIn) {
        a.setAttribute('href', 'dashboard.html' + (next || '#campaigns'));
        if (!next && a.classList.contains('btn')) a.textContent = 'Open Dashboard';
      } else if (next) {
        a.setAttribute('href', 'Auth/login.html?next=' + encodeURIComponent(next));
      }
    });
    document.querySelectorAll('[data-fod-guest]').forEach(function (el) { el.hidden = signedIn; });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', apply);
  else apply();

  global.FodPublic = { hasSignIn: hasSignIn };
})(window);
