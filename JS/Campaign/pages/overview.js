/**
 * Overview: the campaign hub. Everything shown is read from the database (campaign, roster, meetings, Logbook);
 * nothing is invented. A section that can't load says so instead of showing placeholders.
 *
 * Free core (2026-12-22): the hub answers the table's questions in order: who still needs the invite link, when the
 * next session is (the automatic scheduler's card, FogCampaignScheduler.mountAuto), what happened last session (the
 * latest published recap) and who is in the party. The separate Schedule page left the sidebar; the DM opens it
 * from "All meetings".
 */
(function (global) {
  'use strict';

  var P = function () { return global.FogCampaignParty; };
  var D = function () { return global.FogCampaignData; };
  var UI = function () { return global.FogCampaignUI; };
  function esc(s) { return P().esc(s); }

  function nextMeeting(meetings, now) {
    return meetings.filter(function (m) { return !D().meetingIsPast(m, now); }).sort(function (a, b) { return new Date(a.startsAt) - new Date(b.startsAt); })[0] || null;
  }

  // The campaign hero is a painted plate (DESIGN_SYSTEM_VISUAL.html: Campaign Overview, Tier 2; 21:9, image scrim, text at the
  // bottom): the campaign's own cover, else a painted FOD plate. The description reads like the opening line of a book.
  var DEFAULT_PLATE = '../Assets/Pictures/originals/fod-whispering-fog.webp';
  function heroCard(ctx) {
    var c = ctx.campaign;
    var dm = c.roster.find(function (m) { return m.role === 'owner'; });
    var rows = [
      ['Party', c.roster.length + ' of ' + c.requiredPlayers + ' people' + (c.phase === 'recruiting' ? ' joined' : '')],
      ['Level', String(c.startingLevel)],
      ['Dungeon Master', (dm ? dm.displayName : '—') + (ctx.isDm ? ' · you' : '')],
      c.startedAt ? ['Started', P().fmtDate(c.startedAt)] : ['Created', P().fmtDate(c.createdAt)],
    ];
    return '<section class="cw-ov-hero' + (c.coverUrl ? ' has-cover' : '') + '" aria-labelledby="ov-about">' +
      '<img class="cw-ov-hero-img" src="' + esc(c.coverUrl || (global.FodPlates ? global.FodPlates.campaignHero(c.id) : DEFAULT_PLATE)) + '" alt="" loading="eager">' +
      '<div class="cw-ov-hero-body"><h2 class="cw-visually-hidden" id="ov-about">About this campaign</h2>' +
      // The DM edits the description right here (2026-12-28, FodInline); players read it.
      (ctx.isDm && c.status !== 'archived' && global.FodInline
        ? '<p class="cw-ov-lead"><span class="cw-ov-desc" data-ov-desc>' + esc(c.description || '') + '</span></p>'
        : c.description ? '<p class="cw-ov-lead">“' + esc(c.description) + '”</p>' : '<p class="cw-ov-lead cw-ov-lead-empty">No description yet.</p>') +
      '<dl class="cw-ov-facts">' + rows.map(function (r) { return '<div><dt>' + r[0] + '</dt><dd>' + esc(r[1]) + '</dd></div>'; }).join('') + '</dl></div></section>';
  }

  function setupBanner(ctx) {
    var c = ctx.campaign;
    if (c.status === 'archived') return '<p class="cw-banner">This campaign is archived and read-only, and <a href="#logbook/book">its book</a> keeps the chronicle' + (ctx.isDm ? ': <a href="#settings">restore it in Campaign Settings</a> to continue.' : '.') + '</p>';
    if (c.phase !== 'recruiting') return '';
    var issues = P().readiness(c);
    if (!issues.length) {
      return '<div class="cw-banner is-ok"><strong>Everyone is here and every character is ready</strong>' + (ctx.isDm ? ', so <a href="#settings/members">start the campaign in Campaign Settings → Members</a>.' : ', so the Dungeon Master can start the campaign.') + '</div>';
    }
    // The DM's next step is usually inviting people, so the invite code is right here (it also stays in Settings → Members).
    var invite = ctx.isDm && c.status === 'active' && c.inviteCode && c.roster.length < c.requiredPlayers
      ? '<p class="cw-ov-invite"><button type="button" class="btn btn-primary btn-sm" data-ov="copy-link">Copy invite link</button>' +
        ' <span class="cw-muted">or the code</span> <span class="cv-code" id="ov-code">' + esc(c.inviteCode) + '</span>' +
        ' <button type="button" class="cv-link-btn" data-ov="copy-code">Copy code</button></p>'
      : '';
    return '<div class="cw-banner"><strong>The party is still gathering.</strong><ul>' + issues.slice(0, 4).map(function (i) { return '<li>' + esc(i) + '</li>'; }).join('') + '</ul>' + invite +
      '<a class="btn btn-secondary btn-sm" href="#settings/members">Members</a> <a class="btn btn-secondary btn-sm" href="#characters">Characters</a></div>';
  }

  function meetingCard(state, ctx) {
    var body;
    if (state.error) body = '<p class="cw-muted">' + esc(state.error) + '</p>';
    else if (!state.next) {
      body = '<div class="cw-empty"><p>No meeting is scheduled.</p>' + (ctx.isDm ? '<a class="btn btn-secondary btn-sm" href="#meetings">Schedule a meeting</a>' : '<p class="cw-muted">The Dungeon Master hasn\'t scheduled the next one yet.</p>') + '</div>';
    } else {
      var m = state.next;
      var d = new Date(m.startsAt);
      body = '<div class="cw-next"><div class="cw-next-date"><span class="cw-next-day">' + esc(d.toLocaleDateString(undefined, { weekday: 'long' })) + '</span>' +
        '<span class="cw-next-num">' + d.getDate() + '</span><span class="cw-next-month">' + esc(d.toLocaleDateString(undefined, { month: 'short', year: 'numeric' })) + '</span></div>' +
        '<div class="cw-next-info"><h3>' + esc(m.title) + '</h3>' +
        '<p class="cw-next-when">' + esc(d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })) + ' · <span data-countdown="' + esc(m.startsAt) + '">' + esc(UI().countdown(m.startsAt)) + '</span></p>' +
        (m.location ? '<p class="cw-next-where">📍 ' + esc(m.location) + '</p>' : '') +
        (m.description ? '<p class="cw-muted">' + esc(m.description.length > 180 ? m.description.slice(0, 180) + '…' : m.description) + '</p>' : '') +
        '<a class="btn btn-primary btn-sm" href="#meetings/' + esc(m.id) + '">Open meeting details</a></div></div>';
    }
    return '<section class="cw-card"><div class="cw-card-head"><h2 class="cw-card-title">Next meeting</h2><a class="cw-link" href="#meetings">Schedule</a></div>' + body + '</section>';
  }

  /** "What happened last session?": the newest published recap (players) or the newest recap of any status (the DM). */
  function lastSessionCard(state, ctx) {
    var body;
    if (state.error) body = '<p class="cw-muted">' + esc(state.error) + '</p>';
    else if (state.loading) body = '<p class="cw-loading" role="status">Loading the Logbook…</p>';
    else if (!state.recap) {
      body = '<p class="cw-muted">' + 'No recap yet.' + '</p>' +
        (ctx.isDm ? '<a class="btn btn-secondary btn-sm" href="#logbook">Write a recap</a>' : '');
    } else {
      var r = state.recap;
      var text = String(r.content || '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
      body = '<h3 class="cw-ov-recap-title">' + esc(r.title || 'Session recap') + '</h3>' +
        '<p class="cw-muted cw-fine">' + esc(P().fmtDate(r.occurredOn || r.publishedAt || r.createdAt)) + (r.status === 'draft' ? ' · draft, not shared yet' : '') + '</p>' +
        (text ? '<p class="cw-ov-recap-text">' + esc(text.length > 320 ? text.slice(0, 320) + '…' : text) + '</p>' : '') +
        '<a class="btn btn-secondary btn-sm" href="#logbook">' + (ctx.isDm && r.status === 'draft' ? 'Review in the Logbook' : 'Read the Logbook') + '</a>';
    }
    var badge = ctx.isDm && state.drafts ? '<span class="cw-pill cw-pill-warn">' + state.drafts + (state.drafts === 1 ? ' draft' : ' drafts') + '</span>' : '';
    return '<section class="cw-card cw-ov-recap"><div class="cw-card-head"><h2 class="cw-card-title">Previous session</h2>' + badge + '</div>' + body + '</section>';
  }

  /** The automatic scheduler's card is mounted into #ov-schedule (it keeps its own state across redraws). */
  function scheduleSlot(ctx) {
    return '<div class="cw-ov-schedule"><div id="ov-schedule"></div>' +
      (ctx.isDm ? '<p class="cw-ov-more"><a class="cw-link" href="#meetings">All meetings</a></p>' : '') + '</div>';
  }

  function partyCard(ctx) {
    var c = ctx.campaign;
    var rows = c.roster.map(function (m) {
      var s = m.role === 'owner' ? null : P().summarize(m.character, c);
      // a player's row shows their character's portrait (their own, or the class plate), as in the Design System mock
      var pic = s ? P().portraitOf(m.character, s.className) : null;
      return '<li class="cw-party-row">' + (pic ? '<img class="cw-avatar cw-avatar-portrait" src="' + esc(pic) + '" alt="">' : P().avatarHtml(m, 'cw-avatar')) + '<div><strong>' + esc(m.displayName) + (m.isMe ? ' · you' : '') + '</strong>' +
        '<span class="cw-muted">' + (m.role === 'owner' ? 'Dungeon Master' : s ? esc(m.characterName + ' · ' + s.short) : 'No character yet') + '</span></div></li>';
    }).join('');
    return '<section class="cw-card"><div class="cw-card-head"><h2 class="cw-card-title">Party</h2><a class="cw-link" href="#characters">Open Party</a></div><ul class="cw-party">' + rows + '</ul></section>';
  }

  /** The home page's "Resume Campaign" line (FogCampaignStore.rememberResume): this campaign's next session, or clear
   *  it when the remembered one was this campaign's and nothing is scheduled any more. */
  function rememberNext(next, ctx) {
    var S = global.FogCampaignStore;
    if (!S || !S.rememberResume) return;
    if (next) { S.rememberResume({ campaignId: ctx.id, campaignName: ctx.campaign.name, title: next.title, startsAt: next.startsAt }); return; }
    try { var r = JSON.parse(global.localStorage.getItem('fod_resume') || 'null'); if (r && r.campaignId === ctx.id) S.rememberResume(null); } catch (e) { /* storage blocked */ }
  }

  async function render(root, ctx) {
    var alive = true;
    // Just created (create-campaign.js sets this): one short note that says what to do first.
    var justCreated = false;
    try { justCreated = global.sessionStorage.getItem('fod_campaign_created') === ctx.id; if (justCreated) global.sessionStorage.removeItem('fod_campaign_created'); } catch (e) { /* storage blocked */ }
    function welcomeNote() {
      return justCreated && ctx.isDm ? '<div class="cw-banner is-ok" role="status"><strong>Your campaign is ready</strong>, so send your players the invite link below.</div>' : '';
    }
    /** Within 24 hours of the next session (2026-12-24): players get their character and last session's recap first. */
    function soon() {
      var m = state.meeting.next;
      return !!m && ctx.campaign.status !== 'archived' && new Date(m.startsAt).getTime() - Date.now() < 24 * 3600000;
    }
    function playerPrep() {
      if (ctx.isDm || !soon()) return '';
      var m = state.meeting.next;
      var me = ctx.campaign.roster.find(function (x) { return x.isMe; });
      return '<div class="cw-ov-prep" role="region" aria-label="Before the session"><p><strong>Next session</strong> <span class="cw-muted">· <span data-countdown="' + esc(m.startsAt) + '">' + esc(UI().countdown(m.startsAt)) + '</span>' + (m.title ? ' · ' + esc(m.title) : '') + '</span></p>' +
        '<div class="cw-actions">' + (me && me.character ? '<a class="btn btn-primary btn-sm" href="#characters/' + esc(ctx.me.id) + '">Check your character</a>' : '<a class="btn btn-primary btn-sm" href="#characters">Make your character</a>') +
        (state.logbook.recap ? '<a class="btn btn-secondary btn-sm" href="#logbook/recaps">Last recap</a>' : '') + '</div></div>';
    }
    root.innerHTML = '<div class="cw-page cw-overview"><h2 class="cw-visually-hidden">Overview</h2><div id="ov-body"></div></div>';
    var body = root.querySelector('#ov-body');
    var state = { meeting: { next: null, error: null }, logbook: { loading: true, drafts: 0, published: 0, recap: null, error: null } };
    var sched = global.FogCampaignScheduler && global.FogCampaignScheduler.mountAuto ? true : false;
    var timer = null;

    function draw() {
      if (!alive) return;
      // The DM's session card comes first (Start / Continue / End session, the ready check); the recap moves to the
      // front of the grid on session day so everyone reads "previously on…" before playing.
      var when = sched ? scheduleSlot(ctx) : meetingCard(state.meeting, ctx);
      var recap = lastSessionCard(state.logbook, ctx);
      body.innerHTML = welcomeNote() + setupBanner(ctx) + (ctx.isDm ? '<div id="ov-session" class="cw-ov-session"></div>' : playerPrep()) + heroCard(ctx) +
        '<div class="cw-grid cw-ov-grid">' + (soon() ? recap + when : when + recap) + partyCard(ctx) + '</div>';
      var desc = body.querySelector('[data-ov-desc]');
      if (desc && global.FodInline) global.FodInline.bind(desc, {
        label: 'Campaign description', multiline: true, max: 2000, allowEmpty: true, placeholder: 'Add a short description of the campaign',
        save: async function (text) {
          var r = await global.FogCampaignStore.update(ctx.id, { description: text });
          if (r.ok) ctx.campaign.description = text;
          return r;
        },
      });
    }

    async function load() {
      var campaignId = ctx.id;
      var results = await Promise.all([D().listMeetings(campaignId), D().listMemories ? D().listMemories(campaignId) : Promise.resolve(null)]);
      if (!alive) return;
      var meetings = results[0].ok ? results[0].meetings : [];
      state.meeting = results[0].ok ? { next: nextMeeting(meetings, Date.now()), error: null } : { next: null, error: results[0].message };
      if (results[0].ok && ctx.campaign.status !== 'archived') rememberNext(state.meeting.next, ctx);
      var mem = results[1];
      var list = mem && mem.ok ? (mem.memories || []) : [];
      var recaps = list.filter(function (m) { return m.kind === 'recap' && (ctx.isDm || m.status === 'published'); })
        .sort(function (a, b) { return new Date(b.occurredOn || b.publishedAt || b.createdAt) - new Date(a.occurredOn || a.publishedAt || a.createdAt); });
      state.logbook = !mem ? { loading: false, drafts: 0, published: 0, recap: null, error: null } : mem.ok
        ? { loading: false, drafts: list.filter(function (m) { return m.status === 'draft'; }).length, published: list.filter(function (m) { return m.status === 'published'; }).length, recap: recaps[0] || null, error: null }
        : { loading: false, drafts: 0, published: 0, recap: null, error: mem.message };
      draw();
    }

    draw();
    // The DM's session card keeps its own state; it is re-attached after each redraw of the page.
    var sessionHost = document.createElement('div');
    var sessionOff = ctx.isDm && global.FogSessionCard ? global.FogSessionCard.mount(sessionHost, ctx) : null;
    // The scheduler card keeps its own state too and is re-attached the same way.
    var schedHost = document.createElement('div');
    // A time added or answered in the card: the whole Overview (and the DM's session card) hears about it at once, the
    // same way it hears about a change made elsewhere ('meeting' below).
    var schedCard = sched ? global.FogCampaignScheduler.mountAuto(schedHost, ctx, { onChanged: function () { if (alive) ctx.emit('meeting'); } }) : null;
    var origDraw = draw;
    draw = function () {
      // The two cards are moved into the redrawn page; whatever had the focus in them keeps it.
      var act = document.activeElement;
      var keep = act && act !== document.body && (schedHost.contains(act) || sessionHost.contains(act)) ? act : null;
      origDraw();
      var slot = body.querySelector('#ov-session'); if (slot && sessionOff) slot.appendChild(sessionHost);
      var ss = body.querySelector('#ov-schedule'); if (ss && schedCard) ss.appendChild(schedHost);
      if (keep && keep.isConnected && document.activeElement !== keep) keep.focus({ preventScroll: true });
    };
    draw();
    await load();
    // A player's first visit: a few optional Yes / No questions (player-welcome.js, 2026-12-28)
    if (!ctx.isDm && alive && global.FogPlayerWelcome) global.FogPlayerWelcome.maybeShow(ctx);
    timer = global.setInterval(function () {
      root.querySelectorAll('[data-countdown]').forEach(function (el) { el.textContent = UI().countdown(el.getAttribute('data-countdown')); });
    }, 30000);
    function onClick(e) {
      var btn = e.target.closest('[data-ov="copy-code"], [data-ov="copy-link"]');
      if (!btn) return;
      var code = ctx.campaign.inviteCode;
      var say = function (text) { if (global.FodUI) global.FodUI.toast(text); else UI().notice(text); };
      // The link opens the Dashboard's join step (#join/<code>); signed-out visitors sign up first and come back to it.
      var link = new URL('dashboard.html#join/' + encodeURIComponent(code), global.location.href).href;
      var text = btn.dataset.ov === 'copy-link' ? link : code;
      var done = btn.dataset.ov === 'copy-link' ? 'Invite link copied.' : 'Invite code ' + code + ' copied.';
      if (navigator.clipboard) navigator.clipboard.writeText(text).then(function () { say(done); }, function () { say(text); });
      else say(text);
    }
    root.addEventListener('click', onClick);
    // One primary per view: a running session, then starting one (once the campaign has started; while the party is
    // still gathering, inviting comes first), then the player's own prep within 24 hours, then an answer to a time.
    var offPrimary = global.FogCampaignScheduler && global.FogCampaignScheduler.onePrimary
      ? global.FogCampaignScheduler.onePrimary(root, function () {
        var gathering = ctx.campaign.phase === 'recruiting';
        return ['[data-ss="continue"]', gathering ? '[data-ov="copy-link"]' : null, '[data-ss="start"]', '.cw-ov-prep .btn', '#ov-schedule .btn', '[data-ov="copy-link"]'];
      })
      : null;
    var offs = [ctx.on('meeting', function () { load(); if (schedCard) schedCard.refresh(); }), ctx.on('memory', load), ctx.on('campaign', draw), function () { root.removeEventListener('click', onClick); }];
    return function cleanup() {
      alive = false;
      global.clearInterval(timer);
      offs.forEach(function (off) { off(); });
      if (sessionOff) sessionOff();
      if (schedCard) schedCard.cleanup();
      if (offPrimary) offPrimary();
    };
  }

  global.FogCampaignPages = global.FogCampaignPages || {};
  global.FogCampaignPages.overview = { render: render, nextMeeting: nextMeeting };
})(window);
