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
 *  Battle effects (2026-12-27): three short moments in Combat, each under a second and a half, never in the way of a click:
 *    War horn        a band of dragon-fire light sweeps the top of the screen when a fight starts   ('fod:combat-start')
 *    Critical sparks a burst of gold sparks and a gold edge flash on a critical hit                 ('fod:combat-crit')
 *    Dragon's claim  three claw slashes across the screen when a foe falls to 0 hit points         ('fod:combat-foe-down')
 *  At most one effect at a time (a new one waits out the last), none with reduced motion.
 *
 *   FogPerks.get() -> { dragon, battle }      FogPerks.set(name, on)      FogPerks.isSupporter() (= has the cosmetics)
 *   FogPerks.bindSettings(root)  wires the Settings section (Pages/Dashboard/settings.html #perks-*)
 */
(function (global) {
  'use strict';

  var KEY = 'fod_perks';

  function read() {
    try { var o = JSON.parse(global.localStorage.getItem(KEY) || '{}'); return { dragon: o.dragon === true, battle: o.battle === true }; } catch (e) { return { dragon: false, battle: false }; }
  }
  function write(p) { try { global.localStorage.setItem(KEY, JSON.stringify({ dragon: !!p.dragon, battle: !!p.battle })); } catch (e) { /* storage blocked */ } }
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

  // ---- Battle effects ------------------------------------------------------------------------------------------
  var busyUntil = 0;
  function moment(cls, build, ms) {
    if (!isSupporter() || !read().battle || reducedMotion() || !document.body) return null;
    var now = Date.now();
    if (now < busyUntil) return null;
    busyUntil = now + ms;
    var box = document.createElement('div');
    box.className = 'fod-moment ' + cls;
    box.setAttribute('aria-hidden', 'true');
    if (build) build(box);
    document.body.appendChild(box);
    setTimeout(function () { box.remove(); }, ms);
    return box;
  }
  function warHorn() { moment('fod-warhorn', null, 1500); }
  function critSparks() {
    moment('fod-crit', function (box) {
      for (var i = 0; i < 22; i++) {
        var s = document.createElement('span');
        var ang = (i / 22) * Math.PI * 2 + rand(-0.12, 0.12), dist = rand(90, 210);
        s.style.setProperty('--dx', (Math.cos(ang) * dist).toFixed(0) + 'px');
        s.style.setProperty('--dy', (Math.sin(ang) * dist).toFixed(0) + 'px');
        s.style.setProperty('--t', rand(0, 0.12).toFixed(2) + 's');
        box.appendChild(s);
      }
    }, 1300);
  }
  function foeDown() {
    moment('fod-claim', function (box) {
      box.innerHTML = '<svg viewBox="0 0 100 60" preserveAspectRatio="none"><path pathLength="1" d="M18 8 L44 54"/><path pathLength="1" d="M34 4 L60 56"/><path pathLength="1" d="M50 6 L74 52"/></svg>';
    }, 1200);
  }

  // ---- apply -------------------------------------------------------------------------------------------------------
  function apply() {
    var p = read(), sup = isSupporter();
    applyDragon(sup && p.dragon);
  }

  function set(name, on) {
    var p = read();
    if (name !== 'dragon' && name !== 'battle') return;
    p[name] = !!on;
    write(p);
    apply();
  }

  /** Settings → Supporter cosmetics: the Dragon Attack and Battle effects switches. */
  function bindSettings(root) {
    var dragon = root.querySelector('#perks-dragon');
    var battle = root.querySelector('#perks-battle');
    var note = root.querySelector('#perks-note'), join = root.querySelector('#perks-join');
    if (!dragon) return function () {};
    function draw() {
      var p = read(), sup = isSupporter();
      // Only accounts with the cosmetics see them: no teaser of locked extras for everyone else (owner, 2026-12-24).
      var sec = root.querySelector('#perks-section');
      if (sec) sec.hidden = !sup;
      dragon.checked = sup && p.dragon;
      dragon.disabled = !sup;
      if (battle) { battle.checked = sup && p.battle; battle.disabled = !sup; }
      if (join) { join.hidden = sup; join.href = 'dashboard.html#upgrade'; }
      if (note) {
        note.textContent = sup ? '' : 'Supporter cosmetics come with any plan or a Supporter purchase on the Gold Coins page.';
        note.hidden = !note.textContent;
      }
    }
    var onChange = function (e) {
      if (e.target === dragon) { set('dragon', dragon.checked); draw(); }
      else if (battle && e.target === battle) { set('battle', battle.checked); draw(); if (battle.checked) warHorn(); } // a preview when switched on
    };
    root.addEventListener('change', onChange);
    global.addEventListener('fog:account', draw);
    draw();
    return function () { root.removeEventListener('change', onChange); global.removeEventListener('fog:account', draw); };
  }

  global.addEventListener('fog:account', apply);
  global.addEventListener('fod:combat-victory', embers);
  global.addEventListener('fod:combat-start', warHorn);
  global.addEventListener('fod:combat-crit', critSparks);
  global.addEventListener('fod:combat-foe-down', foeDown);
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', apply); else apply();

  global.FogPerks = { get: read, set: set, isSupporter: isSupporter, bindSettings: bindSettings, embers: embers, warHorn: warHorn, critSparks: critSparks, foeDown: foeDown };
})(window);
