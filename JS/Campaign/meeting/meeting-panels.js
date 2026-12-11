/**
 * Meeting Panels — slide-over drawers available during an active Meeting in the Fog.
 *
 * When a meeting is connected the DM (and players where applicable) can open Combat, Music,
 * Bestiary and Map panels without leaving the current campaign page. At most two panels may be
 * open simultaneously (one per side); opening a third closes the oldest.
 * A panel closes with its tool button again, its × button, a click outside it, Escape (the last one opened first; focus
 * goes back to its tool button) and moving to another section (owner, 2026-12-05: they must never stay stuck open).
 *
 * Combat (everyone; players get the read-only public view) and Music (everyone; the DM controls, players follow) use the
 * real engines: FogCombatSession / FogCombatModel / FogCampaignData.saveCombat, and FogMusicPlayer / FogMusicStore with
 * the call's music sharing (FogMeetingSession). Bestiary is DM only; Map links to the Map page.
 *
 *   FogMeetingPanels.init(ctx)          wire up once the meeting session exists
 *   FogMeetingPanels.toggle(panelKey)   open or close a panel
 *   FogMeetingPanels.close(panelKey)    close one panel
 *   FogMeetingPanels.closeAll()         close every panel
 *   FogMeetingPanels.isOpen(panelKey)   boolean
 *   FogMeetingPanels.destroy()          tear down
 */
(function (global) {
  'use strict';

  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }

  var PANELS = {
    combat:   { label: 'Combat',   icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M14.5 17.5 3 6V3h3l11.5 11.5M13 19l6-6M16 16l4 4M19 21l2-2"/></svg>', access: 'all' }, // players: the public view, read-only
    music:    { label: 'Music',    icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/></svg>', access: 'all' },
    bestiary: { label: 'Bestiary', icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M5 3c2 5 3 11 2 18M11 2c2 6 3 13 2 20M17 3c2 5 3 11 2 18"/></svg>', access: 'dm' },
    map:      { label: 'Map',      icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polygon points="1 6 1 22 8 18 16 22 23 18 23 2 16 6 8 2"/><path d="M8 2v16M16 6v16"/></svg>', access: 'all' },
  };
  var ORDER = ['combat', 'music', 'bestiary', 'map'];
  var MAX_OPEN = 2;

  var ctx = null;
  var openPanels = [];
  var panelEls = {};
  var barEl = null;
  var cleanups = {};
  var unsub = null;

  function meetingActive() {
    if (!ctx || !ctx.meeting) return false;
    var st = ctx.meeting.state();
    return st.status === 'connected' || st.status === 'reconnecting' || st.status === 'joining';
  }

  function createBar() {
    if (barEl) return;
    barEl = document.createElement('div');
    barEl.className = 'mp-bar';
    barEl.setAttribute('role', 'toolbar');
    barEl.setAttribute('aria-label', 'Meeting tools');
    barEl.innerHTML = ORDER.filter(function (k) {
      return PANELS[k].access === 'all' || (ctx && ctx.isDm);
    }).map(function (k) {
      var p = PANELS[k];
      return '<button type="button" class="mp-bar-btn" data-mp="' + k + '" aria-pressed="false" aria-controls="mp-panel-' + k + '" title="' + esc(p.label) + '">' + p.icon + '<span>' + esc(p.label) + '</span></button>';
    }).join('');
    barEl.addEventListener('click', function (e) {
      var btn = e.target.closest('[data-mp]');
      if (btn) toggle(btn.getAttribute('data-mp'));
    });
    document.body.appendChild(barEl);
  }

  function removeBar() {
    if (barEl) { barEl.remove(); barEl = null; }
  }

  function createPanel(key) {
    if (panelEls[key]) return panelEls[key];
    var el = document.createElement('aside');
    el.className = 'mp-panel';
    el.id = 'mp-panel-' + key;
    el.setAttribute('data-mp-panel', key);
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-label', PANELS[key].label);
    el.setAttribute('data-side', 'right');
    el.innerHTML =
      '<header class="mp-panel-head">' +
        '<h3>' + esc(PANELS[key].label) + '</h3>' +
        '<button type="button" class="mp-panel-close" data-mp-close="' + key + '" aria-label="Close">&times;</button>' +
      '</header>' +
      '<div class="mp-panel-body" id="mp-body-' + key + '"></div>';
    el.querySelector('[data-mp-close]').addEventListener('click', function () { close(key); });
    document.body.appendChild(el);
    panelEls[key] = el;
    return el;
  }

  // The scripts each drawer needs. Combat loads what the Combat route loads (minus the page itself), so the drawer runs on
  // exactly the same model, session and actions; Music loads the shared music engine (the set the Dashboard defines once).
  var BESTIARY_SCRIPTS = [
    'character-engine/data/srd-5.2.1-core.js', 'character-engine/data/srd-5.2.1-spells.js',
    'Dashboard/compendium/compendium-store.js', 'Dashboard/compendium/compendium-render.js', 'Dashboard/compendium/compendium-page.js',
  ];
  function panelScripts(key) {
    var routes = global.FogCampaignRoutes || {};
    if (key === 'combat') return routes.combat ? routes.combat.scripts.filter(function (f) { return !/^Campaign\/pages\//.test(f); }) : null;
    if (key === 'music') return (global.FogScriptSets && global.FogScriptSets.MUSIC) || ['Dashboard/music/audio-catalog.js', 'Dashboard/music/music-store.js', 'Dashboard/music/music-player.js'];
    if (key === 'bestiary') return BESTIARY_SCRIPTS;
    return null;
  }
  var LOADERS = { combat: function (b) { return loadCombatPanel(b); }, music: function (b) { return loadMusicPanel(b); }, bestiary: function (b) { return loadBestiaryPanel(b); }, map: function (b) { return loadMapPanel(b); } };

  function loadPanelContent(key) {
    var body = panelEls[key].querySelector('.mp-panel-body');
    if (body.dataset.loaded) return;
    body.dataset.loaded = '1';

    var scripts = panelScripts(key);
    if (scripts && global.FogCampaignRouter && global.FogCampaignRouter.loadScripts) {
      body.innerHTML = '<p class="mp-hint" role="status">Loading…</p>';
      global.FogCampaignRouter.loadScripts(scripts).then(function () {
        if (openPanels.indexOf(key) < 0) { body.dataset.loaded = ''; return; } // closed while loading: build it on the next open
        LOADERS[key](body);
      }).catch(function (err) {
        console.error('Meeting panel ' + key + ' could not load', err);
        body.innerHTML = '<p class="mp-hint" role="alert">This panel could not load. Check your connection, then close it and open it again.</p>';
        body.dataset.loaded = '';
      });
    } else {
      LOADERS[key](body);
    }
  }

  /** A fresh root inside the body: its listeners go away with it when the panel is rebuilt. */
  function panelRoot(body, cls) {
    body.innerHTML = '';
    var root = document.createElement('div');
    root.className = cls;
    body.appendChild(root);
    return root;
  }
  function openFull(section) {
    closeAll();
    openSection(section);
  }
  /** A campaign section from a drawer. The call's own tab (?meeting=1) shows no sections, so there the section opens in
   *  the campaign's tab (one named tab, reused) and the call stays where it is. */
  function openSection(section) {
    if (!ctx) return;
    if (!ctx.popout) { ctx.go(section); return; }
    var u = new URL(global.location.href);
    u.searchParams.delete('meeting'); u.searchParams.delete('room');
    u.hash = '#' + section;
    var w = global.open(u.href, 'fog-campaign-' + ctx.id);
    if (!w && global.FogCampaignUI) global.FogCampaignUI.notice('Your browser blocked the new tab. Allow pop-ups for this site, then try again.', 'error');
  }

  // ---------------------------------------------------------------------------------------------------------------------
  // Combat: the campaign's current encounter, through the same session, model and data calls as the Combat page.
  // DM: the full encounter (round, turn, order, HP, conditions), Next turn (online, on a player's turn: "Skip <Name>'s
  // turn", confirmed) and quick damage / heal. Players: the public view
  // the Combat page shows them (no monster numbers, no hidden creatures), read-only.
  // Live: Realtime ('combat') and the Combat page in this tab ('combat-changed'); the drawer tells the page when it saved.
  // ---------------------------------------------------------------------------------------------------------------------
  var HEALTH_LABEL = { unhurt: 'Unhurt', bloodied: 'Bloodied', defeated: 'Defeated' };
  var CHECK_LABEL = { concentration: 'Concentration check', massive: 'Massive damage' };

  function loadCombatPanel(body) {
    var M = global.FogCombatModel, Sess = global.FogCombatSession, D = global.FogCampaignData;
    if (!M || !Sess || !D) {
      body.innerHTML = '<p class="mp-hint" role="alert">Combat could not load. Close this panel and open it again.</p>';
      body.dataset.loaded = '';
      return;
    }
    var isDm = !!ctx.isDm;
    var archived = ctx.campaign && ctx.campaign.status === 'archived';
    var root = panelRoot(body, 'mp-combat');
    var alive = true;
    var enc = null, version = null, loadError = null, loaded = false;
    var selId = null;          // DM: the creature the quick hit points apply to (default: whoever's turn it is)
    var busy = false;
    var save = { status: 'idle', message: '' };
    var autoAllowed = null;    // DM: Full Auto is in the campaign DM's plan (the Combat page's rule: Dungeon Master plan)
    var seq = 0;

    async function load() {
      var my = ++seq;
      var res;
      try { res = await Sess.load(ctx); } catch (e) { res = { ok: false, message: 'The encounter could not be loaded.' }; }
      if (!alive || my !== seq) return;
      loaded = true;
      if (!res.ok) { loadError = res.message || 'The encounter could not be loaded.'; draw(); return; }
      loadError = null;
      enc = res.encounter;
      version = res.version;
      if (selId && !(enc && enc.combatants.some(function (c) { return c.id === selId && !c.removed; }))) selId = null;
      draw();
    }
    function loadPlan() {
      if (!isDm || !D.featureAccess) { autoAllowed = false; return; }
      Promise.resolve(D.featureAccess(ctx.id)).then(function (r) {
        autoAllowed = !!(r && r.ok && r.access && r.access.ownerPlan === 'fogger-of-the-dragons');
      }, function () { autoAllowed = false; });
    }

    // The order as the Combat page counts it (initiative, then the initiative modifier, then the order added), with the
    // defeated left in place (struck through) so the table can still see them.
    function orderedDm() {
      return enc.combatants.map(function (c, i) { return { c: c, i: i }; })
        .filter(function (x) { return !x.c.removed && x.c.initiative != null; })
        .sort(function (a, b) { return (b.c.initiative - a.c.initiative) || (b.c.initMod - a.c.initMod) || (a.i - b.i); })
        .map(function (x) { return x.c; });
    }
    function orderedPublic() {
      var byId = {};
      enc.combatants.forEach(function (c) { byId[c.id] = c; });
      var list = (enc.order || []).map(function (id) { return byId[id]; }).filter(Boolean);
      enc.combatants.forEach(function (c) { if (list.indexOf(c) < 0 && c.initiative != null) list.push(c); }); // defeated ones
      return list;
    }
    function lifeBar(c) {
      if (!c.hpMax) return '';
      var pct = Math.max(0, Math.min(100, Math.round((c.hp / c.hpMax) * 100)));
      return '<span class="mp-life" aria-hidden="true"><i class="' + (pct <= 25 ? 'is-crit' : pct <= 50 ? 'is-low' : '') + '" style="width:' + pct + '%"></i></span>';
    }
    function hpText(c) {
      if (!c.hpMax && c.hp == null) return '';
      return c.hp + ' / ' + c.hpMax + ' HP' + (c.tempHp ? ' +' + c.tempHp + ' temp' : '');
    }
    function chips(c) {
      var list = (c.conditions || []).slice();
      if (c.concentration) list.push('Concentrating: ' + c.concentration);
      if (c.kind === 'pc' && c.deathSaves && c.hp === 0 && !c.dead && !c.stable) list.push('Death saves ' + c.deathSaves.s + '✓ ' + c.deathSaves.f + '✗');
      if (c.stable) list.push('Stable');
      return list.length ? '<span class="mp-chips">' + list.map(function (n) { return '<span class="mp-chip">' + esc(n) + '</span>'; }).join('') + '</span>' : '';
    }
    function isDown(c) { return isDm ? M.isDefeated(c) : !!c.defeated; }
    // Online (the Combat page's rule), a player's character is played from that player's own screen: the DM doesn't end
    // the turn for them, only skips a stalled one, after a confirmation. Quick damage and healing stay (DM adjustments).
    function playMode() { return enc.playMode || (ctx.meeting && ctx.meeting.inCall && ctx.meeting.inCall() ? 'online' : 'table'); }
    function playerRuns(c) { return !!(isDm && c && c.kind === 'pc' && c.userId && playMode() === 'online'); }

    function row(c, curId, nextId) {
      var exact = isDm || c.kind === 'pc';
      var mine = !isDm && c.userId && c.userId === ctx.me.id;
      var cls = 'mp-init-item' + (c.id === curId ? ' is-current' : '') + (isDown(c) ? ' is-down' : '') + (isDm && c.id === selId ? ' is-selected' : '') + (mine ? ' is-mine' : '');
      var tag = c.id === curId ? '<span class="mp-tag is-now">Acting</span>' : c.id === nextId ? '<span class="mp-tag">Next</span>' : '';
      var sub = exact ? '<span class="mp-init-hp">' + esc(hpText(c)) + (isDm && c.ac != null ? ' · AC ' + c.ac : '') + '</span>' + lifeBar(c)
        : '<span class="mp-init-hp">' + esc(HEALTH_LABEL[c.health] || '') + '</span>';
      var inner = '<span class="mp-init-num" title="Initiative">' + (c.initiative != null ? c.initiative : '–') + '</span>' +
        '<span class="mp-init-main"><span class="mp-init-name">' + esc(c.name) + (mine ? ' <small>(you)</small>' : '') + (isDm && c.hidden ? ' <small>(hidden)</small>' : '') + tag + '</span>' + sub + chips(c) + '</span>';
      if (isDm) return '<li><button type="button" class="' + cls + '" data-mpc="select" data-id="' + esc(c.id) + '" aria-pressed="' + (c.id === selId) + '" title="Choose ' + esc(c.name) + ' for damage and healing">' + inner + '</button></li>';
      return '<li class="' + cls + '"' + (c.id === curId ? ' aria-current="true"' : '') + '>' + inner + '</li>';
    }

    function saveLine() {
      if (busy) return '<p class="mp-save" role="status">Saving…</p>';
      if (save.status === 'saved') return '<p class="mp-save is-on" role="status">● Saved</p>';
      if (save.status === 'error') return '<p class="mp-save is-error" role="alert">' + esc(save.message) + '</p>';
      return '';
    }
    function openBtn(label) { return '<button type="button" class="btn btn-secondary btn-sm mp-open" data-mpc="open">' + esc(label) + '</button>'; }

    function emptyHtml() {
      if (!enc || !enc.combatants || !enc.combatants.length) {
        return '<div class="mp-empty-state"><p class="mp-empty-title">No fight right now</p><p class="mp-hint">' +
          (isDm ? (archived ? 'Restore the campaign to run combat.' : 'Set up an encounter on the Combat page: the party, the monsters and initiative. It shows here once it starts.') : 'When the Dungeon Master starts a fight, the turn order shows here.') + '</p>' +
          (isDm && !archived ? '<button type="button" class="btn btn-primary btn-sm" data-mpc="open">Set up an encounter</button>' : openBtn('Open Combat')) + '</div>';
      }
      if (enc.status === 'setup') {
        var n = enc.combatants.filter(function (c) { return !c.removed; }).length;
        return '<div class="mp-empty-state"><p class="mp-empty-title">' + esc(enc.name || 'Encounter') + ' · being set up</p><p class="mp-hint">' +
          (isDm ? n + ' creature' + (n === 1 ? '' : 's') + ' so far. Roll initiative and start the fight on the Combat page.' : 'The Dungeon Master is preparing a fight.') + '</p>' +
          (isDm && !archived ? '<button type="button" class="btn btn-primary btn-sm" data-mpc="open">Continue the setup</button>' : openBtn('Open Combat')) + '</div>';
      }
      var r = enc.result;
      var out = r && r.outcome === 'victory' ? 'Victory' : r && r.outcome === 'defeat' ? 'Defeat' : 'The fight is over';
      return '<div class="mp-empty-state"><p class="mp-empty-title">' + esc(out) + '</p><p class="mp-hint">' + esc(enc.name || 'Encounter') + (r && r.rounds ? ' ended after ' + r.rounds + ' round' + (r.rounds === 1 ? '' : 's') + '.' : ' has ended.') +
        (isDm ? ' The result and the next encounter are on the Combat page.' : '') + '</p>' +
        (isDm && !archived ? '<button type="button" class="btn btn-primary btn-sm" data-mpc="open">Open Combat</button>' : openBtn('Open Combat')) + '</div>';
    }

    function draw() {
      if (!alive) return;
      var focus = document.activeElement && root.contains(document.activeElement) ? document.activeElement.getAttribute('data-mpc') : null;
      var typed = root.querySelector('[data-mpc-hp]');
      var typedVal = typed ? typed.value : '';
      if (!loaded) { root.innerHTML = '<p class="mp-hint" role="status">Loading the encounter…</p>'; return; }
      if (loadError) { root.innerHTML = '<p class="mp-hint" role="alert">' + esc(loadError) + '</p><button type="button" class="btn btn-secondary btn-sm" data-mpc="reload">Try again</button>'; return; }
      if (!enc || enc.status !== 'active') { root.innerHTML = emptyHtml() + saveLine(); return; }

      var list = isDm ? orderedDm() : orderedPublic();
      var curId = enc.turnId;
      var nextId = isDm ? (M.nextUp(enc) || {}).id : enc.nextId;
      var cur = list.find(function (c) { return c.id === curId; }) || null;
      var html = '<div class="mp-cb-head"><p class="mp-cb-round">Round ' + esc(enc.round || 1) + '</p>' +
        '<p class="mp-cb-turn">' + (cur ? esc(cur.name) + '\'s turn' : isDm ? 'Nobody is acting' : 'A hidden creature is acting') + '</p>' +
        (enc.name ? '<p class="mp-hint mp-cb-name">' + esc(enc.name) + '</p>' : '') + '</div>';
      if (enc.paused) html += '<p class="mp-callout" role="status">The fight is paused. ' + (isDm ? 'Resume it on the Combat page.' : 'The Dungeon Master paused it.') + '</p>';

      if (isDm) {
        var outcome = M.outcome(enc);
        if (outcome && enc.outcomeSetAside !== M.outcomeKey(enc)) {
          html += '<p class="mp-callout is-alert" role="status">' + (outcome === 'victory' ? 'Every foe is down.' : 'Every character is down.') + ' Open Combat to end the fight and record the result.</p>';
        }
        var checks = (enc.checks || []).map(function (k) {
          var who = M.find(enc, k.who);
          return '<li>' + esc(CHECK_LABEL[k.kind] || 'Check') + ': ' + esc(who ? who.name : 'a creature') + (k.dc ? ' (DC ' + k.dc + ')' : '') + '</li>';
        });
        if (checks.length) html += '<div class="mp-callout"><p>Waiting on the Combat page:</p><ul>' + checks.join('') + '</ul></div>';
        var autoTurn = cur && cur.kind !== 'pc' && enc.autoMode === 'auto' && autoAllowed;
        if (autoTurn) html += '<p class="mp-hint">Full Auto plays this monster\'s turn on the Combat page.</p>';
        if (playerRuns(cur) && !enc.paused) html += '<p class="mp-hint mp-cb-waiting" role="status">' + esc(cur.name) + ' is playing their turn from their own screen…</p>';
      } else {
        var me = enc.combatants.find(function (c) { return c.userId === ctx.me.id; });
        if (me && me.id === curId) html += '<p class="mp-callout is-alert" role="status">It\'s your turn. Act from the Combat page.</p>';
      }

      html += '<h4 class="mp-sub">Turn order</h4>' + (list.length ? '<ol class="mp-init-list">' + list.map(function (c) { return row(c, curId, nextId); }).join('') + '</ol>' : '<p class="mp-hint">Nobody has initiative yet.</p>');

      if (isDm && !archived) {
        var sel = (selId && M.find(enc, selId)) || (cur ? M.find(enc, cur.id) : null);
        if (sel) {
          html += '<div class="mp-hpbox" role="group" aria-label="Hit points for ' + esc(sel.name) + '">' +
            '<p class="mp-hpbox-who"><strong>' + esc(sel.name) + '</strong> <span class="mp-hint">' + esc(hpText(sel)) + '</span></p>' +
            '<div class="mp-hpbox-row"><label class="cw-visually-hidden" for="mp-hp-amount">Amount</label>' +
            '<input id="mp-hp-amount" class="cw-num" type="number" min="1" inputmode="numeric" placeholder="HP" data-mpc-hp title="Type an amount. Enter = damage, Shift+Enter = heal."' + (busy ? ' disabled' : '') + '>' +
            '<button type="button" class="cw-mini-btn is-dmg" data-mpc="dmg"' + (busy ? ' disabled' : '') + ' title="Damage (temporary hit points first)">Damage</button>' +
            '<button type="button" class="cw-mini-btn is-heal" data-mpc="heal"' + (busy ? ' disabled' : '') + ' title="Heal (up to the maximum)">Heal</button></div>' +
            '<p class="mp-hint mp-fine">Choose a name in the turn order to change someone else.</p></div>';
        }
      }

      var skip = playerRuns(cur);
      html += '<div class="mp-cb-foot">' + (isDm && !archived && !enc.paused ? (skip
        ? '<button type="button" class="btn btn-secondary btn-sm" data-mpc="next"' + (busy ? ' disabled' : '') + ' aria-haspopup="dialog" title="Pass the turn on without waiting for ' + esc(cur.name) + ' (asks first)">Skip ' + esc(cur.name) + '\'s turn</button>'
        : '<button type="button" class="btn btn-primary btn-sm" data-mpc="next"' + (busy ? ' disabled' : '') + ' aria-keyshortcuts="N">Next turn →</button>') : '') +
        openBtn('Open full Combat') + '</div>' + saveLine();
      root.innerHTML = html;
      var hp = root.querySelector('[data-mpc-hp]');
      if (hp && typedVal) hp.value = typedVal;
      if (focus) { var f = root.querySelector('[data-mpc="' + focus + '"]') || (focus === 'select' ? root.querySelector('[data-mpc="select"][aria-pressed="true"]') : null); if (f && !f.disabled) f.focus({ preventScroll: true }); }
    }

    /** DM: one change, saved with the version that was loaded (another tab's newer save is never overwritten). */
    async function change(fn) {
      if (!isDm || archived || busy || !enc) return;
      var next = M.clone(enc);
      var r = fn(next);
      if (r && r.ok === false) { save = { status: 'error', message: r.message }; draw(); return; }
      busy = true;
      draw();
      var res;
      try { res = await D.saveCombat(ctx.id, next, version); } catch (e) { res = { ok: false, message: 'Network error.' }; }
      if (!alive) return;
      busy = false;
      if (res.ok) {
        enc = next; version = res.version; save = { status: 'saved', message: '' };
        draw();
        ctx.emit('combat-changed', { source: 'panel' });
        return;
      }
      save = { status: 'error', message: res.conflict ? 'The encounter changed somewhere else, so it was reloaded. Try again.' : 'Not saved: ' + (res.message || 'unknown error') + '.' };
      if (res.conflict) await load(); else draw();
    }
    function actionsOf(c) { try { return global.FogCombatActions ? global.FogCombatActions.forCombatant(c, ctx) : []; } catch (e) { return []; } }
    /** Next turn, as the Combat page's Next turn does it: creatures that can't act are passed (logged), the turn is logged,
     *  and a monster starting its turn rolls its recharges (unless Full Auto plays it, which rolls them itself). */
    function nextTurn(skipped) {
      change(function (e) {
        if (e.status !== 'active' || e.paused) return { ok: false, message: 'The fight isn\'t running.' };
        if (skipped) {
          if (e.turnId !== skipped.id) return { ok: false, message: 'The turn already moved on.' };
          M.log(e, 'The Dungeon Master skips ' + skipped.name + '\'s turn.');
        }
        var r = M.advanceTurn(e);
        if (!r.ok) return r;
        M.log(e, 'Turn: ' + r.combatant.name + '.');
        var c = M.currentCombatant(e);
        var X = global.FogCombatAuto;
        if (c && c.kind !== 'pc' && X && !(e.autoMode === 'auto' && autoAllowed)) X.startOfTurn(e, c, actionsOf(c)).forEach(function (l) { M.log(e, l); });
        selId = null;
        return r;
      });
    }
    /** Next turn; on a player's online turn, "Skip <Name>'s turn" with a confirmation (the same rule as the Combat page). */
    var asking = false;
    async function askNext() {
      if (!enc || asking) return;
      var cur = M.currentCombatant(enc);
      if (!playerRuns(cur)) { nextTurn(); return; }
      var UI = global.FogCampaignUI;
      asking = true;
      var ok = UI && UI.confirm ? await UI.confirm({ title: 'Skip ' + cur.name + '\'s turn?', message: cur.name + ' plays this turn from their own screen. Skip it only when the player is away or stuck: the turn passes to the next creature.', confirmLabel: 'Skip the turn' }) : false;
      asking = false;
      if (ok && alive) nextTurn(cur);
    }
    function hitPoints(kind) {
      var input = root.querySelector('[data-mpc-hp]');
      var v = input ? input.value : '';
      var cur = enc && enc.turnId;
      var id = selId || cur;
      if (!id) return;
      if (!(parseInt(v, 10) > 0)) { save = { status: 'error', message: 'Type an amount greater than 0 first.' }; draw(); var i2 = root.querySelector('[data-mpc-hp]'); if (i2) i2.focus(); return; }
      if (input) input.value = '';
      change(function (e) { return kind === 'heal' ? M.heal(e, id, v) : M.damage(e, id, v); });
    }

    root.addEventListener('click', function (e) {
      var b = e.target.closest('[data-mpc]');
      if (!b || b.disabled) return;
      var a = b.getAttribute('data-mpc');
      if (a === 'open') openFull('combat');
      else if (a === 'reload') { loaded = false; draw(); load(); }
      else if (a === 'select') { var id = b.getAttribute('data-id'); selId = selId === id ? null : id; save = { status: 'idle', message: '' }; draw(); var hp = root.querySelector('[data-mpc-hp]'); if (hp && selId) hp.focus({ preventScroll: true }); }
      else if (a === 'next') askNext();
      else if (a === 'dmg' || a === 'heal') hitPoints(a);
    });
    root.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' && e.target.hasAttribute('data-mpc-hp')) { e.preventDefault(); hitPoints(e.shiftKey ? 'heal' : 'dmg'); }
    });

    draw();
    load();
    loadPlan();
    var offs = [
      ctx.on('combat', function () { if (!busy) load(); }),
      ctx.on('combat-changed', function (d) { if (!(d && d.source === 'panel') && !busy) load(); }),
    ];
    cleanups[body.id] = function () { alive = false; offs.forEach(function (off) { off(); }); };
  }

  // ---------------------------------------------------------------------------------------------------------------------
  // Music: the same player and playlists as the Music Studio (FogMusicPlayer / FogMusicStore), and the call's own music
  // sharing (FogMeetingSession: the DM shares the player's state with the room; players follow it on their own device).
  // DM: what is playing, Previous / Play-Pause / Next / Stop, volume, sharing on or off, and the playlists to start.
  // Players: what the Dungeon Master is sharing, whether to hear it, "Start the music" when the browser blocked it, volume.
  // ---------------------------------------------------------------------------------------------------------------------
  function loadMusicPanel(body) {
    var Player = global.FogMusicPlayer, Store = global.FogMusicStore;
    if (!Player || !Store || !ctx.meeting) {
      body.innerHTML = '<p class="mp-hint" role="alert">The music player could not load. Close this panel and open it again.</p>';
      body.dataset.loaded = '';
      return;
    }
    var isDm = !!ctx.isDm;
    var meeting = ctx.meeting;
    var root = panelRoot(body, 'mp-music');
    var alive = true;
    var lastKey = '';
    var roomAudio = null;    // players: the room's music state (what the DM shares), read from the room itself
    // The panel shows the controls, so the small floating player stays hidden meanwhile (same as the old Music page).
    body.setAttribute('data-session-music', '');

    function volumeNow(ms) {
      if (ms.musicVolume != null) return ms.musicVolume;
      try { return Store.prefs().musicVolume; } catch (e) { return 70; }
    }
    function volumeHtml(v) {
      return '<label class="mp-vol"><span>' + (isDm ? 'Volume' : 'My volume') + '</span><input type="range" min="0" max="100" step="5" value="' + esc(v) + '" data-mpm-vol aria-label="' + (isDm ? 'Music volume' : 'My music volume') + '"><output>' + esc(v) + '</output></label>';
    }
    function dmHtml(snap, ms) {
      var cur = snap.current;
      var q = snap.queue;
      var pls = Store.playlists();
      var sub = cur ? (q ? 'Playlist: ' + q.name + ' (' + (q.index + 1) + ' of ' + q.items.length + ')' : 'Single track') + (snap.playing ? '' : ' · paused') : 'Pick a playlist below to start.';
      var live = meeting.inCall ? meeting.inCall() : true;
      return '<div class="mp-now' + (snap.playing ? ' is-playing' : '') + '">' +
          '<span class="mp-eq" aria-hidden="true"><i></i><i></i><i></i></span>' +
          '<div class="mp-now-text"><p class="mp-now-title">' + esc(cur ? cur.title : 'Nothing playing') + '</p><p class="mp-hint">' + esc(sub) + '</p>' +
          (snap.error ? '<p class="mp-now-error" role="alert">' + esc(snap.error) + '</p>' : '') + '</div></div>' +
        '<div class="mp-transport" role="group" aria-label="Playback">' +
          '<button type="button" class="btn btn-secondary btn-sm" data-mpm="prev"' + (q ? '' : ' disabled') + '>Previous</button>' +
          '<button type="button" class="btn btn-primary btn-sm" data-mpm="toggle"' + (cur ? '' : ' disabled') + '>' + (snap.playing ? 'Pause' : 'Play') + '</button>' +
          '<button type="button" class="btn btn-secondary btn-sm" data-mpm="next"' + (q ? '' : ' disabled') + '>Next</button>' +
          '<button type="button" class="btn btn-outline-crimson btn-sm" data-mpm="stop"' + (cur ? '' : ' disabled') + '>Stop</button>' +
        '</div>' +
        volumeHtml(volumeNow(ms)) +
        '<label class="mp-switch"><input type="checkbox" data-mpm-share' + (ms.audioShare ? ' checked' : '') + (live ? '' : ' disabled') + '> <span>Share with the players</span></label>' +
        '<p class="mp-hint mp-fine">' + (ms.audioShare ? 'Players in the call hear what you play here, each on their own device.' : 'Only you hear this. Switch sharing on so the players hear it too.') + '</p>' +
        '<h4 class="mp-sub">Playlists</h4>' +
        (pls.length ? '<ul class="mp-scenes">' + pls.map(function (p) {
          var on = q && q.playlistId === p.id;
          return '<li><button type="button" class="mp-scene' + (on ? ' is-on' : '') + '" data-mpm="scene" data-pl="' + esc(p.id) + '"' + (p.items.length ? '' : ' disabled') + ' aria-pressed="' + !!on + '">' +
            '<strong>' + esc(p.name) + '</strong><small>' + p.items.length + ' track' + (p.items.length === 1 ? '' : 's') + (on ? ' · playing' : p.items.length ? '' : ' · empty') + '</small></button></li>';
        }).join('') + '</ul>' : '<p class="mp-hint">No playlists yet. Make them in the Music Studio (for example "Tavern", "Ambush", "Dragon lair"); they show here.</p>') +
        '<div class="mp-cb-foot"><a class="btn btn-secondary btn-sm" href="' + esc(ctx.dashboardUrl('#music')) + '" target="_blank" rel="noopener">Open full Music</a></div>' +
        '<p class="mp-hint mp-fine">The Music Studio opens in a new tab, so the call goes on here. Play from this panel: the players hear this tab\'s music.</p>';
    }
    function playerHtml(snap, ms) {
      var a = roomAudio || {};
      var sharing = !!(a.ref && a.action !== 'stop');
      var title = a.title || (a.ref ? 'A track' : '');
      var line = sharing ? (a.playing ? 'The Dungeon Master is playing' : 'The Dungeon Master paused') : 'The Dungeon Master isn\'t sharing music right now.';
      return '<div class="mp-now' + (sharing && a.playing && ms.hearMusic ? ' is-playing' : '') + '">' +
          '<span class="mp-eq" aria-hidden="true"><i></i><i></i><i></i></span>' +
          '<div class="mp-now-text">' + (sharing ? '<p class="mp-hint">' + esc(line) + '</p><p class="mp-now-title">' + esc(title) + '</p>' : '<p class="mp-now-title">Nothing shared</p><p class="mp-hint">' + esc(line) + '</p>') +
          (ms.hearMusic && snap.error && sharing ? '<p class="mp-now-error" role="alert">' + esc(snap.error) + '</p>' : '') + '</div></div>' +
        (ms.musicBlocked && ms.hearMusic ? '<p class="mp-callout is-alert" role="alert">Your browser paused the music until you allow sound. <button type="button" class="btn btn-primary btn-sm" data-mpm="start">▶ Start the music</button></p>' : '') +
        '<label class="mp-switch"><input type="checkbox" data-mpm-hear' + (ms.hearMusic ? ' checked' : '') + '> <span>Hear the Dungeon Master\'s music</span></label>' +
        volumeHtml(volumeNow(ms)) +
        '<p class="mp-hint mp-fine">Only the Dungeon Master chooses the music. Your volume and whether you hear it change only this device.</p>';
    }
    function draw(force) {
      if (!alive) return;
      var snap = Player.state();
      var ms = meeting.state();
      var key = JSON.stringify(isDm
        ? [snap.current && snap.current.ref, snap.playing, snap.queue && [snap.queue.playlistId, snap.queue.index, snap.queue.items.length], snap.error, ms.audioShare, ms.status, volumeNow(ms), Store.playlists().map(function (p) { return p.id + ':' + p.name + ':' + p.items.length; })]
        : [roomAudio && [roomAudio.seq, roomAudio.ref, roomAudio.title, roomAudio.playing, roomAudio.action], ms.hearMusic, ms.musicBlocked, volumeNow(ms), snap.error]);
      if (!force && key === lastKey) return;
      var vol = root.querySelector('[data-mpm-vol]');
      if (!force && vol && document.activeElement === vol) return; // never redraw under the slider while it is dragged
      lastKey = key;
      var focus = document.activeElement && root.contains(document.activeElement) ? (document.activeElement.getAttribute('data-mpm') || (document.activeElement.hasAttribute('data-mpm-share') ? 'share' : document.activeElement.hasAttribute('data-mpm-hear') ? 'hear' : '')) : '';
      root.innerHTML = isDm ? dmHtml(snap, ms) : playerHtml(snap, ms);
      if (focus) {
        var f = focus === 'share' ? root.querySelector('[data-mpm-share]') : focus === 'hear' ? root.querySelector('[data-mpm-hear]') : root.querySelector('[data-mpm="' + focus + '"]');
        if (f && !f.disabled) f.focus({ preventScroll: true });
      }
    }

    root.addEventListener('click', function (e) {
      var b = e.target.closest('[data-mpm]');
      if (!b || b.disabled) return;
      var a = b.getAttribute('data-mpm');
      if (a === 'start') { meeting.startMusic(); return; }
      if (!isDm) return;
      if (a === 'toggle') Player.toggle();
      else if (a === 'next') Player.next();
      else if (a === 'prev') Player.prev();
      else if (a === 'stop') Player.stop();
      else if (a === 'scene') {
        var p = Store.getPlaylist(b.getAttribute('data-pl'));
        if (!p || !p.items.length) return;
        var i = Store.prefs().shuffle ? Math.floor(Math.random() * p.items.length) : 0;
        Player.play(p.items[i], { queue: { playlistId: p.id, name: p.name, items: p.items }, index: i });
      }
    });
    root.addEventListener('input', function (e) {
      if (!e.target.hasAttribute('data-mpm-vol')) return;
      var out = e.target.parentNode.querySelector('output');
      if (out) out.textContent = e.target.value;
      if (meeting.setMusicVolume) meeting.setMusicVolume(e.target.value); else Player.setVolumes({ musicVolume: Number(e.target.value) });
    });
    root.addEventListener('change', function (e) {
      if (e.target.hasAttribute('data-mpm-share')) meeting.setAudioShare(e.target.checked);
      else if (e.target.hasAttribute('data-mpm-hear')) meeting.setHearMusic(e.target.checked);
      else if (e.target.hasAttribute('data-mpm-vol')) draw(true);
    });

    function readRoom() {
      var st = meeting.state();
      if (isDm || !st.room || !global.FogCampaignData || !global.FogCampaignData.getRoom) return;
      Promise.resolve(global.FogCampaignData.getRoom(st.room.id)).then(function (r) {
        if (!alive || !r || !r.ok || !r.room) return;
        roomAudio = r.room.audioState || {};
        draw();
      }, function () { /* the call's own sync still runs; the panel shows what it knew */ });
    }
    var offs = [
      Player.subscribe(function () { draw(); }),
      Store.onChange(function () { draw(); }),
      meeting.subscribe(function () { draw(); }),
      ctx.on('meeting-room', function (room) {
        var st = meeting.state();
        if (room && st.room && room.id === st.room.id) { roomAudio = room.audioState || {}; draw(); }
      }),
    ];
    draw(true);
    readRoom();
    if (global.FogAudioCatalog && global.FogAudioCatalog.ready) global.FogAudioCatalog.ready().then(function () { draw(true); }, function () {});
    cleanups[body.id] = function () {
      alive = false;
      offs.forEach(function (off) { off(); });
      body.removeAttribute('data-session-music');
    };
  }

  function loadBestiaryPanel(body) {
    body.innerHTML =
      '<div class="mp-bestiary">' +
        '<label class="mp-search"><input type="search" class="form-control-dark" placeholder="Search monsters..." data-mp-search></label>' +
        '<div class="mp-results" id="mp-bs-results"></div>' +
      '</div>';
    var Comp = global.FogCompendium || global.FogCompendiumStore;
    if (!Comp) {
      body.querySelector('#mp-bs-results').innerHTML = '<p class="mp-hint">Bestiary data is not available. Reload the page and try again.</p>';
      return;
    }
    var R = global.FogCompendiumRender;
    var results = body.querySelector('#mp-bs-results');
    var input = body.querySelector('[data-mp-search]');
    var monsterList = [];
    function listNow() { return typeof Comp.monsters === 'function' ? Comp.monsters() : (Comp.listMonsters ? Comp.listMonsters() : []); }

    function search() {
      var q = (input.value || '').trim().toLowerCase();
      var items = monsterList.filter(function (m) {
        return !q || m.name.toLowerCase().indexOf(q) >= 0 || (m.type || '').toLowerCase().indexOf(q) >= 0;
      }).slice(0, 30);
      if (!items.length) { results.innerHTML = '<p class="mp-empty">' + (q ? 'No monsters match.' : 'Type to search.') + '</p>'; return; }
      results.innerHTML = items.map(function (m) {
        return '<button type="button" class="mp-bs-row" data-mp-monster="' + esc(m.key || m.id) + '">' +
          '<span class="mp-bs-name">' + esc(m.name) + '</span>' +
          '<span class="mp-bs-meta">' + esc(m.type || '') + ' · CR ' + esc(m.cr != null ? m.cr : '?') + '</span>' +
        '</button>';
      }).join('');
    }
    input.addEventListener('input', search);
    // The monster data loads on demand (FogCompendium.ready): search once it is there, not before (it used to search an
    // empty list, so every search said "No monsters match").
    if (typeof Comp.ready === 'function') {
      input.disabled = true;
      results.innerHTML = '<p class="mp-hint" role="status">Loading the bestiary…</p>';
      Promise.resolve(Comp.ready()).then(function () {
        monsterList = listNow();
        input.disabled = false;
        if (!monsterList.length) {
          var errs = Comp.errors ? Comp.errors() : [];
          results.innerHTML = '<p class="mp-hint" role="alert">' + esc(errs[0] || 'The bestiary could not be loaded.') + ' Close this panel and open it again.</p>';
          body.dataset.loaded = '';
          return;
        }
        search();
      }, function () {
        results.innerHTML = '<p class="mp-hint" role="alert">The bestiary could not be loaded. Close this panel and open it again.</p>';
        body.dataset.loaded = '';
      });
    } else { monsterList = listNow(); search(); }

    results.addEventListener('click', function (e) {
      var row = e.target.closest('[data-mp-monster]');
      if (!row) return;
      var key = row.getAttribute('data-mp-monster');
      var m = monsterList.find(function (x) { return (x.key || x.id) === key; });
      if (!m || !R) return;
      results.innerHTML = '<button type="button" class="btn btn-secondary btn-sm mp-back" data-mp-back>Back to list</button>' + R.monster(m);
      results.querySelector('[data-mp-back]').addEventListener('click', search);
    });
  }

  function loadMapPanel(body) {
    body.innerHTML =
      '<div class="mp-map">' +
        '<p class="mp-hint">The shared campaign map is shown on the Map page. During a meeting, the DM can reveal areas and move tokens there. Open the Map page for the full view.</p>' +
        '<button type="button" class="btn btn-primary btn-sm" data-mp-go="map">Open Map Page</button>' +
      '</div>';
    body.addEventListener('click', function (e) {
      if (!e.target.closest('[data-mp-go]') || !ctx) return;
      openSection('map'); // in the call's own tab: the campaign's tab
    });
  }

  function updateBar() {
    if (!barEl) return;
    ORDER.forEach(function (k) {
      var btn = barEl.querySelector('[data-mp="' + k + '"]');
      if (btn) btn.setAttribute('aria-pressed', String(openPanels.indexOf(k) >= 0));
    });
  }

  function layoutPanels() {
    var sides = ['right', 'left'];
    openPanels.forEach(function (k, i) {
      var el = panelEls[k];
      if (!el) return;
      el.classList.add('is-open');
      el.setAttribute('data-side', sides[i] || 'right');
    });
    // A closed panel keeps its side, so it slides out the way it came. (Removing the side used to drop it at its
    // static place in the middle of the page, where it stayed visible: the panels that "wouldn't close".)
    ORDER.forEach(function (k) {
      if (openPanels.indexOf(k) < 0 && panelEls[k]) panelEls[k].classList.remove('is-open');
    });
    document.documentElement.classList.toggle('mp-has-panels', openPanels.length > 0);
    updateBar();
  }

  function toggle(key) {
    if (!PANELS[key]) return;
    if (PANELS[key].access === 'dm' && ctx && !ctx.isDm) return;
    if (openPanels.indexOf(key) >= 0) { close(key); return; }
    if (!meetingActive()) return;
    while (openPanels.length >= MAX_OPEN) close(openPanels[0]);
    createPanel(key);
    openPanels.push(key);
    loadPanelContent(key);
    layoutPanels();
  }

  function close(key) {
    var idx = openPanels.indexOf(key);
    if (idx < 0) return;
    openPanels.splice(idx, 1);
    if (panelEls[key]) panelEls[key].classList.remove('is-open');
    var bodyId = 'mp-body-' + key;
    // A panel with live updates stops them when it closes and is built again, with fresh data, when it opens next time.
    if (cleanups[bodyId]) {
      cleanups[bodyId]();
      delete cleanups[bodyId];
      var b = panelEls[key] && panelEls[key].querySelector('.mp-panel-body');
      if (b) b.dataset.loaded = '';
    }
    layoutPanels();
  }

  function closeAll() {
    openPanels.slice().forEach(close);
  }

  function onMeetingChange() {
    if (meetingActive()) {
      createBar();
      barEl.classList.add('is-visible');
    } else {
      closeAll();
      if (barEl) barEl.classList.remove('is-visible');
    }
  }

  // Escape closes the panel opened last. A layer above it (the call panel, the clip card, a dialog) goes first.
  function onKey(e) {
    if (e.key !== 'Escape' || e.defaultPrevented || !openPanels.length || document.querySelector('dialog[open]')) return;
    e.preventDefault();
    var key = openPanels[openPanels.length - 1];
    close(key);
    var btn = barEl && barEl.querySelector('[data-mp="' + key + '"]');
    if (btn) btn.focus({ preventScroll: true });
  }
  // A click outside the open panels closes them. The tool bar (which toggles them), the call, the clip card, notices and
  // dialogs don't count as outside. Capture phase: a page that stops the click from bubbling can't keep a panel open.
  var KEEP = '.mp-panel, .mp-bar, .mf-root, .ct-root, .cw-notices, dialog';
  function onDocClick(e) {
    if (!openPanels.length) return;
    var t = e.target;
    if (!t || !t.closest || !document.contains(t) || t.closest(KEEP)) return;
    closeAll();
  }
  function onRoute() { closeAll(); }

  function init(c) {
    ctx = c;
    if (!ctx.meeting) return;
    unsub = ctx.meeting.subscribe(onMeetingChange);
    onMeetingChange();
    document.addEventListener('keydown', onKey);
    document.addEventListener('click', onDocClick, true);
    global.addEventListener('hashchange', onRoute);
  }

  function destroy() {
    document.removeEventListener('keydown', onKey);
    document.removeEventListener('click', onDocClick, true);
    global.removeEventListener('hashchange', onRoute);
    closeAll();
    removeBar();
    Object.keys(panelEls).forEach(function (k) { panelEls[k].remove(); });
    panelEls = {};
    if (unsub) unsub();
    ctx = null;
  }

  global.FogMeetingPanels = {
    init: init,
    toggle: toggle,
    close: close,
    closeAll: closeAll,
    isOpen: function (key) { return openPanels.indexOf(key) >= 0; },
    destroy: destroy,
  };
})(typeof window !== 'undefined' ? window : globalThis);
