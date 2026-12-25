/**
 * Supporter cosmetics (owner, 2026-12-22; cosmetics only since 2026-12-24): two optional extras for anyone with the
 * cosmetics: a Supporter purchase on the Gold Coins page, ANY paid plan (included automatically), or an account the owner
 * marked by hand in public.supporters (FogAccount.hasCosmetics(); the server's private.has_cosmetics, migration
 * 20261225120000_tiers_supporter_cosmetics.sql). They add no Gold Coins and no other feature. Both are off until
 * switched on in Settings → Supporter cosmetics, and both are kept in this browser only (localStorage 'fod_perks').
 * Loaded by both shells (Pages/dashboard.html, Pages/campaign.html).
 * Styles: Styles/supporter.css. Light and Dark Mode (theme.css) are never changed: the look is added on top.
 *
 *  1. Dragon Attack: scorched ember accents (html[data-fod-dragon]) and a short shower of embers when a fight is won
 *     (pages/combat.js dispatches 'fod:combat-victory').
 *  2. Mimic Hunt: once in a while one ordinary, harmless button on the page is a Mimic. It breathes and twitches when the
 *     pointer is over it, and bites (with a growl, made with WebAudio, no sound file) when clicked; the button still does
 *     its job. One Mimic at a time; it is never a button that deletes, ends, saves, pays or signs out, never in a dialog,
 *     and never on Combat. A sitting (this browser tab) that lasts 30 minutes, or that the Dungeon Master closes with
 *     "End session" ('fod:session-ended'), without waking the Mimic is a win, told in a toast. It is a game only: the
 *     +100 Gold Coins a month it used to give is retired (claim_mimic_reward answers 'retired' since 20261225120000).
 *
 *   FogPerks.get() -> { dragon, mimic }      FogPerks.set(name, on)      FogPerks.isSupporter() (= has the cosmetics)
 *   FogPerks.bindSettings(root)  wires the Settings section (Pages/Dashboard/settings.html #perks-*)
 */
(function (global) {
  'use strict';

  var KEY = 'fod_perks';
  var MIMIC_KEY = 'fod_mimic';               // sessionStorage: this sitting's hunt
  var SITTING_MS = 30 * 60 * 1000;           // a sitting this long without a bite earns the reward
  var FIRST_DELAY = [60, 180];               // seconds before the first Mimic hides
  var NEXT_DELAY = [25, 70];                 // seconds before it hides again after the page changed
  var DANGER = /delete|remove|archive|end |end$|leave|sign out|log out|save|buy|pay|cancel|clear|reset|discard|publish|send|confirm|submit|upload|restore|undo/i;

  function read() {
    try { return Object.assign({ dragon: false, mimic: false }, JSON.parse(global.localStorage.getItem(KEY) || '{}')); } catch (e) { return { dragon: false, mimic: false }; }
  }
  function write(p) { try { global.localStorage.setItem(KEY, JSON.stringify({ dragon: !!p.dragon, mimic: !!p.mimic })); } catch (e) { /* storage blocked */ } }
  // Has the cosmetics (name kept for the callers): a Supporter purchase, any paid plan, or a hand-marked Supporter.
  function isSupporter() {
    var A = global.FogAccount;
    if (!A) return false;
    if (A.hasCosmetics) return !!A.hasCosmetics();
    return !!(A.getExtras && A.getExtras().supporter);
  }
  function reducedMotion() { return !!(global.matchMedia && global.matchMedia('(prefers-reduced-motion: reduce)').matches); }
  function rand(a, b) { return a + Math.random() * (b - a); }
  function toast(text, opts) { if (global.FodUI && global.FodUI.toast) global.FodUI.toast(text, opts || { kind: 'info' }); }

  // ---- 1. Dragon Attack ------------------------------------------------------------------------------------------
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

  // ---- 2. Mimic Hunt ---------------------------------------------------------------------------------------------
  function hunt() { try { return JSON.parse(global.sessionStorage.getItem(MIMIC_KEY) || 'null'); } catch (e) { return null; } }
  function saveHunt(h) { try { global.sessionStorage.setItem(MIMIC_KEY, JSON.stringify(h)); } catch (e) { /* storage blocked */ } }

  var running = false, placeTimer = null, checkTimer = null, observer = null, current = null, audio = null;

  function eligible() {
    if (/^#combat\b/.test(global.location.hash)) return [];
    var roots = ['#page-content', '#campaign-content'].map(function (s) { return document.querySelector(s); }).filter(Boolean);
    var list = [];
    roots.forEach(function (r) {
      r.querySelectorAll('button.btn-secondary, button.cv-link-btn, a.btn-secondary, button.btn-outline-crimson').forEach(function (b) {
        if (b.disabled || b.type === 'submit' || b.closest('dialog, form, [role="dialog"], .fod-toasts') || b.hasAttribute('data-fod-ok')) return;
        var t = (b.textContent || '').trim();
        if (!t || t.length > 40 || DANGER.test(t) || /danger/.test(b.className)) return;
        var r2 = b.getBoundingClientRect();
        if (!r2.width || !r2.height || b.offsetParent === null) return;
        list.push(b);
      });
    });
    return list;
  }

  function hide() {
    placeTimer = null;
    var h = hunt();
    if (!running || !h || h.bitten || (current && current.isConnected)) return;
    var list = eligible();
    if (!list.length) { placeTimer = setTimeout(hide, rand(NEXT_DELAY[0], NEXT_DELAY[1]) * 1000); return; }
    current = list[Math.floor(Math.random() * list.length)];
    current.classList.add('fod-mimic');
  }
  function schedule(range) {
    if (placeTimer || !running) return;
    placeTimer = setTimeout(hide, rand(range[0], range[1]) * 1000);
  }
  function release() {
    if (current) current.classList.remove('fod-mimic', 'is-biting');
    current = null;
  }

  function growl() {
    try {
      var AC = global.AudioContext || global.webkitAudioContext;
      if (!AC) return;
      audio = audio || new AC();
      var ctx = audio, now = ctx.currentTime;
      // a low, rough growl: two detuned saws through a low-pass filter, wobbling in pitch
      var out = ctx.createGain(); out.gain.setValueAtTime(0.0001, now); out.gain.exponentialRampToValueAtTime(0.35, now + 0.06); out.gain.exponentialRampToValueAtTime(0.0001, now + 0.9);
      var lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 520; lp.Q.value = 6;
      var lfo = ctx.createOscillator(); lfo.frequency.value = 23; var lfoGain = ctx.createGain(); lfoGain.gain.value = 14;
      lfo.connect(lfoGain);
      [72, 79].forEach(function (f) {
        var o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.setValueAtTime(f, now); o.frequency.exponentialRampToValueAtTime(f * 0.7, now + 0.9);
        lfoGain.connect(o.frequency); o.connect(lp); o.start(now); o.stop(now + 0.95);
      });
      // the snap of the bite: a short burst of noise
      var len = Math.floor(ctx.sampleRate * 0.08), buf = ctx.createBuffer(1, len, ctx.sampleRate), d = buf.getChannelData(0);
      for (var i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
      var snap = ctx.createBufferSource(); snap.buffer = buf; var sg = ctx.createGain(); sg.gain.value = 0.5;
      snap.connect(sg); sg.connect(ctx.destination); snap.start(now);
      lp.connect(out); out.connect(ctx.destination); lfo.start(now); lfo.stop(now + 0.95);
    } catch (e) { /* no sound: the bite still shows */ }
  }

  function onClick(e) {
    var m = e.target.closest && e.target.closest('.fod-mimic');
    if (!m || !running) return;
    var h = hunt() || {};
    h.bitten = true;
    saveHunt(h);
    growl();
    m.classList.add('is-biting');
    setTimeout(function () { if (current === m) release(); }, 1000);
    toast('A Mimic! It bit you. It hides again next time you open Fog of the Dragon.', { kind: 'info', tone: 'ember' });
    // the button's own action still happens (the click is not stopped)
  }

  // A sitting won against the Mimic: a toast, once per sitting. No Gold Coins (cosmetics only since 2026-12-24).
  function claim(why) {
    var h = hunt();
    if (!running || !h || h.bitten || h.claimed || !isSupporter()) return;
    h.claimed = true; // one win per sitting
    saveHunt(h);
    toast((why === 'session' ? 'Session over and the Mimic never woke' : 'Half an hour and the Mimic never caught you') + '. You outwitted it this time.', { kind: 'success', tone: 'ember' });
  }

  function check() {
    var h = hunt();
    if (h && !h.bitten && !h.claimed && Date.now() - h.started >= SITTING_MS) claim('time');
  }

  function startMimic() {
    if (running) return;
    running = true;
    var h = hunt();
    if (!h) { h = { started: Date.now(), bitten: false, claimed: false }; saveHunt(h); }
    if (h.bitten) return; // bitten this sitting: no more Mimics until the next one
    document.addEventListener('click', onClick, true);
    schedule(FIRST_DELAY);
    checkTimer = setInterval(check, 60 * 1000);
    // the page changes under it (SPA): when the Mimic's button is gone, it hides again a little later
    observer = new MutationObserver(function () { if (current && !current.isConnected) { current = null; schedule(NEXT_DELAY); } });
    ['#page-content', '#campaign-content'].forEach(function (s) { var el = document.querySelector(s); if (el) observer.observe(el, { childList: true, subtree: true }); });
  }
  function stopMimic() {
    if (!running) return;
    running = false;
    clearTimeout(placeTimer); placeTimer = null;
    clearInterval(checkTimer); checkTimer = null;
    if (observer) { observer.disconnect(); observer = null; }
    document.removeEventListener('click', onClick, true);
    release();
  }

  // ---- apply -------------------------------------------------------------------------------------------------------
  function apply() {
    var p = read(), sup = isSupporter();
    applyDragon(sup && p.dragon);
    if (sup && p.mimic) startMimic(); else stopMimic();
  }

  function set(name, on) {
    var p = read();
    if (name !== 'dragon' && name !== 'mimic') return;
    p[name] = !!on;
    write(p);
    apply();
  }

  /** Settings → Supporter cosmetics: the two switches, and how this sitting's Mimic Hunt is going. */
  function bindSettings(root) {
    var dragon = root.querySelector('#perks-dragon'), mimic = root.querySelector('#perks-mimic');
    var note = root.querySelector('#perks-note'), join = root.querySelector('#perks-join');
    if (!dragon || !mimic) return function () {};
    function draw() {
      var p = read(), sup = isSupporter();
      // Only accounts with the cosmetics see them: no teaser of locked extras for everyone else (owner, 2026-12-24).
      var sec = root.querySelector('#perks-section');
      if (sec) sec.hidden = !sup;
      dragon.checked = sup && p.dragon; mimic.checked = sup && p.mimic;
      dragon.disabled = mimic.disabled = !sup;
      if (join) { join.hidden = sup; join.href = 'dashboard.html#upgrade'; }
      if (note) {
        var h = hunt();
        note.textContent = !sup ? 'Supporter cosmetics come with any plan or a Supporter purchase on the Gold Coins page.'
          : h && h.bitten ? 'Mimic Hunt: a Mimic bit you this sitting. Try again next time you open Fog of the Dragon.'
          : h && h.claimed ? 'Mimic Hunt: you outwitted the Mimic this sitting.'
          : '';
        note.hidden = !note.textContent;
      }
    }
    var onChange = function (e) { if (e.target === dragon) set('dragon', dragon.checked); else if (e.target === mimic) set('mimic', mimic.checked); draw(); };
    root.addEventListener('change', onChange);
    global.addEventListener('fog:account', draw);
    draw();
    return function () { root.removeEventListener('change', onChange); global.removeEventListener('fog:account', draw); };
  }

  global.addEventListener('fog:account', apply);
  global.addEventListener('fod:combat-victory', embers);
  global.addEventListener('fod:session-ended', function () { var h = hunt(); if (h && Date.now() - h.started >= 10 * 60 * 1000) claim('session'); });
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', apply); else apply();

  global.FogPerks = { get: read, set: set, isSupporter: isSupporter, bindSettings: bindSettings, embers: embers };
})(window);
