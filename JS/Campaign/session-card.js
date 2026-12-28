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
 *
 * Session loop (2026-12-24):
 *   - Ready check: within 24 hours of the next meeting the card lists who said Yes (and who hasn't answered), whether a
 *     fight is set up in Combat and whether last session's recap is shared, each with its link.
 *   - Forgotten session: a session running for more than 6 hours shows one line inside the card, "Still playing?", with
 *     End session and Still playing (which hides it for that session in this tab). Never a pop-up, never by itself.
 */
(function (global) {
  'use strict';

  var D = function () { return global.FogCampaignData; };
  var UI = function () { return global.FogCampaignUI; };
  function esc(s) { return UI().esc(s); }
  /** "Sat 2 Jan, 19:00": the date format the rest of the Campaign uses (FogScheduleModel.whenLabel). */
  function when(iso) {
    try {
      if (global.FogScheduleModel && global.FogScheduleModel.whenLabel) return global.FogScheduleModel.whenLabel(iso);
      var d = new Date(iso);
      return d.toLocaleDateString(undefined, { weekday: 'short' }) + ' ' + d.getDate() + ' ' + d.toLocaleDateString(undefined, { month: 'short' }) + ', ' + d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
    } catch (e) { return ''; }
  }
  /** The scheduler books meetings titled just "Session": that plain word reads as "Session N", like everywhere else. */
  function isPlainTitle(t) { return !t || String(t).trim().toLowerCase() === 'session'; }
  function titleOf(s) { return s && !isPlainTitle(s.title) ? s.title : (s && s.number ? 'Session ' + s.number : 'Session'); }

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

  var STALE_MS = 6 * 3600000;
  var SOON_MS = 24 * 3600000;
  function keptOpen(id) { try { return global.sessionStorage.getItem('fod_session_kept_' + id) === '1'; } catch (e) { return false; } }

  function mount(host, ctx) {
    if (!ctx.isDm) { host.hidden = true; return function () {}; }
    var alive = true, busy = false;
    var st = { loaded: false, sessions: [], notSetUp: false, error: '', next: null, progress: null, adv: null, fight: null, recap: undefined };

    /** "Ready for the session?" (next meeting within 24 hours, no session running): RSVPs, the fight, the last recap. */
    function readyHtml(coming) {
      var m = st.next;
      if (!m || new Date(m.startsAt).getTime() - Date.now() > SOON_MS) return '';
      var players = ((ctx.campaign && ctx.campaign.roster) || []).filter(function (x) { return x.role !== 'owner'; });
      var answered = {};
      (m.rsvps || []).forEach(function (r) { answered[r.userId] = r.response; });
      var waiting = players.filter(function (p) { return !answered[p.userId]; });
      var fightOk = st.fight && (st.fight.status === 'setup' || st.fight.status === 'active') && (st.fight.combatants || []).some(function (c) { return c.kind !== 'pc' && !c.removed; });
      var row = function (ok, text, link) { return '<li class="' + (ok ? 'is-ok' : 'is-todo') + '"><span class="cw-ready-mark" aria-hidden="true">' + (ok ? '✓' : '•') + '</span><span>' + text + '</span>' + (link || '') + '</li>'; };
      var rows = [
        row(coming.length && !waiting.length, esc(coming.length + ' of ' + players.length + ' coming') + (waiting.length ? ' <span class="cw-muted">· waiting: ' + esc(waiting.map(function (p) { return p.displayName; }).join(', ')) + '</span>' : ''),
          waiting.length ? '<a class="cv-link-btn" href="#meetings/' + esc(m.id) + '">Answers</a>' : ''),
        row(fightOk, fightOk ? 'A fight is ready in Combat' : 'No fight set up yet', '<button type="button" class="cv-link-btn" data-ss="combat">' + (fightOk ? 'Open' : 'Set one up') + '</button>'),
      ];
      if (st.recap !== undefined) {
        rows.push(row(st.recap && st.recap.status === 'published', !st.recap ? 'No recap of the previous session' : st.recap.status === 'published' ? 'Last recap is shared' : 'Last recap is still a draft',
          '<a class="cv-link-btn" href="#logbook/recaps">' + (st.recap && st.recap.status === 'published' ? 'Read' : st.recap ? 'Publish' : 'Write one') + '</a>'));
      }
      return '<div class="cw-ready" aria-label="Ready check"><p class="cw-ready-h">Ready check · <span data-countdown="' + esc(m.startsAt) + '">' + esc(UI().countdown(m.startsAt)) + '</span></p><ul>' + rows.join('') + '</ul></div>';
    }
    /** A session left running: one quiet line in the card, never a pop-up. */
    function staleHtml(a) {
      if (!a || keptOpen(a.id) || Date.now() - new Date(a.startedAt).getTime() < STALE_MS) return '';
      return '<div class="cw-stale" role="status"><span>Still playing?</span>' +
        '<button type="button" class="btn btn-secondary btn-sm" data-ss="end">End session</button><button type="button" class="cv-link-btn" data-ss="keep">Still playing</button></div>';
    }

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
      if (st.notSetUp) { host.innerHTML = '<section class="cw-card cw-session-card"><h3 class="cw-card-title">Sessions</h3><p class="cw-muted">Session tracking needs the latest database update: migration 20261120120000_session_experience.sql.</p></section>'; return; }
      var a = active(), l = last();
      var pos = position();
      var where = sectionTitle(st.adv, pos.sectionId);
      var encName = encounterName(st.adv, pos.encounterId);
      var archived = ctx.campaign.status === 'archived';
      var coming = attendeesOf(st.next, ctx);
      // With nothing scheduled the line is left out: the "Next session" card on the same page already says so.
      var sub = (st.next ? 'Scheduled ' + esc(when(st.next.startsAt)) + (!isPlainTitle(st.next.title) ? ' · ' + esc(st.next.title) : '') : '') + (l ? (st.next ? ' · ' : '') + 'Previous session: ' + esc(titleOf(l)) + ', ' + esc(when(l.endedAt || l.startedAt)) : '');
      var head = a
        ? '<h3 class="cw-card-title">' + esc(titleOf(a)) + '</h3><p class="cw-muted">Started ' + esc(when(a.startedAt)) + (a.results.length ? ' · ' + a.results.length + ' encounter' + (a.results.length === 1 ? '' : 's') + ' recorded' : '') + '</p>'
        : '<h3 class="cw-card-title">Session ' + ((l ? l.number : 0) + 1) + '</h3>' + (sub ? '<p class="cw-muted">' + sub + '</p>' : '');
      var place = '<p class="cw-session-where">' + (where ? 'Now at ' + esc(where) + (encName ? ' · encounter "' + esc(encName) + '"' : '') : ctx.campaign.adventureId ? 'The adventure hasn\'t been started yet.' : 'No adventure is linked to this campaign yet.') + '</p>';
      var ready = !a && !archived ? readyHtml(coming) : '';
      host.innerHTML = '<section class="cw-card cw-session-card" aria-label="Session">' + head + place + (st.error ? '<p class="cw-banner is-warn" role="alert">' + esc(st.error) + '</p>' : '') +
        (!archived ? staleHtml(a) : '') + ready +
        (!a && coming.length && !ready ? '<p class="cw-muted cw-session-coming">Coming: ' + esc(coming.map(function (p) { return p.name; }).join(', ')) + '</p>' : '') +
        '<div class="cw-actions">' + (archived ? '<span class="cw-muted">This campaign is archived.</span>' :
          (a ? '<button type="button" class="btn btn-primary" data-ss="continue"' + (busy ? ' disabled' : '') + '>Continue in Combat</button>' : '<button type="button" class="btn btn-primary" data-ss="start"' + (busy ? ' disabled' : '') + '>Start session ' + ((l ? l.number : 0) + 1) + '</button>') +
          (where ? '<button type="button" class="cv-link-btn" data-ss="adventure">Open the adventure</button>' : '') +
          (a ? '<button type="button" class="btn btn-secondary" data-ss="end">End session</button>' : '')) + '</div></section>';
    }

    async function load() {
      var calls = [D().listSessions(ctx.id), D().listMeetings(ctx.id), D().getProgress(ctx.id)];
      calls.push(ctx.campaign.adventureId && global.FogAdventureStore ? global.FogAdventureStore.get(ctx.campaign.adventureId) : Promise.resolve(null));
      calls.push(D().getCombat ? D().getCombat(ctx.id, true) : Promise.resolve(null));
      calls.push(D().listMemories ? D().listMemories(ctx.id) : Promise.resolve(null));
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
      st.fight = r[4] && r[4].ok ? r[4].encounter : null;
      if (r[5] && r[5].ok) {
        st.recap = (r[5].memories || []).filter(function (x) { return x.kind === 'recap'; })
          .sort(function (x, y) { return new Date(y.occurredOn || y.publishedAt || y.createdAt) - new Date(x.occurredOn || x.publishedAt || x.createdAt); })[0] || null;
      }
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
      if (act === 'continue' || act === 'combat') { openCombat(); return; }
      if (act === 'keep') { var ka = active(); try { if (ka) global.sessionStorage.setItem('fod_session_kept_' + ka.id, '1'); } catch (e2) { /* storage blocked */ } draw(); return; }
      if (act === 'adventure') { openAdventure(); return; }
      if (act === 'start') {
        busy = true; draw();
        var r = await D().startSession(ctx.id, st.next ? st.next.id : null, st.next && !isPlainTitle(st.next.title) ? st.next.title : null);
        busy = false;
        if (!alive) return;
        if (!r.ok) { st.error = r.message; draw(); return; }
        await load();
        var s0 = active();
        var existing = s0 && s0.id === r.id && Date.now() - new Date(s0.startedAt).getTime() > 15000; // started elsewhere earlier
        var people = attendeesOf(st.next, ctx);
        if (s0 && !existing) await saveAttendees(ctx, s0.id, people);
        if (!alive) return;
        UI().notice(existing ? titleOf(s0) + ' was already running: continuing it.' : (s0 ? titleOf(s0) : 'The session') + ' started' + (people.length ? ' with ' + people.map(function (p) { return p.name; }).join(', ') : '') + '.');
        openCombat();
        return;
      }
      if (act === 'end') {
        var a = active();
        if (!a) return;
        // Three quick answers while the table is still fresh; they lead the recap draft (session-recap.js capture).
        var cap = global.FogSessionRecap && global.FogSessionRecap.capture ? await global.FogSessionRecap.capture(a.title, { campaignId: ctx.id })
          : (await UI().confirm({ title: 'End ' + titleOf(a) + '?', confirmLabel: 'End session' })) ? {} : null;
        if (!cap) return;
        busy = true; draw();
        var en = await D().endSession(a.id);
        busy = false;
        if (!alive) return;
        if (!en.ok) { st.error = en.message; draw(); return; }
        await load();
        var dr = global.FogSessionRecap ? await global.FogSessionRecap.draft(ctx, a, cap) : { made: false };
        if (!alive) return;
        var openRecap = function () { ctx.goBack('logbook', ['recaps'], 'the Overview'); };
        var said = dr.made ? titleOf(a) + ' ended, and ' + (dr.foggie ? 'Foggie wrote your recap draft from what it heard.' : 'your recap draft is ready.') : titleOf(a) + ' ended, so write the recap in the Logbook.';
        if (dr.foggieError) said += ' ' + dr.foggieError;
        if (global.FodUI) global.FodUI.toast(said, { kind: 'success', actionLabel: dr.made ? 'Open the recap' : 'Open the Logbook', onAction: openRecap, duration: 12000 });
        else UI().notice(said);
      }
    });

    draw();
    load().then(fromHome);
    var loadTimer = null;
    /** Home's "Start a session" / "Run the session" (#overview?session=go): continue the running session, else start one. Once. */
    function fromHome() {
      var R = global.FogCampaignRouter;
      var q = R && R.parseHash ? R.parseHash().query : {};
      if (!alive || !q || q.session !== 'go') return;
      try { global.history.replaceState(null, '', global.location.pathname + global.location.search + '#overview'); } catch (e) { /* the address keeps the query */ }
      if (ctx.campaign.status === 'archived' || st.notSetUp || st.error) return;
      var b = host.querySelector(active() ? '[data-ss="continue"]' : '[data-ss="start"]');
      if (b && !b.disabled) b.click();
    }
    function debouncedLoad() { if (loadTimer) clearTimeout(loadTimer); loadTimer = setTimeout(function () { loadTimer = null; load(); }, 2000); }
    var offs = [ctx.on('session', load), ctx.on('meeting', debouncedLoad)];
    return function () { alive = false; if (loadTimer) clearTimeout(loadTimer); offs.forEach(function (o) { o(); }); };
  }

  global.FogSessionCard = { mount: mount };
})(window);
