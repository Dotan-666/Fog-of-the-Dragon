/**
 * Meeting in the Fog — the call interface, mounted once by the campaign shell (so it stays while sections change).
 *
 *   FogMeetingUI.mount(ctx, session, { handoff, popout }) → { open(), minimize(), toggle(), isOpen(), destroy() }
 *
 * A panel (video tiles, names, microphone / camera / connection state, controls, participant list, device choice) that
 * can be minimised to a small dock. Tiles show the real camera picture or a placeholder; nothing is simulated. The DM
 * also gets "Close the room for everyone" and "Share my music".
 *
 * The window can be moved (title bar, or the Move handle with the arrow keys), resized (corner, or arrow keys) and set
 * to a quick size (Small, Medium, Large, Full screen) or back to its default place (meeting-window.js), and opened in a
 * tab of its own (meeting-handoff.js: the call moves there, this tab shows "The call is open in another tab" with
 * "Bring it back here"). On a phone the call fills the screen, so those controls aren't shown. In the pop-out tab
 * (opts.popout) the call fills the tab and can't be minimised.
 *
 * Everything that opens here closes the same ways (owner, 2026-12-05): its own button again, a click outside, Escape
 * (one layer at a time, focus back on what opened it), choosing an item, and moving to another section. Closing the
 * panel only minimises it: the call goes on in the dock.
 */
(function (global) {
  'use strict';

  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  var I = {
    mic: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 15a3 3 0 0 0 3-3V6a3 3 0 0 0-6 0v6a3 3 0 0 0 3 3z"/><path d="M19 11a7 7 0 0 1-14 0M12 18v3"/></svg>',
    micOff: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 9.3V6a3 3 0 0 0-5.7-1.3M9 9v3a3 3 0 0 0 5.1 2.1M19 11a7 7 0 0 1-1.2 3.9M5 11a7 7 0 0 0 11 5.7M12 18v3M3 3l18 18"/></svg>',
    cam: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="2" y="6" width="14" height="12" rx="2"/><path d="M16 10l6-3v10l-6-3z"/></svg>',
    camOff: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M16 16v1a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2h1M9 5h5a2 2 0 0 1 2 2v3l6-3v10M3 3l18 18"/></svg>',
    people: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="9" cy="8" r="3.5"/><path d="M2 20a7 7 0 0 1 14 0M16 4.5a3.5 3.5 0 0 1 0 7M22 20a6 6 0 0 0-4-5.6"/></svg>',
    leave: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 15c3-3 15-3 18 0l-2 3-4-1v-3a10 10 0 0 0-6 0v3l-4 1z"/></svg>',
    min: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14"/></svg>',
    max: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/></svg>',
    grip: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3v18M3 12h18M12 3l-3 3M12 3l3 3M12 21l-3-3M12 21l3-3M3 12l3-3M3 12l3 3M21 12l-3-3M21 12l-3 3"/></svg>',
    layout: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 9h18M13 13h5v4h-5z"/></svg>',
    popout: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/></svg>',
    gear: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/></svg>',
  };
  var STATUS = { joining: 'Connecting…', connected: 'Connected', reconnecting: 'Reconnecting…', disconnected: 'Disconnected', unavailable: 'Not set up', error: 'Couldn\'t connect', elsewhere: 'In another tab', idle: '' };
  var SIZE_LABELS = [['small', 'Small'], ['medium', 'Medium'], ['large', 'Large'], ['full', 'Full screen']];
  var QUALITY = { excellent: 'Excellent connection', good: 'Good connection', poor: 'Weak connection', lost: 'Connection lost', unknown: '' };

  function mount(ctx, session, opts) {
    opts = opts || {};
    var popout = !!opts.popout;
    var handoff = opts.handoff || null;
    var panelOpen = popout; // the pop-out tab is the call: always shown
    var showPeople = false;
    var showDevices = false;
    var showWin = false;    // the window size menu
    var lastRoom = null;    // the pop-out tab offers to rejoin it after Leave
    var tiles = Object.create(null);
    var returnFocus = null;   // what opened the panel, to give focus back on Escape
    var justOpened = false;   // the click that opened the panel is still being dispatched (not an "outside" click)

    var wrap = document.createElement('div');
    wrap.className = 'mf-root';
    wrap.innerHTML =
      '<section class="mf-panel' + (popout ? ' is-popout' : '') + '" id="mf-panel" role="dialog" aria-modal="false" aria-labelledby="mf-title" hidden>' +
        '<header class="mf-head">' +
          '<button type="button" class="mf-icon mf-move" aria-label="Move the call window (arrow keys; Shift for bigger steps)" title="Drag the title bar to move the window, or focus here and use the arrow keys">' + I.grip + '</button>' +
          '<div class="mf-head-text"><h2 class="mf-title" id="mf-title">Meeting in the Fog</h2><p class="mf-sub"><span class="mf-status" id="mf-status"></span> · <span id="mf-count"></span><span class="mf-time" id="mf-time"></span></p></div>' +
          '<div class="mf-head-actions">' +
            '<button type="button" class="mf-icon mf-win-only" data-mf="window" aria-haspopup="true" aria-controls="mf-winmenu" aria-expanded="false" aria-label="Window size and position" title="Window size">' + I.layout + '</button>' +
            '<button type="button" class="mf-icon" data-mf="popout" aria-label="Open the call in a new tab" title="Open in a new tab" hidden>' + I.popout + '</button>' +
            (popout ? '' : '<button type="button" class="mf-icon" data-mf="minimize" aria-label="Minimise the call (it keeps going)" title="Minimise">' + I.min + '</button>') +
          '</div></header>' +
        '<div class="mf-winmenu" id="mf-winmenu" role="group" aria-label="Window size and position" hidden>' +
          SIZE_LABELS.map(function (x) { return '<button type="button" class="mf-winmenu-item" data-mf="size" data-size="' + x[0] + '" aria-pressed="false">' + x[1] + '</button>'; }).join('') +
          '<span class="mf-winmenu-sep" aria-hidden="true"></span>' +
          '<button type="button" class="mf-winmenu-item" data-mf="win-reset">Reset position and size</button>' +
        '</div>' +
        '<p class="mf-notice" id="mf-notice" role="status" hidden></p>' +
        '<div class="mf-body"><div class="mf-grid" id="mf-grid" aria-label="Video"></div><aside class="mf-people" id="mf-people" hidden aria-label="People in the call"></aside></div>' +
        '<div class="mf-devices" id="mf-devices" hidden></div>' +
        '<footer class="mf-controls" id="mf-controls"></footer>' +
        '<div class="mf-audio" id="mf-audio" aria-hidden="true"></div>' +
        '<button type="button" class="mf-resize mf-win-only" aria-label="Resize the call window (arrow keys; Shift for bigger steps)" title="Drag to resize, or focus here and use the arrow keys"></button>' +
      '</section>' +
      '<div class="mf-dock" id="mf-dock" role="region" aria-label="Meeting in the Fog" hidden></div>';
    document.body.appendChild(wrap);
    var $ = function (s) { return wrap.querySelector(s); };

    // Moving and resizing (not on a phone, not in the pop-out tab, where the call fills the screen).
    var win = global.FogMeetingWindow ? global.FogMeetingWindow.attach($('#mf-panel'), {
      disabled: popout, dragArea: $('.mf-head'), moveHandle: $('.mf-move'), resizeHandle: $('.mf-resize'),
      onChange: function () { syncWindow(); },
    }) : null;
    function syncWindow() {
      var panel = $('#mf-panel');
      var can = !!(win && win.enabled());
      panel.classList.toggle('mf-can-move', can);
      if (!can && showWin) showWin = false;
      var size = win ? win.size() : 'medium';
      wrap.querySelectorAll('[data-mf="size"]').forEach(function (b) { b.setAttribute('aria-pressed', String(b.getAttribute('data-size') === size)); });
      $('#mf-winmenu').hidden = !showWin;
      $('[data-mf="window"]').setAttribute('aria-expanded', String(showWin));
      $('.mf-move').disabled = size === 'full';
    }
    // Narrow windows: buttons show their icons only, and the People list goes under the video.
    if (global.ResizeObserver) {
      var ro = new global.ResizeObserver(function (entries) {
        var w = entries[0].contentRect.width;
        var panel = $('#mf-panel');
        panel.classList.toggle('is-compact', w > 0 && w < 700);
        panel.classList.toggle('is-narrow', w > 0 && w < 560);
      });
      ro.observe($('#mf-panel'));
      // The pop-out tab: the meeting drawers stop above the call's controls row (Leave stays reachable).
      if (popout) {
        var roc = new global.ResizeObserver(function () { document.documentElement.style.setProperty('--mf-controls-h', $('#mf-controls').offsetHeight + 'px'); });
        roc.observe($('#mf-controls'));
      } else {
        new global.ResizeObserver(placeTools).observe($('#mf-controls'));
      }
    }
    /* In a normal tab the meeting tools (Combat, Music, Bestiary, Map) float just above the call window's controls row,
       centred on the window wherever it was moved, so they never cover Mute, Start video, Devices or People. */
    function placeTools() {
      if (popout) return;
      var de = document.documentElement, panel = $('#mf-panel');
      if (panel.hidden) { de.style.removeProperty('--mf-tools-bottom'); de.style.removeProperty('--mf-tools-left'); return; }
      var c = $('#mf-controls').getBoundingClientRect(), r = panel.getBoundingClientRect();
      if (!c.height) return;
      var half = 170, vw = global.innerWidth || de.clientWidth;
      de.style.setProperty('--mf-tools-bottom', Math.max(8, Math.round((global.innerHeight || de.clientHeight) - c.top + 8)) + 'px');
      de.style.setProperty('--mf-tools-left', Math.round(Math.min(Math.max(r.left + r.width / 2, half), Math.max(half, vw - half))) + 'px');
    }
    if (!popout) {
      global.addEventListener('resize', placeTools);
      if (global.MutationObserver) new global.MutationObserver(placeTools).observe($('#mf-panel'), { attributes: true, attributeFilter: ['style', 'hidden', 'class'] });
    }
    var phone = global.matchMedia ? global.matchMedia('(max-width: 720px)') : null;

    function initials(n) { return String(n || '?').trim().split(/\s+/).slice(0, 2).map(function (w) { return w.charAt(0).toUpperCase(); }).join('') || '?'; }

    function drawTiles(st) {
      var grid = $('#mf-grid');
      var seen = {};
      var waiting = grid.querySelector('.mf-empty');
      if (waiting && st.participants.length) waiting.remove();
      st.participants.forEach(function (p) {
        seen[p.id] = true;
        var t = tiles[p.id];
        if (!t) {
          t = document.createElement('figure');
          t.className = 'mf-tile';
          t.setAttribute('data-pid', p.id);
          t.innerHTML = '<video autoplay playsinline muted></video><div class="mf-ph" aria-hidden="true"><span></span></div><figcaption><span class="mf-name"></span><span class="mf-flags"></span></figcaption>';
          grid.appendChild(t);
          tiles[p.id] = t;
        }
        var v = t.querySelector('video');
        var attached = p.hasVideo && session.attachVideo(p.id, v);
        t.classList.toggle('has-video', !!attached);
        t.classList.toggle('is-speaking', !!p.speaking);
        t.classList.toggle('is-local', !!p.isLocal);
        t.querySelector('.mf-ph span').textContent = initials(p.name);
        t.querySelector('.mf-name').textContent = p.name + (p.isLocal ? ' (you)' : '') + (p.role === 'dm' ? ' · DM' : '');
        t.querySelector('.mf-flags').innerHTML = (p.micOn ? '' : '<span class="mf-flag" title="Microphone off">' + I.micOff + '<span class="cw-visually-hidden">Microphone off</span></span>') +
          (p.camOn ? '' : '<span class="mf-flag" title="Camera off">' + I.camOff + '<span class="cw-visually-hidden">Camera off</span></span>') +
          (p.quality === 'poor' || p.quality === 'lost' ? '<span class="mf-flag is-warn" title="' + esc(QUALITY[p.quality]) + '">!<span class="cw-visually-hidden">' + esc(QUALITY[p.quality]) + '</span></span>' : '');
      });
      Object.keys(tiles).forEach(function (id) { if (!seen[id]) { tiles[id].remove(); delete tiles[id]; } });
      grid.setAttribute('data-count', String(Math.min(st.participants.length, 9)));
      if (!st.participants.length) grid.innerHTML = st.status === 'joining' ? '<p class="mf-empty">Connecting to the call…</p>' : '';
    }

    function drawPeople(st) {
      var el = $('#mf-people');
      el.hidden = !showPeople;
      if (!showPeople) return;
      el.innerHTML = '<h3>In the call (' + st.participants.length + ')</h3><ul>' + st.participants.map(function (p) {
        return '<li><span class="mf-dot' + (p.speaking ? ' is-on' : '') + '"></span><span>' + esc(p.name) + (p.isLocal ? ' (you)' : '') + (p.role === 'dm' ? ' <em>DM</em>' : '') + '</span>' +
          '<span class="mf-li-flags">' + (p.micOn ? I.mic : I.micOff) + (p.camOn ? I.cam : I.camOff) + '</span></li>';
      }).join('') + '</ul>';
    }

    function drawDevices(st) {
      var el = $('#mf-devices');
      el.hidden = !showDevices;
      if (!showDevices) return;
      var sel = function (kind, label, list) {
        return '<label class="mf-field"><span>' + label + '</span><select data-mf-device="' + kind + '"' + (list.length ? '' : ' disabled') + '>' +
          (list.length ? list.map(function (d) { return '<option value="' + esc(d.deviceId) + '">' + esc(d.label) + '</option>'; }).join('') : '<option>None found</option>') + '</select></label>';
      };
      el.innerHTML = sel('audioinput', 'Microphone', st.devices.audioinput) + sel('videoinput', 'Camera', st.devices.videoinput) +
        '<p class="mf-fine">Device names appear after you allow the microphone or camera.</p>';
    }

    function drawControls(st) {
      var live = st.status === 'connected' || st.status === 'reconnecting';
      if (st.status === 'elsewhere' || (popout && !live && st.status !== 'joining')) {
        // Not in the call in this tab: only the ways back in (and out of the pop-out tab).
        $('#mf-controls').innerHTML =
          (st.status === 'elsewhere' ? '<button type="button" class="mf-btn is-primary" data-mf="bring-back"' + (handoff ? '' : ' disabled') + '><span>' + (popout ? 'Continue the call here' : 'Bring it back here') + '</span></button>'
            : (st.room || (popout && lastRoom)) ? '<button type="button" class="mf-btn is-primary" data-mf="rejoin"><span>Rejoin the call</span></button>' : '') +
          '<span class="mf-spacer"></span>' +
          (popout ? '<button type="button" class="mf-btn" data-mf="close-tab"><span>Close this tab</span></button>' : '<button type="button" class="mf-btn" data-mf="minimize"><span>Close</span></button>');
        return;
      }
      $('#mf-controls').innerHTML =
        '<button type="button" class="mf-btn' + (st.mic ? '' : ' is-off') + '" data-mf="mic" aria-pressed="' + st.mic + '"' + (live ? '' : ' disabled') + '>' + (st.mic ? I.mic : I.micOff) + '<span>' + (st.mic ? 'Mute' : 'Unmute') + '</span></button>' +
        '<button type="button" class="mf-btn' + (st.cam ? '' : ' is-off') + '" data-mf="cam" aria-pressed="' + st.cam + '"' + (live && !noVideo(st) ? '' : ' disabled') + (noVideo(st) ? ' title="No video time left this month for this campaign (or its plan has none). Voice works as usual."' : '') + '>' + (st.cam ? I.cam : I.camOff) + '<span>' + (st.cam ? 'Stop video' : noVideo(st) ? 'No video' : 'Start video') + '</span></button>' +
        '<button type="button" class="mf-btn" data-mf="devices" aria-controls="mf-devices" aria-expanded="' + showDevices + '"' + (live ? '' : ' disabled') + '>' + I.gear + '<span>Devices</span></button>' +
        '<button type="button" class="mf-btn" data-mf="people" aria-controls="mf-people" aria-expanded="' + showPeople + '">' + I.people + '<span>People</span></button>' +
        (ctx.isDm ? '<label class="mf-switch"><input type="checkbox" data-mf="share-music"' + (st.audioShare ? ' checked' : '') + (live ? '' : ' disabled') + '> Share my music</label>'
          : '<label class="mf-switch"><input type="checkbox" data-mf="hear-music"' + (st.hearMusic ? ' checked' : '') + '> Hear the DM\'s music</label>') +
        ((st.musicBlocked && st.hearMusic && !ctx.isDm) || (st.musicBlocked && st.pendingShare && ctx.isDm) ? '<button type="button" class="mf-btn" data-mf="start-music"><span>▶ Start the music</span></button>' : '') +
        (st.musicVolume !== null && st.musicVolume !== undefined ? '<label class="mf-switch mf-vol"><span>Music</span><input type="range" min="0" max="100" step="5" value="' + st.musicVolume + '" data-mf="music-volume" aria-label="My music volume"></label>' : '') +
        '<button type="button" class="mf-btn" data-mf="clip-that" title="Clip this moment into the Logbook (Alt+C)" aria-keyshortcuts="Alt+C"><span>Clip That</span></button>' +
        listenButton() +
        '<span class="mf-spacer"></span>' +
        (ctx.isDm && st.room ? '<button type="button" class="mf-btn is-danger-outline" data-mf="close-room"' + (live ? '' : ' disabled') + '><span>Close room</span></button>' : '') +
        (live || st.status === 'joining' ? '<button type="button" class="mf-btn is-danger" data-mf="leave">' + I.leave + '<span>Leave</span></button>'
          : '<button type="button" class="mf-btn" data-mf="minimize"><span>Close</span></button>');
    }

    // Listen (Clip That's speech-to-text on this device): the Clip That dock steps aside while the call window is open, and
    // the call's own tab can't be minimised, so the call offers the same switch. Shown only where the browser can do it.
    var speechUnsub = null;
    var listenAsked = false; // Listen was switched on from the call and hasn't started yet
    function listenButton() {
      var S = global.FogSpeechCapture;
      if (!S || !S.isAvailable || !S.isAvailable()) return '';
      if (!speechUnsub && S.onChange) speechUnsub = S.onChange(function (ev) {
        // Listening asked for here stopped by itself (microphone blocked, no speech service…): say why, once.
        if (listenAsked && ev && !ev.wanted && ev.problem) { listenAsked = false; if (global.FogCampaignUI) global.FogCampaignUI.notice(ev.problem, 'error'); }
        else if (ev && ev.listening) listenAsked = false;
        if (panelOpen) drawControls(session.state());
      });
      var on = S.listening(), wanted = S.wanted ? S.wanted() : on;
      return '<button type="button" class="mf-btn mf-listen' + (on ? ' is-on' : '') + '" data-mf="listen" aria-pressed="' + !!wanted + '" title="' +
        (on ? 'Listening: the last 30 seconds can be clipped. Nothing is recorded or uploaded. Click to stop.' : 'Listen, so a clip can catch the last 30 seconds of what was said (speech to text on this device).') + '"><span>' +
        (on ? 'Listening' : wanted ? 'Starting…' : 'Listen') + '</span></button>';
    }

    /** No camera for this call: the campaign owner's plan has no video time, or it is used up this month. */
    function noVideo(st) { return !!(st.allowance && st.allowance.video === false && !st.cam); }
    function timeLeft(st) {
      var a = st.allowance;
      if (!a || !(st.status === 'connected' || st.status === 'reconnecting')) return '';
      var f = function (m) { m = Math.max(0, Math.floor(m || 0)); return m >= 60 ? Math.floor(m / 60) + ' h' + (m % 60 ? ' ' + (m % 60) + ' min' : '') : m + ' min'; };
      return ' · ' + f(a.voiceLeftMinutes) + ' left' + (a.videoLeftMinutes > 0 ? ' (' + f(a.videoLeftMinutes) + ' video)' : '');
    }

    function drawDock(st) {
      var dock = $('#mf-dock');
      var live = st.status === 'connected' || st.status === 'reconnecting' || st.status === 'joining';
      var away = (st.status === 'elsewhere' || st.status === 'disconnected') && !!st.room; // the call is in another tab, or its tab was closed
      dock.hidden = !(live || away) || panelOpen || popout;
      if (dock.hidden) return;
      if (away) {
        dock.innerHTML = '<span class="mf-live" aria-hidden="true"></span>' +
          '<button type="button" class="mf-dock-title" data-mf="open" title="Open the call window">' + esc(st.room.title || 'Meeting in the Fog') + '<small>' + (st.status === 'elsewhere' ? 'Open in another tab' : 'Not connected') + '</small></button>' +
          (st.status === 'elsewhere' ? '<button type="button" class="mf-btn mf-dock-btn" data-mf="bring-back"' + (handoff ? '' : ' disabled') + '>Bring it back here</button>'
            : '<button type="button" class="mf-btn mf-dock-btn" data-mf="rejoin">Rejoin</button><button type="button" class="mf-icon" data-mf="dismiss" aria-label="Dismiss">&times;</button>');
        return;
      }
      dock.innerHTML = '<span class="mf-live' + (st.status === 'connected' ? ' is-on' : '') + '" aria-hidden="true"></span>' +
        '<button type="button" class="mf-dock-title" data-mf="open" title="Open the call">' + esc(st.room ? st.room.title : 'Meeting in the Fog') + '<small>' + esc(STATUS[st.status]) + ' · ' + st.participants.length + ' in the call</small></button>' +
        '<button type="button" class="mf-icon' + (st.mic ? '' : ' is-off') + '" data-mf="mic" aria-label="' + (st.mic ? 'Mute' : 'Unmute') + '">' + (st.mic ? I.mic : I.micOff) + '</button>' +
        '<button type="button" class="mf-icon' + (st.cam ? '' : ' is-off') + '" data-mf="cam" aria-label="' + (st.cam ? 'Stop video' : noVideo(st) ? 'No video time left' : 'Start video') + '"' + (noVideo(st) && !st.cam ? ' disabled' : '') + '>' + (st.cam ? I.cam : I.camOff) + '</button>' +
        '<button type="button" class="mf-icon" data-mf="open" aria-label="Open the call">' + I.max + '</button>' +
        '<button type="button" class="mf-icon is-danger" data-mf="leave" aria-label="Leave the call">' + I.leave + '</button>';
    }

    function draw(st) {
      if (st.room) lastRoom = st.room;
      else if (/closed the room/.test(st.notice || '')) lastRoom = null; // the DM closed it: nothing to rejoin
      var panel = $('#mf-panel');
      panel.hidden = !panelOpen;
      document.documentElement.classList.toggle('mf-panel-open', panelOpen);
      if (panelOpen) {
        $('#mf-title').textContent = st.room ? st.room.title : 'Meeting in the Fog';
        var s = $('#mf-status');
        s.textContent = STATUS[st.status] || '';
        s.className = 'mf-status is-' + st.status;
        $('#mf-count').textContent = st.participants.length === 1 ? '1 person' : st.participants.length + ' people';
        $('#mf-count').previousSibling.textContent = st.status === 'elsewhere' || (popout && st.status === 'idle') ? '' : ' · '; // no head count when not in the call here
        if (st.status === 'elsewhere' || (popout && st.status === 'idle')) $('#mf-count').textContent = '';
        var tl = $('#mf-time');
        tl.textContent = timeLeft(st);
        tl.title = st.allowance ? 'This campaign\'s Meeting time this month (paid by the Dungeon Master\'s plan)' + (st.allowance.resetsOn ? '; it resets on ' + st.allowance.resetsOn : '') + '.' : '';
        var n = $('#mf-notice');
        if (st.idlePrompt && (st.status === 'connected' || st.status === 'reconnecting')) {
          n.hidden = false;
          n.className = 'mf-notice is-prompt';
          n.innerHTML = esc(st.idlePrompt.reason === 'alone' ? 'You\'ve been alone in the call for 10 minutes. Still here?' : 'Nobody has spoken for 20 minutes. Still here?') +
            ' <button type="button" class="mf-link" data-mf="stay">I\'m still here</button> <button type="button" class="mf-link" data-mf="leave">Leave</button>';
        } else {
        var msg = st.error || st.notice || (st.musicBlocked && st.hearMusic && !ctx.isDm ? 'Your browser paused the Dungeon Master\'s music until you allow sound: press "Start the music".' : '') ||
          (st.musicBlocked && st.pendingShare && ctx.isDm ? 'Your browser paused your music in this tab until you allow sound: press "Start the music" to keep sharing it.' : '') ||
          (st.status === 'elsewhere' ? (popout ? 'The call moved back to another tab. You can close this tab.' : 'The call is open in another tab, so you aren\'t connected here.') : '') ||
          (handoff && handoff.opening() && (st.status === 'connected' || st.status === 'reconnecting') ? 'Opening the call in a new tab… It moves there as soon as that tab is ready.' : '') ||
          (popout && st.status === 'idle' ? 'You\'re not in the call in this tab.' : '');
        n.hidden = !msg;
        n.className = 'mf-notice' + (st.error ? ' is-error' : '');
        n.innerHTML = msg ? esc(msg) + (st.status === 'disconnected' && st.room && !popout ? ' <button type="button" class="mf-link" data-mf="rejoin">Reconnect</button>' : '') : '';
        }
        var po = $('[data-mf="popout"]');
        po.hidden = popout || !handoff || !handoff.supported || !(st.status === 'connected' || st.status === 'reconnecting') || !!(phone && phone.matches);
        po.disabled = !!(handoff && handoff.opening());
        syncWindow();
        drawTiles(st);
        drawPeople(st);
        drawDevices(st);
        drawControls(st);
        session.attachAudio($('#mf-audio'));
      } else if (st.status === 'connected' || st.status === 'reconnecting') {
        session.attachAudio($('#mf-audio')); // voices keep playing while minimised
      }
      drawDock(st);
    }

    // ---- opening and closing ----------------------------------------------------------------------------------------
    function focusable(el) { return el && el !== document.body && document.contains(el) && typeof el.focus === 'function' && !el.disabled && el.getClientRects().length > 0; }
    function setPanel(open) {
      if (popout && !open) return; // the pop-out tab is the call
      if (open === panelOpen) return;
      if (open) {
        returnFocus = document.activeElement;
        justOpened = true;
        setTimeout(function () { justOpened = false; }, 0);
      } else {
        showDevices = false; showPeople = false; showWin = false;
      }
      panelOpen = open;
      draw(session.state());
      if (open && win) win.apply();
      if (open) { var mn = $('#mf-panel .mf-head [data-mf="minimize"]') || $('#mf-panel .mf-head [data-mf="popout"]:not([hidden])'); if (mn) mn.focus({ preventScroll: true }); }
      if (ctx.emit) ctx.emit('meeting-panel', open);
    }
    /** After Escape: back to what opened the panel, or the dock / campaign bar button that opens it again. */
    function restoreFocus() {
      var el = focusable(returnFocus) && !wrap.contains(returnFocus) ? returnFocus : $('#mf-dock [data-mf="open"]');
      if (!focusable(el)) el = document.querySelector('#cw-cbar-live [data-live]');
      returnFocus = null;
      if (focusable(el)) el.focus({ preventScroll: true });
    }
    function closePopovers(focusWhich) {
      if (!showDevices && !showPeople && !showWin) return false;
      showDevices = false; showPeople = false; showWin = false;
      draw(session.state());
      if (focusWhich) { var t = $('#mf-panel [data-mf="' + focusWhich + '"]'); if (t) t.focus({ preventScroll: true }); }
      return true;
    }

    async function onClick(e) {
      // A click anywhere in the panel outside the Devices strip / People list (and their buttons) closes them.
      var redraw = false;
      if (showDevices && !e.target.closest('#mf-devices, [data-mf="devices"]')) { showDevices = false; redraw = true; }
      if (showPeople && !e.target.closest('#mf-people, [data-mf="people"]')) { showPeople = false; redraw = true; }
      if (showWin && !e.target.closest('#mf-winmenu, [data-mf="window"]')) { showWin = false; redraw = true; }
      var b = e.target.closest('[data-mf]');
      if (!b || b.tagName === 'INPUT') { if (redraw) draw(session.state()); return; }
      var a = b.getAttribute('data-mf');
      var st = session.state();
      if (a === 'minimize') { if (st.status !== 'connected' && st.status !== 'reconnecting' && st.status !== 'joining') session.dismissNotice(); setPanel(false); return; }
      else if (a === 'open') { setPanel(true); return; }
      else if (a === 'window') { showWin = !showWin; syncWindow(); return; }
      else if (a === 'size' && win) { win.setSize(b.getAttribute('data-size')); closePopovers('window'); return; }   // choosing an item closes the menu
      else if (a === 'win-reset' && win) { win.reset(); closePopovers('window'); return; }
      else if (a === 'popout' && handoff) { handoff.popOut(); }
      else if (a === 'bring-back' && handoff) { setPanel(true); await handoff.bringBack(); }
      else if (a === 'dismiss') { session.reset(); return; }
      else if (a === 'close-tab') {
        global.close();
        // A tab the browser won't let a page close (opened by hand): say so instead of doing nothing.
        setTimeout(function () { if (global.FogCampaignUI) global.FogCampaignUI.notice('Your browser didn\'t let the page close this tab. Close it from the tab bar.', 'info'); }, 400);
        return;
      }
      else if (a === 'mic') await session.toggleMic();
      else if (a === 'cam') await session.toggleCam();
      else if (a === 'stay') session.stayHere();
      else if (a === 'people') showPeople = !showPeople;
      else if (a === 'devices') { showDevices = !showDevices; if (showDevices) session.refreshDevices(); }
      else if (a === 'leave') { setPanel(false); await session.leave(); }
      else if (a === 'rejoin' && (st.room || lastRoom)) { setPanel(true); session.join((st.room || lastRoom).id); }
      else if (a === 'clip-that') {
        if (global.FogClipThat) global.FogClipThat.clip('meeting', { trigger: b });
        else if (global.FogCampaignUI) global.FogCampaignUI.notice('Clip That is still loading. Try again in a moment.', 'error');
      }
      else if (a === 'start-music') await session.startMusic();
      else if (a === 'listen' && global.FogSpeechCapture) {
        var S = global.FogSpeechCapture;
        if (S.wanted && S.wanted()) { listenAsked = false; S.stop(); }
        else { listenAsked = true; var lr = S.start(); if (lr && !lr.ok) { listenAsked = false; if (global.FogCampaignUI) global.FogCampaignUI.notice(lr.message, 'error'); } }
      }
      else if (a === 'close-room') {
        var ok = global.FogCampaignUI && global.FogCampaignUI.confirm ? await global.FogCampaignUI.confirm({ title: 'Close the room for everyone?', message: 'Everyone is disconnected. You can open a new room later.', confirmLabel: 'Close room', danger: true }) : global.confirm('Close the room for everyone?');
        if (!ok) return;
        var r = await global.FogCampaignData.closeRoom(st.room.id);
        if (!r.ok) { if (global.FogCampaignUI) global.FogCampaignUI.notice(r.message, 'error'); return; }
        lastRoom = null; // a closed room can't be rejoined
        setPanel(false);
        await session.leave();
        ctx.emit('meeting-room', null);
      }
      draw(session.state());
    }
    function onChange(e) {
      var t = e.target;
      if (t.matches('[data-mf-device]')) { session.setDevice(t.getAttribute('data-mf-device'), t.value); closePopovers('devices'); } // choosing an item closes the strip
      else if (t.matches('[data-mf="share-music"]')) session.setAudioShare(t.checked);
      else if (t.matches('[data-mf="hear-music"]')) session.setHearMusic(t.checked);
      else if (t.matches('[data-mf="music-volume"]')) session.setMusicVolume(t.value);
    }
    // Escape closes one layer at a time: the Devices strip / People list first, then the panel (the call goes on).
    // A layer above (the clip card, a confirmation dialog) handles its own Escape first.
    function onKey(e) {
      if (e.key !== 'Escape' || e.defaultPrevented || !panelOpen || document.querySelector('dialog[open]')) return;
      if (closePopovers(showWin ? 'window' : showDevices ? 'devices' : 'people')) { e.preventDefault(); return; }
      if (popout) return; // the pop-out tab is the call: Escape is left to the drawers
      e.preventDefault();
      setPanel(false);
      restoreFocus();
    }
    // A click outside the panel minimises it. Other floating parts of the call (the dock, the meeting tools, the clip
    // card, notices, dialogs) and the buttons that open the panel don't count as outside. Listened for in the capture
    // phase, so a page that stops a click from bubbling can't keep the panel open (and the opening click, which arrives
    // here before the panel is open, is never mistaken for an outside one).
    var KEEP = '.ct-root, .cw-notices, dialog, .mp-bar, .mp-panel, #cw-cbar-live, [data-fog]';
    function onDocClick(e) {
      if (!panelOpen || justOpened || popout) return;
      var t = e.target;
      if (!t || !t.closest || !document.contains(t) || wrap.contains(t) || t.closest(KEEP)) return;
      setPanel(false);
    }
    function onRoute() { if (panelOpen) setPanel(false); }

    wrap.addEventListener('click', onClick);
    wrap.addEventListener('change', onChange);
    document.addEventListener('keydown', onKey);
    document.addEventListener('click', onDocClick, true);
    global.addEventListener('hashchange', onRoute);
    var unsub = session.subscribe(function (st) {
      if (st.status === 'joining' && !panelOpen) { returnFocus = document.activeElement; panelOpen = true; if (ctx.emit) ctx.emit('meeting-panel', true); if (win) win.apply(); }
      draw(st);
    });
    var unsubHandoff = handoff ? handoff.subscribe(function () { draw(session.state()); }) : function () {};
    var onPhone = function () { draw(session.state()); };
    if (phone && phone.addEventListener) phone.addEventListener('change', onPhone);
    draw(session.state());
    if (win) win.apply();

    return {
      open: function () { setPanel(true); },
      minimize: function () { setPanel(false); },
      toggle: function () { setPanel(!panelOpen); },
      isOpen: function () { return panelOpen; },
      destroy: function () { unsub(); unsubHandoff(); if (win) win.destroy(); if (ro) ro.disconnect(); if (roc) roc.disconnect(); if (speechUnsub) speechUnsub(); if (phone && phone.removeEventListener) phone.removeEventListener('change', onPhone); document.removeEventListener('keydown', onKey); document.removeEventListener('click', onDocClick, true); global.removeEventListener('hashchange', onRoute); wrap.remove(); },
    };
  }

  global.FogMeetingUI = { mount: mount };
})(typeof window !== 'undefined' ? window : globalThis);
