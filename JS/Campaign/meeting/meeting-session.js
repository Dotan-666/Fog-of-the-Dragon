/**
 * Meeting in the Fog — the call session, owned by the campaign shell (one per page). It survives moving between sections;
 * only Leave, the DM closing the room, losing access or leaving the workspace ends it.
 *
 *   var s = FogMeetingSession.create(ctx, { data: FogCampaignData, media: FogMedia, provider: 'livekit' })
 *   s.state()        → { status, room, error, notice, participants, mic, cam, devices, audioShare, hearMusic }
 *                       status: 'idle' | 'joining' | 'connected' | 'reconnecting' | 'disconnected' | 'unavailable' | 'error'
 *                               | 'elsewhere' (this person's call runs in another tab of this browser; see meeting-handoff.js)
 *   s.subscribe(fn)  → unsubscribe
 *   s.join(roomId)   asks the server for a short-lived token (membership checked there), connects, then asks the
 *                    browser for the microphone (only now). Camera stays off until the person turns it on.
 *   s.join(roomId, { handoff: true })   the call moves here from another tab: the DM's player picks up the room's music
 *                    where it is before sharing resumes (otherwise an idle player here would stop it for everyone)
 *   s.leave()        disconnects, stops every track, tells the database
 *   s.handOff()      another tab takes the call over: stop following / sharing the music here, disconnect, tell the
 *                    database (before the other tab joins, so presence never shows the person twice) → 'elsewhere'
 *   s.markElsewhere(room) / s.endElsewhere(notice) / s.reset()   what the other tab reports (meeting-handoff.js)
 *   s.setBeforeJoin(fn)   async fn(roomId) awaited before joining (the hand-off asks other tabs to let go first)
 *   s.toggleMic() / s.toggleCam() / s.setDevice(kind, id) / s.refreshDevices()
 *   s.roomChanged(room)   the shell forwards Realtime room updates (closed → disconnect; music commands → players)
 *   s.setAudioShare(on)   DM: share the music player's state with the room (on by default when the DM joins; remembered)
 *   s.setHearMusic(on)    player: follow it or not · s.startMusic() after the browser blocked autoplay (needs a click)
 *   s.setMusicVolume(v)   this participant's own music volume (0-100)
 *   Players re-check the music position every 20 s and after a reconnect; late joiners get the room's current state.
 *   s.attachVideo(id, el) / s.attachAudio(container)   for the meeting UI
 *   s.destroy()      page is going away: disconnect and record the leave without waiting
 *   s.stayHere()     answers the "Still here?" prompt
 * Meeting time (state.allowance = { voiceLeftMinutes, videoLeftMinutes, videoAllowedMinutes, video, graceUntil, ended,
 * resetsOn, providerWarning }): the server meters the call every minute from what LiveKit reports (the browser only asks
 * it to, it never reports time). Voice is the campaign's time (its owner's plan); video is each person's own plan. No
 * video time of your own → your camera stays off (the token doesn't allow it anyway) and you don't receive cameras;
 * the campaign's voice time used up → the call ends after 10 minutes; the server ends it. Near the provider's monthly
 * limit a running call is only warned; new calls may be refused by plan priority (state.errorCode 'capacity'). Idle: 10 minutes alone or 20 minutes without anyone
 * speaking asks "Still here?"; no answer within 2 minutes leaves the call (the server also removes someone alone 15 min).
 */
(function (global) {
  'use strict';

  var HEARTBEAT_MS = 60000;
  var METER_MS = 60000;          // ask the server to meter the call (it reads LiveKit; at most every 20 s per room)
  var IDLE_CHECK_MS = 15000;
  var ALONE_MS = 10 * 60000, SILENT_MS = 20 * 60000, ANSWER_MS = 2 * 60000;
  var RESYNC_MS = 20000;       // players: re-check the DM's music position (drift, a missed update)
  var SHARE_PREF = 'fog_mf_share_music';
  function sharePref() { try { return global.localStorage.getItem(SHARE_PREF) !== '0'; } catch (e) { return true; } }
  function setSharePref(on) { try { global.localStorage.setItem(SHARE_PREF, on ? '1' : '0'); } catch (e) { /* preference only */ } }

  function create(ctx, deps) {
    deps = deps || {};
    var D = function () { return deps.data || global.FogCampaignData; };
    var M = function () { return deps.media || global.FogMedia; };
    var provider = deps.provider || 'livekit';
    var listeners = [];
    var adapter = null;
    var beat = null;
    var resync = null;
    var joinSeq = 0;
    var clockOffset = 0;
    var audioUnsub = null;
    var lastSent = null;
    var lastSeq = 0;
    var beforeJoin = null;
    var meter = null, idleTimer = null;
    var aloneSince = null, lastVoiceAt = 0, told = {};
    var S = { status: 'idle', room: null, error: '', notice: '', participants: [], mic: false, cam: false, devices: { audioinput: [], videoinput: [] }, audioShare: false, hearMusic: true, lastAudio: null, musicBlocked: false, musicVolume: null, pendingShare: false, allowance: null, idlePrompt: null, errorCode: '' };

    function emit() { var snap = state(); listeners.slice().forEach(function (fn) { try { fn(snap); } catch (e) { console.error(e); } }); }
    function set(patch) { Object.assign(S, patch); emit(); }
    function state() { return Object.assign({}, S, { participants: S.participants.slice(), devices: { audioinput: S.devices.audioinput.slice(), videoinput: S.devices.videoinput.slice() } }); }
    function inCall() { return S.status === 'connected' || S.status === 'reconnecting'; }
    function refreshParticipants() {
      if (!adapter) return;
      var list = adapter.getParticipants();
      if (list.some(function (p) { return p.speaking; })) lastVoiceAt = Date.now();
      aloneSince = list.length <= 1 ? (aloneSince || Date.now()) : null;
      set({ participants: list });
    }

    function stopTimers() {
      if (beat) { clearInterval(beat); beat = null; } if (resync) { clearInterval(resync); resync = null; } if (audioUnsub) { audioUnsub(); audioUnsub = null; }
      if (meter) { clearInterval(meter); meter = null; } if (idleTimer) { clearInterval(idleTimer); idleTimer = null; }
    }

    // ---- Meeting time (metered on the server) ----
    function minutesText(m) { m = Math.max(0, Math.floor(m || 0)); return m >= 60 ? Math.floor(m / 60) + ' h' + (m % 60 ? ' ' + (m % 60) + ' min' : '') : m + ' min'; }
    async function applyAllowance(a) {
      if (!a) return;
      set({ allowance: a });
      if (a.ended && inCall()) {
        await teardown('idle', a.graceUntil || told.grace ? 'This campaign\'s Meeting time for the month is used up, so the call ended.' : 'The call ended.', { skipLeave: true });
        return;
      }
      if (a.graceUntil && !told.grace) {
        told.grace = true;
        var left = Math.max(1, Math.round((new Date(a.graceUntil).getTime() - Date.now()) / 60000));
        set({ notice: 'This campaign\'s Meeting time for the month is used up. The call ends in about ' + left + ' minute' + (left === 1 ? '' : 's') + (a.resetsOn ? '; it resets on ' + a.resetsOn : '') + '.' });
      }
      if (adapter && adapter.setVideoAllowed) adapter.setVideoAllowed(a.video !== false);
      if (!a.video && !told.video && (S.cam || !a.videoAllowedMinutes)) {
        told.video = true;
        if (S.cam && adapter) {
          try { await adapter.publishCamera(false); } catch (e) { /* the server takes the camera away anyway */ }
          set({ cam: false });
        }
        if (!S.notice) set({ notice: noVideoText(a) });
      }
      if (a.providerWarning && !told.provider) {
        told.provider = true;
        set({ notice: 'Meeting in the Fog is close to this month\'s limit. This call continues, but new calls may not start until the 1st.' });
      }
      if (!a.graceUntil && a.voiceLeftMinutes > 0 && a.voiceLeftMinutes <= 10 && !told.low) {
        told.low = true;
        set({ notice: 'About ' + minutesText(a.voiceLeftMinutes) + ' of Meeting time left this month for this campaign.' });
      }
    }
    function noVideoText(a) {
      return a && a.videoAllowedMinutes > 0
        ? 'Your video time for this month is used up, so cameras are off for you. Voice continues.'
        : 'Your plan doesn\'t include video, so cameras are off for you. You hear everyone as usual.';
    }
    async function meterNow() {
      if (!S.room || !inCall() || !D().meterRoom) return;
      var r = await D().meterRoom(S.room.id);
      if (r && r.ok) applyAllowance(r.allowance);
    }

    // ---- "Still here?" ----
    function idleCheck() {
      if (!inCall()) return;
      var now = Date.now();
      if (S.idlePrompt) {
        if (now >= S.idlePrompt.deadline) { joinSeq++; teardown('idle', 'You left the call because nobody answered "Still here?".'); }
        return;
      }
      var alone = aloneSince && now - aloneSince >= ALONE_MS;
      var silent = lastVoiceAt && now - lastVoiceAt >= SILENT_MS;
      if (alone || silent) set({ idlePrompt: { reason: alone ? 'alone' : 'silent', deadline: now + ANSWER_MS } });
    }
    function stayHere() { aloneSince = S.participants.length <= 1 ? Date.now() : null; lastVoiceAt = Date.now(); set({ idlePrompt: null }); }

    async function teardown(status, notice, opts) {
      opts = opts || {};
      var room = S.room;
      stopTimers();
      var a = adapter;
      adapter = null;
      if (a) { try { await a.disconnect(); } catch (e) { /* already gone */ } }
      if (room && !opts.skipLeave) { try { await D().leaveRoom(room.id); } catch (e) { /* the heartbeat timeout covers it */ } }
      set({ status: status, notice: notice || '', error: opts.error || '', participants: [], mic: false, cam: false, audioShare: false, room: opts.keepRoom ? room : null, idlePrompt: null });
    }

    async function join(roomId, opts) {
      opts = opts || {};
      if (inCall() && S.room && S.room.id === roomId) return { ok: true };
      if (inCall() || S.status === 'joining') await teardown('idle');
      var my = ++joinSeq;
      var title = S.room && S.room.id === roomId && S.room.title ? S.room.title : 'Meeting in the Fog';
      set({ status: 'joining', error: '', errorCode: '', notice: '', pendingShare: false, musicBlocked: false, room: { id: roomId, title: title } });
      if (beforeJoin) { try { await beforeJoin(roomId); } catch (e) { /* another tab didn't answer: join anyway */ } }
      if (my !== joinSeq) return { ok: false };
      var tok = await D().joinRoom(roomId);
      if (my !== joinSeq) return { ok: false };
      if (!tok.ok) {
        if (tok.code === 'allowance' || tok.code === 'capacity') { set({ status: 'error', room: null, error: tok.message, errorCode: tok.code }); return { ok: false, code: tok.code, message: tok.message }; }
        var unavailable = tok.code === 'not_configured';
        set({ status: unavailable ? 'unavailable' : 'error', room: null, error: unavailable ? 'Video meetings aren\'t set up on the server yet. The site owner needs to add the LiveKit settings.' : tok.message });
        return { ok: false, message: tok.message };
      }
      try {
        adapter = M().create(provider);
        await adapter.connect(tok.url, tok.token, {
          onState: function (st, detail) {
            if (my !== joinSeq) return;
            if (st === 'reconnecting') set({ status: 'reconnecting', notice: 'Connection lost. Reconnecting…' });
            else if (st === 'connected') {
              var wasReconnecting = S.status === 'reconnecting';
              set({ status: 'connected', notice: '' }); refreshParticipants();
              if (wasReconnecting) resume();
            }
            else if (st === 'disconnected' && adapter && !(detail && detail.reason === 'left')) {
              teardown('disconnected', 'You were disconnected from Meeting in the Fog.', { keepRoom: true });
            }
          },
          onParticipants: function () { if (my === joinSeq) refreshParticipants(); },
          onDeviceError: function (kind, err) { set({ notice: M().explainDeviceError(kind === 'device' ? 'microphone' : kind, err) }); },
          onData: function () { /* soundboard events arrive here once that interface exists (FogMeetingEvents) */ },
        });
      } catch (e) {
        if (my !== joinSeq) return { ok: false };
        await teardown('error', '', { error: 'Could not connect to the call: ' + (e && e.message ? e.message : 'unknown error') + '.', skipLeave: false });
        return { ok: false };
      }
      if (my !== joinSeq) return { ok: false };
      set({ status: 'connected', room: tok.room || { id: roomId, title: 'Meeting in the Fog' }, allowance: tok.allowance || null, idlePrompt: null });
      told = {}; aloneSince = null; lastVoiceAt = Date.now();
      D().rememberSession && D().rememberSession();
      meter = setInterval(meterNow, METER_MS);
      idleTimer = setInterval(idleCheck, IDLE_CHECK_MS);
      beat = setInterval(async function () {
        if (!S.room) return;
        var h = await D().heartbeat(S.room.id);
        if (h.ok && h.stillOpen === false && inCall()) teardown('idle', 'The Dungeon Master closed the room.', { skipLeave: true });
      }, HEARTBEAT_MS);
      resync = setInterval(function () {
        if (!ctx.isDm && inCall() && S.hearMusic && !S.musicBlocked && S.lastAudio && S.lastAudio.playing) followMusic(S.lastAudio);
      }, RESYNC_MS);
      var off = await D().serverClockOffset();
      if (off && off.ok) clockOffset = off.offset;
      // Microphone: asked for now, because the person chose to join. Failure keeps them in the call, listening.
      try { set({ mic: !!(await adapter.publishMicrophone(true)) }); }
      catch (e) { set({ mic: false, notice: M().explainDeviceError('microphone', e) }); }
      refreshDevices();
      refreshParticipants();
      // Late joiner: apply the room's current music (players who follow it).
      var r = await D().getRoom(roomId);
      if (r.ok && my === joinSeq) roomChanged(r.room);
      // The call moved here from another tab: the DM's music moves with it (the player here starts where the room is).
      if (ctx.isDm && opts.handoff && my === joinSeq && sharePref() && r.ok && r.room.audioState && r.room.audioState.playing) {
        if (!(await adoptRoomMusic(r.room.audioState))) { applyAllowance(tok.allowance); return { ok: true }; } // blocked until a click: "Start the music" shares it then
      }
      // The DM shares their music by default (they can turn it off; the choice is remembered on this device).
      if (ctx.isDm && my === joinSeq && sharePref()) await setAudioShare(true, { auto: true });
      // Last, so the other join steps don't clear its warnings (low time, no video, ending soon).
      if (my === joinSeq) applyAllowance(tok.allowance);
      return { ok: true };
    }

    // After a reconnect: catch up with whatever changed while the connection was down.
    async function resume() {
      if (!S.room) return;
      var r = await D().getRoom(S.room.id);
      if (!r.ok) return;
      roomChanged(r.room);
      if (!ctx.isDm && S.hearMusic && S.lastAudio) followMusic(S.lastAudio);
    }

    async function leave() { joinSeq++; await teardown('idle', 'You left Meeting in the Fog.'); }

    /** DM, after a hand-off: play the room's current music here before sharing, so the room never hears a "stop". */
    async function adoptRoomMusic(st) {
      var player = await ensurePlayer();
      if (!player || !global.FogSharedAudio) return true;
      var op = await global.FogSharedAudio.apply(st, player, clockOffset);
      if (op !== 'failed') return true;
      S.lastAudio = st;
      var err = player.state().error || '';
      if (/allow audio/i.test(err)) set({ musicBlocked: true, pendingShare: true });
      else set({ notice: 'Your music' + (st.title ? ' ("' + st.title + '")' : '') + ' didn\'t move to this tab. Play it again here to share it.' });
      return false;
    }

    /** Stops this tab's local music when the call (and with it the music) moves to another tab: no music twice. */
    function stopLocalMusic() {
      var p = global.FogMusicPlayer;
      if (!p) return;
      var following = !ctx.isDm && S.hearMusic && S.lastAudio && S.lastAudio.playing;
      if (S.audioShare || following) { try { p.pause(); } catch (e) { /* nothing playing */ } }
    }

    async function handOff() {
      if (!inCall() && S.status !== 'joining') return false;
      joinSeq++;
      if (audioUnsub) { audioUnsub(); audioUnsub = null; } // stop sharing first, so pausing here sends nothing to the room
      stopLocalMusic();
      await teardown('elsewhere', '', { keepRoom: true });
      set({ lastAudio: null, musicBlocked: false, pendingShare: false });
      return true;
    }
    function markElsewhere(room) {
      if (inCall() || S.status === 'joining' || !room || !room.id) return;
      set({ status: 'elsewhere', room: { id: room.id, title: room.title || (S.room && S.room.id === room.id ? S.room.title : 'Meeting in the Fog') }, notice: '', error: '' });
    }
    function endElsewhere(notice) {
      if (S.status !== 'elsewhere') return;
      set({ status: 'disconnected', notice: notice || '' });
    }
    function reset() {
      if (inCall() || S.status === 'joining') return;
      set({ status: 'idle', room: null, notice: '', error: '' });
    }

    async function toggleMic() {
      if (!adapter || !inCall()) return;
      try { set({ mic: !!(await adapter.publishMicrophone(!S.mic)), notice: '' }); }
      catch (e) { set({ mic: false, notice: M().explainDeviceError('microphone', e) }); }
    }
    async function toggleCam() {
      if (!adapter || !inCall()) return;
      if (!S.cam && S.allowance && S.allowance.video === false) {
        set({ notice: S.allowance.videoLeftMinutes > 0 ? 'Video is off for this call.' : noVideoText(S.allowance) });
        return;
      }
      try { set({ cam: !!(await adapter.publishCamera(!S.cam)), notice: '' }); refreshDevices(); }
      catch (e) { set({ cam: false, notice: M().explainDeviceError('camera', e) }); }
    }
    async function refreshDevices() {
      if (!adapter) return;
      var a = await adapter.listDevices('audioinput');
      var v = await adapter.listDevices('videoinput');
      set({ devices: { audioinput: a, videoinput: v } });
    }
    async function setDevice(kind, id) {
      if (!adapter) return;
      try { await adapter.switchDevice(kind, id); set({ notice: '' }); }
      catch (e) { set({ notice: M().explainDeviceError(kind === 'videoinput' ? 'camera' : 'microphone', e) }); }
    }

    // ---- room updates from Realtime (forwarded by the shell) ----
    function roomChanged(room) {
      if (!room || !S.room || room.id !== S.room.id) return;
      if (room.status === 'closed' && inCall()) { teardown('idle', 'The Dungeon Master closed the room.', { skipLeave: true }); return; }
      S.room = Object.assign({}, S.room, { title: room.title || S.room.title });
      var st = room.audioState || {};
      if (!ctx.isDm && inCall() && S.hearMusic && st.seq && (!S.lastAudio || st.seq > S.lastAudio.seq)) {
        S.lastAudio = st;
        followMusic(st);
      }
      emit();
    }
    async function ensurePlayer() {
      if (!global.FogMusicPlayer && global.FogCampaignRouter && global.FogScriptSets) {
        try { await global.FogCampaignRouter.loadScripts(global.FogScriptSets.MUSIC); } catch (e) { return null; }
      }
      return global.FogMusicPlayer || null;
    }
    function musicVolumeNow() { try { return global.FogMusicStore ? global.FogMusicStore.prefs().musicVolume : null; } catch (e) { return null; } }
    async function followMusic(st) {
      var player = await ensurePlayer();
      if (!player || !global.FogSharedAudio) return;
      var op = await global.FogSharedAudio.apply(st, player, clockOffset);
      var patch = {};
      if (op === 'failed') {
        var err = (player.state().error || '');
        // The browser blocked sound until the person interacts with the page: offer a button (a click allows it).
        if (/allow audio/i.test(err)) patch.musicBlocked = true;
        else { patch.musicBlocked = false; patch.notice = 'The Dungeon Master\'s music' + (st.title ? ' ("' + st.title + '")' : '') + ' couldn\'t be played here: the track is missing or unavailable on this device.'; }
      } else if (S.musicBlocked) patch.musicBlocked = !!st.playing && !player.state().playing;
      if (S.musicVolume === null) patch.musicVolume = musicVolumeNow();
      set(patch);
    }
    /** A click on "Start the music" (a user gesture, so the browser allows sound). */
    function startMusic() {
      var share = S.pendingShare;
      set({ musicBlocked: false, pendingShare: false });
      if (!S.lastAudio) return Promise.resolve();
      return followMusic(S.lastAudio).then(function () {
        // DM after a hand-off: the music plays here now, so sharing resumes from this player
        if (share && ctx.isDm && inCall() && !S.musicBlocked) { S.lastAudio = null; return setAudioShare(true, { auto: true }); }
      });
    }
    /** Each participant's own music volume (0–100); it never changes anyone else's. */
    async function setMusicVolume(v) {
      var player = await ensurePlayer();
      if (!player) return;
      v = Math.max(0, Math.min(100, Math.round(Number(v) || 0)));
      player.setVolumes({ musicVolume: v });
      set({ musicVolume: v });
    }
    function setHearMusic(on) {
      set({ hearMusic: !!on });
      if (!on && global.FogMusicPlayer && S.lastAudio && S.lastAudio.playing) global.FogMusicPlayer.pause();
      if (on && S.lastAudio) followMusic(S.lastAudio);
    }

    // ---- DM: share the music player's state ----
    async function publishAudio(snap) {
      if (!S.room || !inCall() || !global.FogSharedAudio) return;
      var cmd = global.FogSharedAudio.fromPlayer(snap, lastSent);
      if (!cmd || global.FogSharedAudio.validate(cmd) && cmd.action !== 'stop') return;
      lastSeq = global.FogSharedAudio.nextSeq(lastSeq);
      var r = await D().setRoomAudio(S.room.id, lastSeq, cmd);
      if (r.ok) lastSent = Object.assign({}, cmd, { serverAt: new Date(Date.now() + clockOffset).toISOString() });
      else set({ notice: r.message });
    }
    async function setAudioShare(on, opts) {
      if (!ctx.isDm) return;
      if (!(opts && opts.auto)) setSharePref(!!on);
      if (audioUnsub) { audioUnsub(); audioUnsub = null; }
      if (on && !(await ensurePlayer())) { set({ audioShare: false, notice: 'The music player couldn\'t be loaded, so your music isn\'t shared.' }); return; }
      if (!inCall()) return;
      set({ audioShare: !!on, notice: '', musicVolume: S.musicVolume === null ? musicVolumeNow() : S.musicVolume });
      if (on) {
        lastSent = null;
        audioUnsub = global.FogMusicPlayer.subscribe(function (snap) { publishAudio(snap); });
        publishAudio(global.FogMusicPlayer.state());
      } else if (S.room) {
        lastSeq = global.FogSharedAudio.nextSeq(lastSeq);
        D().setRoomAudio(S.room.id, lastSeq, { action: 'stop', playing: false, position: 0 });
      }
    }

    function destroy() {
      joinSeq++;
      var room = S.room;
      stopTimers();
      if (adapter) { try { adapter.disconnect(); } catch (e) { /* page is closing */ } adapter = null; }
      if (room && inCall()) D().leaveRoomOnUnload(room.id);
      S.status = 'idle';
    }

    return {
      state: state,
      subscribe: function (fn) { listeners.push(fn); return function () { listeners = listeners.filter(function (x) { return x !== fn; }); }; },
      join: join, leave: leave, toggleMic: toggleMic, toggleCam: toggleCam, setDevice: setDevice, refreshDevices: refreshDevices,
      handOff: handOff, markElsewhere: markElsewhere, endElsewhere: endElsewhere, reset: reset,
      setBeforeJoin: function (fn) { beforeJoin = typeof fn === 'function' ? fn : null; },
      roomChanged: roomChanged, setAudioShare: setAudioShare, setHearMusic: setHearMusic, startMusic: startMusic, setMusicVolume: setMusicVolume, destroy: destroy, inCall: inCall,
      attachVideo: function (id, el) { return adapter ? adapter.attachVideo(id, el) : false; },
      attachAudio: function (container) { if (adapter && adapter.attachAudio) adapter.attachAudio(container); },
      startAudio: function () { return adapter && adapter.startAudio ? adapter.startAudio() : Promise.resolve(); },
      dismissNotice: function () { set({ notice: '' }); },
      stayHere: stayHere,
    };
  }

  global.FogMeetingSession = { create: create };
})(typeof window !== 'undefined' ? window : globalThis);
