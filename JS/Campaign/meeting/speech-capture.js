/**
 * Listening for "Clip That" (Web Speech API), at the table or in a call — only after Clip That is pressed (owner
 * decision D3, 2026-12-11): there is no rolling buffer and nothing starts by itself.
 *
 * Pressing Clip That calls capture(30): the microphone turns on, the browser's speech recognition turns what is said
 * NEXT into text (in Chrome and Edge the browser maker's speech service does that, so the audio goes to it; we never receive it), and after 30 seconds (or "Done") the microphone turns off again and the text is given
 * to the clip. Fog of the Dragon records and receives no audio; only the clip the person keeps is saved (FogClipThat).
 *
 *   FogSpeechCapture.init(ctx)            attach to the campaign
 *   FogSpeechCapture.capture(s, onText)   → { ok, done: Promise<{ text, problem }>, finish() } or { ok:false, message }
 *                                         onText(textSoFar) is called as words are recognised
 *   FogSpeechCapture.capturing()          true while a capture runs
 *   FogSpeechCapture.listening()          true while the microphone is on
 *   FogSpeechCapture.stop()               turn the microphone off (ends a capture)
 *   FogSpeechCapture.onChange(fn)         called when listening starts / stops or fails; returns an unsubscribe function
 *   FogSpeechCapture.isAvailable()        true if the browser supports speech recognition
 *   FogSpeechCapture.clip()               kept for older callers: opens Clip That
 *   FogSpeechCapture.destroy()            tear down
 */
(function (global) {
  'use strict';

  var SpeechRecognition = global.SpeechRecognition || global.webkitSpeechRecognition;
  var OLD_PREF = 'fog_clip_listen';   // the old "Listen" switch; removed so nothing restarts it
  var MAX_FAILS = 5;
  var ctx = null;
  var recognition = null;
  var buffer = [];
  var wanted = false;       // the person wants to listen (survives restarts of the recognizer)
  var active = false;       // the recognizer is running
  var problem = '';         // the last reason listening stopped by itself
  var restartTimer = null;
  var cap = null;           // the capture running: { since, interim, timer, resolve, onText }
  var failCount = 0;
  var listeners = [];

  function isAvailable() { return !!SpeechRecognition; }
  function notify() { listeners.slice().forEach(function (fn) { try { fn({ listening: wanted && active, wanted: wanted, problem: problem }); } catch (e) { /* a listener failed */ } }); }

  function lang() {
    var l = (global.navigator && global.navigator.language) || 'en-US';
    return /^[a-z]{2}(-[A-Z]{2})?$/.test(l) ? l : 'en-US';
  }

  function createRecognition() {
    var rec = new SpeechRecognition();
    rec.continuous = true;
    rec.interimResults = true;   // so "Done" keeps the words still being recognised
    rec.lang = lang();
    rec.onstart = function () { active = true; problem = ''; notify(); };
    rec.onresult = function (e) {
      failCount = 0;
      var interim = '';
      for (var i = e.resultIndex; i < e.results.length; i++) {
        var t = String(e.results[i][0].transcript || '').trim();
        if (e.results[i].isFinal) { if (t) buffer.push({ text: t, time: Date.now() }); }
        else interim += (interim ? ' ' : '') + t;
      }
      if (cap) { cap.interim = interim; if (cap.onText) { try { cap.onText(heard()); } catch (err) { /* the card went away */ } } }
    };
    rec.onerror = function (e) {
      if (e.error === 'not-allowed' || e.error === 'service-not-allowed') {
        wanted = false;
        problem = 'The microphone isn\'t allowed for this site, so Clip That can\'t listen. Allow it in the browser\'s site settings and try again.';
        return;
      }
      if (e.error === 'audio-capture') { failCount = MAX_FAILS; problem = 'No microphone was found.'; return; }
      if (e.error !== 'no-speech' && e.error !== 'aborted') failCount++;
    };
    rec.onend = function () {
      recognition = null;
      active = false;
      if (!wanted || failCount >= MAX_FAILS) {
        if (wanted && failCount >= MAX_FAILS && !problem) problem = 'Listening stopped after several errors. Press Clip That to try again.';
        wanted = wanted && failCount < MAX_FAILS;
        notify();
        if (cap && !wanted) finish();
        return;
      }
      // The browser ends recognition every so often: start again quietly while the person still wants to listen.
      var delay = failCount > 0 ? Math.min(failCount * 1000, 5000) : 250;
      restartTimer = setTimeout(function () { restartTimer = null; if (wanted) run(); }, delay);
    };
    return rec;
  }

  function run() {
    if (!SpeechRecognition || recognition) return;
    try {
      recognition = createRecognition();
      recognition.start();
    } catch (e) {
      recognition = null;
      active = false;
      problem = 'Listening couldn\'t start: ' + (e.message || 'unknown error') + '.';
      notify();
    }
  }

  function start() {
    if (!isAvailable()) return { ok: false, message: 'This browser can\'t turn speech into text. Chrome and Edge can; you can still type a clip.' };
    wanted = true; failCount = 0; problem = '';
    run();
    notify();
    return { ok: true };
  }

  function heard() {
    if (!cap) return '';
    var since = cap.since;
    return (buffer.filter(function (b) { return b.time >= since; }).map(function (b) { return b.text; }).join(' ') + ' ' + (cap.interim || '')).replace(/\s+/g, ' ').trim();
  }
  /** Listen to what is said next, for at most `seconds`; the microphone turns off by itself afterwards. */
  function capture(seconds, onText) {
    if (!isAvailable()) return { ok: false, message: 'This browser can\'t turn speech into text. Chrome and Edge can; you can still type a clip.' };
    if (cap) finish();
    buffer = [];
    var done = new Promise(function (resolve) {
      cap = { since: Date.now(), interim: '', resolve: resolve, onText: onText || null, timer: setTimeout(finish, Math.max(5, Math.min(seconds || 30, 60)) * 1000) };
    });
    var r = start();
    if (!r.ok) { finish(); return r; }
    if (!recognition && problem) finish();   // the recognizer couldn't start: the clip falls back to typing at once
    return { ok: true, done: done, finish: finish };
  }
  function finish() {
    if (!cap) return;
    var c = cap;
    var text = heard();
    cap = null;
    clearTimeout(c.timer);
    var why = problem;
    stop();
    buffer = [];
    c.resolve({ text: text, problem: why });
  }

  function stop() {
    wanted = false;
    if (restartTimer) { clearTimeout(restartTimer); restartTimer = null; }
    if (recognition) { try { recognition.abort(); } catch (e) { /* already stopped */ } recognition = null; }
    active = false;
    failCount = 0;
    notify();
  }

  function onChange(fn) {
    listeners.push(fn);
    return function () { listeners = listeners.filter(function (x) { return x !== fn; }); };
  }

  function init(c) {
    ctx = c;
    buffer = [];
    failCount = 0;
    try { global.localStorage.removeItem(OLD_PREF); } catch (e) { /* nothing stored */ }
  }

  function clip() { if (global.FogClipThat) global.FogClipThat.clip('meeting'); }

  function destroy() {
    if (cap) finish();
    stop();
    ctx = null;
    buffer = [];
    listeners = [];
  }

  global.FogSpeechCapture = {
    init: init, capture: capture, capturing: function () { return !!cap; }, stop: function () { if (cap) finish(); else stop(); },
    listening: function () { return wanted && active; }, wanted: function () { return wanted; },
    onChange: onChange, isAvailable: isAvailable, clip: clip, destroy: destroy, problem: function () { return problem; },
  };
})(typeof window !== 'undefined' ? window : globalThis);
