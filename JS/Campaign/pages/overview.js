/**
 * Overview: the campaign at a glance. Everything shown is read from the database (campaign, roster, meetings,
 * messages); nothing is invented. A section that can't load says so instead of showing placeholders.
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

  function nameOf(c, userId) {
    var m = c.roster.find(function (x) { return x.userId === userId; });
    return m ? m.displayName : 'A former member';
  }

  /** Real events only: campaign created/started, members joining, finished meetings, recent messages. */
  function buildActivity(c, meetings, messages) {
    var items = [];
    items.push({ at: c.createdAt, icon: '✦', text: 'Campaign created.' });
    if (c.startedAt) items.push({ at: c.startedAt, icon: '⚑', text: 'The campaign started.' });
    c.roster.forEach(function (m) {
      if (m.role !== 'owner' && m.joinedAt) items.push({ at: m.joinedAt, icon: '☺', text: m.displayName + ' joined the campaign.' });
    });
    meetings.forEach(function (m) {
      if (m.status === 'completed') items.push({ at: m.completedAt || m.startsAt, icon: '✔', text: 'Meeting completed: ' + m.title + '.', detail: m.summary ? m.summary.slice(0, 160) + (m.summary.length > 160 ? '…' : '') : '', link: '#meetings/' + m.id });
      else if (m.status === 'cancelled') items.push({ at: m.updatedAt, icon: '✖', text: 'Meeting cancelled: ' + m.title + '.', link: '#meetings/' + m.id });
      else items.push({ at: m.createdAt, icon: '▣', text: 'Meeting scheduled: ' + m.title + '.', link: '#meetings/' + m.id });
    });
    messages.forEach(function (m) {
      items.push({ at: m.createdAt, icon: '✉', text: nameOf(c, m.authorId) + ' wrote: ', detail: m.body.length > 140 ? m.body.slice(0, 140) + '…' : m.body, link: '#feed', quote: true });
    });
    return items.filter(function (i) { return i.at; }).sort(function (a, b) { return new Date(b.at) - new Date(a.at); }).slice(0, 8);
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
      ['Dungeon Master', (dm ? dm.displayName : '—') + (ctx.isDm ? ' (you)' : '')],
      c.startedAt ? ['Started', P().fmtDate(c.startedAt)] : ['Created', P().fmtDate(c.createdAt)],
    ];
    return '<section class="cw-ov-hero' + (c.coverUrl ? ' has-cover' : '') + '" aria-labelledby="ov-about">' +
      '<img class="cw-ov-hero-img" src="' + esc(c.coverUrl || (global.FodPlates ? global.FodPlates.campaignHero(c.id) : DEFAULT_PLATE)) + '" alt="" loading="eager">' +
      '<div class="cw-ov-hero-body"><h2 class="cw-visually-hidden" id="ov-about">About this campaign</h2>' +
      (c.description ? '<p class="cw-ov-lead">“' + esc(c.description) + '”</p>' : '<p class="cw-ov-lead cw-ov-lead-empty">No description yet.' + (ctx.isDm ? ' <a href="#settings">Add one in Campaign Settings</a>.' : '') + '</p>') +
      '<dl class="cw-ov-facts">' + rows.map(function (r) { return '<div><dt>' + r[0] + '</dt><dd>' + esc(r[1]) + '</dd></div>'; }).join('') + '</dl></div></section>';
  }

  function setupBanner(ctx) {
    var c = ctx.campaign;
    if (c.status === 'archived') return '<p class="cw-banner">This campaign is archived and read-only. ' + (ctx.isDm ? '<a href="#settings">Restore it in Campaign Settings</a> to continue.' : 'The Dungeon Master can restore it.') +
      ' Its Logbook stays open, and <a href="#logbook/book">its book</a> keeps the chronicle for the whole group.</p>';
    if (c.phase !== 'recruiting') return '';
    var issues = P().readiness(c);
    if (!issues.length) {
      return '<div class="cw-banner is-ok"><strong>Everyone is here and every character is ready.</strong> ' + (ctx.isDm ? '<a href="#settings/members">Start the campaign in Campaign Settings → Members</a>.' : 'Waiting for the Dungeon Master to start the campaign.') + '</div>';
    }
    // The DM's next step is usually inviting people, so the invite code is right here (it also stays in Settings → Members).
    var invite = ctx.isDm && c.status === 'active' && c.inviteCode && c.roster.length < c.requiredPlayers
      ? '<p class="cw-ov-invite">Invite code <span class="cv-code" id="ov-code">' + esc(c.inviteCode) + '</span> <button type="button" class="btn btn-secondary btn-sm" data-ov="copy-code">Copy code</button>' +
        '<span class="cw-muted"> Players enter it under Dashboard → Campaigns → Join campaign.</span></p>'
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

  function activityCard(state, ctx) {
    var body;
    if (state.error) body = '<p class="cw-muted">' + esc(state.error) + '</p>';
    else {
      body = state.items.length ? '<ul class="cw-activity cw-timeline">' + state.items.map(function (i) {
        var inner = '<span class="cw-activity-icon" aria-hidden="true">' + i.icon + '</span><span class="cw-activity-text"><span>' + esc(i.text) + '</span>' +
          (i.detail ? (i.quote ? '<q class="cw-quote">' + esc(i.detail) + '</q>' : '<span class="cw-muted cw-clamp">' + esc(i.detail) + '</span>') : '') + '</span>' +
          '<time class="cw-activity-time" datetime="' + esc(i.at) + '" title="' + esc(P().fmtDateTime(i.at)) + '">' + esc(UI().countdown(i.at).replace('started ', '')) + '</time>';
        return '<li>' + (i.link ? '<a class="cw-activity-row" href="' + esc(i.link) + '">' + inner + '</a>' : '<div class="cw-activity-row">' + inner + '</div>') + '</li>';
      }).join('') + '</ul>' : '<p class="cw-muted">Nothing has happened yet. Messages, meetings and new members show up here.</p>';
    }
    return '<section class="cw-card"><div class="cw-card-head"><h2 class="cw-card-title">Recent activity</h2></div>' + body + '</section>';
  }

  function partyCard(ctx) {
    var c = ctx.campaign;
    var rows = c.roster.map(function (m) {
      var s = m.role === 'owner' ? null : P().summarize(m.character, c);
      // a player's row shows their character's portrait (their own, or the class plate), as in the Design System mock
      var pic = s ? P().portraitOf(m.character, s.className) : null;
      return '<li class="cw-party-row">' + (pic ? '<img class="cw-avatar cw-avatar-portrait" src="' + esc(pic) + '" alt="">' : P().avatarHtml(m, 'cw-avatar')) + '<div><strong>' + esc(m.displayName) + (m.isMe ? ' (you)' : '') + '</strong>' +
        '<span class="cw-muted">' + (m.role === 'owner' ? 'Dungeon Master' : s ? esc(m.characterName + ' · ' + s.short) : 'No character yet') + '</span></div></li>';
    }).join('');
    return '<section class="cw-card"><div class="cw-card-head"><h2 class="cw-card-title">Party</h2><a class="cw-link" href="#characters">Open Party</a></div><ul class="cw-party">' + rows + '</ul></section>';
  }

  // Logbook: the DM sees the drafts waiting for review (clips, battles, recaps); players see what has been published.
  function logbookCard(state, ctx) {
    var body;
    if (state.error) body = '<p class="cw-muted">' + esc(state.error) + '</p>';
    else if (state.loading) body = '<p class="cw-loading" role="status">Loading the Logbook…</p>';
    else if (ctx.isDm) {
      body = state.drafts
        ? '<p class="cw-muted">' + state.drafts + (state.drafts === 1 ? ' draft is' : ' drafts are') + ' waiting for you to review: clips, battles and recaps from your sessions.</p><a class="btn btn-secondary btn-sm" href="#logbook">Review drafts</a>'
        : '<p class="cw-muted">Nothing is waiting for review. Clips, battles and session recaps appear here as drafts.</p><a class="btn btn-secondary btn-sm" href="#logbook">Open the Logbook</a>';
    } else {
      body = state.published
        ? '<p class="cw-muted">' + state.published + (state.published === 1 ? ' story is' : ' stories are') + ' in the campaign\'s Logbook.</p><a class="btn btn-secondary btn-sm" href="#logbook">Read the Logbook</a>'
        : '<p class="cw-muted">Nothing has been published yet. The Dungeon Master shares recaps and moments here.</p>';
    }
    var badge = ctx.isDm && state.drafts ? '<span class="cw-pill cw-pill-warn">' + state.drafts + (state.drafts === 1 ? ' draft' : ' drafts') + '</span>' : '';
    return '<section class="cw-card"><div class="cw-card-head"><h2 class="cw-card-title">Logbook</h2>' + badge + '</div>' + body + '</section>';
  }

  async function render(root, ctx) {
    var alive = true;
    root.innerHTML = '<div class="cw-page cw-overview"><h2 class="cw-visually-hidden">Overview</h2><div id="ov-body"></div></div>';
    var body = root.querySelector('#ov-body');
    var state = { meeting: { next: null, error: null }, activity: { items: [], error: null }, logbook: { loading: true, drafts: 0, published: 0, error: null } };
    var timer = null;

    function draw() {
      if (!alive) return;
      body.innerHTML = setupBanner(ctx) + heroCard(ctx) + (ctx.isDm ? '<div id="ov-session" class="cw-ov-session"></div>' : '') +
        '<div class="cw-grid cw-ov-grid">' + meetingCard(state.meeting, ctx) + partyCard(ctx) + logbookCard(state.logbook, ctx) + activityCard(state.activity, ctx) + '</div>';
    }

    async function load() {
      var campaignId = ctx.id;
      var results = await Promise.all([D().listMeetings(campaignId), D().listMessages(campaignId), D().listMemories ? D().listMemories(campaignId) : Promise.resolve(null)]);
      if (!alive) return;
      var meetings = results[0].ok ? results[0].meetings : [];
      var messages = results[1].ok ? results[1].messages.slice(-5) : [];
      state.meeting = results[0].ok ? { next: nextMeeting(meetings, Date.now()), error: null } : { next: null, error: results[0].message };
      var failed = !results[0].ok && !results[1].ok ? results[0].message : null;
      state.activity = failed ? { items: [], error: failed } : { items: buildActivity(ctx.campaign, meetings, messages), error: null };
      var mem = results[2];
      var list = mem && mem.ok ? (mem.memories || []) : [];
      state.logbook = !mem ? { loading: false, drafts: 0, published: 0, error: null } : mem.ok
        ? { loading: false, drafts: list.filter(function (m) { return m.status === 'draft'; }).length, published: list.filter(function (m) { return m.status === 'published'; }).length, error: null }
        : { loading: false, drafts: 0, published: 0, error: mem.message };
      draw();
    }

    draw();
    // The DM's session card keeps its own state; it is re-attached after each redraw of the page.
    var sessionHost = document.createElement('div');
    var sessionOff = ctx.isDm && global.FogSessionCard ? global.FogSessionCard.mount(sessionHost, ctx) : null;
    var origDraw = draw;
    draw = function () { origDraw(); var slot = body.querySelector('#ov-session'); if (slot && sessionOff) slot.appendChild(sessionHost); };
    draw();
    await load();
    timer = global.setInterval(function () {
      root.querySelectorAll('[data-countdown]').forEach(function (el) { el.textContent = UI().countdown(el.getAttribute('data-countdown')); });
    }, 30000);
    function onClick(e) {
      if (!e.target.closest('[data-ov="copy-code"]')) return;
      var code = ctx.campaign.inviteCode;
      var say = function (text) { if (global.FodUI) global.FodUI.toast(text); else UI().notice(text); };
      if (navigator.clipboard) navigator.clipboard.writeText(code).then(function () { say('Invite code ' + code + ' copied.'); }, function () { say('Invite code: ' + code); });
      else say('Invite code: ' + code);
    }
    root.addEventListener('click', onClick);
    var offs = [ctx.on('meeting', load), ctx.on('message', load), ctx.on('memory', load), ctx.on('campaign', draw), function () { root.removeEventListener('click', onClick); }];
    return function cleanup() {
      alive = false;
      global.clearInterval(timer);
      offs.forEach(function (off) { off(); });
      if (sessionOff) sessionOff();
    };
  }

  global.FogCampaignPages = global.FogCampaignPages || {};
  global.FogCampaignPages.overview = { render: render, nextMeeting: nextMeeting };
})(window);
