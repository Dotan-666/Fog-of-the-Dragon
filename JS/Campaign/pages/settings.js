/**
 * Campaign Settings: campaign information for everyone; for the Dungeon Master also name, description, cover image,
 * visibility, people needed, starting level, rules edition, content source, the adventure the campaign runs, plan
 * features, archive/restore and delete. Creating a campaign asks only for the name, party size and cover (owner,
 * 2026-12-06); everything else starts with defaults and is changed here. The Dashboard opens this page right after
 * creating one, with sessionStorage 'fod_campaign_created' = the campaign id: a one-time welcome note for the DM.
 * Players can read the campaign information and leave the campaign (until it starts).
 * Members (the party, the invite code, removing players, Start Campaign) is a section of this page, drawn by
 * pages/members.js; #members and #settings/members open it.
 * Scheduling (automatic scheduling: how often, session length, plan ahead, notice, where) is a section too; it is on by
 * default (migration 20261205120000_schedule_rhythm_default_on.sql) and #settings/scheduling opens it. Each person's
 * usual times stay on the Schedule page.
 *
 * Changes go through FogCampaignStore (the same code the Dashboard's campaign list uses); the database enforces who
 * may change what, so hiding a button here is a convenience and never the protection.
 */
(function (global) {
  'use strict';

  var P = function () { return global.FogCampaignParty; };
  var UI = function () { return global.FogCampaignUI; };
  var S = function () { return global.FogCampaignStore; };
  var SOURCE_NAMES = { homebrew: 'Homebrew campaign', existing: 'Existing (published) adventure' };
  var CREATED_KEY = 'fod_campaign_created';

  function esc(s) { return UI().esc(s); }

  function card(title, desc, body, cls) {
    return '<section class="form-card cw-legacy-card' + (cls ? ' ' + cls : '') + '"><div class="card-header"><div><h2 class="card-title">' + title + '</h2>' +
      (desc ? '<p class="card-desc">' + desc + '</p>' : '') + '</div></div><div class="card-body">' + body + '</div></section>';
  }

  function infoCard(c, isDm) {
    var dm = c.roster.find(function (m) { return m.role === 'owner'; });
    var row = function (l, v) { return '<div class="cv-info-item"><dt>' + l + '</dt><dd>' + v + '</dd></div>'; };
    return card('Campaign information', 'Details recorded for this campaign.',
      '<dl class="cv-info-grid">' +
      row('Status', esc(P().statusLabel(c))) + row('Dungeon Master', esc(dm ? dm.displayName : '—') + (isDm ? ' (you)' : '')) +
      row('Game system', 'D&amp;D 5e') + row('Rules edition', esc(global.FogEditions ? global.FogEditions.label(c.rulesEdition) : 'D&D 5e (2024 rules)')) + row('Content source', esc(SOURCE_NAMES[c.source] || c.source)) +
      row('Starting level', String(c.startingLevel)) + row('People needed to start', c.requiredPlayers + ' (including the DM)') +
      row('Who can join', 'Invited players only (invite code)') +
      row('Created', esc(P().fmtDateTime(c.createdAt))) + (c.startedAt ? row('Started', esc(P().fmtDateTime(c.startedAt))) : '') + (c.archivedAt ? row('Archived', esc(P().fmtDateTime(c.archivedAt))) : '') +
      '</dl>' + (c.description ? '<h3 class="cv-subheading">Description</h3><p class="cv-description">' + esc(c.description) + '</p>' : ''));
  }

  function settingsCard(c, plan) {
    var ro = c.status === 'archived';
    var dis = ro ? ' disabled' : '';
    var locked = c.phase === 'started';
    var disLock = ro || locked ? ' disabled' : '';
    var maxPeople = Number.isFinite(plan.maxPeople) ? ' max="' + plan.maxPeople + '"' : '';
    var cover = c.coverUrl ? '<img class="cover-preview" src="' + esc(c.coverUrl) + '" alt="Current cover">' : '<p class="cv-note">No cover image.</p>';
    // Content source: the same two choices the create form used to offer (content_source: homebrew | existing).
    var source = function (value, label, desc) {
      return '<label class="access-option-card"><input type="radio" name="csSource" value="' + value + '" class="access-radio"' + ((c.source === 'existing' ? 'existing' : 'homebrew') === value ? ' checked' : '') + disLock + '><div class="access-option-content"><div class="access-header"><span class="access-title">' + label + '</span></div><span class="access-desc">' + desc + '</span></div></label>';
    };
    // Rules edition: changeable until a character is in the campaign (the database refuses it after that).
    var E = global.FogEditions;
    var hasCharacters = c.roster.some(function (m) { return m.character; });
    var disEd = ro || hasCharacters ? ' disabled' : '';
    var editions = E ? E.list() : [{ id: '5e-2024', label: 'D&D 5e (2024 rules)', available: true }];
    var edNote = hasCharacters ? 'Locked: characters have joined, and each character is built for one edition.' : 'Characters must use the same edition to join. It can\'t change once a character has joined.';
    return card('Edit campaign', ro ? 'This campaign is archived. Restore it to change its settings.' : locked ? 'Name, description, visibility and cover can change any time. The starting setup is locked since the start.' : 'A new campaign starts with defaults. Change any of these until the campaign starts.',
      '<form class="cv-settings-form" id="cs-form" novalidate><fieldset' + dis + ' class="cv-fieldset">' +
      '<div class="form-group"><label for="cs-name" class="form-label">Campaign name <span class="required-star">*</span></label><input type="text" id="cs-name" class="form-control" value="' + esc(c.name) + '" maxlength="80" required></div>' +
      '<div class="form-group"><label for="cs-description" class="form-label">Short description</label><textarea id="cs-description" class="form-control form-textarea" rows="3" maxlength="2000">' + esc(c.description) + '</textarea></div>' +
      '<div class="form-row"><div class="form-group col-half"><label for="cs-level" class="form-label">Starting level</label><input type="number" id="cs-level" class="form-control" min="1" max="20" value="' + c.startingLevel + '" required' + disLock + '>' + (locked ? '<span class="cv-note">Locked since the start.</span>' : '') + '</div>' +
      '<div class="form-group col-half"><label for="cs-players" class="form-label">People needed to start (incl. DM)</label><input type="number" id="cs-players" class="form-control" min="' + Math.max(1, c.roster.length) + '"' + maxPeople + ' value="' + c.requiredPlayers + '" required' + disLock + '>' +
      '<span class="cv-note">' + esc(plan.name) + ' plan: up to ' + (Number.isFinite(plan.maxPeople) ? plan.maxPeople : 'unlimited') + ' people.</span></div></div>' +
      '<div class="form-row"><div class="form-group col-half"><label for="cs-edition" class="form-label">Rules edition</label><select id="cs-edition" class="form-control" aria-describedby="cs-edition-note"' + disEd + '>' +
      editions.map(function (e) { return '<option value="' + esc(e.id) + '"' + (e.id === c.rulesEdition ? ' selected' : '') + (e.available || e.id === c.rulesEdition ? '' : ' disabled') + '>' + esc(e.label) + (e.available ? '' : ' (coming soon)') + '</option>'; }).join('') +
      '</select><span class="cv-note" id="cs-edition-note">' + edNote + '</span></div></div>' +
      '<div class="form-group"><span class="form-label" id="cs-source-l">Content source</span><div class="access-options-grid" role="radiogroup" aria-labelledby="cs-source-l">' +
      source('homebrew', 'Homebrew campaign', 'Your own story and world, written in Adventures.') +
      source('existing', 'Existing (published) adventure', 'A published adventure from the Marketplace, added to your Adventures from My library.') + '</div>' +
      (locked ? '<span class="cv-note">Locked since the start.</span>' : '') + '</div>' +
      '<div class="form-group"><span class="form-label">Cover image</span><div class="cv-cover" id="cs-cover">' + cover + '</div><div class="cv-cover-actions"><label class="btn btn-secondary btn-sm">Change cover<input type="file" id="cs-cover-input" accept="image/png,image/jpeg,image/webp,image/gif" hidden' + dis + '></label>' +
      (c.coverUrl ? '<button type="button" class="cv-link-btn" data-cs="remove-cover"' + dis + '>Remove cover</button>' : '') + '</div></div></fieldset>' +
      (ro ? '' : '<div class="form-actions-footer"><button type="submit" class="btn btn-primary">Save settings</button></div>') + '</form>');
  }

  function lockCard(c, isDm) {
    if (c.phase !== 'started') return '';
    return card('Locked since the start', 'The campaign started ' + esc(P().fmtDateTime(c.startedAt)) + '. These can no longer be changed in the ordinary way, so nothing shifts under the players.',
      '<ul class="cw-plain-list"><li><strong>The adventure</strong> this campaign runs</li><li><strong>The party and their characters</strong> (no replacing, no removing)</li><li><strong>The starting setup</strong>: starting level, people needed, content source</li></ul>' +
      '<p class="cv-note">Still allowed: meetings, recaps, combat, name, description, cover and visibility, and characters gaining <strong>one level at a time</strong> (Characters → "Record level-up").</p>' +
      '<p class="cv-note">A mistake in the setup can be corrected by the Dungeon Master with a written reason. Every correction is saved in the campaign history for everyone to see.</p>' +
      (isDm && c.status === 'active' ? '<button type="button" class="btn btn-secondary btn-sm" data-cs="override-level">Correct the starting level…</button>' : ''), 'cw-lock-card');
  }

  // ---- Scheduling ---------------------------------------------------------------------------------------------------
  var EVERY = [[1, 'Every week'], [2, 'Every 2 weeks'], [4, 'Every 4 weeks']];
  var LENGTH = [[120, '2 hours'], [180, '3 hours'], [240, '4 hours'], [300, '5 hours'], [360, '6 hours']];
  var AHEAD = [[7, '1 week'], [14, '2 weeks'], [21, '3 weeks']];
  var NOTICE = [[1, '1 day'], [2, '2 days'], [3, '3 days'], [5, '5 days'], [7, '1 week']];
  var WHERE = [['fog', 'Meeting in the Fog'], ['link', 'Our own link'], ['in_person', 'In person']];
  var SAVED = {
    proposed: 'Scheduling saved. A time that fits everyone was proposed; each person was notified.',
    asked: 'Scheduling saved. Nothing fits everyone, so only the people who could unlock a time were asked.',
    upcoming: 'Scheduling saved. The next session is already planned; the scheduler plans the one after.',
    running: 'Scheduling saved. It takes over when the current request is finished.',
    later: 'Scheduling saved. The scheduler starts looking closer to the next session.',
    alone: 'Scheduling saved. It starts once someone else has joined.',
  };

  /**
   * The Scheduling section: the DM changes the automatic scheduling here; players see what it is set to. Keeps its own
   * state (like Members) and is re-attached after each redraw of the page. → { el, focus(), destroy() }
   */
  function mountScheduling(ctx) {
    var alive = true;
    var el = document.createElement('div');
    el.id = 'cs-scheduling';
    var st = { loading: true, rhythm: null, error: null, saving: false };
    var M = function () { return global.FogScheduleModel; };
    function summary(r) { return M() ? M().rhythmSummary(r) : ''; }

    function sel(name, opts, cur, dis) {
      return '<select class="form-control" id="cs-sch-' + name + '" name="' + name + '"' + dis + '>' + opts.map(function (o) { return '<option value="' + o[0] + '"' + (String(cur) === String(o[0]) ? ' selected' : '') + '>' + esc(o[1]) + '</option>'; }).join('') + '</select>';
    }
    function stateLine(r) {
      if (!r) return '';
      var on = Number(r.every) > 0;
      return '<p class="cs-sch-state' + (on ? ' is-on' : '') + '" role="status"><strong>' + (on ? 'On' : 'Off') + '</strong> · ' +
        esc(on ? summary(r) + (r.isDefault ? ' (the default)' : '') + (r.early === true ? ' · ' + ((M() && M().EARLY_NOTE) || 'plans the next session early') : '') : 'nothing is planned by itself. You can still schedule meetings and run polls yourself.') + '</p>';
    }
    function bodyHtml() {
      if (st.loading) return '<p class="cv-note" role="status">Loading the scheduling settings…</p>';
      if (st.error) return '<p class="cv-note">' + esc(st.error) + '</p>' + (st.notSetUp ? '' : '<button type="button" class="btn btn-secondary btn-sm" data-cs-sch="retry">Try again</button>');
      var r = st.rhythm;
      var on = Number(r.every) > 0;
      if (!ctx.isDm) {
        return stateLine(r) + '<p class="cv-note">The Dungeon Master sets this. Your usual times on the <a href="' + esc(ctx.refLink ? ctx.refLink('meetings', [], 'Campaign Settings') : '#meetings') + '">Schedule</a> page help the scheduler find a time that suits everyone; only the scheduler sees them.</p>';
      }
      var ro = ctx.campaign.status === 'archived';
      var dis = ro || st.saving ? ' disabled' : '';
      var where = r.where || 'fog';
      return stateLine(r) +
        '<form class="cs-sch-form" id="cs-sch-form" novalidate><fieldset class="cv-fieldset"' + (ro ? ' disabled' : '') + '>' +
        '<label class="cs-sch-switch"><input type="checkbox" name="on" role="switch"' + (on ? ' checked' : '') + dis + '><span><strong>Plan sessions automatically</strong>' +
        '<span class="cv-note">The scheduler checks every few minutes. When no session is planned it looks for a time that fits everyone\'s usual times and proposes it, and each person confirms. If nothing fits, it asks only the people who could unlock a time.</span></span></label>' +
        '<div class="cw-rhythm-grid">' +
        '<label class="cw-field"><span>How often</span>' + sel('every', EVERY, on ? r.every : (global.FogCampaignData.SCHEDULE_RHYTHM_DEFAULT || {}).every || 2, dis) + '</label>' +
        '<label class="cw-field"><span>Session length</span>' + sel('length', LENGTH, r.length || 240, dis) + '</label>' +
        '<label class="cw-field"><span>Plan ahead</span>' + sel('ahead', AHEAD, r.ahead || 21, dis) + '</label>' +
        '<label class="cw-field"><span>Notice (at least)</span>' + sel('notice', NOTICE, r.notice || 3, dis) + '</label>' +
        '<label class="cw-field"><span>Where</span>' + sel('where', WHERE, where, dis) + '</label>' +
        '<label class="cw-field" data-cs-where="link"' + (where === 'link' ? '' : ' hidden') + '><span>Meeting link</span><input class="form-control" name="link" maxlength="190" placeholder="https://" value="' + esc(r.link || '') + '"' + dis + '></label>' +
        '<label class="cw-field" data-cs-where="in_person"' + (where === 'in_person' ? '' : ' hidden') + '><span>Usual place (shown to the party)</span><input class="form-control" name="place" maxlength="200" placeholder="e.g. Dana\'s flat" value="' + esc(r.place || '') + '"' + dis + '></label>' +
        '</div>' +
        '<label class="cs-sch-switch"><input type="checkbox" name="early" role="switch"' + (r.early === true ? ' checked' : '') + dis + '><span><strong>Plan the next session as soon as one is booked</strong>' +
        '<span class="cv-note">Don\'t wait until the booked session has been played: the scheduler starts finding the one after it once that time is within the plan-ahead window.</span></span></label>' +
        '</fieldset><p class="cw-form-error" role="alert" hidden></p>' +
        (ro ? '<p class="cv-note">Restore the campaign to change its scheduling.</p>' : '<div class="cs-sch-actions"><button type="submit" class="btn btn-secondary btn-sm"' + dis + '>' + (st.saving ? 'Saving…' : 'Save scheduling') + '</button></div>') + '</form>';
    }
    function draw() {
      if (!alive) return;
      var had = el.querySelector('#cs-sch-h');
      var focused = had && document.activeElement === had;
      el.innerHTML = card('<span id="cs-sch-h" tabindex="-1">Scheduling</span>', ctx.isDm ? 'Automatic scheduling finds the next session from everyone\'s usual times. It is on unless you switch it off.' : 'How the next session is found.', bodyHtml(), 'cs-scheduling-card');
      if (focused) el.querySelector('#cs-sch-h').focus({ preventScroll: true });
    }
    async function load() {
      st.loading = true; st.error = null; draw();
      try { await global.FogCampaignRouter.loadScripts(['Campaign/schedule-model.js']); } catch (e) { /* the summary falls back to plain words */ }
      var res = await global.FogCampaignData.getScheduleRhythm(ctx.id);
      if (!alive) return;
      st.loading = false;
      if (!res.ok) { st.error = res.message; st.notSetUp = !!res.notSetUp; draw(); return; }
      st.rhythm = res.rhythm;
      draw();
    }
    el.addEventListener('click', function (e) { if (e.target.closest('[data-cs-sch="retry"]')) load(); });
    el.addEventListener('change', function (e) {
      var f = e.target.closest('#cs-sch-form');
      if (f && e.target.name === 'where') f.querySelectorAll('[data-cs-where]').forEach(function (x) { x.hidden = x.getAttribute('data-cs-where') !== e.target.value; });
    });
    el.addEventListener('submit', async function (e) {
      var f = e.target.closest('#cs-sch-form');
      if (!f) return;
      e.preventDefault();
      if (st.saving) return;
      var err = f.querySelector('.cw-form-error');
      err.hidden = true;
      var on = f.on.checked;
      var r = { every: on ? Number(f.every.value) : 0, length: Number(f.length.value), ahead: Number(f.ahead.value), notice: Number(f.notice.value), where: f.where.value,
        link: f.link.value.trim() || null, place: f.place.value.trim() || null, title: (st.rhythm && st.rhythm.title) || 'Next session', early: f.early.checked };
      st.saving = true;
      f.querySelector('[type=submit]').disabled = true;
      f.querySelector('[type=submit]').textContent = 'Saving…';
      var res;
      try { res = await global.FogCampaignData.setScheduleRhythm(ctx.id, r); }
      catch (x) { res = { ok: false, message: 'The scheduling settings couldn\'t be saved. Check the connection and try again.' }; }
      st.saving = false;
      if (!alive) return;
      if (!res.ok) { f.querySelector('[type=submit]').disabled = false; f.querySelector('[type=submit]').textContent = 'Save scheduling'; err.textContent = res.message; err.hidden = false; return; }
      var s = res.result && res.result.status;
      UI().notice(r.every === 0 ? 'Automatic scheduling is off. Nothing is planned by itself; a plan already running stays until you cancel it.' : SAVED[s] || 'Scheduling saved.');
      load();
    });
    load();
    return {
      el: el,
      focus: function () {
        el.scrollIntoView({ block: 'start' });
        var h = el.querySelector('#cs-sch-h');
        if (h) h.focus({ preventScroll: true });
      },
      destroy: function () { alive = false; },
    };
  }

  function adventureCard() {
    return card('Adventure', 'Every campaign runs one of your adventures. It stays in Adventures, private to you; players never see it (only what you share from Campaign Content).',
      '<div id="cs-adventure" class="cv-adventure"><p class="cv-note">Loading your adventures…</p></div>', 'cv-adventure-card');
  }

  function featuresCard(plan) {
    var rows = [
      ['Schedule', 'Schedule sessions; the scheduler finds a time that suits everyone from their usual times, and everyone confirms.'],
      ['Meeting in the Fog', 'Voice and video for the campaign\'s members, opened by the Dungeon Master from the Campaign Feed.'],
      ['Music', 'The shared music player; in Meeting in the Fog the Dungeon Master can share what is playing.'],
      ['Combat', 'An encounter tracker with initiative, conditions and dice.'],
    ];
    return card('Plan & features', 'The ' + esc(plan.name) + ' plan allows ' + (Number.isFinite(plan.activeCampaigns) ? plan.activeCampaigns : 'unlimited') + ' active campaign' + (plan.activeCampaigns === 1 ? '' : 's') + ' that you run and ' + (Number.isFinite(plan.maxPeople) ? 'up to ' + plan.maxPeople : 'any number of') + ' people per campaign.',
      '<ul class="cw-plain-list">' + rows.map(function (r) { return '<li><strong>' + r[0] + ':</strong> ' + r[1] + '</li>'; }).join('') + '</ul>' +
      '<p class="cv-note">Plans are managed on the Upgrade page of the Dashboard.</p>');
  }

  function actionsCard(c, isDm) {
    if (!isDm) {
      return c.phase === 'recruiting'
        ? card('Leave campaign', 'You can leave until the campaign starts.', '<button type="button" class="btn btn-danger-outline" data-cs="leave">Leave campaign</button>')
        : card('Leave campaign', 'The party is locked, so players can\'t leave once a campaign has started.', '');
    }
    var archived = c.status === 'archived';
    return card(archived ? 'Archive' : 'Campaign actions', archived ? 'Archived campaigns keep their info, party and history but don\'t use an active campaign slot.' : 'Archiving frees an active campaign slot and keeps everything about the campaign.',
      '<div class="cv-actions">' + (archived ? '<button type="button" class="btn btn-primary" data-cs="restore">Restore campaign</button>' : '<button type="button" class="btn btn-secondary" data-cs="archive">Archive campaign</button>') +
      '<button type="button" class="btn btn-danger-outline" data-cs="delete">Delete campaign</button></div>');
  }

  /** True once, right after the Dashboard created this campaign and opened its settings (DM only). Clears the key. */
  function justCreated(ctx) {
    if (!ctx.isDm) return false;
    try {
      if (global.sessionStorage.getItem(CREATED_KEY) !== ctx.id) return false;
      global.sessionStorage.removeItem(CREATED_KEY);
      return true;
    } catch (e) { return false; }
  }

  function welcomeHtml(c) {
    var invite = c.phase === 'recruiting' && c.status === 'active' && c.inviteCode;
    return '<section class="cs-welcome" id="cs-welcome" tabindex="-1" aria-labelledby="cs-welcome-h"><div class="cs-welcome-text">' +
      '<h3 class="cs-welcome-title" id="cs-welcome-h">Your campaign is created</h3>' +
      '<p>Everything below starts with defaults. Change what you like, then invite your players.</p>' +
      (invite ? '<div class="cs-welcome-actions"><span class="cv-note">Invite code <strong>' + esc(c.inviteCode) + '</strong></span><button type="button" class="btn btn-secondary btn-sm" data-cs="welcome-invite">Invite players</button></div>' : '') +
      '</div><button type="button" class="cw-icon-btn" data-cs="welcome-close" aria-label="Dismiss this note">&#10005;</button></section>';
  }

  function render(host, ctx, params) {
    var alive = true;
    var busy = false;
    var pendingCover; // undefined = unchanged, null = removed, string = new data URL
    var welcome = justCreated(ctx);
    host.innerHTML = '<div class="cw-page cw-settings"><header class="cw-page-head"><div><h2 class="cw-page-title" tabindex="-1">Campaign Settings</h2>' +
      '<p class="cw-page-sub">' + (ctx.isDm ? 'Manage this campaign. Only you, its Dungeon Master, can change these.' : 'Information about this campaign.') + '</p></div></header>' +
      '<div class="create-campaign-wrapper campaign-view-page cw-legacy">' + (welcome ? welcomeHtml(ctx.campaign) : '') +
      '<p class="create-campaign-message" id="cs-message" role="status" hidden></p><div id="cs-body"></div></div></div>';
    var body = host.querySelector('#cs-body');
    var message = host.querySelector('#cs-message');
    // Members keeps its own state and redraws itself; it is re-attached after each redraw of this page.
    var membersHost = null, membersOff = null;
    if (global.FogCampaignPages.members && global.FogCampaignPages.members.mountSection) {
      membersHost = document.createElement('div');
      membersHost.id = 'cs-members';
      membersOff = global.FogCampaignPages.members.mountSection(membersHost, ctx);
    }
    var sched = mountScheduling(ctx);
    function say(t) { message.textContent = t; message.hidden = !t; }

    function draw() {
      if (!alive) return;
      var c = ctx.campaign;
      var plan = S().plan();
      body.innerHTML = lockCard(c, ctx.isDm) + infoCard(c, ctx.isDm) + '<div id="cs-members-slot"></div>' + (ctx.isDm ? settingsCard(c, plan) : '') + '<div id="cs-scheduling-slot"></div>' + (ctx.isDm ? adventureCard() + featuresCard(plan) : '') + actionsCard(c, ctx.isDm);
      var slot = body.querySelector('#cs-members-slot');
      if (slot && membersHost) slot.appendChild(membersHost);
      var sslot = body.querySelector('#cs-scheduling-slot');
      if (sslot) sslot.replaceWith(sched.el);
      pendingCover = undefined;
      if (ctx.isDm) fillAdventure(c);
    }

    async function fillAdventure(c) {
      var res = await global.FogAdventureStore.list();
      var el = host.querySelector('#cs-adventure');
      if (!alive || !el || ctx.campaign !== c) return;
      if (!res.ok) { el.innerHTML = '<p class="cv-note">' + esc(res.message) + '</p>'; return; }
      var linked = res.adventures.find(function (a) { return a.id === c.adventureId; });
      var choices = res.adventures.filter(function (a) { return a.status !== 'archived' || a.id === c.adventureId; });
      var ro = c.status === 'archived';
      if (c.phase === 'started') {
        el.innerHTML = (linked ? '<p class="cv-adventure-linked"><strong>' + esc(linked.title) + '</strong> <span class="cv-note">' + linked.chapterCount + ' chapters · ' + linked.sectionCount + ' sections · locked since the start</span> <a href="#content">Open Adventures</a></p>' : '<p class="cv-banner">The adventure this campaign used no longer exists.</p>') +
          (ro ? '' : '<p class="cv-note">The adventure can\'t be switched once the campaign has started.</p><button type="button" class="btn btn-secondary btn-sm" data-cs="override-adventure">Correct a mistake…</button>');
        return;
      }
      el.innerHTML = (linked
        ? '<p class="cv-adventure-linked"><strong>' + esc(linked.title) + '</strong> <span class="cv-note">' + linked.chapterCount + ' chapters · ' + linked.sectionCount + ' sections</span> <a href="#content">Open Adventures</a> · <a href="' + esc(ctx.dashboardUrl('#adventures/' + linked.id)) + '">Open in editor</a></p>' +
          (!linked.chapterCount && !linked.sectionCount ? '<p class="cv-note">This adventure is still empty. Write it in the editor, or switch to another of your adventures below.</p>' : '')
        : '<p class="cv-banner"><strong>Choose an adventure.</strong> ' + (c.adventureId ? 'The adventure this campaign used no longer exists.' : 'This campaign has no adventure yet.') + ' It can\'t start until it has one.</p>') +
        (ro ? '' : (choices.length
          ? '<div class="cv-adventure-pick"><select class="form-control" id="cs-adventure-select" aria-label="Adventure">' + (linked ? '' : '<option value="">Choose an adventure…</option>') + choices.map(function (a) { return '<option value="' + esc(a.id) + '"' + (a.id === c.adventureId ? ' selected' : '') + '>' + esc(a.title) + '</option>'; }).join('') + '</select> <button type="button" class="btn btn-secondary btn-sm" data-cs="set-adventure">' + (linked ? 'Switch adventure' : 'Use this adventure') + '</button></div>'
          : '<p class="cv-note">You have no adventures yet. <a href="' + esc(ctx.dashboardUrl('#adventures')) + '">Write one in Adventures</a>.</p>'));
    }

    async function run(fn, okText) {
      if (busy) return;
      busy = true;
      say('Working…');
      try {
        var res = await fn();
        if (!alive) return;
        if (res && !res.ok) { say(res.message); return; }
        say(okText || '');
        await ctx.reload();
        draw();
      } finally { busy = false; }
    }

    host.addEventListener('click', async function (e) {
      var b = e.target.closest('[data-cs]');
      if (!b) return;
      var c = ctx.campaign;
      var a = b.getAttribute('data-cs');
      if (a === 'set-adventure') {
        var pick = host.querySelector('#cs-adventure-select');
        if (!pick || !pick.value) { say('Choose one of your adventures first.'); return; }
        if (pick.value === c.adventureId) { say('That adventure is already used by this campaign.'); return; }
        var ok = await UI().confirm({ title: 'Switch adventure?', message: 'The campaign will run the selected adventure instead. Progress you recorded in Adventures refers to the old adventure\'s sections.', confirmLabel: 'Switch' });
        if (ok) run(function () { return S().setAdventure(c.id, pick.value); }, 'This campaign now runs the selected adventure.');
      } else if (a === 'override-adventure') {
        var lres = await global.FogAdventureStore.list();
        var opts = lres.ok ? lres.adventures.filter(function (x) { return x.status !== 'archived' && x.id !== c.adventureId; }) : [];
        if (!opts.length) { say(lres.ok ? 'You have no other adventure to switch to.' : lres.message); return; }
        var ans = await UI().reasonDialog({ title: 'Switch the campaign\'s adventure', message: 'The campaign has started, so the adventure is normally locked. Choose the adventure it should run from now on. Progress you recorded refers to the old adventure\'s sections.',
          extraHtml: '<label class="cw-field"><span>New adventure</span><select class="form-control" name="adv">' + opts.map(function (x) { return '<option value="' + esc(x.id) + '">' + esc(x.title) + '</option>'; }).join('') + '</select></label>' });
        if (ans) run(function () { return S().overrideLock(c.id, 'set_adventure', { adventure_id: ans.form.adv.value }, ans.reason); }, 'The adventure was changed and the correction is in the campaign history.');
      } else if (a === 'override-level') {
        var an2 = await UI().reasonDialog({ title: 'Correct the starting level', message: 'Only for a mistake in the setup: this does not change any character\'s level.',
          extraHtml: '<label class="cw-field"><span>Starting level</span><input class="form-control" type="number" min="1" max="20" name="lvl" value="' + c.startingLevel + '"></label>' });
        if (an2) run(function () { return S().overrideLock(c.id, 'set_starting_level', { level: Number(an2.form.lvl.value) }, an2.reason); }, 'The starting level was corrected and the correction is in the campaign history.');
      } else if (a === 'archive') {
        var okA = await UI().confirm({ title: 'Archive "' + c.name + '"?', message: 'It becomes read-only and frees an active campaign slot. You can restore it later.', confirmLabel: 'Archive' });
        if (okA) run(function () { return S().archive(c.id); }, 'Campaign archived. Its info, party and history are kept.');
      } else if (a === 'restore') run(function () { return S().restore(c.id); }, 'Campaign restored.');
      else if (a === 'delete') {
        var okD = await UI().confirm({ title: 'Delete "' + c.name + '" for everyone?', message: 'The campaign, its party, messages, meetings and encounter are removed for every member. This can\'t be undone. (Archive it instead to keep everything.)', confirmLabel: 'Delete forever', danger: true, requireText: c.name });
        if (!okD) return;
        var res = await S().remove(c.id);
        if (!res.ok) say(res.message); else global.location.href = ctx.dashboardUrl('#campaigns');
      } else if (a === 'leave') {
        var okL = await UI().confirm({ title: 'Leave "' + c.name + '"?', message: 'You can rejoin with the invite code while there is room.', confirmLabel: 'Leave campaign', danger: true });
        if (!okL) return;
        var r = await S().removeMember(c.id, ctx.me.id);
        if (!r.ok) say(r.message); else global.location.href = ctx.dashboardUrl('#campaigns');
      } else if (a === 'welcome-close') {
        var note = host.querySelector('#cs-welcome');
        if (note) note.remove();
        host.querySelector('.cw-page-title').focus({ preventScroll: true });
      } else if (a === 'welcome-invite') {
        var copy = membersHost && membersHost.querySelector('[data-mb="copy"]');
        var target = copy ? copy.closest('section') || copy : membersHost;
        if (target) target.scrollIntoView({ block: 'start', behavior: 'smooth' });
        if (copy) copy.focus({ preventScroll: true });
      } else if (a === 'remove-cover') {
        pendingCover = null;
        host.querySelector('#cs-cover').innerHTML = '<p class="cv-note">Cover will be removed when you save.</p>';
      }
    });

    host.addEventListener('change', function (e) {
      if (e.target.id !== 'cs-cover-input' || !e.target.files[0]) return;
      S().compressCover(e.target.files[0]).then(function (url) {
        pendingCover = url;
        host.querySelector('#cs-cover').innerHTML = '<img class="cover-preview" src="' + url + '" alt="New cover (not saved yet)">';
        say('New cover selected. Save settings to keep it.');
      }).catch(function (err) { say(err.message); });
    });

    host.addEventListener('submit', function (e) {
      if (e.target.id !== 'cs-form') return;
      e.preventDefault();
      var f = e.target;
      if (!f.reportValidity()) return;
      var patch = {
        name: f.querySelector('#cs-name').value, description: f.querySelector('#cs-description').value,
        startingLevel: f.querySelector('#cs-level').value, requiredPlayers: f.querySelector('#cs-players').value,
      };
      var srcPick = f.querySelector('[name="csSource"]:checked');
      if (srcPick) patch.source = srcPick.value;
      var ed = f.querySelector('#cs-edition');
      if (ed && !ed.disabled) patch.rulesEdition = ed.value;
      if (pendingCover !== undefined) patch.coverDataUrl = pendingCover;
      run(function () { return S().update(ctx.id, patch); }, 'Settings saved.');
    });

    draw();
    // A campaign update redraws the page; keep focus where it was inside the Scheduling section (it is re-attached, not rebuilt).
    var off = ctx.on('campaign', function () {
      if (busy) return;
      var active = document.activeElement;
      draw();
      if (active && sched.el.contains(active) && document.activeElement !== active) active.focus({ preventScroll: true });
    });
    if (membersHost && params && params.rest && params.rest[0] === 'members') global.requestAnimationFrame(function () { membersHost.scrollIntoView({ block: 'start' }); });
    if (params && params.rest && params.rest[0] === 'scheduling') global.requestAnimationFrame(function () { sched.focus(); });
    else if (welcome) global.requestAnimationFrame(function () { var n = host.querySelector('#cs-welcome'); if (n) n.focus({ preventScroll: true }); });
    return function cleanup() { alive = false; off(); sched.destroy(); if (membersOff) membersOff(); };
  }

  global.FogCampaignPages = global.FogCampaignPages || {};
  global.FogCampaignPages.settings = { render: render };
})(window);
