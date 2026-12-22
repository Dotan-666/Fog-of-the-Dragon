/**
 * Characters: the party's characters in this campaign.
 *
 * A campaign seat holds ONE shared snapshot of a character (campaign_members.character_data); nothing is duplicated
 * into a second table. Characters themselves are created and kept in the Character System (Dashboard → Characters);
 * here a player chooses one of theirs (or builds a new one with the Dashboard's creator) until the campaign starts, and
 * anyone can read the shared character. The numbers are recomputed with the same rules engine as the character sheet.
 */
(function (global) {
  // Rules editions (JS/fog-editions.js); without it everything is the 2024 rules.
  function campEd(c) { return (c && c.rulesEdition) || '5e-2024'; }
  function edOf(characterId) { var doc = global.FogCharacterStore && global.FogCharacterStore.get(characterId); return global.FogEditions ? global.FogEditions.ofCharacter(doc) : '5e-2024'; }
  function edShort(ed) { return global.FogEditions ? global.FogEditions.short(ed) : '5e 2024'; }
  'use strict';

  var P = function () { return global.FogCampaignParty; };
  var UI = function () { return global.FogCampaignUI; };
  var S = function () { return global.FogCampaignStore; };

  function esc(s) { return UI().esc(s); }

  function signed(n) { return n == null ? '—' : (n >= 0 ? '+' : '') + n; }

  // The quick guide ("What can I do on my turn?") is drawn by FogGuideView.renderTurn, shared with the character sheet.
  // Its scripts are loaded the first time a character is opened (the Party route itself only needs the rules engine).
  var GUIDE_SCRIPTS = ['character-engine/data/srd-5.2.1-glossary.js', 'character-engine/character-guide.js', 'Dashboard/characters/guide-view.js'];
  var guideReady = null;
  function loadGuide() {
    if (global.FogGuideView && global.FogGuideView.renderTurn && global.FogCharacterGuide) return Promise.resolve(true);
    if (!guideReady) {
      guideReady = global.FogCampaignRouter && global.FogCampaignRouter.loadScripts
        ? Promise.resolve(global.FogCampaignRouter.loadScripts(GUIDE_SCRIPTS)).then(function () { return !!(global.FogGuideView && global.FogGuideView.renderTurn); }, function () { guideReady = null; return false; })
        : Promise.resolve(false);
    }
    return guideReady;
  }

  /** Link to a spell's full page in the Bestiary (same tab, "← Back to <character>" there). */
  function spellHref(m) {
    if (!global.FogNav || !global.FogCampaignRouter) return null;
    var from = 'characters/' + encodeURIComponent(m.userId);
    return function (id) { return global.FogNav.link(global.FogCampaignRouter.hrefFor('bestiary', ['spell', id]), m.characterName, { from: from }); };
  }

  function detailHtml(m, s) {
    var ed = esc(global.FogEditions ? global.FogEditions.short(global.FogEditions.ofCharacter(m.character)) : '5e 2024');
    var guide = global.FogGuideView.renderTurn(s.doc, s.derived, { spellHref: spellHref(m), footnote: 'Worked out from the character shared with the campaign, with the ' + ed + ' rules.' });
    return '<div class="cw-detail"><header class="tg-head"><h2 class="cw-dialog-title">' + esc(m.characterName) + '</h2><p class="cw-muted">' + esc(s.line) + ' · played by ' + esc(m.displayName) + (m.isMe ? ' (you)' : '') + '</p></header>' + guide + '</div>';
  }

  function render(host, ctx, params) {
    var alive = true;
    var busy = false;
    host.innerHTML = '<div class="cw-page cw-characters"><header class="cw-page-head"><div><h2 class="cw-page-title">Party</h2>' +
      '<p class="cw-page-sub">The party\'s characters. They come from the Character System; this page shows the version shared with the campaign.</p></div></header>' +
      '<div class="create-campaign-wrapper campaign-view-page cw-legacy"><p class="create-campaign-message" id="ch-message" role="status" hidden></p><div id="ch-body"></div></div></div>';
    var body = host.querySelector('#ch-body');
    var message = host.querySelector('#ch-message');
    function say(t) { message.textContent = t; message.hidden = !t; }

    function seatCard(c, m) {
      var recruiting = c.phase === 'recruiting' && c.status === 'active';
      var s = P().summarize(m.character, c);
      var portrait = P().portraitOf(m.character, s && s.className);
      var headInner = (portrait ? '<img class="cw-portrait" src="' + esc(portrait) + '" alt="">' : '<span class="cw-portrait cw-portrait-empty" aria-hidden="true">' + esc((m.characterName || m.displayName || '?').charAt(0).toUpperCase()) + '</span>') +
        '<span class="cw-char-head-text"><span class="cw-char-name">' + esc(s ? m.characterName : 'No character yet') + '</span><span class="cw-muted">Player: ' + esc(m.displayName) + (m.isMe ? ' (you)' : '') + '</span></span>';
      // Tapping the character (portrait and name) opens what it can do on a turn.
      var head = s && s.derived
        ? '<h3 class="cw-char-head-h"><button type="button" class="cw-char-head cw-char-open" data-ch="details" data-user="' + esc(m.userId) + '" aria-label="' + esc('What can ' + m.characterName + ' do? Open the quick guide') + '">' + headInner + '</button></h3>'
        : '<h3 class="cw-char-head-h"><span class="cw-char-head">' + headInner + '</span></h3>';
      var info = '';
      if (s) {
        var ok = !s.errors.length;
        info = '<p class="cw-char-line">' + esc(s.line) + '</p><p class="cw-char-line cw-muted">' + esc(s.stats) + '</p><div class="cw-pills">' +
          '<span class="cv-pill ' + (ok ? 'is-ok' : 'is-warn') + '">' + (ok ? 'Ready' : 'Needs fixes') + '</span>' +
          (m.characterBuiltBy === 'dm' ? '<span class="cv-pill">Built by the DM</span>' : '') +
          (s.levelMismatch && c.phase !== 'started' ? '<span class="cv-pill is-warn">Level ' + s.level + '; campaign starts at ' + c.startingLevel + '</span>' : '') + '</div>' +
          (ok ? '' : '<details class="cv-errors"><summary>What needs fixing</summary><ul>' + s.errors.slice(0, 8).map(function (e) { return '<li>' + esc(e.message) + '</li>'; }).join('') + '</ul></details>');
      }
      var actions = [];
      if (s) {
        if (s.derived) actions.push('<button type="button" class="btn ' + (m.isMe ? 'btn-primary' : 'btn-secondary') + ' btn-sm cw-char-guide-btn" data-ch="details" data-user="' + esc(m.userId) + '">' + (m.isMe ? 'What can I do on my turn?' : 'What can ' + esc(m.characterName) + ' do?') + '</button>');
        var local = m.isMe ? P().localSheetId(m.character) : null;
        if (local) actions.push('<a class="btn btn-secondary btn-sm" href="' + esc(ctx.dashboardUrl('#characters/' + local)) + '">Open character sheet</a>');
        if (m.isMe || ctx.isDm) actions.push('<button type="button" class="cv-link-btn" data-ch="copy" data-user="' + esc(m.userId) + '">Add a copy to my characters</button>');
      }
      var started = c.phase === 'started' && c.status === 'active';
      if (started && s && m.isMe) {
        var lid = P().localSheetId(m.character);
        var local = lid ? global.FogCharacterStore.get(lid) : null;
        var lv = local && local.choices ? local.choices.level : null;
        if (!local) actions.push('<p class="cv-note">To record a level-up, open this character on the device where you made it.</p>');
        else if (lv === s.level + 1) actions.push('<button type="button" class="btn btn-primary btn-sm" data-ch="levelup" data-user="' + esc(m.userId) + '">Record level-up to ' + lv + '</button>');
        else if (lv > s.level + 1) actions.push('<p class="cv-note">Your character sheet is ' + (lv - s.level) + ' levels ahead. Level-ups are recorded one level at a time, so ask your DM to correct it.</p>');
        else actions.push('<p class="cv-note">When you level up on your <a href="' + esc(ctx.dashboardUrl('#characters/' + lid + '/levelup')) + '">character sheet</a>, record it here. Characters gain one level at a time.</p>');
      }
      if (started && ctx.isDm && !m.isMe && s) actions.push('<button type="button" class="cv-link-btn cv-danger" data-ch="replace" data-user="' + esc(m.userId) + '">Correct: replace this character…</button>');
      if (recruiting && m.isMe) {
        var mine = P().myCompleteCharacters();
        actions.push('<div class="cv-choose"><label class="cv-note" for="ch-pick-' + esc(m.userId) + '">Use one of your characters</label><div class="cv-choose-row"><select id="ch-pick-' + esc(m.userId) + '" class="form-control" data-pick-for="' + esc(m.userId) + '">' +
          '<option value="">' + (mine.length ? 'Choose a character…' : 'You have no finished characters yet') + '</option>' +
          mine.map(function (d) {
            // Only characters of the campaign's rules edition can join (the database enforces it too).
            var ed = edOf(d.id), wrong = ed !== campEd(c);
            return '<option value="' + esc(d.id) + '"' + (wrong ? ' disabled' : '') + '>' + esc(d.name) + ' — level ' + d.level + ' ' + esc(d.className || '') +
              (wrong ? ' (' + esc(edShort(ed)) + ' rules: this campaign uses ' + esc(edShort(campEd(c))) + ')' : d.level !== c.startingLevel ? ' (campaign starts at ' + c.startingLevel + ')' : '') + '</option>';
          }).join('') +
          '</select><button type="button" class="btn btn-secondary btn-sm" data-ch="use" data-user="' + esc(m.userId) + '">Use</button></div></div>');
        actions.push('<button type="button" class="btn btn-primary btn-sm" data-ch="build" data-user="' + esc(m.userId) + '">Build a new character (level ' + c.startingLevel + ')</button>');
      }
      if (recruiting && ctx.isDm && !m.isMe) actions.push('<button type="button" class="btn btn-secondary btn-sm" data-ch="build" data-user="' + esc(m.userId) + '">' + (s ? 'Build a replacement' : 'Build a character for ' + esc(m.displayName)) + '</button>');
      if (recruiting && s && (m.isMe || ctx.isDm)) actions.push('<button type="button" class="cv-link-btn cv-danger" data-ch="clear" data-user="' + esc(m.userId) + '">Remove from campaign</button>');
      return '<article class="cw-card cw-char">' + head + info + (actions.length ? '<div class="cv-member-actions cw-char-actions">' + actions.join('') + '</div>' : '') + '</article>';
    }

    function draw() {
      if (!alive) return;
      var c = ctx.campaign;
      var players = c.roster.filter(function (m) { return m.role === 'player'; });
      var note = c.phase === 'recruiting' && c.status === 'active'
        ? '<p class="cw-muted">Characters can be chosen, built or replaced until the DM starts the campaign. After that the party is locked.</p>'
        : '<p class="cw-muted">The party is locked: characters can\'t be swapped or removed. They can gain one level at a time, and the DM can correct a mistake with a written reason (recorded in the campaign history).</p>';
      body.innerHTML = note + (players.length
        ? '<div class="cw-grid cw-grid-cards">' + players.slice().sort(function (a, b) { return (b.isMe ? 1 : 0) - (a.isMe ? 1 : 0); }).map(function (m) { return seatCard(c, m); }).join('') + '</div>'
        : '<div class="cw-empty cw-empty-lg">' + UI().emptyArt('armor') + '<h3>No players yet</h3><p>Share the invite code from <a href="#settings/members">Campaign Settings → Members</a>. Characters appear here once players join.</p></div>');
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

    var openGuide = null; // the quick guide is full screen on phones: it closes when the page is left (Back, a link)
    host.addEventListener('click', async function (e) {
      var b = e.target.closest('[data-ch]');
      if (!b) return;
      var c = ctx.campaign;
      var member = c.roster.find(function (m) { return m.userId === b.getAttribute('data-user'); });
      if (!member) return;
      var a = b.getAttribute('data-ch');
      if (a === 'details') {
        var s = P().summarize(member.character, c);
        if (!s || !s.derived) { say('This character couldn\'t be read by the rules engine.'); return; }
        if (!(await loadGuide())) { say('The character guide couldn\'t be loaded. Check your connection and try again.'); return; }
        if (!alive) return;
        var offTurn = function () {};
        var d = UI().dialog('<div class="cw-dialog-body cw-turn-dialog">' + detailHtml(member, s) + '<div class="cw-dialog-actions">' +
          (member.isMe && P().localSheetId(member.character) ? '<a class="btn btn-secondary btn-sm" href="' + esc(ctx.dashboardUrl('#characters/' + P().localSheetId(member.character))) + '">Full character sheet</a>' : '') +
          '<button type="button" class="btn btn-secondary btn-sm" data-dialog-close>Close</button></div></div>', { label: member.characterName, onClose: function () { offTurn(); } });
        d.el.classList.add('cw-dialog-turn');
        openGuide = d;
        offTurn = global.FogGuideView.bindTurn(d.el.querySelector('[data-turn-guide]'));
        var firstTab = d.el.querySelector('.tg-tab.is-active');
        if (firstTab) firstTab.focus();
        // following a spell link leaves the page: close the dialog first (the way back reopens it via #characters/<id>)
        d.el.addEventListener('click', function (ev) { if (ev.target.closest('a.tg-link')) d.close(); });
      } else if (a === 'use') {
        var sel = host.querySelector('[data-pick-for="' + member.userId + '"]');
        var doc = sel && sel.value ? global.FogCharacterStore.get(sel.value) : null;
        if (!doc) { say('Choose one of your characters first.'); return; }
        if (global.FogEditions && global.FogEditions.ofCharacter(doc) !== campEd(c)) { say('"' + doc.narrative.name + '" uses the ' + edShort(global.FogEditions.ofCharacter(doc)) + ' rules, but this campaign plays the ' + edShort(campEd(c)) + ' rules. Build a character with the ' + edShort(campEd(c)) + ' rules instead.'); return; }
        run(function () { return S().setCharacter(c.id, member.userId, doc); }, '"' + doc.narrative.name + '" is now your character in this campaign.');
      } else if (a === 'build') {
        var res = await P().buildFor(ctx, member);
        if (!res.ok) say(res.message);
      } else if (a === 'clear') {
        var ok = await UI().confirm({ title: 'Remove ' + (member.isMe ? 'your' : member.displayName + '\'s') + ' character?', message: 'The character leaves this campaign. The copy in the Characters list is kept.', confirmLabel: 'Remove', danger: true });
        if (ok) run(function () { return S().clearCharacter(c.id, member.userId); }, 'Character removed from the campaign.');
      } else if (a === 'levelup') {
        var lid2 = P().localSheetId(member.character);
        var ldoc = lid2 ? global.FogCharacterStore.get(lid2) : null;
        if (!ldoc) { say('Open the character on the device where you made it.'); return; }
        run(function () { return S().levelUp(c.id, ldoc); }, 'Level-up recorded: ' + member.characterName + ' is now level ' + ldoc.choices.level + '.');
      } else if (a === 'replace') {
        var mine2 = P().myCompleteCharacters();
        if (!mine2.length) { say('You have no finished character of your own to use as the replacement. Build one in Characters first.'); return; }
        var ans = await UI().reasonDialog({ title: 'Replace ' + member.displayName + '\'s character', message: 'The party is locked, so this is a correction, not a normal change. Choose which of YOUR finished characters takes the seat (it is copied; your own copy stays).',
          extraHtml: '<label class="cw-field"><span>Replacement</span><select class="form-control" name="doc">' + mine2.map(function (d) { return '<option value="' + esc(d.id) + '">' + esc(d.name) + ' — level ' + d.level + ' ' + esc(d.className || '') + '</option>'; }).join('') + '</select></label>' });
        if (!ans) return;
        var rdoc = global.FogCharacterStore.get(ans.form.doc.value);
        if (!rdoc) { say('That character could not be read.'); return; }
        run(function () { return S().overrideLock(c.id, 'replace_character', { user_id: member.userId, name: (rdoc.narrative && rdoc.narrative.name) || 'Unnamed character', character: S().snapshot(rdoc) }, ans.reason); }, 'The character was replaced and the correction is in the campaign history.');
      } else if (a === 'copy') {
        var r = await P().importCopy(member.character);
        say(r.ok ? 'A copy of "' + member.characterName + '" was added to your Characters.' : r.message);
      }
    });

    draw();
    // Deep link: #characters/<user id> opens that character's details (from an encounter, Foggy, the map…)
    if (params && params.rest && params.rest[0]) {
      var dl = host.querySelector('[data-ch="details"][data-user="' + (global.CSS && CSS.escape ? CSS.escape(params.rest[0]) : params.rest[0]) + '"]');
      if (dl) dl.click();
    }
    var off = ctx.on('campaign', draw);
    return function cleanup() { alive = false; off(); if (openGuide && openGuide.el && openGuide.el.isConnected) openGuide.close(); openGuide = null; };
  }

  global.FogCampaignPages = global.FogCampaignPages || {};
  global.FogCampaignPages.characters = { render: render };
})(window);
