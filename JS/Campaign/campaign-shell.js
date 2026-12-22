/**
 * Campaign workspace shell (Pages/campaign.html): sign-in guard, campaign loading, header, navigation, live updates.
 *
 * The campaign is identified by the address: campaign.html?c=<campaign id>. With &meeting=1(&room=<room id>) the page is
 * the call's own tab (Meeting in the Fog "Open in a new tab"): the same sign-in, campaign and permission checks, then only
 * the call, filling the tab (no sections are shown). Before anything is shown the shell asks
 * the database for that campaign; Row Level Security answers only for the DM and active members, so another
 * campaign's id (typed into the address by hand) gives "not found" and loads nothing. The shell then builds `ctx`, the
 * one object every section page receives:
 *
 *   ctx.id          campaign id (fixed for the life of the page)
 *   ctx.campaign    the campaign with its roster (FogCampaignStore.get shape); replaced by ctx.reload()
 *   ctx.isDm        true for the Dungeon Master
 *   ctx.me          { id, name }
 *   ctx.reload()    reloads the campaign and redraws the header and navigation; resolves the new campaign (or null)
 *   ctx.on(name, fn) / ctx.emit(name, data)   small event bus: 'message', 'message-deleted', 'meeting', 'combat', 'reveal', 'campaign'
 *   ctx.go(section, rest)                     navigate inside the workspace
 *   ctx.goBack(section, rest, label)          navigate and show "← Back to <label>" there (FogCampaignReturn / FogNav)
 *   ctx.refLink(section, rest, label)         an in-app href (same tab) to referenced content, with the way back
 *   ctx.refHref(section, rest, label)         the same as a full URL, for an OPTIONAL "open in a new tab"
 *   ctx.dashboardUrl(hash)                    link to a Dashboard page (characters, adventures, …)
 *   ctx.openDashboard(hash)                   go to a Dashboard page (a new tab during a call, so the call goes on)
 *   ctx.esc(text)                             HTML escape
 *   ctx.meeting                               the Meeting in the Fog call session (one per page; survives section changes)
 *   ctx.meetingUI                             its panel / dock: ctx.meetingUI.open()
 *   ctx.meetingHandoff                        moving the call to its own tab and back (meeting-handoff.js)
 *   ctx.popout                                true in the call's own tab
 */
(function (global) {
  'use strict';

  var UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  var STATUS = { archived: 'Archived', started: 'In progress', recruiting: 'Gathering party' };

  function $(id) { return document.getElementById(id); }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }

  /** roster = active members only (so every count is right); campaign.invited = people who were invited but haven't joined. */
  function normalize(c) {
    c.invited = c.roster.filter(function (m) { return m.status !== 'active'; });
    c.roster = c.roster.filter(function (m) { return m.status === 'active'; });
    return c;
  }

  function statusOf(c) { return c.status === 'archived' ? 'archived' : c.phase === 'started' ? 'started' : 'recruiting'; }

  function goToLogin(reason) {
    var id = new URLSearchParams(global.location.search).get('c') || '';
    var section = (global.location.hash || '').replace(/^#/, '').split('/')[0].replace(/[^a-z-]/gi, '');
    var next = UUID.test(id) ? '#campaign/' + id + (section ? '/' + section : '') : '#campaigns';
    global.location.replace('Auth/login.html?next=' + encodeURIComponent(next) + (reason ? '&reason=' + reason : ''));
  }

  /** Full-screen message instead of the workspace (no campaign, no access, no database…). */
  function blocked(title, message) {
    document.documentElement.classList.remove('mf-popout'); // the call's own tab shows the message too
    $('cw-name').textContent = title;
    $('dashboardSidebar').hidden = true;
    var main = $('campaign-content');
    main.innerHTML = '<div class="cw-page"><div class="cw-empty cw-empty-lg">' + (global.FogCampaignUI ? global.FogCampaignUI.emptyArt('lantern') : '') + '<h2>' + esc(title) + '</h2><p>' + esc(message) + '</p>' +
      '<a class="btn btn-primary" href="dashboard.html#campaigns">Back to the Dashboard</a></div></div>';
    document.title = title + ' — Fog of the Dragon';
  }

  /** The Dashboard sidebar's markup for one item (dragon animation layer, icon, label), pointing at a campaign section. */
  function navItem(key, r, active, badge) {
    var dragon = '<div class="fod-dragon-layer"><img src="../Assets/Pictures/fog-dragon-frames/start.png" class="fod-dragon-frame fod-dragon-idle" alt="" />' +
      '<video class="fod-dragon-video" muted playsinline preload="auto"><source src="../Assets/Videos/dragonV.mp4" type="video/mp4"></video>' +
      '<img src="../Assets/Pictures/fog-dragon-frames/end.png" class="fod-dragon-frame fod-dragon-final" alt="" /><div class="fod-dragon-mask"></div></div>';
    return '<a href="#' + key + '" class="fod-nav-item fod-dragon-nav' + (active ? ' nav-item-active' : '') + '" data-cw-section="' + key + '"' + (active ? ' aria-current="page"' : '') + '>' +
      dragon + r.icon.replace('<svg ', '<svg class="icon nav-icon" ') + '<span class="fod-nav-label">' + esc(r.label) + '</span>' + (r.pro ? '<span class="nav-pro-tag">PRO</span>' : '') + badge + '</a>';
  }

  var NAV_COLLAPSE_KEY = 'fog_cw_nav_collapsed';
  function getCollapsed() { try { return JSON.parse(localStorage.getItem(NAV_COLLAPSE_KEY) || '{}'); } catch (e) { return {}; } }
  function setCollapsed(map) { try { localStorage.setItem(NAV_COLLAPSE_KEY, JSON.stringify(map)); } catch (e) { /* ignore */ } }

  function buildNav(ctx, unread) {
    var routes = global.FogCampaignRoutes;
    var nav = $('cw-nav');
    var active = global.FogCampaignRouter.parseHash().name;
    var collapsed = getCollapsed();
    var chevron = '<svg class="nav-group-chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 12 15 18 9"/></svg>';
    var groups = (global.FogCampaignNavGroups || []).map(function (g) {
      var items = Object.keys(routes).filter(function (k) {
        var r = routes[k];
        return r.group === g && ((r.navAccess || r.access) !== 'dm' || ctx.isDm);
      }).sort(function (a, b) { return (routes[a].navOrder || 99) - (routes[b].navOrder || 99); });
      if (!items.length) return '';
      var hasActive = items.indexOf(active) >= 0;
      var isCollapsed = collapsed[g] && !hasActive;
      // a group without a name is a plain list: no title, nothing to fold
      return '<div class="nav-group' + (g && isCollapsed ? ' nav-group-collapsed' : '') + '" data-nav-group="' + esc(g) + '">' +
        (g ? '<button type="button" class="nav-group-toggle" data-toggle-group="' + esc(g) + '">' +
        '<span class="nav-group-title">' + esc(g.toUpperCase()) + '</span>' + chevron + '</button>' : '') +
        '<div class="nav-group-items">' + items.map(function (k) {
        var badge = k === 'feed' && unread > 0 ? '<span class="cw-badge" aria-label="' + unread + ' new messages">' + (unread > 9 ? '9+' : unread) + '</span>' : '';
        if (k === 'combat' && ctx.__combatLive) badge = '<span class="cw-badge cw-badge-live">Live</span>';
        return navItem(k, routes[k], k === active, badge);
      }).join('') + '</div></div>';
    }).filter(Boolean);
    nav.innerHTML = groups.join('<div class="nav-separator"></div>');
    if (!nav.__collapseListenerBound) {
      nav.__collapseListenerBound = true;
      nav.addEventListener('click', function (e) {
        var btn = e.target.closest('[data-toggle-group]');
        if (!btn) return;
        var group = btn.dataset.toggleGroup;
        var el = nav.querySelector('[data-nav-group="' + group + '"]');
        if (!el) return;
        var c = getCollapsed();
        if (el.classList.contains('nav-group-collapsed')) {
          el.classList.remove('nav-group-collapsed');
          delete c[group];
        } else {
          el.classList.add('nav-group-collapsed');
          c[group] = true;
        }
        setCollapsed(c);
      });
    }
    if (typeof FogDragonNavController === 'function') new FogDragonNavController();
  }

  function drawHeader(ctx) {
    var c = ctx.campaign;
    $('cw-name').textContent = c.name;
    document.title = c.name + ' — Fog of the Dragon';
    var st = $('cw-status');
    st.hidden = false;
    st.textContent = STATUS[statusOf(c)];
    st.className = 'cw-pill cw-pill-' + statusOf(c);
    var role = $('cw-role');
    role.hidden = false;
    role.textContent = ctx.isDm ? 'Dungeon Master' : 'Player';
    $('cw-settings-btn').hidden = false;
  }

  /** Header user menu, notification bell and mobile drawer: the Dashboard's own markup, so only the content differs. */
  function wireShell() {
    var acc = global.FogAccount.getAccount();
    var plan = global.FogAccount.getPlan(acc);
    $('user-name').textContent = (acc.profile && (acc.profile.displayName || acc.profile.email)) || 'Adventurer';
    $('user-plan').textContent = plan.name + ' plan';
    $('user-email').textContent = (acc.profile && acc.profile.email) || '';
    $('user-avatar').src = global.FogAccount.isSafeAvatarUrl(acc.profile.avatarUrl) ? acc.profile.avatarUrl : '../Assets/Pictures/FOD.jpg';
    var trigger = $('userMenuTrigger');
    var dd = $('userDropdown');
    trigger.addEventListener('click', function (e) {
      e.stopPropagation();
      var open = trigger.getAttribute('aria-expanded') === 'true';
      trigger.setAttribute('aria-expanded', String(!open));
      dd.classList.toggle('is-active', !open);
    });
    function closeMenu() { trigger.setAttribute('aria-expanded', 'false'); dd.classList.remove('is-active'); }
    document.addEventListener('click', function (e) {
      if (!dd.contains(e.target) && !trigger.contains(e.target)) closeMenu();
    });
    // Escape (focus back on the trigger), choosing an item and moving to another section close it as well.
    document.addEventListener('keydown', function (e) {
      if (e.key !== 'Escape' || e.defaultPrevented || !dd.classList.contains('is-active')) return;
      e.preventDefault();
      closeMenu();
      trigger.focus();
    });
    dd.addEventListener('click', function (e) { if (e.target.closest('a, button')) closeMenu(); });
    global.addEventListener('hashchange', closeMenu);
    $('logoutLink').addEventListener('click', function (e) {
      e.preventDefault();
      global.FogAccount.signOut().then(function () { global.location.replace('../index.html'); }); // the public home page (one home since 2026-12-22)
    });
    var side = $('dashboardSidebar');
    var backdrop = $('sidebarBackdrop');
    function toggle(open) {
      var o = typeof open === 'boolean' ? open : !side.classList.contains('is-open');
      side.classList.toggle('is-open', o);
      backdrop.classList.toggle('is-active', o);
    }
    $('mobileMenuToggle').addEventListener('click', function () { toggle(); });
    backdrop.addEventListener('click', function () { toggle(false); });
    $('cw-nav').addEventListener('click', function (e) {
      var a = e.target.closest('a[data-cw-section]');
      if (!a) return;
      if (global.innerWidth <= 992) toggle(false);
      if (global.location.hash === '#' + a.getAttribute('data-cw-section')) { e.preventDefault(); global.FogCampaignRouter.reload(); }
    });
    if (typeof global.initNotifications === 'function') global.initNotifications();
    if (global.FogCampaignNotifications) { global.FogCampaignNotifications.sync(); global.FogCampaignNotifications.watch(); }
  }

  var POPOUT = new URLSearchParams(global.location.search).get('meeting') === '1';
  if (POPOUT) document.documentElement.classList.add('mf-popout');

  async function boot() {
    var auth = global.FogAccount ? await global.FogAccount.ready() : { session: null };
    if (!auth.session) { goToLogin(); return; }
    document.documentElement.classList.remove('fog-auth-pending');

    var loggingOut = false;
    global.addEventListener('fog:auth', function (e) {
      if (e.detail && e.detail.event === 'SIGNED_OUT' && !loggingOut) goToLogin('expired');
    });
    global.addEventListener('pageshow', function (e) {
      if (e.persisted && global.FogAccount && !global.FogAccount.hasStoredSession()) goToLogin();
    });

    var id = new URLSearchParams(global.location.search).get('c');
    if (!id || !UUID.test(id)) {
      blocked('No campaign selected', 'Open a campaign from the Campaigns page of the Dashboard.');
      return;
    }

    // Everything the shell and the sections need to talk to the database for this campaign.
    await global.FogCampaignRouter.loadScripts(['Dashboard/campaign-store.js', 'Campaign/campaign-data.js', 'fog-nav.js', 'Campaign/campaign-return.js']);
    var first = await global.FogCampaignStore.get(id);
    if (!first.ok) {
      blocked(first.notFound ? 'Campaign not found' : 'Could not open the campaign', first.message);
      return;
    }
    // A 2014-rules campaign: load the 2014 rules data and make it the active rules for this workspace.
    if (global.FogEditions && first.campaign.rulesEdition === '5e-2014') {
      if (await global.FogEditions.load('5e-2014')) global.FogEditions.use('5e-2014');
    }
    var acc = global.FogAccount.getAccount();
    var mine = first.campaign.roster.find(function (m) { return m.isMe && m.status === 'active'; });
    normalize(first.campaign);
    if (!mine) {
      blocked('Campaign not found', 'This campaign doesn\'t exist, or you aren\'t part of it yet. Join with the invite code from the Campaigns page.');
      return;
    }

    var handlers = Object.create(null);
    var unread = 0;
    var ctx = {
      id: id,
      campaign: first.campaign,
      isDm: first.campaign.role === 'dm',
      me: { id: acc.id, name: (acc.profile && (acc.profile.displayName || acc.profile.email)) || 'You' },
      esc: esc,
      on: function (name, fn) {
        (handlers[name] = handlers[name] || []).push(fn);
        return function () { handlers[name] = (handlers[name] || []).filter(function (f) { return f !== fn; }); };
      },
      emit: function (name, data) {
        (handlers[name] || []).slice().forEach(function (fn) { try { fn(data); } catch (e) { console.error(e); } });
      },
      go: function (section, rest) { global.FogCampaignRouter.navigateTo(section, rest); },
      goBack: function (section, rest, label) { if (global.FogCampaignReturn) global.FogCampaignReturn.go(section, rest, label); else global.FogCampaignRouter.navigateTo(section, rest); },
      refLink: function (section, rest, label) { return global.FogCampaignReturn ? global.FogCampaignReturn.link(section, rest, label) : global.FogCampaignRouter.hrefFor(section, rest); },
      refHref: function (section, rest, label) { return global.FogCampaignReturn ? global.FogCampaignReturn.href(section, rest, label) : global.FogCampaignRouter.hrefFor(section, rest); },
      popout: POPOUT,
      dashboardUrl: function (hash) { return 'dashboard.html' + (hash || '#campaigns'); },
      // Goes to a Dashboard page; during a Meeting in the Fog call it opens in a new tab so the call isn't dropped.
      openDashboard: function (hash) {
        var url = 'dashboard.html' + (hash || '#campaigns');
        var st = ctx.meeting && ctx.meeting.state ? ctx.meeting.state().status : 'idle';
        if (st === 'connected' || st === 'reconnecting') global.open(url, '_blank', 'noopener');
        else global.location.href = url;
      },
      reload: async function () {
        var res = await global.FogCampaignStore.get(id);
        if (!res.ok) {
          if (res.notFound) { blocked('Campaign not found', res.message); return null; }
          return ctx.campaign; // keep what we have; the caller shows its own error
        }
        ctx.campaign = normalize(res.campaign);
        ctx.isDm = res.campaign.role === 'dm';
        drawHeader(ctx);
        buildNav(ctx, unread);
        ctx.emit('campaign', ctx.campaign);
        return ctx.campaign;
      },
    };

    wireShell();
    drawHeader(ctx);
    buildNav(ctx, 0);
    global.FogCampaignRouter.onRoute(function (name) {
      if (name === 'feed') unread = 0;
      buildNav(ctx, unread);
    });

    // Live updates (Supabase Realtime). Pages listen through ctx.on(...). The Feed badge counts messages from others.
    var stop = global.FogCampaignData.subscribe(id, {
      onMessage: function (m) {
        if (m.authorId !== ctx.me.id && global.FogCampaignRouter.parseHash().name !== 'feed') { unread += 1; buildNav(ctx, unread); }
        ctx.emit('message', m);
      },
      onMessageDeleted: function (mid) { ctx.emit('message-deleted', mid); },
      onMeeting: function () { ctx.emit('meeting'); },
      onCombat: function () { ctx.emit('combat'); },
      onReveal: function () { ctx.emit('reveal'); },
      onSchedule: function () { ctx.emit('schedule'); },
      onCombatRequest: function (r) { ctx.emit('combat-request', r); },
      onSession: function () { ctx.emit('session'); },
      onMap: function (m) { ctx.emit('map', m); },
      onRoom: function (room) { if (room && ctx.meeting) ctx.meeting.roomChanged(room); ctx.emit('meeting-room', room); },
      onMemory: function () { ctx.emit('memory'); },
      onStatus: function (s) { ctx.realtime = s; ctx.emit('realtime', s); },
    });
    global.addEventListener('pagehide', stop);

    // Meeting in the Fog: the call lives here, at shell level, so moving between sections never drops it.
    // Hidden since 2026-12-22 (FogFeatures.meeting, campaign-routes.js): without it ctx.meeting stays null, as when it fails.
    if (!(global.FogFeatures && global.FogFeatures.meeting)) ctx.meeting = null;
    else try {
      await global.FogCampaignRouter.loadScripts(['Campaign/meeting/fog-media.js', 'Campaign/meeting/shared-audio.js', 'Campaign/meeting/meeting-session.js', 'Campaign/meeting/meeting-window.js', 'Campaign/meeting/meeting-handoff.js', 'Campaign/meeting/meeting-ui.js', 'Campaign/meeting/meeting-card.js']);
      ctx.meeting = global.FogMeetingSession.create(ctx, { provider: global.FogMeetingProvider || 'livekit' });
      global.addEventListener('pagehide', function () { ctx.meeting.destroy(); });
      // One call per person per browser: another tab of this campaign can take the call over (and give it back).
      ctx.meetingHandoff = global.FogMeetingHandoff ? global.FogMeetingHandoff.create(ctx, ctx.meeting, { popout: POPOUT }) : null;
      ctx.meetingUI = global.FogMeetingUI.mount(ctx, ctx.meeting, { handoff: ctx.meetingHandoff, popout: POPOUT });
      // Leaving this page ends the call, so during a call links to the Dashboard (character builder, adventures,
      // Homebrew…) open in a new tab and the call goes on here.
      document.addEventListener('click', function (e) {
        var a = e.target.closest && e.target.closest('a[href]');
        if (!a || e.defaultPrevented || a.target || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey) return;
        var st = ctx.meeting && ctx.meeting.state ? ctx.meeting.state().status : 'idle';
        if (st !== 'connected' && st !== 'reconnecting') return;
        if (!/(^|\/)dashboard\.html/.test(a.getAttribute('href'))) return;
        e.preventDefault();
        global.open(a.href, '_blank', 'noopener');
      });
      await global.FogCampaignRouter.loadScripts(['Campaign/meeting/meeting-panels.js']);
      if (global.FogMeetingPanels) global.FogMeetingPanels.init(ctx);
      if (POPOUT) startPopout(ctx);
    } catch (e) {
      console.error('Meeting in the Fog could not start', e); // the rest of the workspace keeps working
      ctx.meeting = null;
    }
    // Clip That: on every page, with or without a call. (The battle and the session write their own Logbook drafts:
    // Combat at "End combat", the session card at "End session".)
    try {
      await global.FogCampaignRouter.loadScripts(['Campaign/meeting/speech-capture.js', 'Campaign/clip-that.js']);
      if (global.FogSpeechCapture) global.FogSpeechCapture.init(ctx);
      if (global.FogClipThat) global.FogClipThat.mount(ctx);
    } catch (e) {
      console.error('Clip That could not start', e);
    }

    // Campaign bar status (DESIGN_SYSTEM_VISUAL.html, Campaign Overview): the running session, a live fight and the call,
    // visible from every section. Read-only summaries; each one links to where it is handled.
    (function liveBar() {
      var el = $('cw-cbar-live');
      if (!el) return;
      var live = { session: null, combat: null, room: null, inside: 0 };
      var busy = false, again = false;
      function callStatus() { return ctx.meeting && ctx.meeting.state ? ctx.meeting.state().status : 'idle'; }
      function draw() {
        var parts = [];
        if (live.session) parts.push('<a class="cw-cbar-item is-live" href="#overview"><span class="cw-cbar-dot" aria-hidden="true"></span>Session ' + esc(live.session.number || '') + ' live</a>');
        if (live.combat) parts.push('<a class="cw-cbar-item" href="#combat">Combat · round ' + esc(live.combat.round || 1) + '</a>');
        var cs = callStatus();
        // The call chip opens the call panel and, pressed again, minimises it (the call goes on in the dock).
        var exp = ' aria-haspopup="dialog" aria-controls="mf-panel" aria-expanded="' + !!(ctx.meetingUI && ctx.meetingUI.isOpen && ctx.meetingUI.isOpen()) + '"';
        if (cs === 'elsewhere') parts.push('<button type="button" class="cw-cbar-item is-call" data-live="call"' + exp + '>Call open in another tab</button>');
        else if (cs === 'connected' || cs === 'reconnecting') parts.push('<button type="button" class="cw-cbar-item is-call" data-live="call"' + exp + '>In the call' + (cs === 'reconnecting' ? ' · reconnecting' : '') + '</button>');
        else if (live.room && ctx.meeting) parts.push('<button type="button" class="cw-cbar-item is-call" data-live="join"' + exp + '>Join call' + (live.inside ? ' · ' + live.inside + ' inside' : '') + '</button>');
        el.innerHTML = parts.join('');
        el.hidden = !parts.length;
        var badge = !!live.combat;
        if (ctx.__combatLive !== badge) { ctx.__combatLive = badge; buildNav(ctx, unread); }
      }
      async function refresh() {
        if (busy) { again = true; return; }
        busy = true;
        try {
          var D = global.FogCampaignData;
          var res = await Promise.all([
            D.listSessions ? D.listSessions(id) : null,
            D.getCombat ? D.getCombat(id, ctx.isDm) : null,
            D.getRooms ? D.getRooms(id) : null,
          ].map(function (p) { return Promise.resolve(p).catch(function () { return null; }); }));
          var ss = res[0] && res[0].ok ? res[0].sessions : [];
          live.session = ss.find(function (x) { return x.status === 'active'; }) || null;
          var enc = res[1] && res[1].ok ? res[1].encounter : null;
          live.combat = enc && enc.status === 'active' ? enc : null;
          live.room = res[2] && res[2].ok ? res[2].open : null;
          live.inside = res[2] && res[2].ok ? (D.connectedNow ? D.connectedNow(res[2].participants || []) : (res[2].participants || []).filter(function (p) { return p.status === 'joined'; })).length : 0;
        } catch (e) { /* the strip is a summary; the pages show errors */ }
        busy = false;
        draw();
        if (again) { again = false; refresh(); }
      }
      el.addEventListener('click', function (e) {
        var b = e.target.closest('[data-live]');
        if (!b || !ctx.meeting) return;
        if (b.getAttribute('data-live') === 'call' && ctx.meetingUI && ctx.meetingUI.toggle) { ctx.meetingUI.toggle(); return; }
        if (b.getAttribute('data-live') === 'join' && live.room) ctx.meeting.join(live.room.id);
        if (ctx.meetingUI && ctx.meetingUI.open) ctx.meetingUI.open();
      });
      ['session', 'combat', 'meeting-room', 'meeting'].forEach(function (ev) { ctx.on(ev, refresh); });
      ctx.on('meeting-panel', function (open) {
        el.querySelectorAll('[data-live]').forEach(function (x) { x.setAttribute('aria-expanded', String(!!open)); });
      });
      if (ctx.meeting && ctx.meeting.subscribe) ctx.meeting.subscribe(draw);
      refresh();
    })();

    if (global.FogCampaignReturn) global.FogCampaignRouter.onRendered(function (route) { global.FogCampaignReturn.update(route); });
    global.FogCampaign = ctx;
    if (POPOUT) return; // the call's own tab shows only the call: no section is loaded
    await global.FogCampaignRouter.init(ctx, $('campaign-content'));

    // Collapsible card sections: any .cw-card with a .cw-card-title can be collapsed.
    var COLLAPSE_KEY = 'fog_cw_card_collapsed';
    function getCardCollapsed() { try { return JSON.parse(localStorage.getItem(COLLAPSE_KEY) || '{}'); } catch (e) { return {}; } }
    function setCardCollapsed(map) { try { localStorage.setItem(COLLAPSE_KEY, JSON.stringify(map)); } catch (e) { /* ignore */ } }
    function initCollapsibleCards() {
      var saved = getCardCollapsed();
      var currentPage = global.FogCampaignRouter.parseHash().name;
      $('campaign-content').querySelectorAll('.cw-card > .cw-card-title').forEach(function (title) {
        if (title.classList.contains('cw-collapsible')) return;
        var card = title.parentElement;
        var key = currentPage + ':' + (title.textContent || '').trim().slice(0, 40);
        title.classList.add('cw-collapsible');
        title.setAttribute('role', 'button');
        title.setAttribute('tabindex', '0');
        title.setAttribute('aria-expanded', saved[key] ? 'false' : 'true');
        if (saved[key]) card.classList.add('cw-collapsed');
      });
    }
    $('campaign-content').addEventListener('click', function (e) {
      var title = e.target.closest('.cw-card-title.cw-collapsible');
      if (!title) return;
      var card = title.parentElement;
      var currentPage = global.FogCampaignRouter.parseHash().name;
      var key = currentPage + ':' + (title.textContent || '').trim().slice(0, 40);
      var collapsed = card.classList.toggle('cw-collapsed');
      title.setAttribute('aria-expanded', collapsed ? 'false' : 'true');
      var map = getCardCollapsed();
      if (collapsed) map[key] = true; else delete map[key];
      setCardCollapsed(map);
    });
    $('campaign-content').addEventListener('keydown', function (e) {
      if ((e.key === 'Enter' || e.key === ' ') && e.target.classList.contains('cw-collapsible')) { e.preventDefault(); e.target.click(); }
    });
    var collapseObserver = new MutationObserver(function () { initCollapsibleCards(); });
    collapseObserver.observe($('campaign-content'), { childList: true, subtree: true });
    initCollapsibleCards();
  }

  /** The call's own tab: join the room from the address (or the campaign's open room). The tab that had the call lets go
   *  first (meeting-handoff.js); the browser may still want a click before it plays sound, so the first click or key
   *  press here starts the call's audio. */
  function startPopout(ctx) {
    document.title = 'Meeting in the Fog — ' + ctx.campaign.name;
    if (!ctx.meeting) return;
    var unlock = function () {
      global.removeEventListener('pointerdown', unlock, true);
      global.removeEventListener('keydown', unlock, true);
      ctx.meeting.startAudio().catch(function () { /* nothing to start yet */ });
    };
    global.addEventListener('pointerdown', unlock, true);
    global.addEventListener('keydown', unlock, true);
    var room = new URLSearchParams(global.location.search).get('room');
    if (room && UUID.test(room)) { ctx.meeting.join(room, { handoff: true }); return; }
    global.FogCampaignData.getRooms(ctx.id).then(function (r) {
      if (r && r.ok && r.open) ctx.meeting.join(r.open.id, { handoff: true });
    }).catch(function () { /* the panel says you're not in the call */ });
  }

  function start() {
    boot().catch(function (err) {
      console.error('Campaign workspace failed to start', err);
      document.documentElement.classList.remove('fog-auth-pending');
      blocked('Could not open the campaign', 'Something went wrong while starting the workspace. Reload the page to try again.');
    });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
})(window);
