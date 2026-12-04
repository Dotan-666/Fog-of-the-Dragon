/**
 * Listening for "Clip That": a rolling transcript of the last 60 seconds (Web Speech API), at the table or in a call.
 *
 * Nothing is recorded or sent anywhere: the browser's speech recognition turns speech into text, the last 60 seconds of
 * text stay in memory on this device, and only a clip the person makes is saved (FogClipThat). Listening is a choice
 * (the microphone permission and the "Listen" switch); it is remembered per browser and starts again by itself when a
 * Meeting in the Fog call connects, if it was on.
 *
 *   FogSpeechCapture.init(ctx)          attach to the campaign (and its call, when there is one)
 *   FogSpeechCapture.start() / stop()   listen / stop listening (start asks for the microphone)
 *   FogSpeechCapture.listening()        true while listening
 *   FogSpeechCapture.recent(seconds)    the text heard in the last `seconds` (default 30), '' when nothing
 *   FogSpeechCapture.onChange(fn)       called when listening starts / stops or fails; returns an unsubscribe function
 *   FogSpeechCapture.isAvailable()      true if the browser supports speech recognition
 *   FogSpeechCapture.clip()             kept for older callers: opens Clip That
 *   FogSpeechCapture.destroy()          tear down
 */
(function (global) {
  'use strict';

  var SpeechRecognition = global.SpeechRecognition || global.webkitSpeechRecognition;
  var PREF = 'fog_clip_listen';
  var BUFFER_SECONDS = 60;
  var MAX_FAILS = 5;
  var ctx = null;
  var recognition = null;
  var buffer = [];
  var wanted = false;       // the person wants to listen (survives restarts of the recognizer)
  var active = false;       // the recognizer is running
  var problem = '';         // the last reason listening stopped by itself
  var unsub = null;
  var restartTimer = null;
  var failCount = 0;
  var listeners = [];

  function isAvailable() { return !!SpeechRecognition; }
  function pref() { try { return global.localStorage.getItem(PREF) === '1'; } catch (e) { return false; } }
  function setPref(on) { try { global.localStorage.setItem(PREF, on ? '1' : '0'); } catch (e) { /* preference only */ } }
  function notify() { listeners.slice().forEach(function (fn) { try { fn({ listening: wanted && active, wanted: wanted, problem: problem }); } catch (e) { /* a listener failed */ } }); }

  function lang() {
    var l = (global.navigator && global.navigator.language) || 'en-US';
    return /^[a-z]{2}(-[A-Z]{2})?$/.test(l) ? l : 'en-US';
  }

  function createRecognition() {
    var rec = new SpeechRecognition();
    rec.continuous = true;
    rec.interimResults = false;
    rec.lang = lang();
    rec.onstart = function () { active = true; problem = ''; notify(); };
    rec.onresult = function (e) {
      failCount = 0;
      for (var i = e.resultIndex; i < e.results.length; i++) {
        if (e.results[i].isFinal) {
          var t = String(e.results[i][0].transcript || '').trim();
          if (t) buffer.push({ text: t, time: Date.now() });
        }
      }
      var cutoff = Date.now() - BUFFER_SECONDS * 1000;
      buffer = buffer.filter(function (b) { return b.time >= cutoff; });
    };
    rec.onerror = function (e) {
      if (e.error === 'not-allowed' || e.error === 'service-not-allowed') {
        wanted = false; setPref(false);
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
        if (wanted && failCount >= MAX_FAILS && !problem) problem = 'Listening stopped after several errors. Press Listen to try again.';
        wanted = wanted && failCount < MAX_FAILS;
        notify();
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
    setPref(true);
    run();
    notify();
    return { ok: true };
  }

  function stop(keepPref) {
    wanted = false;
    if (!keepPref) setPref(false);
    if (restartTimer) { clearTimeout(restartTimer); restartTimer = null; }
    if (recognition) { try { recognition.abort(); } catch (e) { /* already stopped */ } recognition = null; }
    active = false;
    failCount = 0;
    notify();
  }

  function recent(seconds) {
    var cutoff = Date.now() - (seconds || 30) * 1000;
    return buffer.filter(function (b) { return b.time >= cutoff; }).map(function (b) { return b.text; }).join(' ').replace(/\s+/g, ' ').trim();
  }

  function onChange(fn) {
    listeners.push(fn);
    return function () { listeners = listeners.filter(function (x) { return x !== fn; }); };
  }

  function meetingLive() {
    if (!ctx || !ctx.meeting) return false;
    var st = ctx.meeting.state();
    return st.status === 'connected' || st.status === 'reconnecting';
  }
  // A call that connects starts listening again for someone who had it on; the call ending doesn't stop it (the table goes on).
  function onMeetingChange() { if (meetingLive() && pref() && !wanted) start(); }

  function init(c) {
    ctx = c;
    buffer = [];
    failCount = 0;
    if (!isAvailable()) return;
    if (ctx.meeting && ctx.meeting.subscribe) { unsub = ctx.meeting.subscribe(onMeetingChange); onMeetingChange(); }
  }

  function clip() { if (global.FogClipThat) global.FogClipThat.clip('meeting'); }

  function destroy() {
    stop(true);
    if (unsub) unsub();
    unsub = null;
    ctx = null;
    buffer = [];
    listeners = [];
  }

  global.FogSpeechCapture = {
    init: init, start: start, stop: function () { stop(false); }, listening: function () { return wanted && active; }, wanted: function () { return wanted; },
    recent: recent, onChange: onChange, isAvailable: isAvailable, clip: clip, destroy: destroy, problem: function () { return problem; },
  };
})(typeof window !== 'undefined' ? window : globalThis);
