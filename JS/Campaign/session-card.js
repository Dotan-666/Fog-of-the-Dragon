/**
 * Overview → "Next session" card (Dungeon Master only).
 *
 *   FogSessionCard.mount(host, ctx) → cleanup
 *
 * Nothing is created when the page loads: a session starts only when the DM presses "Start session". There is at most one
 * active session per campaign (the database enforces it; Start returns the one already running), so a second press, another
 * tab or a reload continues it instead of duplicating it.
 *
 * It shows: the session number, the next scheduled meeting and who said Yes to it, where the adventure stands, and the
 * way in (one tap, 2026-12-22):
 *   - Start session      → starts it, notes who is at the table (the players who answered Yes to the next meeting, kept in
 *                          the session's notes as details.attendees) and opens Combat (with "← Back to the Overview")
 *   - Continue in Combat → back to the fight; "Open the adventure" when it has a place to open
 *   - End session        → closes it and drafts the recap (FogSessionRecap: today's date, who was at the table, the
 *                          battles), with a button straight to that draft in the Logbook
 */
(function (global) {
  'use strict';

  var D = function () { return global.FogCampaignData; };
  var UI = function () { return global.FogCampaignUI; };
  function esc(s) { return UI().esc(s); }
  function when(iso) { try { return new Date(iso).toLocaleString(undefined, { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }); } catch (e) { return ''; } }

  function sectionTitle(adv, id) {
    if (!adv || !id) return null;
    for (var i = 0; i < adv.content.chapters.length; i++) {
      var ch = adv.content.chapters[i];
      for (var j = 0; j < ch.sections.length; j++) if (ch.sections[j].id === id) return ch.title + ' › ' + ch.sections[j].title;
    }
    return null;
  }
  function encounterName(adv, id) {
    var e = adv && id ? (adv.content.encounters || []).find(function (x) { return x.id === id; }) : null;
    return e ? e.name : null;
  }

  /** The players who answered Yes to a meeting: [{ userId, name }] (the character's name when they have one). */
  function attendeesOf(meeting, ctx) {
    if (!meeting || !meeting.rsvps) return [];
    var roster = (ctx.campaign && ctx.campaign.roster) || [];
    return meeting.rsvps.filter(function (r) { return r.response === 'yes'; }).map(function (r) {
      var m = roster.find(function (x) { return x.userId === r.userId; });
      return m && m.role !== 'owner' ? { userId: r.userId, name: m.characterName || m.displayName } : null;
    }).filter(Boolean);
  }

  /** Keeps who is at the table in the session's notes (details.attendees), without touching what is written there. */
  async function saveAttendees(ctx, sessionId, people) {
    if (!people.length || !D().getSessionNotes || !D().saveSessionNotes) return;
    var cur = await D().getSessionNotes(sessionId);
    if (!cur.ok) return;
    var details = Object.assign({}, cur.notes.details || {});
    if (details.attendees && details.attendees.length) return; // already noted (the session was started elsewhere)
    details.attendees = people.map(function (p) { return p.userId; });
    await D().saveSessionNotes(ctx.id, sessionId, cur.notes.notes, details);
  }

  function mount(host, ctx) {
    if (!ctx.isDm) { host.hidden = true; return function () {}; }
    var alive = true, busy = false;
    var st = { loaded: false, sessions: [], notSetUp: false, error: '', next: null, progress: null, adv: null };

    function active() { return st.sessions.find(function (s) { return s.status === 'active'; }) || null; }
    function last() { return st.sessions.find(function (s) { return s.status === 'ended'; }) || null; }
    function position() {
      var a = active();
      var sec = (a && a.position && a.position.sectionId) || (st.progress && st.progress.currentSection) || null;
      return { sectionId: sec, encounterId: a && a.position ? a.position.encounterId : null };
    }

    function draw() {
      if (!alive) return;
      if (!st.loaded) { host.innerHTML = '<section class="cw-card cw-session-card"><p class="cw-loading" role="status">Checking the next session…</p></section>'; return; }
      if (st.notSetUp) { host.innerHTML = '<section class="cw-card cw-session-card"><h3 class="cw-card-title">Sessions</h3><p class="cw-muted">Session tracking needs the latest database update (migration 20261120120000_session_experience.sql).</p></section>'; return; }
      var a = active(), l = last();
      var pos = position();
      var where = sectionTitle(st.adv, pos.sectionId);
      var encName = encounterName(st.adv, pos.encounterId);
      var archived = ctx.campaign.status === 'archived';
      var coming = attendeesOf(st.next, ctx);
      var head = a
        ? '<span class="cw-eyebrow">In progress</span><h3 class="cw-card-title">' + esc(a.title) + '</h3><p class="cw-muted">Started ' + esc(when(a.startedAt)) + (a.results.length ? ' · ' + a.results.length + ' encounter' + (a.results.length === 1 ? '' : 's') + ' recorded' : '') + '</p>'
        : '<span class="cw-eyebrow">Run the table</span><h3 class="cw-card-title">Session ' + ((l ? l.number : 0) + 1) + '</h3><p class="cw-muted">' + (st.next ? 'Scheduled ' + esc(when(st.next.startsAt)) + (st.next.title ? ' · ' + esc(st.next.title) : '') : 'No meeting scheduled.') + (l ? ' Last session: ' + esc(l.title) + ', ' + esc(when(l.endedAt || l.startedAt)) + '.' : '') + '</p>';
      var place = '<p class="cw-session-where">' + (where ? '📍 ' + esc(where) + (encName ? ' · encounter "' + esc(encName) + '"' : '') : ctx.campaign.adventureId ? '📍 The adventure hasn\'t been started yet.' : 'No adventure is linked to this campaign yet.') + '</p>';
      host.innerHTML = '<section class="cw-card cw-session-card" aria-label="Session">' + head + place + (st.error ? '<p class="cw-banner is-warn" role="alert">' + esc(st.error) + '</p>' : '') +
        (!a && coming.length ? '<p class="cw-muted cw-session-coming">Coming: ' + esc(coming.map(function (p) { return p.name; }).join(', ')) + '</p>' : '') +
        '<div class="cw-actions">' + (archived ? '<span class="cw-muted">This campaign is archived.</span>' :
          (a ? '<button type="button" class="btn btn-primary" data-ss="continue"' + (busy ? ' disabled' : '') + '>Continue in Combat</button>' : '<button type="button" class="btn btn-primary" data-ss="start"' + (busy ? ' disabled' : '') + '>Start session ' + ((l ? l.number : 0) + 1) + '</button>') +
          (where ? '<button type="button" class="cv-link-btn" data-ss="adventure">Open the adventure</button>' : '') +
          (a ? '<button type="button" class="cv-link-btn" data-ss="end">End session</button>' : '')) + '</div>' +
        '<p class="cw-muted cw-fine">' + (a ? 'Encounter results are added to this session automatically when a fight ends.' : 'Opens Combat and notes who is at the table' + (coming.length ? ' (the players who said Yes)' : '') + '. Nothing starts by itself.') + '</p></section>';
    }

    async function load() {
      var calls = [D().listSessions(ctx.id), D().listMeetings(ctx.id), D().getProgress(ctx.id)];
      if (ctx.campaign.adventureId && global.FogAdventureStore) calls.push(global.FogAdventureStore.get(ctx.campaign.adventureId));
      var r = await Promise.all(calls);
      if (!alive) return;
      st.loaded = true;
      st.notSetUp = !!(r[0].ok && r[0].notSetUp);
      st.sessions = r[0].ok ? r[0].sessions : [];
      st.error = r[0].ok ? '' : r[0].message;
      var now = Date.now();
      st.next = r[1].ok ? r[1].meetings.filter(function (m) { return !D().meetingIsPast(m, now); }).sort(function (x, y) { return new Date(x.startsAt) - new Date(y.startsAt); })[0] || null : null;
      st.progress = r[2].ok ? r[2].progress : null;
      st.adv = r[3] && r[3].ok ? r[3].adventure : null;
      draw();
    }

    function openCombat() { ctx.goBack('combat', [], 'the Overview'); }

    function openAdventure() {
      var pos = position();
      ctx.goBack('content', pos.sectionId ? [pos.sectionId] : [], 'the Overview');
    }

    host.addEventListener('click', async function (e) {
      var b = e.target.closest('[data-ss]');
      if (!b || busy) return;
      var act = b.getAttribute('data-ss');
      if (act === 'continue') { openCombat(); return; }
      if (act === 'adventure') { openAdventure(); return; }
      if (act === 'start') {
        busy = true; draw();
        var r = await D().startSession(ctx.id, st.next ? st.next.id : null, st.next && st.next.title ? st.next.title : null);
        busy = false;
        if (!alive) return;
        if (!r.ok) { st.error = r.message; draw(); return; }
        await load();
        var s0 = active();
        var existing = s0 && s0.id === r.id && Date.now() - new Date(s0.startedAt).getTime() > 15000; // started elsewhere earlier
        var people = attendeesOf(st.next, ctx);
        if (s0 && !existing) await saveAttendees(ctx, s0.id, people);
        if (!alive) return;
        UI().notice(existing ? s0.title + ' was already running: continuing it.' : (s0 ? s0.title : 'The session') + ' started' + (people.length ? ' with ' + people.map(function (p) { return p.name; }).join(', ') : '') + '.');
        openCombat();
        return;
      }
      if (act === 'end') {
        var a = active();
        if (!a) return;
        var ok = await UI().confirm({ title: 'End ' + a.title + '?', message: 'The session is closed in the Logbook. You can write the recap and your notes there afterwards.', confirmLabel: 'End session' });
        if (!ok) return;
        busy = true; draw();
        var en = await D().endSession(a.id);
        busy = false;
        if (!alive) return;
        if (!en.ok) { st.error = en.message; draw(); return; }
        await load();
        var dr = global.FogSessionRecap ? await global.FogSessionRecap.draft(ctx, a) : { made: false };
        if (!alive) return;
        global.dispatchEvent(new CustomEvent('fod:session-ended')); // Mimic Hunt (fod-perks.js): a session survived
        var openRecap = function () { ctx.goBack('logbook', ['recaps'], 'the Overview'); };
        var said = dr.made ? a.title + ' ended. A recap draft was made with today\'s date, who was at the table and the battles: read it and publish it.' : a.title + ' ended. Write the recap in the Logbook.';
        if (global.FodUI) global.FodUI.toast(said, { kind: 'success', actionLabel: dr.made ? 'Open the recap' : 'Open the Logbook', onAction: openRecap, duration: 12000 });
        else UI().notice(said);
      }
    });

    draw();
    load();
    var loadTimer = null;
    function debouncedLoad() { if (loadTimer) clearTimeout(loadTimer); loadTimer = setTimeout(function () { loadTimer = null; load(); }, 2000); }
    var offs = [ctx.on('session', load), ctx.on('meeting', debouncedLoad)];
    return function () { alive = false; if (loadTimer) clearTimeout(loadTimer); offs.forEach(function (o) { o(); }); };
  }

  global.FogSessionCard = { mount: mount };
})(window);
