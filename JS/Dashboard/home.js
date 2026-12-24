/**
 * Home (#home; #start lands here after signing in). Pages/Dashboard/home.html.
 *
 * 1. Resume Campaign: the campaign with the scheduler's next meeting (FogCampaignStore.nextSession: the soonest scheduled
 *    meeting in your active campaigns since four hours ago). With nothing scheduled, the campaign you touched last, with
 *    "No session scheduled". With no campaign at all, "Start your first campaign" and "Join with a code".
 * 2. Up to three shortcuts into that campaign: Go to Combat, Last recap, Quick guide (players: their own character).
 * 3. The four places: Campaigns, Characters, Adventures, Homebrew (static links in the fragment).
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

  var ICON = {
    combat: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M14.5 17.5 3 6V3h3l11.5 11.5"/><path d="m13 19 6-6M16 16l4 4M19 21l2-2"/><path d="M9.5 6.5 13 3h3v3l-3.5 3.5"/></svg>',
    recap: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M4 4h12l4 4v12H4z"/><path d="M8 10h8M8 14h8M8 18h5"/></svg>',
    guide: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><circle cx="12" cy="8" r="4"/><path d="M4 21c1-4 4.5-6 8-6s7 2 8 6"/></svg>',
  };

  function init(container) {
    var store = global.FogCampaignStore;
    var A = global.FogAccount;
    var alive = true;
    var resume = container.querySelector('#fh-resume');
    var quick = container.querySelector('#fh-quick');
    var nameEl = container.querySelector('#fh-name');
    var campSub = container.querySelector('#fh-campaigns-sub');
    var timer = null;

    function drawName() {
      var acc = A && A.getAccount ? A.getAccount() : null;
      var n = acc && acc.profile ? (acc.profile.displayName || acc.profile.username) : '';
      nameEl.textContent = n || 'Adventurer';
    }

    function firstCampaign() {
      resume.innerHTML = '<p class="fh-kicker" id="fh-resume-h">Start here</p>' +
        '<h2 class="fh-campaign">Your first campaign</h2>' +
        '<p class="fh-when">Make one in a minute, or join your Dungeon Master\'s with an invite code.</p>' +
        '<div class="fh-actions"><a class="btn btn-primary" href="#create-campaign">Create a campaign</a>' +
        '<a class="btn btn-secondary" href="#join">Join with a code</a></div>';
      quick.hidden = true;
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
      resume.innerHTML = '<p class="fh-kicker" id="fh-resume-h">Resume Campaign</p>' +
        '<h2 class="fh-campaign">' + esc(c.name) + '</h2>' + when +
        '<div class="fh-actions"><a class="btn btn-primary" href="' + esc(campaignUrl(c.id, 'overview')) + '">Resume</a>' +
        '<span class="fh-role">' + (c.role === 'dm' ? 'Dungeon Master' : 'Player') + '</span></div>';

      var me = A && A.getAccount && A.getAccount() ? A.getAccount().id : '';
      var guideHref = c.role === 'dm' || !me ? campaignUrl(c.id, 'characters') : campaignUrl(c.id, 'characters/' + encodeURIComponent(me));
      quick.innerHTML =
        '<a class="fh-q" href="' + esc(campaignUrl(c.id, 'combat')) + '">' + ICON.combat + '<span>Go to Combat</span></a>' +
        '<a class="fh-q" href="' + esc(campaignUrl(c.id, 'logbook/recaps')) + '">' + ICON.recap + '<span>Last recap</span></a>' +
        '<a class="fh-q" href="' + esc(guideHref) + '">' + ICON.guide + '<span>Quick guide</span></a>';
      quick.hidden = false;
    }

    async function load() {
      drawName();
      if (!store) { resume.innerHTML = '<p class="fh-when">Your campaigns couldn\'t be loaded. <a href="#campaigns">Open Campaigns</a></p>'; return; }
      var res = await store.list();
      if (!alive) return;
      resume.removeAttribute('aria-busy');
      if (!res.ok) {
        resume.innerHTML = '<p class="fh-when">' + esc(res.message || 'Your campaigns couldn\'t be loaded.') + ' <a href="#campaigns">Open Campaigns</a></p>';
        return;
      }
      var active = res.campaigns.filter(function (c) { return c.status === 'active'; });
      campSub.textContent = active.length ? active.length + ' active' : 'Run or join a table';
      if (!active.length) { firstCampaign(); return; }
      var next = store.nextSession ? await store.nextSession(res.campaigns) : null;
      if (!alive) return;
      if (store.rememberResume) store.rememberResume(next);
      var c = next ? active.find(function (x) { return x.id === next.campaignId; }) : null;
      if (!c) c = active.slice().sort(function (a, b) { return String(b.updatedAt || b.createdAt).localeCompare(String(a.updatedAt || a.createdAt)); })[0];
      drawResume(c, next && c && next.campaignId === c.id ? next : null);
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
