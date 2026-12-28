/**
 * Home (#home; #start lands here after signing in). Pages/Dashboard/home.html.
 *
 * 1. Resume Campaign: the campaign with the scheduler's next meeting (FogCampaignStore.nextSession: the soonest scheduled
 *    meeting in your active campaigns since four hours ago). With nothing scheduled, the campaign you touched last, with
 *    "No session scheduled". The panel shows its cover (or its painted plate), the next session, the party
 *    (FogCampaignStore.get: the roster's avatars and character names) and three shortcuts into it: Go to Combat, Last recap,
 *    and, for a player, Quick guide (their own character and its guide); a DM has no guide of their own there, so the
 *    third shortcut says where it goes: Characters (the party's characters).
 *    With no campaign at all: the landing page's promise, "Start a free campaign" and "Join with a code".
 * 2. Your other active campaigns (up to three), each one click from its Overview.
 * 3. What you are making (2026-12-27): "Continue writing <title>", the adventure draft you edited last (FogAdventureStore.list
 *    is newest first; the first with status 'draft'), which opens the editor on it; nothing when you have no draft or the
 *    adventures can't be loaded. And Homebrew (#grimoire) while FOD_HOMEBREW_EDITOR is on. Quiet rows, not a second primary.
 * The sidebar lists the Dashboard's places and the header shows the Gold Coins, so Home repeats neither.
 * Everything comes from the database; a failed load says so and keeps the links working.
 */
(function (global) {
  'use strict';

  function esc(s) {
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  function campaignUrl(id, section) { return 'campaign.html?c=' + encodeURIComponent(id) + '#' + section; }
  function whenText(iso) {
    try { return new Date(iso).toLocaleString(undefined, { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }); } catch (e) { return ''; }
  }
  /** "in 2 days", "in 3 h", "in 20 min", "now" */
  function countdown(iso) {
    var ms = new Date(iso).getTime() - Date.now();
    if (!(ms > 60000)) return 'now';
    var min = Math.round(ms / 60000);
    if (min < 60) return 'in ' + min + ' min';
    var h = Math.round(min / 60);
    if (h < 36) return 'in ' + h + ' h';
    return 'in ' + Math.round(h / 24) + ' days';
  }
  function initialOf(s) {
    return (String(s || '').trim().replace(/^(the|a|an)\s+/i, '').charAt(0) || '?').toUpperCase();
  }

  var ICON = {
    combat: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M14.5 17.5 3 6V3h3l11.5 11.5"/><path d="m13 19 6-6M16 16l4 4M19 21l2-2"/><path d="M9.5 6.5 13 3h3v3l-3.5 3.5"/></svg>',
    recap: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M4 4h12l4 4v12H4z"/><path d="M8 10h8M8 14h8M8 18h5"/></svg>',
    guide: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><circle cx="12" cy="8" r="4"/><path d="M4 21c1-4 4.5-6 8-6s7 2 8 6"/></svg>',
    arrow: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6"/></svg>',
    quill: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M20 4c-6 1-11 5-13 12l-1 4 4-1c7-2 11-7 12-13z"/><path d="M6 18 14 10"/></svg>',
    flask: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M9 3h6M10 3v6L4.5 18.5A2 2 0 0 0 6.2 21.5h11.6a2 2 0 0 0 1.7-3L14 9V3"/><path d="M7 15h10"/></svg>',
  };

  function init(container) {
    var store = global.FogCampaignStore;
    var A = global.FogAccount;
    var alive = true;
    var resume = container.querySelector('#fh-resume');
    var others = container.querySelector('#fh-others');
    var make = container.querySelector('#fh-make');
    var nameEl = container.querySelector('#fh-name');
    var greetEl = container.querySelector('#fh-greet');
    var timer = null;

    function drawName() {
      var acc = A && A.getAccount ? A.getAccount() : null;
      var n = acc && acc.profile ? (acc.profile.displayName || acc.profile.username) : '';
      nameEl.textContent = n || 'Adventurer';
    }

    /** The campaign's own cover, else its painted plate (the same scene as on Campaigns and its Overview), else none. */
    function artUrl(c) {
      if (c.coverUrl && (!store.isSafeCoverUrl || store.isSafeCoverUrl(c.coverUrl))) return c.coverUrl;
      return global.FodPlates && global.FodPlates.campaignCover ? global.FodPlates.campaignCover(c.id) : '';
    }

    function firstCampaign() {
      // The same promise and first step as the landing page (index.html #lp-title), now one click away.
      greetEl.textContent = 'Welcome';
      var art = global.FodPlates && global.FodPlates.vignette ? global.FodPlates.vignette('campfire') : '';
      resume.classList.add('is-first');
      resume.innerHTML = (art ? '<div class="fh-art" aria-hidden="true"><img src="' + esc(art) + '" alt="" decoding="async"></div>' : '') +
        '<div class="fh-body"><h2 class="fh-campaign" id="fh-resume-h">Run smoother D&amp;D sessions at your table.</h2>' +
        '<div class="fh-actions"><a class="btn btn-primary" href="#create-campaign">Start a free campaign</a>' +
        '<a class="btn btn-secondary" href="#join">Join with a code</a></div></div>';
      others.hidden = true;
    }

    function drawResume(c, next) {
      var when = '';
      if (next) {
        var started = new Date(next.startsAt).getTime() <= Date.now();
        when = '<p class="fh-when"><span class="fh-dot' + (started ? ' is-live' : '') + '" aria-hidden="true"></span>' +
          (started ? 'Session time · started ' : 'Next session · ') + esc(whenText(next.startsAt)) +
          (started ? '' : ' · <span data-fh-count="' + esc(next.startsAt) + '">' + esc(countdown(next.startsAt)) + '</span>') +
          (next.title ? '<span class="fh-sep"> · </span>' + esc(next.title) : '') + '</p>';
      } else {
        when = '<p class="fh-when fh-when-none">No session scheduled.' +
          (c.role === 'dm' ? ' <a href="' + esc(campaignUrl(c.id, 'meetings')) + '">Schedule one</a>' : '') + '</p>';
      }

      var me = A && A.getAccount && A.getAccount() ? A.getAccount().id : '';
      // A player's own character page holds their Guide; the DM (or anyone not known yet) goes to the party's characters,
      // and the link is named after that place instead of promising a guide.
      var ownGuide = c.role !== 'dm' && !!me;
      var guideHref = ownGuide ? campaignUrl(c.id, 'characters/' + encodeURIComponent(me)) : campaignUrl(c.id, 'characters');
      var art = artUrl(c);
      resume.classList.remove('is-first');
      resume.innerHTML = (art ? '<div class="fh-art" aria-hidden="true"><img src="' + esc(art) + '" alt="" decoding="async"></div>' : '') +
        '<div class="fh-body">' +
        '<h2 class="fh-campaign" id="fh-resume-h">' + esc(c.name) + '</h2>' + when +
        '<div class="fh-party" id="fh-party">' + partyFromList(c) + '</div>' +
        // The DM's button runs the session (2026-12-28): the Overview starts it, or continues the one already running, and
        // opens Combat (session-card.js, #overview?session=go). Players open the campaign.
        (c.role === 'dm'
          ? '<div class="fh-actions"><a class="btn btn-primary fh-go" href="' + esc(campaignUrl(c.id, 'overview?session=go')) + '">' + (next && new Date(next.startsAt).getTime() <= Date.now() ? 'Run the session' : 'Start a session') + '</a>'
          : '<div class="fh-actions"><a class="btn btn-primary fh-go" href="' + esc(campaignUrl(c.id, 'overview')) + '">Resume Campaign</a>') +
        '<nav class="fh-quick" aria-label="Shortcuts into ' + esc(c.name) + '">' +
        '<a class="fh-q" href="' + esc(campaignUrl(c.id, 'combat')) + '">' + ICON.combat + '<span>Go to Combat</span></a>' +
        '<a class="fh-q" href="' + esc(campaignUrl(c.id, 'logbook/recaps')) + '">' + ICON.recap + '<span>Last recap</span></a>' +
        '<a class="fh-q" href="' + esc(guideHref) + '">' + ICON.guide + '<span>' + (ownGuide ? 'Quick guide' : 'Characters') + '</span></a>' +
        '</nav></div></div>';
      loadParty(c);
    }

    /** What the campaign list already knows (no roster yet): how many people and characters. */
    function partyFromList(c) {
      if (typeof c.memberCount !== 'number') return '';
      var players = Math.max(0, c.memberCount - 1);
      if (!players) return noPlayers(c);
      return '<p class="fh-party-text">' + players + ' player' + (players === 1 ? '' : 's') + ' · ' + (c.playersWithCharacters || 0) + ' character' + (c.playersWithCharacters === 1 ? '' : 's') + ' ready</p>';
    }
    function noPlayers(c) {
      return '<p class="fh-party-text">No players yet.' + (c.role === 'dm' ? ' <a href="' + esc(campaignUrl(c.id, 'overview')) + '">Invite your players</a>' : '') + '</p>';
    }

    /** The party from the roster (FogCampaignStore.get): faces or initials, and the characters' names. */
    async function loadParty(c) {
      if (!store.get) return;
      var res;
      try { res = await store.get(c.id); } catch (e) { return; }
      var box = container.querySelector('#fh-party');
      if (!alive || !box || !res || !res.ok || !res.campaign || !Array.isArray(res.campaign.roster)) return;
      var party = res.campaign.roster.filter(function (m) { return m.role === 'player' && (!m.status || m.status === 'active'); });
      if (!party.length) { box.innerHTML = noPlayers(c); return; }
      var shown = party.slice(0, 6);
      var label = function (m) { return m.characterName || m.displayName || 'Player'; };
      var faces = shown.map(function (m) {
        var who = esc(label(m)) + (m.characterName && m.displayName ? ' (' + esc(m.displayName) + ')' : '');
        return '<li class="fh-face" title="' + who + '">' +
          (m.avatarUrl ? '<img src="' + esc(m.avatarUrl) + '" alt="" loading="lazy">' : '<span aria-hidden="true">' + esc(initialOf(label(m))) + '</span>') + '</li>';
      }).join('');
      var names = shown.slice(0, 3).map(function (m) { return esc(label(m)); }).join(', ') + (party.length > 3 ? ' and ' + (party.length - 3) + ' more' : '');
      var ready = party.filter(function (m) { return m.characterName; }).length;
      box.innerHTML = '<ul class="fh-faces" aria-hidden="true">' + faces + '</ul>' +
        '<p class="fh-party-text"><span class="fh-party-names">' + names + '</span>' +
        (ready < party.length ? '<span class="fh-sep"> · </span>' + ready + ' of ' + party.length + ' characters ready' : '') + '</p>';
    }

    /** Your other active campaigns: name, role, and the next step is opening it. */
    function drawOthers(list, current) {
      var rest = list.filter(function (x) { return x.id !== current.id; }).slice(0, 3);
      if (!rest.length) { others.hidden = true; return; }
      others.innerHTML = '<h2 class="fh-others-h" id="fh-others-h">Your other campaigns</h2><ul class="fh-list">' +
        rest.map(function (x) {
          var art = artUrl(x);
          return '<li><a class="fh-row" href="' + esc(campaignUrl(x.id, 'overview')) + '">' +
            (art ? '<img class="fh-row-art" src="' + esc(art) + '" alt="" loading="lazy">' : '<span class="fh-row-art" aria-hidden="true">' + esc(initialOf(x.name)) + '</span>') +
            '<span class="fh-row-name">' + esc(x.name) + '</span>' +
            '<span class="fh-row-role">' + (x.role === 'dm' ? 'Dungeon Master' : 'Player') + '</span>' + ICON.arrow + '</a></li>';
        }).join('') + '</ul>';
      others.hidden = false;
    }

    /** What you are making: your latest adventure draft to continue, and Homebrew. Quiet rows like the campaign list. */
    function makeRow(href, icon, name, note) {
      return '<li><a class="fh-row fh-make-row" href="' + esc(href) + '"><span class="fh-row-art fh-make-icon" aria-hidden="true">' + icon + '</span>' +
        '<span class="fh-row-name">' + name + '</span>' + (note ? '<span class="fh-row-role">' + esc(note) + '</span>' : '') + ICON.arrow + '</a></li>';
    }
    async function loadMaking() {
      var rows = [];
      var S = global.FogAdventureStore;
      if (S && S.list && global.FogAdventureModel) {
        var res;
        try { res = await S.list(); } catch (e) { res = null; }
        if (!alive) return;
        var draft = res && res.ok ? res.adventures.filter(function (a) { return a.status === 'draft'; }).sort(function (a, b) { return String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')); })[0] : null;
        if (draft) {
          var edited = draft.updatedAt && A && A.relativeTime ? 'Edited ' + A.relativeTime(draft.updatedAt) : '';
          rows.push(makeRow('#adventures/' + encodeURIComponent(draft.id), ICON.quill, 'Continue writing <span class="fh-make-title">' + esc(draft.title) + '</span>', edited));
        }
      }
      if (global.FOD_HOMEBREW_EDITOR) rows.push(makeRow('#grimoire', ICON.flask, 'Homebrew', 'Monsters, spells and items'));
      if (!rows.length) { make.hidden = true; return; }
      make.innerHTML = '<h2 class="fh-others-h" id="fh-make-h">Keep creating</h2><ul class="fh-list">' + rows.join('') + '</ul>';
      make.hidden = false;
    }

    async function load() {
      drawName();
      loadMaking();
      if (!store) { resume.innerHTML = '<p class="fh-when">Your campaigns couldn\'t be loaded, so <a href="#campaigns">open Campaigns</a>.</p>'; return; }
      var res = await store.list();
      if (!alive) return;
      resume.removeAttribute('aria-busy');
      if (!res.ok) {
        resume.innerHTML = '<p class="fh-when">' + esc(res.message || 'Your campaigns couldn\'t be loaded') + ' · <a href="#campaigns">Open Campaigns</a></p>';
        return;
      }
      var active = res.campaigns.filter(function (c) { return c.status === 'active'; });
      if (!active.length) { firstCampaign(); return; }
      var next = store.nextSession ? await store.nextSession(res.campaigns) : null;
      if (!alive) return;
      if (store.rememberResume) store.rememberResume(next);
      var c = next ? active.find(function (x) { return x.id === next.campaignId; }) : null;
      if (!c) c = active.slice().sort(function (a, b) { return String(b.updatedAt || b.createdAt).localeCompare(String(a.updatedAt || a.createdAt)); })[0];
      drawResume(c, next && c && next.campaignId === c.id ? next : null);
      drawOthers(active, c);
    }

    timer = global.setInterval(function () {
      container.querySelectorAll('[data-fh-count]').forEach(function (el) { el.textContent = countdown(el.getAttribute('data-fh-count')); });
    }, 60000);
    global.addEventListener('fog:account', drawName);
    load();

    return function cleanup() {
      alive = false;
      global.clearInterval(timer);
      global.removeEventListener('fog:account', drawName);
    };
  }

  global.FogPageInits = global.FogPageInits || {};
  global.FogPageInits.home = init;
})(window);
