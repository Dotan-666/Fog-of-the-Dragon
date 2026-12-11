/**
 * Meeting in the Fog — one call per person per browser: moving the call to its own tab and back.
 *
 *   var h = FogMeetingHandoff.create(ctx, session, { popout: false })
 *   h.supported           false without BroadcastChannel (then the pop-out isn't offered)
 *   h.popOut()            opens the call in its own tab (campaign.html?c=<id>&meeting=1&room=<room id>); that tab takes
 *                         the call over and this one lets go. Must be called from a click (pop-up blockers).
 *   h.bringBack()         takes the call back into this tab (the other tab lets go and closes itself if it can)
 *   h.opening()           true while waiting for a new tab to take over
 *   h.subscribe(fn)       fn() when opening() changes
 *   h.destroy()
 *
 * How the hand-over works (tabs of the same browser talk over a BroadcastChannel named after the campaign; nothing
 * goes to the server that a normal join or leave wouldn't send):
 *   1. A tab about to join (the pop-out on load, or "Bring it back here") sends `claim`. The session waits for this
 *      (FogMeetingSession.setBeforeJoin) before it asks the server for a token.
 *   2. A tab that is in the call answers `releasing`, stops its music, disconnects from the media server and records the
 *      leave in the database (FogMeetingSession.handOff), then answers `released`. Its window shows "The call is open in
 *      another tab" with "Bring it back here". Tabs that aren't in the call stay quiet.
 *   3. The claiming tab joins once every tab that answered `releasing` has said `released` (or after a short wait when
 *      nobody answered), so the person is never connected twice: no double audio, no echo, no duplicate presence.
 *   4. It sends `joined`; other tabs of this campaign show the call as being elsewhere. `left` (Leave, the DM closed the
 *      room) clears that; `closed` (the tab holding the call was closed or reloaded) turns it into "The tab with the call
 *      was closed" with Rejoin.
 * A tab that opens later asks `hello`; the tab holding the call answers `here`.
 */
(function (global) {
  'use strict';

  var ANSWER_MS = 450;    // how long a claim waits for a tab in the call to answer
  var RELEASE_MS = 6000;  // how long it waits for that tab to finish letting go
  var OPEN_MS = 20000;    // how long "Opening in a new tab…" waits for the new tab to take over

  function uid() { return (global.crypto && global.crypto.randomUUID) ? global.crypto.randomUUID() : String(Date.now()) + Math.random().toString(16).slice(2); }

  function create(ctx, session, opts) {
    opts = opts || {};
    var supported = typeof global.BroadcastChannel === 'function';
    var me = uid();
    var listeners = [];
    var openTimer = null;
    var holder = null;       // { tab, roomId } the tab we know holds the call (when it isn't this one)
    var holding = false;     // this tab is in the call (or joining it)
    var waits = Object.create(null); // nonce → { pending: {tab: true}, answered, done }
    var ch = null;

    function emit() { listeners.slice().forEach(function (fn) { try { fn(); } catch (e) { console.error(e); } }); }
    function post(msg) { if (ch) { try { ch.postMessage(Object.assign({ from: me }, msg)); } catch (e) { /* channel closed */ } } }
    function live(st) { return st.status === 'connected' || st.status === 'reconnecting' || st.status === 'joining'; }
    function setOpening(on) {
      if (openTimer) { clearTimeout(openTimer); openTimer = null; }
      if (on) openTimer = setTimeout(function () { openTimer = null; emit(); }, OPEN_MS);
      emit();
    }

    /** Asks every other tab to let go of the call; resolves when they have (or nobody is holding it). */
    function claim(roomId) {
      if (!ch) return Promise.resolve();
      var nonce = uid();
      return new Promise(function (resolve) {
        var w = waits[nonce] = { pending: Object.create(null), answered: false };
        function finish() { if (!waits[nonce]) return; delete waits[nonce]; clearTimeout(w.t1); clearTimeout(w.t2); resolve(); }
        w.finish = finish;
        w.t1 = setTimeout(function () { if (!w.answered) finish(); }, ANSWER_MS);
        w.t2 = setTimeout(finish, RELEASE_MS);
        post({ t: 'claim', nonce: nonce, roomId: roomId });
      });
    }

    async function onMessage(e) {
      var m = e.data;
      if (!m || m.from === me || typeof m.t !== 'string') return;
      var st = session.state();
      if (m.t === 'claim') {
        if (openTimer) setOpening(false); // the new tab arrived
        holder = { tab: m.from, roomId: m.roomId };
        if (live(st)) {
          post({ t: 'releasing', to: m.from, nonce: m.nonce });
          await session.handOff();
          post({ t: 'released', to: m.from, nonce: m.nonce });
          if (opts.popout) setTimeout(function () { try { global.close(); } catch (err) { /* not ours to close: the panel says so */ } }, 300);
        } else if (st.status === 'disconnected' && st.room && st.room.id === m.roomId) {
          session.markElsewhere(st.room);
        }
      } else if (m.t === 'releasing' && m.to === me && waits[m.nonce]) {
        waits[m.nonce].answered = true;
        waits[m.nonce].pending[m.from] = true;
      } else if (m.t === 'released' && m.to === me && waits[m.nonce]) {
        var w = waits[m.nonce];
        delete w.pending[m.from];
        if (!Object.keys(w.pending).length) w.finish();
      } else if (m.t === 'joined' || m.t === 'here') {
        if (m.t === 'here' && m.to !== me) return;
        holder = { tab: m.from, roomId: m.roomId };
        if (!live(st)) session.markElsewhere({ id: m.roomId, title: m.title });
      } else if (m.t === 'hello') {
        if (holding && st.room) post({ t: 'here', to: m.from, roomId: st.room.id, title: st.room.title });
      } else if (m.t === 'left' || m.t === 'closed') {
        if (!holder || holder.tab !== m.from) return;
        holder = null;
        if (st.status !== 'elsewhere') return;
        if (m.t === 'left') session.reset();
        else session.endElsewhere('The tab with the call was closed, so you\'re no longer in the call.');
      }
    }

    var prev = session.state().status;
    var unsub = session.subscribe(function (st) {
      var was = prev;
      prev = st.status;
      var now = live(st);
      if (now && st.status === 'connected' && was !== 'connected' && was !== 'reconnecting' && st.room) { holder = null; post({ t: 'joined', roomId: st.room.id, title: st.room.title }); }
      if (holding && !now && st.status !== 'elsewhere') post({ t: 'left' });
      holding = now;
    });

    function onHide() {
      if (holding) post({ t: 'closed' });
      holding = false;
    }

    if (supported) {
      ch = new global.BroadcastChannel('fog-meeting:' + ctx.id);
      ch.onmessage = onMessage;
      session.setBeforeJoin(claim);
      global.addEventListener('pagehide', onHide);
      post({ t: 'hello' });
    }

    /** The address of the call's own tab: this page's address (so the same sign-in and campaign checks run) with
     *  meeting=1 and the room, without the section. */
    function popoutUrl(roomId) {
      var u = new URL(global.location.href);
      u.searchParams.set('meeting', '1');
      u.searchParams.set('room', roomId);
      u.hash = '';
      return u.href;
    }

    function popOut() {
      var st = session.state();
      if (!supported || !st.room || !live(st)) return false;
      var w = global.open(popoutUrl(st.room.id), 'fog-meeting-' + ctx.id);
      if (!w) {
        if (global.FogCampaignUI) global.FogCampaignUI.notice('Your browser blocked the new tab. Allow pop-ups for this site, then try again. You\'re still in the call here.', 'error');
        return false;
      }
      setOpening(true);
      return true;
    }

    function bringBack() {
      var st = session.state();
      if (!st.room) return Promise.resolve({ ok: false });
      return session.join(st.room.id, { handoff: true });
    }

    return {
      supported: supported,
      popout: !!opts.popout,
      popOut: popOut,
      bringBack: bringBack,
      popoutUrl: popoutUrl,
      opening: function () { return !!openTimer; },
      subscribe: function (fn) { listeners.push(fn); return function () { listeners = listeners.filter(function (x) { return x !== fn; }); }; },
      destroy: function () {
        unsub();
        if (openTimer) clearTimeout(openTimer);
        global.removeEventListener('pagehide', onHide);
        session.setBeforeJoin(null);
        if (ch) { ch.close(); ch = null; }
      },
    };
  }

  global.FogMeetingHandoff = { create: create };
})(typeof window !== 'undefined' ? window : globalThis);
