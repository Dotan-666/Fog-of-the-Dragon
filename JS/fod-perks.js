/**
 * Supporter cosmetics (owner, 2026-12-22; cosmetics only since 2026-12-24): an optional look for anyone with the
 * cosmetics: a Supporter purchase on the Gold Coins page, ANY paid plan (included automatically), or an account the owner
 * marked by hand in public.supporters (FogAccount.hasCosmetics(); the server's private.has_cosmetics, migration
 * 20261225120000_tiers_supporter_cosmetics.sql). It adds no Gold Coins and no other feature. It is off until switched
 * on in Settings → Supporter cosmetics, and kept in this browser only (localStorage 'fod_perks').
 * The level badge and titles live in JS/fog-account.js (SUPPORTER_TITLES, accountLabel).
 * Loaded by both shells (Pages/dashboard.html, Pages/campaign.html).
 * Styles: Styles/supporter.css. Light and Dark Mode (theme.css) are never changed: the look is added on top.
 *
 *  Dragon Attack: scorched ember accents (html[data-fod-dragon]) and a short shower of embers when a fight is won
 *  (pages/combat.js dispatches 'fod:combat-victory').
 *
 *   FogPerks.get() -> { dragon }      FogPerks.set(name, on)      FogPerks.isSupporter() (= has the cosmetics)
 *   FogPerks.bindSettings(root)  wires the Settings section (Pages/Dashboard/settings.html #perks-*)
 */
(function (global) {
  'use strict';

  var KEY = 'fod_perks';

  function read() {
    try { return { dragon: JSON.parse(global.localStorage.getItem(KEY) || '{}').dragon === true }; } catch (e) { return { dragon: false }; }
  }
  function write(p) { try { global.localStorage.setItem(KEY, JSON.stringify({ dragon: !!p.dragon })); } catch (e) { /* storage blocked */ } }
  // Has the cosmetics (name kept for the callers): a Supporter purchase, any paid plan, or a hand-marked Supporter.
  function isSupporter() {
    var A = global.FogAccount;
    if (!A) return false;
    if (A.hasCosmetics) return !!A.hasCosmetics();
    return !!(A.getExtras && A.getExtras().supporter);
  }
  function reducedMotion() { return !!(global.matchMedia && global.matchMedia('(prefers-reduced-motion: reduce)').matches); }
  function rand(a, b) { return a + Math.random() * (b - a); }

  // ---- Dragon Attack ------------------------------------------------------------------------------------------
  var scorch = null;
  function applyDragon(on) {
    document.documentElement.toggleAttribute('data-fod-dragon', on);
    if (on && !scorch) {
      scorch = document.createElement('div');
      scorch.className = 'fod-scorch';
      scorch.setAttribute('aria-hidden', 'true');
      document.body.appendChild(scorch);
    } else if (!on && scorch) { scorch.remove(); scorch = null; }
  }
  function embers() {
    if (!isSupporter() || !read().dragon || reducedMotion()) return;
    var box = document.createElement('div');
    box.className = 'fod-embers';
    box.setAttribute('aria-hidden', 'true');
    for (var i = 0; i < 34; i++) {
      var s = document.createElement('span');
      s.style.left = rand(2, 98).toFixed(1) + '%';
      s.style.setProperty('--x', rand(-60, 60).toFixed(0) + 'px');
      s.style.setProperty('--t', rand(0, 0.9).toFixed(2) + 's');
      s.style.setProperty('--d', rand(1.8, 3.2).toFixed(2) + 's');
      s.style.setProperty('--s', rand(0.6, 1.4).toFixed(2));
      box.appendChild(s);
    }
    document.body.appendChild(box);
    setTimeout(function () { box.remove(); }, 4400);
  }

  // ---- apply -------------------------------------------------------------------------------------------------------
  function apply() {
    var p = read(), sup = isSupporter();
    applyDragon(sup && p.dragon);
  }

  function set(name, on) {
    var p = read();
    if (name !== 'dragon') return;
    p[name] = !!on;
    write(p);
    apply();
  }

  /** Settings → Supporter cosmetics: the Dragon Attack switch. */
  function bindSettings(root) {
    var dragon = root.querySelector('#perks-dragon');
    var note = root.querySelector('#perks-note'), join = root.querySelector('#perks-join');
    if (!dragon) return function () {};
    function draw() {
      var p = read(), sup = isSupporter();
      // Only accounts with the cosmetics see them: no teaser of locked extras for everyone else (owner, 2026-12-24).
      var sec = root.querySelector('#perks-section');
      if (sec) sec.hidden = !sup;
      dragon.checked = sup && p.dragon;
      dragon.disabled = !sup;
      if (join) { join.hidden = sup; join.href = 'dashboard.html#upgrade'; }
      if (note) {
        note.textContent = sup ? '' : 'Supporter cosmetics come with any plan or a Supporter purchase on the Gold Coins page.';
        note.hidden = !note.textContent;
      }
    }
    var onChange = function (e) { if (e.target === dragon) { set('dragon', dragon.checked); draw(); } };
    root.addEventListener('change', onChange);
    global.addEventListener('fog:account', draw);
    draw();
    return function () { root.removeEventListener('change', onChange); global.removeEventListener('fog:account', draw); };
  }

  global.addEventListener('fog:account', apply);
  global.addEventListener('fod:combat-victory', embers);
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', apply); else apply();

  global.FogPerks = { get: read, set: set, isSupporter: isSupporter, bindSettings: bindSettings, embers: embers };
})(window);
