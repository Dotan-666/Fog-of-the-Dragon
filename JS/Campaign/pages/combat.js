/**
 * Combat: the encounter tracker for the table (initiative, turns, hit points, conditions) with real actions.
 *
 * Layout, kept deliberately small (one list, one card), phone first:
 *   Head        the title, one line, and one way out: the full Bestiary (2026-12-22: Encounter Builder and Map links removed).
 *   Empty       an emblem, "No encounter yet", one line and "Set up an encounter" (players: "No fight right now").
 *   Set up      one column, a numbered checklist, each step with its state in words (Done / Needs attention / Optional):
 *               1 Party (a toggle per character), 2 Monsters (grouped with counts, − / +, the bestiary search always in
 *               sight with one tap to add, a custom creature and the full Bestiary), 3 Initiative (roll for everyone
 *               missing, or type what the players rolled; who is missing), then who plays the monsters (one compact
 *               Manual / Auto / Foggy control), a summary line and the one Start (monsters without initiative roll it).
 *   The bar     round, whose turn, the adventure and the encounter music, then Undo and End combat, the core way out
 *               (owner, 2026-12-27: no Next turn at the top, no Run turn, no Map, no At the table / Online switch).
 *               Turns move on from the lower control: the turn card's "End …'s turn" and, on a phone, the dock stuck to
 *               the bottom of the screen (Undo, Dice, whose turn, Next turn), under the thumb.
 *   The order   one card per creature in initiative order (DM): the initiative, the name, hit points with − / + (type an
 *               amount, or tap for 1), AC and the condition chips (+ Condition). Everything used less often (temporary hit
 *               points, concentration, Reaction, Legendary Actions, a monster's death save, initiative, act out of turn,
 *               hide, remove) is under that card's "More". The active monster's stat block starts closed ("Show stat
 *               block" opens it for that creature until the page is reloaded). The list ends in "+ Add creature". Players
 *               see the same order, read-only, as one line per creature.
 *   No map      Combat shows no map (owner, 2026-12-27). The campaign's Map page and its data are unchanged; the floating
 *               map code below stays switched off by MAP_IN_COMBAT, so Combat doesn't read the maps and movement isn't
 *               tracked here.
 *   Turns end by themselves: when the creature has used its action (all the attacks of its Multiattack / Extra Attack) and
 *   has no movement left (or chose "Done moving"; without a map movement isn't tracked), the turn passes, with "Back to …'s
 *   turn" to undo it. Creatures that can't act (Incapacitated, Paralyzed, Petrified, Stunned, Unconscious) are skipped with
 *   a log line; a dying character's turn is the Death Saving Throw, then it passes.
 *   The end    when every foe is defeated (victory) or every character is down (defeat) the fight ends by itself and the
 *              result panel shows the XP (from the stat blocks' Challenge Ratings) and the loot written in the adventure's
 *              encounter, which the DM edits and saves ("Not over yet" puts the fight back). Players see it read-only.
 *   The party plays at the table (owner, 2026-12-27: the At the table / Online switch is gone): the DM types the real dice
 *   and the players' screens follow. See playMode() for encounters saved as Online.
 *   The turn    one card, three steps: 1. choose an action (its real attacks and saves, from the stat block or the character
 *               sheet) → 2. choose a target → 3. Roll & apply. The tracker rolls, checks AC / the save DC, applies damage,
 *               resistances and conditions and writes the log; the result shows on the card with Undo. Real dice: "type the
 *               results" opens the boxes for the d20, the saves and the damage. "Something else" plays any effect by hand.
 *   The log     folded to its newest line.
 *
 * Online play (dormant since 2026-12-27, see playMode()): players ran the same three steps for their own character and
 * SENT the result to the Dungeon Master, who applied or rejected it. Foggy only suggests: in the Foggy mode its suggestion
 * is picked in the steps and nothing happens until the DM rolls.
 *
 * Monster turns (owner, 2026-12-27: "Manual, Auto, and Foggy", also in Campaign Settings): Manual, the DM plays them;
 * Auto, the local rules engine in combat-auto.js plays them (the former Full Auto: no AI, no Gold Coins); Foggy asks
 * Foggy (AI, DM Pro, paid with Gold Coins, the former Foggy Assist) and works only when Foggy's own access check allows
 * it, otherwise an encounter set to it plays manually and says so. The keys stay enc.autoMode 'manual' | 'auto' |
 * 'assist'; the campaign's choice is kept by FogCombatSession.monsterMode (combat-session.js).
 *
 * At the table: quick damage / heal on every card (temporary HP under "More"), Undo (U) for the last change, N for the
 * next turn, death saving throws, concentration checks, condition durations, Reactions, Legendary Action uses, recharges.
 */
(function (global) {
  'use strict';

  var M = function () { return global.FogCombatModel; };
  var Sess = function () { return global.FogCombatSession; };
  var D = function () { return global.FogCampaignData; };
  var UI = function () { return global.FogCampaignUI; };
  var A = function () { return global.FogCombatActions; };

  function esc(s) { return UI().esc(s); }
  function signed(n) { return (n >= 0 ? '+' : '') + n; }
  function key() { return (global.crypto && global.crypto.randomUUID ? global.crypto.randomUUID() : String(Date.now()) + Math.random().toString(16).slice(2)).replace(/[^A-Za-z0-9_-]/g, '').slice(0, 40); }

  // Player requests the DM's screen applies by itself on the player's own turn (online play): no judgement is needed.
  var SPECIAL = { 'end-turn': 1, 'death-save': 1, dash: 1 };
  var KIND_LABEL = { pc: 'Player character', monster: 'Monster', npc: 'NPC' };
  var HEALTH_LABEL = { unhurt: 'Unhurt', bloodied: 'Bloodied', defeated: 'Defeated' };
  var MODE_NAME = { manual: 'Manual', assist: 'Foggy', auto: 'Auto' }; // the same names as FogCombatSession.MONSTER_MODE_NAME
  var MODE_HINT = { manual: 'You play every monster turn.', assist: 'DM Pro: Foggy AI suggests each monster\'s action for Gold Coins, and you roll and apply it.', auto: 'The tracker plays monster turns from their stat blocks for free, and you can stop it at any time.' };
  var DM_PRO_RANK = 3; // the Foggy mode in Combat is part of DM Pro (plan rank 3); Manual and Auto are free
  // Combat shows no map (owner, 2026-12-27): no Map button, map panel, map setup or "not on the map". The campaign's Map
  // page and its data are untouched; true would bring the floating map back (the code below is kept, switched off).
  var MAP_IN_COMBAT = false;
  var UPGRADE_URL = 'dashboard.html#upgrade';
  var DURATIONS = [[0, 'Until removed'], [1, '1 round'], [2, '2 rounds'], [3, '3 rounds'], [10, '10 rounds, 1 minute']];
  var GROUP_LABEL = { action: 'Actions', bonus: 'Bonus actions', reaction: 'Reactions', legendary: 'Legendary actions', spell: 'Spells' };

  // Inline icons (stroke, currentColor) for the buttons that carry one; destructive buttons always pair it with a word.
  function icon(d) { return '<svg class="cf-ico" viewBox="0 0 24 24" aria-hidden="true" focusable="false">' + d + '</svg>'; }
  var ICON_UNDO = icon('<path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/>');
  var ICON_PLAY = icon('<path d="m7 4 13 8-13 8z"/>');
  var ICON_MAP = icon('<path d="m3 6 6-3 6 3 6-3v15l-6 3-6-3-6 3z"/><path d="M9 3v15M15 6v15"/>');
  var ICON_END = icon('<path d="M5 21V4"/><path d="M5 4h11l-2 4 2 4H5"/>');
  var ICON_TRASH = icon('<path d="M4 7h16"/><path d="M10 11v6M14 11v6"/><path d="M6 7l1 13h10l1-13"/><path d="M9 7V4h6v3"/>');
  var ICON_MUSIC = icon('<path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/>');
  var ICON_PLUS = icon('<path d="M12 5v14M5 12h14"/>');

  function hpBar(c, cls) {
    if (!c.hpMax) return '';
    var pct = Math.max(0, Math.min(100, Math.round((c.hp / c.hpMax) * 100)));
    return '<span class="cw-hpbar' + (cls ? ' ' + cls : '') + '" role="img" aria-label="' + c.hp + ' of ' + c.hpMax + ' hit points"><span class="cw-hpfill' + (pct <= 50 ? ' is-low' : '') + (pct <= 25 ? ' is-crit' : '') + '" style="width:' + pct + '%"></span></span>';
  }
  function acBadge(ac, big) {
    if (ac == null) return '';
    return '<span class="cw-ac' + (big ? ' is-big' : '') + '" title="Armor Class"><span class="cw-ac-l">AC</span><strong>' + ac + '</strong></span>';
  }
  function turnsUntil(orderIds, curId, targetId) {
    var n = orderIds.length, a = orderIds.indexOf(curId), b = orderIds.indexOf(targetId);
    if (a < 0 || b < 0 || !n) return null;
    return (b - a + n) % n;
  }
  function dmgTypes(a) { return (a.damage || []).map(function (d) { return d.type; }).filter(function (t, i, l) { return l.indexOf(t) === i; }).join('/'); }
  function actionLine(a) {
    if (a.type === 'attack') return signed(a.bonus) + ' to hit' + (a.reach ? ' · ' + a.reach : '') + (a.damage.length ? ' · ' + a.damage.map(function (d) { return d.dice + ' ' + d.type; }).join(' + ') : '');
    if (a.type === 'save') return 'DC ' + a.dc + ' ' + a.abilityName + ' save' + (a.area ? ' · ' + a.area : '') + (a.damage.length ? ' · ' + a.damage.map(function (d) { return d.dice + ' ' + d.type; }).join(' + ') : '') + (a.half ? ' · half on a success' : '');
    return '';
  }

  async function render(host, ctx) {
    var alive = true;
    var isDm = ctx.isDm;
    var archived = ctx.campaign.status === 'archived';
    var enc = null, version = null;
    var saveState = { status: 'idle', message: '' };
    var saving = false, dirty = false;
    var conditions = [], monsters = [];
    var pickerQuery = '';
    var loadError = null;
    var actorId = null;        // DM: a creature acting out of turn (a Reaction, a Legendary Action); null = whoever's turn it is
    var lastResult = null;     // what the last action did { key, actionId, lines }, shown on the turn card
    var busy = false;          // rolling and applying an action
    var logOpen = false;
    var flow = null;           // the attack / manual workflow in progress
    var advice = null;         // Foggy's last answer { loading, reply, action, targetIds, reason, error }
    var requests = [];         // player attack requests (DM: pending ones; players: their own)
    var foggyOk = false;
    var foggyPro = false;      // DM Pro (plan rank 3): Foggy Assist in Combat (the server checks it again)
    var autoRun = null;        // Full Auto: { key, id, stop, status } while Foggy plays a monster's turn
    var assistFor = null;      // Foggy Assist: the turn a suggestion was already asked for
    var idleStop = null;       // the turn Full Auto was stopped on before anything was played (marked played, yet nothing done)
    var lead = '';             // DM: the one next step this draw shows as the red button (see dmLead)
    var advCache = null;       // cached adventure for "Load from adventure"
    var advLoading = false;
    var addOpen = false;       // the mid-fight "Add a creature" panel
    var maps = { loaded: false, list: [], shownId: null, hidden: {}, urls: {}, viewId: null }; // the campaign's shared maps (see combatMap)
    var mapOpen = false;       // the floating map panel
    try { mapOpen = MAP_IN_COMBAT && global.localStorage.getItem('fog_combat_map_open') === '1'; } catch (e) { /* preference only */ }
    var mapDrag = null;        // a token being dragged on the floating map
    var mapHtml = '';          // what the map panel shows now (redrawn only when it changes)
    var autoPassed = null;     // { name, depth, key }: the turn that just ended by itself (offers "Back to …'s turn")
    var localMove = { key: '', used: 0 }; // a player's own count of the feet moved this turn (the DM's count arrives with the encounter)
    var reqBusy = {};          // DM: automatic player requests (end turn, death save, Dash) being applied
    var lootLoading = false;
    var summaries = {};        // characters' sheets read once (speed, Extra Attack)
    function advEncounters() { return advCache && advCache.content && advCache.content.encounters ? advCache.content.encounters : []; }
    function hasAdventure() { return !!ctx.campaign.adventureId; }
    var undoStack = [];        // DM: snapshots before each change { enc, label }
    var moreOpen = {};         // DM: the creature cards whose "More" is open (kept across redraws)
    // DM: the monsters whose inline stat block was opened ("Show stat block"). Stat blocks start closed (owner,
    // 2026-12-27); an opened one stays open for that creature until the page is reloaded.
    var sbOpen = {};
    // the strike row survives redraws (player requests, events): the amount, the Damage target (tgt), the Heal target (healTgt)
    var strikeKeep = { forId: null, amt: '', tgt: null };
    var lastHit = {};          // DM: the creature each one last damaged from its strike row (the Damage target starts there)
    var diceOpen = false;      // phones: the dice opened from the dock as a sheet above it
    var iniNote = '';          // DM: "Initiative rolled: …" after Start, a quiet dismissible line above the order
    // Double-clicks never fire an action twice (2026-12-25), see pressOk(). ONCE 1: the second click of a double-click and
    // the same press again within 450 ms (same action, kind and creature) are ignored; ONCE 2: only a double-click's second
    // click. − / + are not here: every tap counts. SETTLES redraw the page: for 400 ms after them a click on what landed
    // under the pointer is ignored, except a single press on SETTLE_FREE (Stop, Undo, the report's Continue).
    var lastAct = { k: '', at: 0 };
    var settleUntil = 0;
    var ONCE = { next: 1, skip: 1, strike: 1, 'run-turn': 1, 'report-go': 1, 'report-stay': 1, 'end-my-turn': 1, 'my-death-roll': 1, start: 1, undo: 2 };
    var SETTLES = { next: 1, skip: 1, 'run-turn': 1, 'report-go': 1, 'report-stay': 1, start: 1 };
    var SETTLE_FREE = { 'auto-stop': 1, undo: 1, 'report-go': 1, 'report-stay': 1 };
    // DM: what the no-AI runner just did, saved in the fight as enc.turnReport { key, name, lines } until Continue, so a
    // reload or a second DM device still shows it and the monster is not played twice (publicView never copies it).
    /** Who can play the monsters: Manual and Auto (no AI) for everyone; Foggy with DM Pro while Foggy is on. */
    function modeAllowed(m) { return m === 'manual' || m === 'auto' || (m === 'assist' && foggyOk && foggyPro); }
    /** Foggy is always listed for the DM: without DM Pro (or while Foggy is off) it explains instead of switching. */
    function modeList() { return ['manual', 'auto', 'assist']; }
    /** Why the Foggy mode can't be switched on here (null when it can). */
    function assistBlock() {
      if (!foggyPro) return { title: 'Foggy monster turns are part of DM Pro', message: 'With DM Pro, Foggy suggests each monster\'s action and target for you to roll and apply, and Manual and Auto stay free.', link: true };
      if (!foggyOk) return { title: 'Foggy isn\'t available right now', message: 'Foggy is off or can\'t be reached, so use Manual or Auto.', link: false };
      return null;
    }
    /** The campaign's choice (the encounter's, else the one Campaign Settings or Combat last saved here), see combat-session.js. */
    function chosenMode() { return Sess().monsterMode(ctx.id, enc); }
    /** The mode that actually runs: Foggy without Foggy (or without DM Pro) plays as Manual. */
    function effectiveMode() { var m = chosenMode(); return MODE_NAME[m] && modeAllowed(m) ? m : 'manual'; }

    host.innerHTML = '<div class="cw-page cw-combat"><header class="cw-page-head"><div><h2 class="cw-page-title">Combat</h2>' +
      '<nav class="cf-links" aria-label="Combat tools"><a href="#bestiary">Bestiary</a></nav></div>' +
      '<p class="cw-live" id="cb-save" aria-live="polite"></p></header>' +
      // The dice sit in a rail beside the fight, always open (owner, 2026-12-24); the map, when shown, sits above them.
      '<div class="cf-layout"><div id="cb-body"></div><div class="cf-side"><div id="cb-map"></div>' +
      '<aside class="cf-rail" id="cb-rail" aria-labelledby="cb-dice-h"><h3 class="cf-rail-t" id="cb-dice-h">Dice</h3>' +
      '<button type="button" class="cf-x cf-rail-close" data-cb="dice-toggle" aria-label="Close the dice">×</button><div id="cb-dice"></div></aside></div></div></div>';
    var body = host.querySelector('#cb-body');
    var mapEl = host.querySelector('#cb-map');
    var saveEl = host.querySelector('#cb-save');

    function drawSave() {
      var s = saveState;
      saveEl.className = 'cw-live' + (s.status === 'saved' ? ' is-on' : '') + (s.status === 'error' || s.status === 'conflict' ? ' is-error' : '');
      saveEl.innerHTML = s.status === 'saving' ? 'Saving…' : s.status === 'saved' ? '● Saved' :
        s.status === 'error' ? 'Not saved: ' + esc(s.message) + ' <button type="button" class="cv-link-btn" data-cb="retry-save">Retry</button>' :
        s.status === 'conflict' ? esc(s.message) + ' <button type="button" class="cv-link-btn" data-cb="reload">Reload</button>' : '';
    }

    async function persist() {
      if (!isDm || !enc) return;
      if (saving) { dirty = true; return; }
      saving = true;
      do {
        dirty = false;
        saveState = { status: 'saving' };
        drawSave();
        var res = await D().saveCombat(ctx.id, M().clone(enc), version);
        if (!alive) { saving = false; return; }
        if (res.ok) { version = res.version; saveState = { status: 'saved' }; } 
        else { saveState = res.conflict ? { status: 'conflict', message: res.message } : { status: 'error', message: res.message }; dirty = false; }
      } while (dirty);
      saving = false;
      drawSave();
    }
    /**
     * Every DM change goes through here: it is drawn, saved, and can be undone (label: what Undo says it reverts).
     * opts.pass: the change may finish the current creature's turn (an action, a death save, the last of its movement), so
     * the turn passes by itself when nothing is left. opts.noSkip: a turn reached on purpose (Previous turn) isn't skipped.
     * opts.noOutcome: don't end the fight by itself after this change. After any change the fight ends by itself when it is
     * won or lost.
     */
    // Moments other scripts can react to (the Supporter battle effects in fod-perks.js); sent after the screen is drawn.
    function announce(name) { global.setTimeout(function () { global.dispatchEvent(new CustomEvent(name)); }, 0); }
    function standingFoes() {
      return enc && enc.status === 'active' ? enc.combatants.filter(function (c) { return c.kind !== 'pc' && !c.removed && c.hp > 0; }).map(function (c) { return c.id; }) : [];
    }
    function mutate(fn, label, opts) {
      opts = opts || {};
      var standing = standingFoes();
      var snap = isDm && enc ? M().clone(enc) : null;
      var logLen = enc && enc.log ? enc.log.length : 0;
      var beforeTurn = enc && enc.status === 'active' ? curKey() : null;
      var res = fn(enc);
      if (res && res.ok === false) { UI().notice(res.message, 'error'); return res; }
      // The turn moved by itself (the creature dropped during its turn, was removed…): turns that can't be taken pass.
      if (!opts.noSkip && enc && enc.status === 'active' && beforeTurn && curKey() !== beforeTurn && M().skipUnable(enc).length) turnStarted();
      if (snap) {
        var added = enc && enc.log ? enc.log.slice(Math.min(logLen, enc.log.length)) : [];
        undoStack.push({ enc: snap, label: label || (added.length ? added[added.length - 1].text : 'the last change') });
        if (undoStack.length > 25) undoStack.shift();
      }
      draw();
      persist();
      // a foe brought to 0 hit points, however it happened (an attack, the Damage box, a spell)
      if (standing.length && enc && standing.some(function (id) { var c = M().find(enc, id); return c && !c.removed && !(c.hp > 0); })) announce('fod:combat-foe-down');
      if (!opts.noOutcome) checkOutcome();
      if (opts.pass) checkAutoPass();
      return res;
    }
    function curKey() { return enc ? enc.round + ':' + enc.turnId : ''; }
    function undo() {
      if (!isDm || archived || !undoStack.length) return;
      // Not while Full Auto is playing or still stopping: its last step would land on the restored fight.
      if (autoRun) { UI().notice(autoRun.stop ? 'Auto is stopping: undo in a moment.' : 'Stop Auto\'s turn before undoing.', 'error'); return; }
      var u = undoStack.pop();
      var was = enc;
      enc = u.enc;
      // Every turn Full Auto already played stays played (all of them, not only the newest): an undone Full Auto turn is
      // not played again by itself; the DM plays it by hand.
      M().mergePlayed(enc, was);
      delete enc.legendDue;          // nor are undone Legendary Actions
      flow = null;
      advice = null;
      draw();
      persist();
      UI().notice('Undone: ' + u.label);
    }

    // ---- where the party plays: at the table ---------------------------------------------------------------------------
    /**
     * Always 'table' (owner, 2026-12-27: the At the table / Online switch is removed from Combat). At the table was
     * already the default for every new fight, it suits each monster mode (the DM types the real dice, Auto and Foggy
     * play only monsters), and it can't stall: nobody waits for a player's own screen. Encounters saved with
     * enc.playMode = 'online' still load; the field is kept as it is and read as 'table', for the DM and the players
     * alike, so both screens agree. The online code paths below (playerRuns, myTurnNow, player requests) stay, dormant.
     */
    function playMode() { return 'table'; }
    /**
     * Online, a player's character is played from that player's own screen (owner, 2026-12-06: "don't let DM/players play
     * other's turns"). The DM rules on what they send (Player actions waiting), adjusts hit points and conditions, and can
     * skip a stalled turn, but doesn't play it. At the table the DM still types in what the players rolled.
     */
    function playerRuns(c) { return !!(isDm && c && c.kind === 'pc' && c.userId && playMode() === 'online'); }
    /** A player: their own character, on its turn, in a running online fight (the only time they act from here). */
    function myTurnNow(c) { return !!(!isDm && c && enc && enc.status === 'active' && !enc.paused && enc.turnId === c.id && c.userId === ctx.me.id && playMode() === 'online'); }

    // ---- this turn: what the creature already used (action, attacks, movement) ----------------------------------------
    /** DM: the current creature's turn record, started fresh when the turn changes (it is saved with the encounter). */
    function turnState() {
      var k = curKey();
      if (!enc.turn || enc.turn.key !== k) {
        var c = M().currentCombatant(enc);
        var t = c ? tokenOf(c) : null;
        enc.turn = { key: k, acted: false, attacks: 0, moved: 0, at: t ? { x: t.x, y: t.y } : null, moveDone: false, dash: false };
      }
      return enc.turn;
    }
    /** What this viewer knows of the current turn: the DM's own record, or the players' copy of it. */
    function turnInfo() {
      if (!enc || enc.status !== 'active') return null;
      if (isDm) return turnState();
      var t = enc.turn && enc.turn.key === curKey() ? enc.turn : { key: curKey(), moved: 0, dash: false, acted: false };
      if (localMove.key !== t.key) localMove = { key: t.key, used: 0 };
      return { key: t.key, moved: Math.max(t.moved || 0, localMove.used), dash: !!t.dash, acted: !!t.acted };
    }
    function summaryOf(c) {
      if (!c || c.kind !== 'pc' || !c.userId || !global.FogCampaignParty) return null;
      if (summaries[c.userId] !== undefined) return summaries[c.userId];
      var m = (ctx.campaign.roster || []).find(function (r) { return r.userId === c.userId; });
      try { summaries[c.userId] = m && m.character ? global.FogCampaignParty.summarize(m.character, ctx.campaign) : null; } catch (e) { summaries[c.userId] = null; }
      return summaries[c.userId];
    }
    /** How many attacks one Action allows: a monster's Multiattack routine, a character's Extra Attack (null: unknown). */
    function attacksPerAction(c) {
      if (c.kind === 'pc') {
        var s = summaryOf(c);
        var names = s && s.derived && s.derived.features ? s.derived.features.map(function (f) { return f.name; }) : [];
        var n = names.indexOf('Three Extra Attacks') >= 0 ? 4 : names.indexOf('Two Extra Attacks') >= 0 ? 3 : names.indexOf('Extra Attack') >= 0 ? 2 : 1;
        return { n: n, ids: null, weaponOnly: true };
      }
      var e = monsterEntry(c);
      var hasMulti = !!(e && (e.actions || []).some(function (a) { return /^Multiattack/i.test(a.name || ''); }));
      if (!hasMulti) return { n: 1, ids: null };
      var routine = X() && X().multiattack ? X().multiattack(e, actionsOf(c)) : null;
      return routine && routine.length ? { n: routine.length, ids: routine.map(function (a) { return a.id; }) } : { n: null, ids: null };
    }
    /** An action the current creature took on its own turn: its Action is used once every attack it allows is made. */
    function markAction(attacker, a) {
      if (!enc || enc.status !== 'active' || !attacker || enc.turnId !== attacker.id || actorId) return;
      var st = turnState();
      if (a && a.group === 'bonus') { st.bonus = true; return; }
      if (a && a.group !== 'action' && a.group !== 'spell') return; // Reactions and Legendary Actions don't use the turn
      var per = a ? attacksPerAction(attacker) : { n: 1 };
      var counts = a && a.type === 'attack' && per.n !== 1 && (per.ids ? per.ids.indexOf(a.id) >= 0 : (!per.weaponOnly || /^attack:/.test(a.id)));
      if (!counts) { st.acted = true; return; }
      st.attacks = (st.attacks || 0) + 1;
      if (per.n != null && st.attacks >= per.n) st.acted = true;
    }

    // ---- movement: Speed from the stat block or the character sheet ------------------------------------------------------
    var SPEED_ZERO = ['Grappled', 'Restrained']; // SRD 5.2.1: their Speed is 0
    function speedModes(c) {
      if (!c) return [];
      if (c.kind === 'pc') { var s = summaryOf(c); return s && Number(s.speed) > 0 ? [{ mode: 'Walk', ft: Number(s.speed) }] : []; }
      var e = monsterEntry(c);
      var txt = e && e.speed ? String(e.speed) : '';
      var out = [];
      var walk = /^\s*(\d+)\s*ft/i.exec(txt);
      if (walk) out.push({ mode: 'Walk', ft: Number(walk[1]) });
      var re = /(burrow|climb|fly|swim)\s+(\d+)\s*ft/gi, m;
      while ((m = re.exec(txt))) out.push({ mode: m[1].charAt(0).toUpperCase() + m[1].slice(1).toLowerCase(), ft: Number(m[2]) });
      return out;
    }
    /** The creature's movement this turn: { ft, mode, modes, why } (null when its Speed isn't known). */
    function speedNow(c, info) {
      var modes = speedModes(c);
      if (!modes.length) return null;
      var pick = modes.find(function (x) { return info && x.mode === info.mode; }) || modes[0];
      var zero = (c.conditions || []).filter(function (n) { return SPEED_ZERO.indexOf(n) >= 0; })[0];
      var ft = zero ? 0 : pick.ft * (info && info.dash ? 2 : 1);
      return { ft: ft, mode: pick.mode, modes: modes, why: zero ? zero + ': Speed 0' : '' };
    }
    function shownMap() { return maps.list.find(function (m) { return m.id === maps.shownId; }) || null; }
    function newestMap() { return maps.list.slice().sort(function (a, b) { return String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')); })[0] || null; }
    /**
     * The map Combat works on. Players: the map shown to players (they can't read any other). The DM: the map they picked in
     * the map panel, else the one shown to players, else the most recently updated one (with "Show to players" in the panel).
     */
    function combatMap() {
      var s = shownMap();
      if (!isDm) return s;
      var v = maps.viewId ? maps.list.find(function (m) { return m.id === maps.viewId; }) : null;
      return v || s || newestMap();
    }
    /** The Map button: the DM whenever the campaign has a map, a player when one is shown; in setup and during the fight. */
    function hasMap() { return !!(MAP_IN_COMBAT && enc && (enc.status === 'setup' || enc.status === 'active') && combatMap()); }
    function mapTokens(m) { return m ? m.tokens.map(function (t) { return Object.assign({ hidden: false }, t); }).concat(isDm ? (maps.hidden[m.id] || []).map(function (t) { return Object.assign({}, t, { hidden: true }); }) : []) : []; }
    function tokenOf(c, m) {
      m = m || combatMap();
      if (!m || !c) return null;
      var all = mapTokens(m);
      return all.find(function (t) { return t.combatantId === c.id; }) || (c.kind === 'pc' && c.userId ? all.find(function (t) { return t.kind === 'pc' && t.userId === c.userId; }) : null) || null;
    }
    /** The creatures in this encounter that have no token on the map (the DM can add them all at once). */
    function tokenless(m) { return m && enc ? enc.combatants.filter(function (c) { return !c.removed && !tokenOf(c, m); }) : []; }
    function cheb(a, b) { return Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y)); }
    /** Feet left for the creature whose turn it is (null: not tracked, because there's no token or no known Speed). */
    function feetLeft(c) {
      var info = turnInfo();
      if (!info || !c || enc.turnId !== c.id || !tokenOf(c)) return null;
      var sp = speedNow(c, info);
      if (!sp) return null;
      return Math.max(0, sp.ft - (info.moved || 0));
    }
    /** DM: the current creature's token moved (here, on the Map page, or by its player): the feet are counted. */
    function observeMover() {
      if (!isDm || archived || !enc || enc.status !== 'active') return;
      var c = M().currentCombatant(enc);
      var t = c ? tokenOf(c) : null;
      if (!t) return;
      var st = turnState();
      if (!st.at) { st.at = { x: t.x, y: t.y }; return; }
      if (st.at.x === t.x && st.at.y === t.y) return;
      st.moved = (st.moved || 0) + cheb(st.at, t) * 5;
      st.at = { x: t.x, y: t.y };
      persist();
      draw();
      checkAutoPass();
    }
    async function loadMaps() {
      if (!MAP_IN_COMBAT || !D().getMaps) return; // no map in Combat: the maps aren't read, so tokens never count movement here
      var r = await D().getMaps(ctx.id, isDm);
      if (!alive || !r || !r.ok) return;
      var prevShown = maps.shownId;
      maps.loaded = true; maps.list = r.maps || []; maps.shownId = r.shownId || null; maps.hidden = r.hidden || {};
      if (maps.shownId && maps.shownId !== prevShown) maps.viewId = null; // a map was just shown to players: Combat follows it
      // Nothing shown: the DM stays on the map Combat opened (the newest at first), even when another one is updated later.
      if (isDm && !maps.shownId && !(maps.viewId && maps.list.some(function (m) { return m.id === maps.viewId; }))) maps.viewId = (newestMap() || {}).id || null;
      await loadMapImage();
      if (!alive) return;
      observeMover();
      if (!mapDrag) draw();
    }
    async function loadMapImage() {
      var m = combatMap();
      if (m && m.imagePath && !maps.urls[m.imagePath] && D().mapImageUrls) Object.assign(maps.urls, await D().mapImageUrls([m.imagePath]));
    }

    // ---- the turn passes by itself -----------------------------------------------------------------------------------
    /** After an action, a death save or the last of the movement: when the creature has nothing left, its turn passes. */
    function checkAutoPass() {
      if (!isDm || archived || !enc || enc.status !== 'active' || enc.paused || actorId || flow && flow.mode === 'manual') return;
      if (autoRun && !autoRun.stop) return;
      var c = M().currentCombatant(enc);
      if (!c) return;
      var st = turnState();
      if (!st.deathSave) {
        if (!st.acted) return;
        var left = feetLeft(c);
        if (left != null && left > 0 && !st.moveDone) return;
      }
      passTurn(c, st.deathSave ? 'after the Death Saving Throw' : '');
    }
    function passTurn(c, why) {
      if (!enc || enc.status !== 'active' || enc.turnId !== c.id) return;
      var lines = lastResult && lastResult.key === turnKey() ? lastResult.lines.slice(0, 4) : [];
      flow = null; advice = null; actorId = null;
      var res = mutate(function () {
        M().log(enc, c.name + '\'s turn ends' + (why ? ' (' + why + ')' : '') + '.');
        var r = M().advanceTurn(enc);
        if (!r.ok) return r;
        M().log(enc, 'Turn: ' + r.combatant.name + '.');
        turnStarted(c.id);
        return r;
      }, 'the end of ' + c.name + '\'s turn');
      if (res && res.ok) { autoPassed = { name: c.name, depth: undoStack.length, key: curKey(), lines: lines, why: why }; draw(); }
    }
    function autoPassedHtml() {
      if (!isDm || !autoPassed || autoPassed.key !== curKey() || autoPassed.depth !== undoStack.length || archived) return '';
      return '<div class="cf-passed" role="status">' + (autoPassed.lines.length ? '<ul>' + autoPassed.lines.map(function (l) { return '<li>' + esc(String(l).replace(/^🤖 /, '')) + '</li>'; }).join('') + '</ul>' : '') +
        '<p>' + esc(autoPassed.name) + '\'s turn ended' + (autoPassed.why ? ' (' + esc(autoPassed.why) + ')' : ' by itself') + '. <button type="button" class="cv-link-btn" data-cb="undo">Back to ' + esc(autoPassed.name) + '\'s turn</button></p></div>';
    }

    /** A Death Saving Throw; on the character's own turn it is the whole turn (unless a 20 brings them back). */
    function deathSaveNow(id, d20) {
      var r = M().deathSave(enc, id, d20);
      if (r.ok && enc.status === 'active' && enc.turnId === id && r.result !== 'revived') turnState().deathSave = true;
      return r;
    }
    /** Online, a player's own turn: End my turn, the Death Saving Throw (rolled here) and Dash go to the DM's screen as requests. */
    async function sendSpecial(a) {
      var me = myCombatant();
      if (!me || !enc || enc.status !== 'active' || enc.turnId !== me.id || enc.paused) { UI().notice('Wait for your turn.', 'error'); return; }
      var action;
      if (a === 'my-death-roll') {
        var dr = await global.FogDice.roll('d20', { label: 'Death saving throw' });
        if (!dr.ok || !alive) return;
        action = { name: 'Death saving throw', kind: 'death-save', d20: dr.rolls[0] };
      } else action = a === 'dash' ? { name: 'Dash', kind: 'dash' } : { name: 'End turn', kind: 'end-turn' };
      var res = await D().submitCombatRequest(ctx.id, { clientKey: key(), attackerId: me.id, targetIds: [me.id], action: action });
      if (!alive) return;
      if (!res.ok) { UI().notice(res.message, 'error'); return; }
      var n = action.d20;
      lastResult = { key: turnKey(), actionId: null, lines: [a === 'my-death-roll' ? 'You rolled ' + n + ' for your Death Saving Throw: ' + (n === 20 ? 'you regain 1 Hit Point.' : n === 1 ? 'two failures.' : n >= 10 ? 'a success.' : 'a failure.') : a === 'dash' ? 'Dash: your movement doubles this turn.' : 'You ended your turn.'] };
      if (a === 'dash' && enc.turn) enc.turn.dash = true;
      UI().notice(a === 'end-turn' ? 'Your turn ends.' : 'Sent to the Dungeon Master\'s screen.');
      loadRequests();
      draw();
    }
    /** DM: the players' automatic requests (end of turn, death save, Dash) are applied as they arrive, on that player's turn only. */
    async function handleSpecial() {
      if (!isDm || archived || !enc) return;
      var list = requests.filter(function (r) { return r.status === 'pending' && r.action && SPECIAL[r.action.kind] && !reqBusy[r.id]; });
      for (var i = 0; i < list.length; i++) {
        var r = list[i];
        reqBusy[r.id] = true;
        var c = M().find(enc, r.attackerId);
        var ok = !!(c && enc.status === 'active' && !enc.paused && enc.turnId === r.attackerId);
        var d = await D().decideCombatRequest(r.id, ok ? 'applied' : 'rejected', ok ? '' : 'It wasn\'t your turn any more.');
        if (!alive) return;
        requests = requests.filter(function (x) { return x.id !== r.id; });
        if (!ok || !d.ok || d.status !== 'applied' || enc.turnId !== r.attackerId) continue;
        var kind = r.action.kind;
        if (kind === 'end-turn') passTurn(c, 'ended by the player');
        else if (kind === 'death-save') mutate(function () { return deathSaveNow(c.id, r.action.d20); }, c.name + '\'s Death Saving Throw', { pass: true });
        else if (kind === 'dash') mutate(function () { var st = turnState(); if (st.dash) return { ok: true }; st.dash = true; st.acted = true; M().log(enc, c.name + ' takes the Dash action.'); return { ok: true }; }, c.name + '\'s Dash', { pass: true });
      }
      draw();
    }

    // ---- the end of the fight ------------------------------------------------------------------------------------------
    function statOf(c) { var e = monsterEntry(c); return e ? { cr: e.cr, xp: e.xp } : null; }
    function checkOutcome() {
      if (!isDm || archived || !enc || enc.status !== 'active') return;
      var o = M().outcome(enc);
      // A result the DM set aside ("Not over yet") counts again once the fight has moved on from it.
      if (!o && enc.outcomeSetAside) { delete enc.outcomeSetAside; persist(); return; }
      if (!o || enc.outcomeSetAside === M().outcomeKey(enc)) return;
      finishFight(o, true);
    }
    /** Ends the fight: 'victory' | 'defeat' (by itself) or 'ended' (the DM's End combat), and opens the result. */
    function finishFight(outcome, auto) {
      flow = null; advice = null; actorId = null; addOpen = false; autoPassed = null;
      if (autoRun) autoRun.stop = true;
      mutate(function () {
        var xp = M().experience(enc, statOf);
        var resume = { turnId: enc.turnId, round: enc.round };
        M().log(enc, outcome === 'victory' ? 'Victory: every foe is defeated.' : outcome === 'defeat' ? 'Defeat: every character is down.' : 'The Dungeon Master ends the fight.');
        M().end(enc);
        enc.result = { outcome: outcome, auto: !!auto, rounds: enc.round, xp: outcome === 'defeat' ? 0 : xp.total, each: outcome === 'defeat' ? 0 : xp.each, survivors: xp.survivors, items: '', itemsFrom: '', resume: resume, saved: false };
        delete enc.outcomeSetAside;
        return { ok: true };
      }, outcome === 'ended' ? 'the end of the combat' : 'the automatic end of the combat (' + outcome + ')', { noOutcome: true });
      if (outcome === 'victory') global.dispatchEvent(new CustomEvent('fod:combat-victory')); // Supporter perk: embers (fod-perks.js)
      loadLoot();
    }
    /** "Not over yet": back into the fight where it stopped; the same result doesn't end it again until something changes. */
    function resumeFight() {
      var r = enc && enc.result;
      if (!r || r.saved) return;
      mutate(function () {
        enc.status = 'active';
        enc.paused = false;
        enc.round = r.resume && r.resume.round || enc.round || 1;
        var order = M().turnOrder(enc);
        var back = r.resume && order.find(function (c) { return c.id === r.resume.turnId; });
        enc.turnId = back ? back.id : order.length ? order[0].id : null;
        enc.outcomeSetAside = M().outcomeKey(enc);
        delete enc.result;
        M().log(enc, 'The fight goes on.');
        return { ok: true };
      }, 'the end of the combat', { noOutcome: true });
    }
    /** The loot written in the adventure's encounter ("Rewards and loot"), offered in the result for the DM to edit. */
    async function loadLoot() {
      var r = enc && enc.result;
      var src = enc && enc.source;
      if (!isDm || !r || r.saved || r.items || r.itemsEdited || r.outcome === 'defeat' || lootLoading || !src || !src.adventureId || !src.encounterId) return;
      lootLoading = true;
      try {
        if (!global.FogAdventureStore) await global.FogCampaignRouter.loadScripts(['Dashboard/adventures/adventure-model.js', 'Dashboard/content-images.js', 'Dashboard/adventures/adventure-store.js']);
        var got = advCache && advCache.id === src.adventureId ? { ok: true, adventure: advCache } : await global.FogAdventureStore.get(src.adventureId);
        if (!alive) return;
        var e2 = got.ok && got.adventure.content && (got.adventure.content.encounters || []).find(function (x) { return x.id === src.encounterId; });
        var cur = enc && enc.result;
        if (e2 && e2.rewards && cur && !cur.items && !cur.itemsEdited && !cur.saved) { cur.items = String(e2.rewards).slice(0, 1000); cur.itemsFrom = 'adventure'; persist(); }
      } catch (err) { /* the DM types the loot */ }
      lootLoading = false;
      if (alive) draw();
    }
    function saveResult() {
      var r = enc && enc.result;
      if (!r || r.saved) return;
      var xpEl = host.querySelector('#cf-xp'), itEl = host.querySelector('#cf-items');
      var xp = r.outcome === 'defeat' ? 0 : Math.max(0, parseInt(xpEl ? xpEl.value : r.xp, 10) || 0);
      var items = (itEl ? itEl.value : r.items || '').trim().slice(0, 1000);
      mutate(function () {
        r.xp = xp; r.items = items; r.each = r.survivors.length ? Math.floor(xp / r.survivors.length) : 0;
        r.saved = true; r.savedAt = Date.now();
        if (r.outcome !== 'defeat') {
          M().log(enc, 'Rewards: ' + xp + ' XP' + (r.survivors.length ? ', ' + r.each + ' XP each for ' + r.survivors.join(', ') : '') + '.');
          if (items) M().log(enc, 'Loot: ' + items.replace(/\s+/g, ' '));
        } else M().log(enc, 'The party fell: no rewards.');
        return { ok: true };
      }, 'the saved result', { noOutcome: true });
      recordResult().then(autoClear, autoClear);
    }
    /**
     * Since 2026-12-28 the encounter clears by itself once its result is saved and written (the battle is in the Logbook
     * and the session): everyone's combat view empties and the next fight starts clean. A toast says so, with the way
     * back to the adventure when the fight came from one.
     */
    async function autoClear() {
      if (!alive || !isDm || archived || !enc || !enc.result || !enc.result.saved) return;
      for (var i = 0; i < 80 && saving; i++) await new Promise(function (r) { setTimeout(r, 100); }); // the saved result is stored first
      if (!alive || !enc || !enc.result || !enc.result.saved) return;
      var src = enc.source && enc.source.adventureId ? { sid: enc.source.sectionId } : null;
      var res = await D().clearCombat(ctx.id);
      if (!alive) return;
      if (!res.ok) { UI().notice('The result is saved, but the encounter couldn\'t be cleared: ' + res.message, 'error'); return; }
      enc = null; version = null; flow = null; saveState = { status: 'idle' }; draw();
      var said = 'The result is saved in the Logbook, and the encounter is cleared for the next fight.';
      var back = src ? function () {
        if (global.FogCampaignReturn) global.FogCampaignReturn.go('content', src.sid ? [src.sid] : [], 'Combat');
        else global.FogCampaignRouter.navigateTo('content', src.sid ? [src.sid] : []);
      } : null;
      if (global.FodUI && global.FodUI.toast) global.FodUI.toast(said, back ? { kind: 'success', actionLabel: 'Back to the adventure', onAction: back, duration: 10000 } : { kind: 'success' });
      else UI().notice(said);
    }
    function outcomeTitle(o) { return o === 'victory' ? 'Victory' : o === 'defeat' ? 'Defeat' : 'Combat ended'; }
    /** DM: the result of the finished fight, its rewards to check and save; once saved, the summary and what comes next. */
    function resultPanel() {
      var r = enc.result;
      var defeated = enc.combatants.filter(function (c) { return !c.removed && c.kind !== 'pc' && M().isDefeated(c); });
      var tools = archived ? '' : '<div class="cf-result-tools">' + (enc.source && enc.source.adventureId ? '<button type="button" class="btn ' + (r && !r.saved ? 'btn-secondary' : 'btn-primary') + ' btn-sm" data-cb="back-to-adv">← Back to the adventure</button>' : '') +
        '<button type="button" class="btn btn-secondary btn-sm" data-cb="reopen">Back to setup</button><button type="button" class="btn btn-danger btn-sm cf-ibtn" data-cb="clear">' + ICON_TRASH + 'Clear encounter</button></div>';
      if (!r) {
        return '<section class="cf-final" role="status"><header class="cf-final-head"><span class="cf-eyebrow">' + esc(enc.name) + '</span><h3 class="cf-final-title">Combat ended after ' + enc.round + ' round' + (enc.round === 1 ? '' : 's') + '</h3>' +
          '<p class="cf-hint">' + defeated.length + ' defeated, and hit points stay as they were until you clear the encounter.</p></header>' + tools + '</section>';
      }
      var xp = M().experience(enc, statOf);
      var head = '<header class="cf-final-head"><span class="cf-eyebrow">' + esc(enc.name) + ' · ' + r.rounds + ' round' + (r.rounds === 1 ? '' : 's') + '</span><h3 class="cf-final-title is-' + r.outcome + '">' + outcomeTitle(r.outcome) + '</h3>' +
        '<p class="cf-hint">' + (r.outcome === 'victory' ? 'Every foe is defeated.' : r.outcome === 'defeat' ? 'Every character is down: no rewards.' : defeated.length + ' foe' + (defeated.length === 1 ? '' : 's') + ' defeated.') + '</p></header>';
      if (r.outcome === 'defeat') {
        return '<section class="cf-final is-defeat" aria-label="Result">' + head + (r.saved ? '<p class="cf-note">Saved to the combat log' + (D().saveMemory ? ' and the Logbook' : '') + '.</p>' + tools :
          '<div class="cf-result-go"><button type="button" class="btn btn-primary" data-cb="result-save">Save result</button>' + (r.resume ? '<button type="button" class="btn btn-secondary" data-cb="not-over">Not over yet</button>' : '') + '</div>') + '</section>';
      }
      var table = '<table class="cf-xp-table"><thead><tr><th scope="col">Defeated</th><th scope="col">CR</th><th scope="col" class="is-num">XP</th></tr></thead><tbody>' +
        (xp.lines.length ? xp.lines.map(function (l) { return '<tr><td>' + esc(l.name) + (l.hidden ? ' <span class="cw-muted">· hidden</span>' : '') + '</td><td>' + (l.cr ? esc(l.cr) : '<span class="cw-muted">—</span>') + '</td><td class="is-num">' + (l.xp != null ? l.xp.toLocaleString('en-US') : '<span class="cw-muted" title="No stat block: add its XP by hand">—</span>') + '</td></tr>'; }).join('') : '<tr><td colspan="3" class="cw-muted">Nobody was defeated.</td></tr>') +
        '</tbody><tfoot><tr><th scope="row" colspan="2">Total</th><td class="is-num">' + xp.total.toLocaleString('en-US') + '</td></tr></tfoot></table>';
      if (r.saved) {
        return '<section class="cf-final is-' + r.outcome + '" aria-label="Result">' + head +
          '<dl class="cf-rewards"><div><dt>Experience</dt><dd><strong>' + (r.xp || 0).toLocaleString('en-US') + ' XP</strong>' + (r.survivors.length ? ' · ' + r.each.toLocaleString('en-US') + ' each for ' + esc(r.survivors.join(', ')) : '') + '</dd></div>' +
          '<div><dt>Loot</dt><dd>' + (r.items ? esc(r.items) : '<span class="cw-muted">Nothing recorded.</span>') + '</dd></div></dl>' +
          tools + '</section>';
      }
      var each = r.survivors.length ? Math.floor((r.xp || 0) / r.survivors.length) : 0;
      return '<section class="cf-final is-' + r.outcome + '" aria-label="Result: check the rewards and save them">' + head +
        '<div class="cf-final-grid"><div class="cf-final-xp"><h4 class="cf-subhead">Experience</h4>' + table +
        '<label class="cf-field cf-xp-field"><span>XP to give</span><input id="cf-xp" class="cw-num" type="number" min="0" inputmode="numeric" value="' + (r.xp || 0) + '"></label>' +
        '<p class="cf-hint" id="cf-xp-each">' + (r.survivors.length ? each.toLocaleString('en-US') + ' XP each for ' + esc(r.survivors.join(', ')) + ' · ' + r.survivors.length + ' character' + (r.survivors.length === 1 ? '' : 's') + ' alive' : 'No character is alive to share it.') + '</p></div>' +
        '<div class="cf-final-loot"><h4 class="cf-subhead"><label for="cf-items">Loot</label></h4><textarea id="cf-items" class="form-control" rows="5" maxlength="1000" placeholder="Coins, items, anything the party finds">' + esc(r.items || '') + '</textarea>' +
        '<p class="cf-hint">' + (r.itemsFrom === 'adventure' ? 'From the encounter\'s "Rewards and loot" in the adventure.' : lootLoading ? 'Looking for the encounter\'s loot in the adventure…' : enc.source && enc.source.encounterId ? 'The adventure\'s encounter lists no loot.' : 'Write what the party finds, or leave it empty.') + '</p></div></div>' +
        '<div class="cf-result-go"><button type="button" class="btn btn-primary" data-cb="result-save">Save result</button>' + (r.resume ? '<button type="button" class="btn btn-secondary" data-cb="not-over">Not over yet</button>' : '') +
        '</div></section>';
    }
    /** Players: the result, read-only (the rewards once the DM saved them). */
    function publicResult(e) {
      var r = e.result;
      if (!r) return '<section class="cf-final" role="status"><header class="cf-final-head"><span class="cf-eyebrow">' + esc(e.name || 'Encounter') + '</span><h3 class="cf-final-title">Combat has ended</h3></header></section>';
      return '<section class="cf-final is-' + esc(r.outcome) + '" role="status" aria-label="Result"><header class="cf-final-head"><span class="cf-eyebrow">' + esc(e.name || 'Encounter') + (r.rounds ? ' · ' + r.rounds + ' round' + (r.rounds === 1 ? '' : 's') : '') + '</span><h3 class="cf-final-title is-' + esc(r.outcome) + '">' + outcomeTitle(r.outcome) + '</h3></header>' +
        (r.outcome === 'defeat' ? '<p class="cf-note">The party fell.</p>' : !r.saved ? '<p class="cf-note">The Dungeon Master is tallying the rewards.</p>' :
          '<dl class="cf-rewards"><div><dt>Experience</dt><dd><strong>' + (r.xp || 0).toLocaleString('en-US') + ' XP</strong>' + (r.survivors && r.survivors.length ? ' · ' + (r.each || 0).toLocaleString('en-US') + ' each for ' + esc(r.survivors.join(', ')) : '') + '</dd></div>' +
          '<div><dt>Loot</dt><dd>' + (r.items ? esc(r.items) : '<span class="cw-muted">Nothing recorded.</span>') + '</dd></div></dl>') + '</section>';
    }

    // ---- shared pieces ------------------------------------------------------------------------------------------
    /** Condition chips: the name opens its rules text (and, for the DM, its duration); × removes it. A "?" mark on every
     *  chip (2026-12-27) shows the condition's first sentence as a tooltip on hover and on keyboard focus; a tap opens the
     *  full text (cond-info), so it works on touch screens too. */
    /** The tooltip: each effect of the condition as "Heading: first sentence", skipping the rules' lead-in line, up to
     *  about 300 characters (the full text opens on a click). Returns the lines, or [] when the rules have no text. */
    function condTip(n) {
      var t = String(Sess().conditionText(n) || '');
      var lines = [];
      var paras = t.split(/\n\s*\n|\n(?=[*•-]\s)/).map(function (p) { return p.trim(); }).filter(Boolean);
      // 2024 wording: "_Heading._ effect" per paragraph; 2014 wording (a 2014 campaign): plain paragraphs or bullets
      var headed = paras.some(function (p) { return /^_[^_]+?\.?_/.test(p); });
      paras.forEach(function (para) {
        var m = /^_([^_]+?)\.?_\s*(.*)$/.exec(para);
        if (headed && !m) return;
        var body = m ? m[2] : para.replace(/^[*•-]\s+/, '');
        var dot = body.search(/\.(\s|$)/);
        var first = dot > 0 ? body.slice(0, dot + 1) : body;
        lines.push(m ? m[1] + ': ' + first : first);
      });
      if (!lines.length && t) { var d = t.search(/\.\s/); lines.push(d > 0 ? t.slice(0, d + 1) : t); }
      var out = [], len = 0;
      lines.forEach(function (l) { if (!out.length || len + l.length <= 300) { out.push(l); len += l.length; } });
      return out;
    }
    function conditionChips(c, editable) {
      return c.conditions.map(function (n) {
        var tip = condTip(n).map(function (l) { return '<span class="cw-cond-line">' + esc(l) + '</span>'; }).join('');
        var left = c.condTimers && c.condTimers[n];
        var tipId = 'cw-ct-' + String(c.id).replace(/[^\w-]/g, '') + '-' + String(n).replace(/[^\w-]/g, '');
        return '<span class="cw-cond' + (left ? ' has-timer' : '') + '"><button type="button" class="cw-cond-name" data-cb="cond-info" data-id="' + esc(c.id) + '" data-name="' + esc(n) + '"' + (tip ? ' aria-describedby="' + esc(tipId) + '"' : '') + ' aria-label="' + esc(n) + (left ? ', ' + left + ' round' + (left === 1 ? '' : 's') + ' left' : '') + ': what it does' + (editable ? ' and how long it lasts' : '') + '">' + esc(n) +
          (left ? '<span class="cw-cond-t" aria-hidden="true">' + left + '</span>' : '') + (tip ? '<span class="cw-cond-q" aria-hidden="true">?</span>' : '') + '</button>' +
          (tip ? '<span class="cw-cond-tip" role="tooltip" id="' + esc(tipId) + '">' + tip + '</span>' : '') +
          (editable ? '<button type="button" class="cw-cond-x" data-cb="cond" data-id="' + esc(c.id) + '" data-name="' + esc(n) + '" aria-label="Remove ' + esc(n) + ' from ' + esc(c.name) + '">×</button>' : '') + '</span>';
      }).join('');
    }
    /** Death Saving Throw marks (characters at 0 HP). DM: the marks can be clicked to correct them. */
    function deathPips(c, editable) {
      var dead = !!(c.dead || c.defeated);
      if (c.kind !== 'pc' || !(c.hpMax > 0) || c.hp > 0 && !dead) return '';
      var ds = c.deathSaves || { s: 0, f: 0 };
      var pip = function (kind, i, on) {
        var lbl = (kind === 's' ? 'Success ' : 'Failure ') + i;
        return editable ? '<button type="button" class="cw-pip is-' + kind + (on ? ' is-on' : '') + '" data-cb="pip" data-id="' + esc(c.id) + '" data-kind="' + kind + '" data-n="' + i + '" aria-pressed="' + on + '" aria-label="' + lbl + '"></button>'
          : '<span class="cw-pip is-' + kind + (on ? ' is-on' : '') + '" aria-hidden="true"></span>';
      };
      var state = dead ? 'Dead' : c.stable ? 'Stable' : 'Death saves';
      return '<span class="cw-death' + (dead ? ' is-dead' : c.stable ? ' is-stable' : '') + '" role="group" aria-label="Death Saving Throws: ' + ds.s + ' successes, ' + ds.f + ' failures' + (dead ? ', dead' : c.stable ? ', stable' : '') + '">' +
        '<span class="cw-death-l">' + state + '</span>' +
        '<span class="cw-pips" title="Successes">' + [1, 2, 3].map(function (i) { return pip('s', i, ds.s >= i); }).join('') + '</span>' +
        '<span class="cw-pips" title="Failures">' + [1, 2, 3].map(function (i) { return pip('f', i, ds.f >= i); }).join('') + '</span></span>';
    }
    /** The DM's death save box for a dying character: roll the d20 here or type the one rolled at the table. */
    function deathBox(c) {
      if (!isDm || archived || !M().isDying(c)) return '';
      return '<div class="cw-deathbox" role="group" aria-label="Death Saving Throw for ' + esc(c.name) + '"><p><strong>' + esc(c.name) + ' is dying</strong>: at the start of the turn roll a d20, where 10 or higher succeeds, a 1 counts twice and a 20 brings them back with 1 HP.</p>' +
        '<div class="cw-flow-row"><button type="button" class="btn ' + (lead === 'death' ? 'btn-primary' : 'btn-secondary') + ' btn-sm" data-cb="death-roll" data-id="' + esc(c.id) + '">Roll death save</button>' +
        '<label class="cw-inline">or the d20 rolled at the table <input class="cw-num" type="number" min="1" max="20" inputmode="numeric" data-cb="death-d20" data-id="' + esc(c.id) + '" aria-label="Death save d20 for ' + esc(c.name) + '"></label></div></div>';
    }
    /** Small state tags: concentration, Reaction used, Legendary Action uses. */
    function statusTags(c, editable) {
      var out = '';
      if (c.concentration) out += '<span class="cw-stag is-conc" title="Concentrating: damage asks for a Constitution save">◎ ' + esc(c.concentration) + '</span>';
      if (c.reactionUsed) out += editable ? '<button type="button" class="cw-stag is-react is-used" data-cb="reaction" data-id="' + esc(c.id) + '" aria-pressed="true" title="Used this round, back at the start of ' + esc(c.name) + '\'s turn: click to clear.">Reaction used</button>'
        : '<span class="cw-stag is-react is-used">Reaction used</span>';
      var lg = isDm ? legendaryOf(c) : null;
      if (lg) out += '<span class="cw-stag is-legend" title="Legendary Action uses left this round, back at the start of its turn">Legendary ' + '<span class="cw-lpips">' + Array.apply(null, Array(lg.max)).map(function (x, i) { return '<i class="' + (i < lg.left ? 'is-on' : '') + '"></i>'; }).join('') + '</span> ' + lg.left + '/' + lg.max + '</span>';
      return out ? '<div class="cw-stags">' + out + '</div>' : '';
    }
    /** Legendary uses: saved on the combatant, or read from the stat block for encounters made before they were tracked. */
    function legendaryOf(c) {
      if (!c || c.kind === 'pc') return null;
      if (c.legendary) return c.legendary;
      var n = Sess().legendaryUses ? Sess().legendaryUses(monsterEntry(c)) : null;
      return n ? { max: n, left: n } : null;
    }
    function conditionHelp(c) {
      if (!c.conditions.length) return '';
      return '<details class="cw-stage-help"><summary>What ' + (c.conditions.length === 1 ? 'this condition does' : 'these conditions do') + '</summary><ul>' +
        c.conditions.map(function (n) { var t = Sess().conditionText(n) || ''; var dot = t.search(/\.\s/); var first = dot > 0 ? t.slice(0, dot + 1) : t; return '<li><strong>' + esc(n) + '.</strong> ' + esc(first.slice(0, 240)) + '</li>'; }).join('') + '</ul></details>';
    }
    function pausedRibbon() { return '<p class="cw-ribbon is-paused" role="alert"><strong>⏸ Combat paused</strong>' + (isDm ? ': turns are frozen until you resume.' : ' by the Dungeon Master.') + '</p>'; }
    function publicVitals(c, big) {
      if (c.kind === 'pc') return '<span class="cw-hp' + (big ? ' is-big' : '') + '"><span class="cw-stat-l">HP</span><strong>' + c.hp + '</strong><span class="cw-hp-max"> / ' + c.hpMax + '</span>' + (c.tempHp ? ' <span class="cw-temp">+' + c.tempHp + ' temp</span>' : '') + '</span>' + hpBar(c, big ? 'is-big' : '') + acBadge(c.ac, big) + deathPips(c, false);
      return '<span class="cv-pill ' + (c.health === 'unhurt' ? 'is-ok' : 'is-warn') + (big ? ' is-big' : '') + '">' + HEALTH_LABEL[c.health] + '</span>';
    }
    /** A small life bar (exact hit points: the DM's view, and characters for everyone). */
    function lifeBar(c) {
      if (!c.hpMax) return '';
      var pct = Math.max(0, Math.min(100, Math.round((c.hp / c.hpMax) * 100)));
      return '<span class="cf-life" aria-hidden="true"><i class="' + (pct <= 25 ? 'is-crit' : pct <= 50 ? 'is-low' : '') + '" style="width:' + pct + '%"></i></span>';
    }
    /** The small word after a name in the order: Now / Next, then what the DM needs to know at a glance. */
    function orderTags(c, curId, nextId, dead) {
      var t = [];
      if (c.id === nextId && c.id !== curId) t.push('<span class="cf-tag-next">Next</span>');
      if (dead) t.push('<span class="cf-tag-q">' + (c.kind === 'pc' && c.dead ? 'Dead' : 'Defeated') + '</span>');
      else if (isDm && M().bloodied(c)) t.push('<span class="cf-tag-q">Bloodied</span>');
      if (c.hidden) t.push('<span class="cf-tag-q">Hidden from players</span>');
      if (isDm && c.concentration && !dead) t.push('<span class="cf-tag-q" title="Concentrating: damage asks for a Constitution save">◎ ' + esc(c.concentration) + '</span>');
      return t.join('');
    }
    /**
     * DM: the turn order as one card per creature. In sight: initiative, name, hit points with − / +, AC, conditions.
     * The rest (temporary HP, concentration, Reaction, Legendary Actions, a monster's death save, initiative, act out of
     * turn, hide, remove, stat block) is under the card's "More".
     */
    function roster(list, curId, nextId, opts) {
      if (!list.length) return '';
      return '<section class="cf-roster" aria-label="Turn order"><h3 class="cw-visually-hidden">Turn order</h3><ol>' + list.map(function (c, i) {
        return (i === opts.wrapAt ? '<li class="cf-wrap" aria-hidden="true">Round ' + (enc.round + 1) + '</li>' : '') + rosterCard(c, curId, nextId);
      }).join('') +
        (opts.add ? '<li class="cf-roster-add"><button type="button" class="btn btn-secondary btn-sm cf-ibtn" data-cb="add-open" aria-expanded="' + addOpen + '" aria-controls="cf-addmid">' + ICON_PLUS + 'Add creature</button></li>' : '') + '</ol></section>';
    }
    function rosterCard(c, curId, nextId) {
      var ro = archived;
      var dead = M().isDefeated(c);
      var open = !!moreOpen[c.id];
      var free = conditions.filter(function (n) { return c.conditions.indexOf(n) < 0; });
      var missing = c.initiative == null;
      var cls = 'cf-card' + (c.id === curId ? ' is-now' : '') + (c.id === nextId ? ' is-next' : '') + (dead ? ' is-out' : '') + (c.hidden ? ' is-hidden' : '') + (c.kind === 'pc' ? ' is-pc' : ' is-foe') + (open ? ' is-open' : '');
      var ini = missing && !ro
        ? '<label class="cw-visually-hidden" for="ini-' + esc(c.id) + '">Initiative for ' + esc(c.name) + '</label><input id="ini-' + esc(c.id) + '" class="cw-num cf-ini is-missing" type="number" inputmode="numeric" data-cb="init" data-id="' + esc(c.id) + '" placeholder="—" title="Type the initiative to put ' + esc(c.name) + ' in the order">'
        : ro ? '<span class="cf-ini-n" title="Initiative">' + (missing ? '—' : c.initiative) + '</span>'
        // The rare options (initiative, hide, remove, act now, concentration) open from the initiative, not a "More" button.
        : '<button type="button" class="cf-ini-n cf-ini-btn" data-cb="more" data-id="' + esc(c.id) + '" aria-expanded="' + open + '" aria-controls="cf-more-' + esc(c.id) + '" title="Initiative and options for ' + esc(c.name) + '">' + (missing ? '—' : c.initiative) + '</button>';
      var hp = c.hpMax ? '<span class="cf-hp" title="Hit points"><strong>' + c.hp + '</strong><span>/ ' + c.hpMax + '</span>' + (c.tempHp ? ' <span class="cw-temp">+' + c.tempHp + ' temp</span>' : '') + '</span>' + lifeBar(c) : '';
      // The active creature's card has the Damage / Heal row with a target instead (activeHtml).
      var ctl = ro || c.dead || (c.id === curId && enc.status === 'active') ? '' : '<span class="cf-hpctl" role="group" aria-label="Hit points for ' + esc(c.name) + '">' +
        '<button type="button" class="cf-hpbtn is-dmg" data-cb="qdmg" data-id="' + esc(c.id) + '" title="Damage: the amount typed, or 1" aria-label="Damage ' + esc(c.name) + '">−</button>' +
        '<label class="cw-visually-hidden" for="qhp-' + esc(c.id) + '">Amount for ' + esc(c.name) + '</label>' +
        '<input id="qhp-' + esc(c.id) + '" class="cw-num cf-hpamt" type="number" min="1" inputmode="numeric" placeholder="1" data-qhp="' + esc(c.id) + '" title="Type an amount, then − or Enter to damage, + or Shift+Enter to heal.">' +
        '<button type="button" class="cf-hpbtn is-heal" data-cb="qheal" data-id="' + esc(c.id) + '" title="Heal the amount typed, or 1, up to the maximum" aria-label="Heal ' + esc(c.name) + '">+</button></span>';
      var conds = deathPips(c, !ro) + conditionChips(c, !ro) +
        (free.length && !ro && !c.dead ? '<select class="cw-select cf-condadd" data-cb="addcond" data-id="' + esc(c.id) + '" aria-label="Add a condition to ' + esc(c.name) + '"><option value="">+ Condition</option>' + free.map(function (n) { return '<option>' + esc(n) + '</option>'; }).join('') + '</select>' : '');
      return '<li class="' + cls + '" id="cf-c-' + esc(c.id) + '"' + (c.id === curId ? ' aria-current="true"' : '') + '>' +
        '<div class="cf-card-ini">' + ini + '</div>' +
        '<div class="cf-card-who">' + guideName(c, 'cf-card-name', esc(c.name)) + '<span class="cf-card-tags">' + orderTags(c, curId, nextId, dead) + '</span></div>' +
        '<div class="cf-card-ac">' + acBadge(c.ac) + '</div>' +
        '<div class="cf-card-hp">' + hp + ctl + '</div>' +
        '<div class="cf-card-conds">' + conds + '</div>' +
        (open ? cardMore(c) : '') + (c.id === curId && enc.status === 'active' ? activeHtml(c) : '') + '</li>';
    }
    /**
     * The creature whose turn it is (first in the list, in red): one amount, then Damage (aimed at an opponent first) and
     * Heal (aimed at itself), each with its own target, a monster's stat block inline (closed until "Show stat block",
     * owner 2026-12-27), a character's Guide, then the turn's steps. Owner, 2026-12-24: faster than paper.
     */
    function activeHtml(c) {
      if (!isDm || archived) return '';
      var entry = monsterEntry(c);
      var targets = enc.combatants.filter(function (x) { return !x.removed && (x.id === c.id || !M().isDefeated(x)); });
      if (strikeKeep.forId !== c.id) strikeKeep = { forId: c.id, amt: '', tgt: null, healTgt: null };
      // Damage aims at an opponent first (the last one it hit, else the first standing one); Heal at the creature itself.
      var def0 = M().strikeDefaults(enc, c.id, lastHit[c.id]);
      var has = function (id) { return !!id && targets.some(function (x) { return x.id === id; }); };
      var pickD = has(strikeKeep.tgt) ? strikeKeep.tgt : def0.dmg;
      var pickH = has(strikeKeep.healTgt) ? strikeKeep.healTgt : def0.heal;
      var opts = function (pick) { return targets.map(function (x) { return '<option value="' + esc(x.id) + '"' + (x.id === pick ? ' selected' : '') + '>' + esc(x.id === c.id ? x.name + ' · self' : x.name) + '</option>'; }).join(''); };
      var strike = c.dead ? '' : '<div class="cf-strike" role="group" aria-label="Damage or heal">' +
        '<label class="cf-strike-amtw" for="cf-amt"><span>Amount</span><input id="cf-amt" class="cw-num cf-strike-amt" type="number" min="1" inputmode="numeric" placeholder="1" value="' + esc(strikeKeep.amt) + '"></label>' +
        '<div class="cf-strike-row is-dmg"><label class="cw-visually-hidden" for="cf-tgt-dmg">Damage target</label><select id="cf-tgt-dmg" class="cw-select cf-strike-tgt" data-strike="dmg">' + opts(pickD) + '</select>' +
        '<button type="button" class="btn btn-sm cf-strike-btn is-dmg" data-cb="strike" data-kind="dmg">Damage</button></div>' +
        '<div class="cf-strike-row is-heal"><label class="cw-visually-hidden" for="cf-tgt-heal">Heal target</label><select id="cf-tgt-heal" class="cw-select cf-strike-tgt" data-strike="heal">' + opts(pickH) + '</select>' +
        '<button type="button" class="btn btn-sm cf-strike-btn is-heal" data-cb="strike" data-kind="heal">Heal</button></div></div>';
      var tools = '';
      if (c.kind === 'pc') {
        if (c.userId && global.FogPartyGuide) tools += '<button type="button" class="btn btn-secondary btn-sm" data-cb="guide" data-user="' + esc(c.userId) + '">Guide</button>';
      } else {
        // No "Run turn" (owner, 2026-12-27): monster turns are Manual, Auto or Foggy (the compact control at the top).
        // The stat block starts closed; Show opens it for this creature.
        if (entry && global.FogCompendiumRender) tools += '<button type="button" class="btn btn-secondary btn-sm" data-cb="sb-toggle" data-id="' + esc(c.id) + '" aria-expanded="' + !!sbOpen[c.id] + '" aria-controls="cf-sb">' + (sbOpen[c.id] ? 'Hide stat block' : 'Show stat block') + '</button>';
      }
      var sb = c.kind !== 'pc' && entry && global.FogCompendiumRender && sbOpen[c.id] ? '<div class="cf-sb compendium-page cw-statblock" id="cf-sb">' + global.FogCompendiumRender.monster(entry) + '</div>' : '';
      var tags = statusTags(c, !archived && !M().isDefeated(c));
      var turn = actorId && actorId !== c.id ? '' : '<div class="cf-card-turn">' + turnCard(c) + '</div>';
      return '<div class="cf-active">' + strike + (tools ? '<div class="cf-active-tools">' + tools + '</div>' : '') + tags + sb + turn + '</div>';
    }
    /**
     * What the no-AI runner did this turn: who acted, on whom, for how much; one button goes on to the next turn.
     * enc.turnReport = { key, name, lines: [text], kinds: [hit|crit|miss|save|fail|heal|cond|down|conc|hp|bonus|legendary|
     * reaction|note], legendary?: true (Legendary Actions between turns: Continue only closes it), running?: true (saved
     * while the turn is being played: after a reload it shows what was done before the page closed), stopped?: true and
     * head ("Stopped after: …", a turn the DM stopped: its one Continue closes it and the rest of the turn is the DM's) }.
     */
    var REPORT_KIND = { hit: 'Hit', crit: 'Critical', miss: 'Miss', save: 'Saved', fail: 'Failed', heal: 'Healed', cond: 'Condition', down: 'Down', conc: 'Concentration', bonus: 'Bonus', legendary: 'Legendary', reaction: 'Reaction' };
    function iniNoteHtml() {
      if (!iniNote || !enc || enc.status !== 'active') return '';
      return '<p class="cf-ininote" role="status"><span>' + esc(iniNote) + '</span><button type="button" class="cf-x" data-cb="ini-note-x" aria-label="Dismiss">×</button></p>';
    }
    /** The no-AI runner's report is on screen (then its Continue is the only way on: no Next, no End turn beside it). */
    function reportUp() {
      var tr = enc && enc.turnReport;
      if (!tr || !X() || enc.status !== 'active' || X().turnKey(enc) !== tr.key) return false;
      return !(tr.running && autoRun && autoRun.key === tr.key);
    }
    /**
     * DM: the single next step, shown as the one red (primary) button; every other button stays secondary (Stage 2: one
     * primary at a time). 'report' the runner's Continue, 'flow' the action being resolved (Roll & apply, Apply and end
     * turn), 'req' the first player action waiting, 'death' a death save, 'advice' Foggy's Prepare this action, 'end' the
     * lower turn control (the turn card's End …'s turn, and the dock's Next turn on a phone) once the turn is played,
     * 'finish' End combat when nobody is left in the order; '' when nothing is pending. (No 'run' since Run turn left on
     * 2026-12-27: an unplayed Manual monster turn has no red button until an action and a target are picked.)
     */
    function dmLead() {
      if (!enc || enc.status !== 'active' || archived || enc.paused || !X()) return '';
      if (autoRun && !autoRun.stop) return '';
      if (reportUp()) return 'report';
      var cur = M().currentCombatant(enc);
      if (!cur) return 'finish';
      var actor = actorId ? M().find(enc, actorId) || cur : cur;
      var f = flow && flow.attackerId === actor.id && !playerRuns(actor) ? flow : null;
      if (f && (f.mode === 'manual' || (f.action && f.targets.length))) return 'flow';
      if (requests.some(function (r) { return r.status === 'pending' && !(r.action && SPECIAL[r.action.kind]); })) return 'req';
      if (actor.id !== cur.id || playerRuns(cur)) return '';
      var info = turnInfo();
      if (M().isDying(cur) && !(info && info.deathSave)) return 'death';
      if (advice && advice.forId === cur.id && advice.action && !advice.prefilled && !advice.loading && !advice.error) return 'advice';
      var k = X().turnKey(enc);
      // partway through a Multiattack (or Extra Attack) the next attack is the next step, not Next turn
      var per = info && info.attacks && !info.acted ? attacksPerAction(cur) : null;
      var midAttacks = !!(per && per.n != null && info.attacks < per.n);
      var played = (info && (info.acted || info.deathSave)) || (lastResult && lastResult.key === turnKey() && !midAttacks) || (M().wasPlayed(enc, k) && idleStop !== k);
      return played ? 'end' : '';
    }
    function turnReportHtml() {
      if (autoRun && autoRun.legend && !autoRun.stop) return '<div class="cw-autorun cf-legend-run" role="status"><span class="cw-spin" aria-hidden="true"></span> <strong>' + esc(autoRun.status) + '</strong> <button type="button" class="btn btn-secondary btn-sm" data-cb="auto-stop">Stop</button></div>';
      var turnReport = enc && enc.turnReport;
      if (!turnReport || X().turnKey(enc) !== turnReport.key) return '';
      if (turnReport.running && autoRun && autoRun.key === turnReport.key) return ''; // being played: the turn card shows it
      var kinds = turnReport.kinds || [];
      var interrupted = !!turnReport.running;
      var lines = interrupted ? (turnReport.steps || []) : turnReport.lines;
      var main = [], notes = [];
      lines.forEach(function (l, i) { var k = interrupted ? 'note' : kinds[i] || ''; (k === 'note' || k === 'hp' ? notes : main).push({ k: k, t: l }); });
      if (!interrupted) main = main.concat(notes.filter(function (n) { return n.k === 'hp'; })), notes = notes.filter(function (n) { return n.k !== 'hp'; });
      var li = function (x) { var tag = REPORT_KIND[x.k]; return '<li class="cf-rl' + (x.k ? ' is-' + esc(x.k) : '') + '">' + (tag ? '<span class="cf-rk">' + tag + '</span>' : '') + '<span class="cf-rt">' + esc(x.t) + '</span></li>'; };
      var title = turnReport.legendary ? 'Legendary Actions' : esc(turnReport.name) + '\'s turn';
      var stopped = !!turnReport.stopped;
      var sub = interrupted ? '<p class="cf-report-sub" role="alert">The page closed while Auto was playing this turn, so the rest of the turn is yours.</p>'
        : stopped ? '<p class="cf-report-sub" role="status">' + esc(String(turnReport.head || 'Stopped').replace(/\.$/, '')) + ', so the rest of the turn is yours.</p>' : '';
      var body = main.length ? '<ul class="cf-report-list">' + main.map(li).join('') + '</ul>' : (interrupted || stopped ? '' : '<p class="cf-report-sub">No target in reach.</p>');
      var more = notes.length ? '<details class="cf-report-notes"' + (main.length ? '' : ' open') + '><summary>For the DM (' + notes.length + ')</summary><ul>' + notes.map(function (n) { return '<li>' + esc(n.t) + '</li>'; }).join('') + '</ul></details>' : '';
      return '<section class="cf-report' + (turnReport.legendary ? ' is-legendary' : '') + '" role="dialog" aria-modal="false" aria-labelledby="cf-report-h"><h3 class="cf-report-t" id="cf-report-h">' + title + '</h3>' + sub + body + more +
        '<div class="cf-report-foot">' + (stopped ? '<button type="button" class="btn btn-primary cf-report-go" data-cb="report-stay" title="Close this and play the rest of the turn yourself">Continue</button>'
          : '<button type="button" class="btn btn-primary cf-report-go" data-cb="report-go">Continue</button>') + '</div></section>';
    }
    /** A card's "More": what is needed now and then, not every turn. */
    function cardMore(c) {
      var ro = archived;
      var entry = monsterEntry(c);
      var active = enc.status === 'active';
      var defeated = M().isDefeated(c);
      return '<div class="cf-more-body" id="cf-more-' + esc(c.id) + '">' +
        '<p class="cf-kind">' + KIND_LABEL[c.kind] + (entry && entry.cr ? ' · CR ' + esc(entry.cr) : '') + '</p>' +
        statusTags(c, active && !ro && !defeated) + (enc.turnId === c.id ? '' : deathBox(c)) + (ro ? '' : concentrationForm(c)) +
        (ro || c.dead ? '' : '<div class="cf-more-row"><label class="cf-field is-inline"><span>Temporary HP</span><input id="qtemp-' + esc(c.id) + '" class="cw-num" type="number" min="0" inputmode="numeric" data-qtemp="' + esc(c.id) + '" value="' + (c.tempHp || '') + '" placeholder="0"></label>' +
          '<button type="button" class="cw-mini-btn is-temp" data-cb="qtemp" data-id="' + esc(c.id) + '" title="Set Temporary Hit Points: the new amount replaces the old one">Set</button></div>') +
        (ro ? '' : '<div class="cf-more-row cf-more-tools"><label class="cf-field is-inline"><span>Initiative</span><input id="inim-' + esc(c.id) + '" class="cw-num" type="number" inputmode="numeric" data-cb="init" data-id="' + esc(c.id) + '" value="' + (c.initiative == null ? '' : c.initiative) + '" placeholder="—"></label>' +
          (active && !defeated && enc.turnId !== c.id && !playerRuns(c) ? '<button type="button" class="btn btn-secondary btn-sm" data-cb="act-as" data-id="' + esc(c.id) + '" title="Use a Reaction or a Legendary Action now">Act now</button>' : '') +
          '<button type="button" class="cw-mini-btn" data-cb="hide" data-id="' + esc(c.id) + '">' + (c.hidden ? 'Reveal to players' : 'Hide from players') + '</button>' +
          '<button type="button" class="cw-mini-btn is-dmg" data-cb="remove" data-id="' + esc(c.id) + '">Remove from combat</button></div>') + '</div>';
    }
    /** Players: the turn order, read-only, one line per creature (monsters show only how hurt they look). */
    /** A player character's name opens their quick guide (Actions, Bonus Actions, Spells: JS/Campaign/party-guide.js)
     *  in a dialog, so nobody leaves the fight to look it up. Other combatants keep a plain name. */
    function guideName(c, cls, inner) {
      if (c.kind !== 'pc' || !c.userId || !global.FogPartyGuide) return '<span class="' + cls + '">' + inner + '</span>';
      return '<button type="button" class="' + cls + ' cf-guide-name" data-cb="guide" data-user="' + esc(c.userId) + '" title="Actions, Bonus Actions and Spells of ' + esc(c.name) + '">' + inner + '</button>';
    }

    function playerOrder(list, curId, nextId) {
      if (!list.length) return '';
      return '<section class="cf-order" aria-label="Turn order"><h3 class="cw-visually-hidden">Turn order</h3><ol>' + list.map(function (c) {
        var me = c.userId && c.userId === ctx.me.id;
        var dead = !!c.defeated;
        var cls = 'cf-orow' + (c.id === curId ? ' is-now' : '') + (c.id === nextId ? ' is-next' : '') + (dead ? ' is-out' : '') + (me ? ' is-mine' : '') + (c.kind === 'pc' ? ' is-pc' : ' is-foe');
        var vit = c.kind === 'pc' && c.hpMax ? '<span class="cf-orow-hp"><strong>' + c.hp + '</strong>/' + c.hpMax + ' HP</span>' : '<span class="cf-orow-hp">' + esc(HEALTH_LABEL[c.health] || '') + '</span>';
        return '<li class="' + cls + '"' + (c.id === curId ? ' aria-current="true"' : '') + '><span class="cf-ini-n">' + (c.initiative == null ? '—' : c.initiative) + '</span>' +
          '<span class="cf-orow-name">' + guideName(c, 'cf-orow-guide', esc(c.name) + (me ? ' · you' : '')) + (c.id === curId ? ' <span class="cf-tag-now">Now</span>' : c.id === nextId ? ' <span class="cf-tag-next">Next</span>' : '') + '</span>' + vit +
          (c.conditions && c.conditions.length ? '<span class="cf-orow-conds">' + conditionChips(c, false) + '</span>' : '') + '</li>';
      }).join('') + '</ol></section>';
    }

    /** The combat log, folded: the newest line shows; open it for everything, grouped by round. */
    function logCard() {
      if (!enc || !enc.log || !enc.log.length) return '';
      var lines = enc.log.slice().reverse().slice(0, 60);
      var groups = [];
      lines.forEach(function (l) { var g = groups[groups.length - 1]; if (!g || g.round !== l.round) groups.push(g = { round: l.round, lines: [] }); g.lines.push(l); });
      var clean = function (t) { return /^🤖 /.test(t) ? t.slice(3) : t; };
      return '<details class="cf-log"' + (logOpen ? ' open' : '') + '><summary><span class="cf-log-t">Combat log</span><span class="cf-log-last">' + esc(clean(lines[0].text)) + '</span></summary>' +
        groups.map(function (g) {
          return '<p class="cw-log-round">' + (g.round ? 'Round ' + g.round : 'Before the fight') + '</p><ol>' + g.lines.map(function (l) {
            return '<li' + (/^🤖 /.test(l.text) ? ' class="is-auto"' : '') + '>' + esc(clean(l.text)) + '</li>';
          }).join('') + '</ol>';
        }).join('') + '</details>';
    }

    // ---- the actions panel ---------------------------------------------------------------------------------------
    function inFightList() { return enc.combatants.filter(function (c) { return !c.removed && !(isDm ? M().isDefeated(c) : c.defeated); }); }
    function actionsOf(c) { try { return A().forCombatant(c, ctx); } catch (e) { return []; } }
    function monsterEntry(c) { return c && c.ref && global.FogCompendium ? global.FogCompendium.monsters().find(function (m) { return m.key === c.ref; }) : null; }
    function saveBonus(c, ability) {
      if (c && c.kind === 'pc') return pcSaveBonus(c, ability);
      var e = monsterEntry(c);
      var v = e && e.abilities && e.abilities[ability] ? parseInt(String(e.abilities[ability].save || e.abilities[ability].mod || '0').replace('−', '-'), 10) : null;
      return isFinite(v) ? v : null;
    }
    /** A character's saving throw modifier from the shared sheet (rules engine), or null when it can't be read. */
    function pcSaveBonus(c, ability) {
      var m = ctx.campaign.roster.find(function (r) { return r.userId === c.userId; });
      var s = m && m.character && global.FogCampaignParty ? global.FogCampaignParty.summarize(m.character, ctx.campaign) : null;
      var st = s && s.derived && s.derived.savingThrows && s.derived.savingThrows[ability];
      return st && isFinite(st.modifier) ? st.modifier : null;
    }
    var X = function () { return global.FogCombatAuto; };
    /** Armor Class right now: with what the rules engine added (Shield until the start of the creature's next turn). */
    function acNow(t) { return t ? (X() && X().acOf ? X().acOf(enc, t) : t.ac) : null; }
    /**
     * A monster's AC Reaction from its stat block (Parry, Shield) against an attack that hits it. Full Auto spends it
     * when it turns the hit into a miss; in the other modes the DM is told and decides. → text for the log, or ''.
     */
    function monsterReaction(t, a, total, nat, hint) {
      if (!t || t.kind === 'pc' || !X() || !X().reactionOnHit || total == null) return { used: false, text: '' };
      var ro = X().reactionOnHit({ enc: enc, defender: t, actions: actionsOf(t), attackKind: a && a.attackKind, total: total, nat: nat });
      if (!ro) return { used: false, text: '' };
      if (effectiveMode() === 'auto') { X().useReaction({ enc: enc, defender: t, M: M() }, ro); return { used: true, text: ro.text + ': the attack misses.' }; }
      hint.push(t.name + ' could use its Reaction, ' + ro.action.name + ' (+' + ro.bonus + ' AC), to turn this hit into a miss: if it does, mark the miss and its Reaction.');
      return { used: false, text: '' };
    }
    /** Where everyone stands on the map Combat works on ({ id: { x, y } } in 5-foot cells), or null without one. */
    function positionsNow() {
      var m = combatMap();
      if (!m || !enc) return null;
      var out = {}, n = 0;
      enc.combatants.forEach(function (c) { var t = tokenOf(c, m); if (t && isFinite(t.x) && isFinite(t.y)) { out[c.id] = { x: t.x, y: t.y }; n++; } });
      return n ? out : null;
    }
    /**
     * Damage defenses: from the stat block for monsters; for characters, the always-on resistances on their shared sheet
     * (species traits, feats). What can't be read or depends on the moment (Rage) comes with a note: "resistances not
     * applied", which the report shows to the DM.
     */
    function defensesOf(c) {
      if (!c || !X()) return null;
      if (c.kind !== 'pc') return X().defenses(monsterEntry(c));
      var s = summaryOf(c);
      var feats = s && s.derived && s.derived.features;
      if (!feats || !X().pcDefenses) return { resist: [], immune: [], vuln: [], condImmune: [], unsure: [], note: 'resistances not applied because the character sheet couldn\'t be read: adjust by hand if needed.' };
      return X().pcDefenses(feats);
    }
    /** A character's Reactions that can change a hit, from the sheet: Shield (a spell it can cast), Uncanny Dodge. */
    function pcReactions(c) {
      var s = summaryOf(c);
      var d = s && s.derived;
      if (!d) return [];
      var out = [];
      var sc = d.spellcasting;
      var ids = sc ? [].concat(sc.prepared || [], sc.alwaysPrepared || []) : [];
      (d.otherSpells || []).forEach(function (o) { ids.push(o.spellId); });
      if (ids.indexOf('shield') >= 0) out.push({ id: 'shield', name: 'Shield' });
      if ((d.features || []).some(function (f) { return f && f.name === 'Uncanny Dodge'; })) out.push({ id: 'uncanny-dodge', name: 'Uncanny Dodge' });
      return out;
    }

    // ---- the turn: one creature, three steps (choose an action → choose a target → do it) ---------------------------
    /** Who the turn card is for. DM: whoever's turn it is (or a creature acting out of turn); a player: their character. */
    function actorNow() {
      if (!enc) return null;
      if (!isDm) return enc.combatants.find(function (c) { return c.userId === ctx.me.id; }) || null;
      var o = actorId && M().find(enc, actorId);
      if (o && !o.removed && !M().isDefeated(o) && !playerRuns(o)) return o;
      actorId = null;
      return M().currentCombatant(enc);
    }
    function turnKey() { return enc ? enc.round + ':' + enc.turnId + ':' + (actorId || '') : ''; }
    function sideOf(c) { return c.kind === 'pc' ? 'party' : 'foes'; }
    /** Possible targets: the other side first, then the creature's own side (and itself when played by hand). */
    function targetChoices(actor, withSelf) {
      var list = isDm ? inFightList() : enc.combatants.filter(function (c) { return !c.defeated && !c.removed; });
      list = list.filter(function (c) { return withSelf || c.id !== actor.id; });
      return { opp: list.filter(function (c) { return sideOf(c) !== sideOf(actor); }), own: list.filter(function (c) { return sideOf(c) === sideOf(actor); }) };
    }
    function isMulti(f) { return !f.action || f.mode === 'manual' || (f.action.type === 'save' && !!f.action.multi); }
    function shortLine(a) {
      var dmg = (a.damage || []).map(function (d) { return d.dice + ' ' + String(d.type || '').toLowerCase(); }).join(' + ');
      if (a.type === 'attack') return signed(a.bonus) + ' to hit' + (dmg ? ' · ' + dmg : '');
      if (a.type === 'save') return 'DC ' + a.dc + ' ' + a.abilityName + ' save' + (dmg ? ' · ' + dmg : '');
      return '';
    }
    function vitalsCompact(c) {
      return '<span class="cf-hp" title="Hit points"><strong>' + c.hp + '</strong><span>/ ' + c.hpMax + ' HP</span>' + (c.tempHp ? ' <span class="cw-temp">+' + c.tempHp + ' temp</span>' : '') + '</span>' +
        hpBar(c) + acBadge(c.ac) + deathPips(c, isDm && !archived);
    }
    function step(n, title, body, state) {
      return '<div class="cf-step is-' + state + '"><span class="cf-step-n" aria-hidden="true">' + (state === 'done' ? '✓' : n) + '</span><div class="cf-step-body"><h4 class="cf-step-title">' + title + '</h4>' + body + '</div></div>';
    }
    function targetBtn(t, on) {
      var exact = isDm || t.kind === 'pc';
      var tip = t.name + (exact && t.hpMax ? ': ' + t.hp + ' of ' + t.hpMax + ' HP' : t.health ? ': ' + (HEALTH_LABEL[t.health] || '') : '') + (isDm && t.ac != null ? ', AC ' + t.ac : '') + (t.conditions && t.conditions.length ? ', ' + t.conditions.join(', ') : '');
      return '<button type="button" class="cf-target' + (on ? ' is-on' : '') + (t.kind === 'pc' ? ' is-pc' : ' is-foe') + (isDm && M().isDying(t) ? ' is-dying' : '') + '" data-cb="pick-target" data-target="' + esc(t.id) + '" aria-pressed="' + on + '" title="' + esc(tip) + '" aria-label="' + esc(tip) + '">' +
        '<span class="cf-target-name">' + esc(t.name) + (t.userId && t.userId === ctx.me.id ? ' · you' : '') + '</span>' +
        (exact ? lifeBar(t) : '<span class="cf-target-sub">' + esc(HEALTH_LABEL[t.health] || '') + '</span>') +
        (t.conditions && t.conditions.length ? '<span class="cf-target-sub">' + esc(t.conditions.slice(0, 2).join(', ') + (t.conditions.length > 2 ? '…' : '')) + '</span>' : '') + '</button>';
    }
    function targetsBlock(actor, f) {
      var ch = targetChoices(actor, f.mode === 'manual');
      if (!ch.opp.length && !ch.own.length) return '<p class="cf-hint">Nobody to target.</p>';
      var btns = function (l) { return l.map(function (t) { return targetBtn(t, f.targets.indexOf(t.id) >= 0); }).join(''); };
      return (isMulti(f) && f.mode !== 'manual' ? '<p class="cf-hint">Choose everyone in the area.</p>' : '') +
        (ch.opp.length ? '<div class="cf-targets">' + btns(ch.opp) + '</div>' : '') +
        (ch.own.length ? '<p class="cf-subhead">' + (actor.kind === 'pc' ? 'The party' : 'Its own side') + '</p><div class="cf-targets is-own">' + btns(ch.own) + '</div>' : '');
    }
    var ORDER_ON = ['action', 'bonus', 'spell', 'legendary', 'reaction'];
    var ORDER_OFF = ['reaction', 'legendary', 'action', 'bonus', 'spell'];
    var GROUP_TAG = { bonus: 'Bonus action', reaction: 'Reaction', legendary: 'Legendary', spell: 'Spell' };
    function actionsBlock(c, f, canAct) {
      var acts = actionsOf(c);
      var offTurn = isDm && enc.turnId !== c.id;
      var order = offTurn ? ORDER_OFF : ORDER_ON;
      var rank = function (a) { var i = order.indexOf(a.group); return i < 0 ? 9 : i; };
      var playable = acts.filter(function (a) { return a.type !== 'text'; }).sort(function (x, y) { return rank(x) - rank(y); });
      var other = acts.filter(function (a) { return a.type === 'text'; });
      var lg = isDm ? legendaryOf(c) : null;
      var btns = playable.map(function (a) {
        var on = !!(f && f.mode === 'attack' && f.actionId === a.id);
        var spent = isDm && rechargeSpent(c, a);
        var noUses = a.group === 'legendary' && lg && lg.left < (a.cost || 1);
        var tag = GROUP_TAG[a.group] ? GROUP_TAG[a.group] + (a.group === 'legendary' && (a.cost || 1) > 1 ? ' · costs ' + a.cost : '') : '';
        if (spent) tag = 'Spent · recharges on ' + String(a.recharge).replace(/^Recharge\s*/i, '');
        else if (a.recharge) tag = (tag ? tag + ' · ' : '') + a.recharge;
        return '<button type="button" class="cf-act is-' + a.type + (on ? ' is-on' : '') + (spent ? ' is-spent' : '') + '" data-cb="pick-act" data-action="' + esc(a.id) + '" aria-pressed="' + on + '"' + (!canAct || noUses ? ' disabled' : '') + ' title="' + esc(a.text.slice(0, 300)) + '">' +
          '<strong>' + esc(a.name.replace(/\s*\((Recharge [^)]+|Costs \d+ Actions?)\)/i, '')) + '</strong><span>' + esc(shortLine(a)) + '</span>' + (tag ? '<em class="cf-tag">' + esc(tag) + '</em>' : '') + '</button>';
      }).join('');
      var others = other.length ? '<details class="cf-more"><summary>Other abilities (' + other.length + ')</summary><ul>' + other.map(function (a) {
        var leg = a.group === 'legendary' && lg;
        var short = leg && lg.left < (a.cost || 1);
        return '<li><strong>' + esc(a.name.replace(/\s*\(Costs \d+ Actions?\)/i, '')) + '.</strong>' + (leg ? ' <em class="cw-actbadge">Legendary' + ((a.cost || 1) > 1 ? ' · costs ' + a.cost : '') + '</em>' : '') + ' ' + esc(a.text.slice(0, 500)) +
          (isDm && canAct ? ' <button type="button" class="cv-link-btn" data-cb="use-text" data-action="' + esc(a.id) + '" data-id="' + esc(c.id) + '"' + (short ? ' disabled title="No Legendary Action uses left this round"' : '') + '>' + (leg ? 'Use · ' + lg.left + ' of ' + lg.max + ' left' : 'Log use') + '</button>' : '') + '</li>';
      }).join('') + '</ul></details>' : '';
      var empty = !playable.length ? '<p class="cf-hint">' + (c.kind === 'pc' ? 'No attacks found on this character sheet.' : c.ref ? 'No attacks in this stat block.' : 'A custom creature has no stat block.') + '</p>' : '';
      var tools = canAct ? '<div class="cf-act-tools"><button type="button" class="cv-link-btn" data-cb="manual" data-id="' + esc(c.id) + '">Something else: a spell, a move or a custom effect…</button>' +
        (foggyOk && foggyPro && isDm ? '<button type="button" class="cv-link-btn" data-cb="ask-foggy" data-id="' + esc(c.id) + '" title="Foggy is the AI helper: each question uses a little of your Gold Coins">Ask Foggy what it would do</button>' : '') + '</div>' : '';
      return (btns ? '<div class="cf-acts">' + btns + '</div>' : '') + empty + others + tools;
    }
    function resolveBlock(c, f) {
      var a = f.action, out = '';
      if (a.type === 'attack') {
        var sugg = X() && f.targets.length === 1 ? X().rollModeFor(c, M().find(enc, f.targets[0]), a.attackKind) : null;
        out += '<div class="cf-seg cf-rmode" role="group" aria-label="Advantage or disadvantage">' + [['normal', 'Normal'], ['advantage', 'Advantage'], ['disadvantage', 'Disadvantage']].map(function (m) {
          return '<button type="button" class="cf-seg-btn' + (f.rollMode === m[0] ? ' is-on' : '') + '" data-cb="rmode" data-mode="' + m[0] + '" aria-pressed="' + (f.rollMode === m[0]) + '">' + m[1] + '</button>';
        }).join('') + '</div>' + (sugg && sugg.why.length ? '<p class="cf-hint">' + (sugg.mode === 'normal' ? 'Advantage and disadvantage cancel out' : 'Set to ' + sugg.mode) + ': ' + esc(sugg.why.join('; ')) + '.</p>' : '');
      } else if (a.type === 'save') {
        out += '<p class="cf-hint">Each target makes a DC ' + a.dc + ' ' + esc(a.abilityName) + ' saving throw' + (a.half ? ', half damage on a success' : '') + (isDm ? ', rolled from the stat blocks and character sheets.' : ', rolled by the DM.') + '</p>';
      }
      var fc = isDm ? flowConditions() : [];
      if (fc.length) {
        if (f.applyCond == null) f.applyCond = true;
        out += '<label class="cw-check cf-condopt"><input type="checkbox" data-cb="applycond"' + (f.applyCond ? ' checked' : '') + '> On a ' + (a.type === 'attack' ? 'hit' : 'failed save') + ', also apply <strong>' + esc(fc.join(', ')) + '</strong></label>';
      }
      var again = lastResult && lastResult.key === turnKey() && lastResult.actionId === a.id;
      var label = busy ? 'Rolling…' : isDm ? (again ? 'Roll &amp; apply again' : 'Roll &amp; apply') : 'Roll &amp; send to the DM';
      // At the table the typed results of the real dice come first (their Apply is the main button); rolling here stays one click away.
      if (f.table) {
        return out + tableHtml(c, f) + '<div class="cf-go is-quiet"><button type="button" class="btn btn-secondary btn-sm" data-cb="doit"' + (busy ? ' disabled' : '') + '>' + (busy ? 'Rolling…' : isDm ? 'Roll it here instead' : 'Roll here &amp; send') + '</button>' +
          '<button type="button" class="cv-link-btn" data-cb="table" aria-expanded="true">Hide the dice boxes</button></div>';
      }
      out += '<div class="cf-go"><button type="button" class="btn ' + (!isDm || lead === 'flow' ? 'btn-primary' : 'btn-secondary') + ' cf-go-btn" data-cb="doit"' + (busy ? ' disabled' : '') + '>' + label + '</button>' +
        '<button type="button" class="cv-link-btn" data-cb="table" aria-expanded="false">' + (isDm && c.kind === 'pc' ? 'The player rolled real dice: type the results' : 'Rolled real dice? Type the results') + '</button></div>';
      return out;
    }
    /** Typing the dice rolled at the table instead of rolling here. */
    function tableHtml(c, f) {
      var a = f.action, out = '';
      if (a.type === 'attack') {
        var r = f.d20.length ? A().resolveAttack({ action: a, d20: f.d20, mode: f.rollMode, ac: null }) : null;
        out += '<div class="cf-tablerow"><label class="cf-field"><span>d20 rolled</span><input id="cf-d20" class="cw-num" type="number" min="1" max="20" inputmode="numeric" data-cb="d20" value="' + (r && !r.needsRoll ? r.nat : '') + '"></label>' +
          (r && !r.needsRoll ? '<span class="cf-total"><strong>' + r.total + '</strong> to hit' + (r.crit ? ' · <strong class="cw-crit">critical hit</strong>' : r.nat === 1 ? ' · natural 1, a miss' : '') + '</span>' : '') + '</div>';
        if (r && !r.needsRoll && isDm) {
          out += f.targets.map(function (id) {
            var t = M().find(enc, id);
            var auto = A().resolveAttack({ action: a, d20: f.d20, mode: f.rollMode, ac: acNow(t) });
            if (f.hit[id] == null && auto.hit != null) f.hit[id] = auto.hit;
            var v = f.hit[id];
            return '<div class="cf-tablerow"><span class="cf-tablename">' + esc(t ? t.name : id) + (t && t.ac != null ? ' <span class="cw-muted">AC ' + acNow(t) + '</span>' : '') + '</span><span class="cf-seg is-small" role="group" aria-label="Hit or miss on ' + esc(t ? t.name : id) + '">' +
              '<button type="button" class="cf-seg-btn' + (v === true ? ' is-on' : '') + '" data-cb="hitset" data-target="' + esc(id) + '" data-v="1" aria-pressed="' + (v === true) + '">Hit</button>' +
              '<button type="button" class="cf-seg-btn' + (v === false ? ' is-on' : '') + '" data-cb="hitset" data-target="' + esc(id) + '" data-v="0" aria-pressed="' + (v === false) + '">Miss</button></span></div>';
          }).join('');
        }
      } else if (a.type === 'save' && isDm) {
        out += f.targets.map(function (id) {
          var t = M().find(enc, id);
          var bonus = t ? saveBonus(t, a.ability) : null;
          var s = f.saves[id];
          return '<div class="cf-tablerow"><span class="cf-tablename">' + esc(t ? t.name : id) + '</span><label class="cf-field"><span>save total</span><input id="cf-save-' + esc(id) + '" class="cw-num" type="number" data-cb="save" data-target="' + esc(id) + '" value="' + (s == null ? '' : s) + '"></label>' +
            (bonus != null ? '<button type="button" class="cw-mini-btn" data-cb="roll-save" data-target="' + esc(id) + '" data-bonus="' + bonus + '">Roll d20 ' + signed(bonus) + '</button>' : '') +
            (s != null ? '<span class="' + (s >= a.dc ? 'cw-ok' : 'cw-warn-text') + '">' + (s >= a.dc ? 'Saved' : 'Failed') + '</span>' : '') + '</div>';
        }).join('');
      }
      if (a.damage.length) {
        out += '<div class="cf-tablerow"><label class="cf-field"><span>Damage rolled</span><input id="cf-dmg" class="cw-num" type="number" min="0" inputmode="numeric" data-cb="dmgtotal" value="' + (f.damage == null ? '' : f.damage) + '"></label><span class="cw-muted">' + esc(A().damageDice(a, !!(r && r.crit), f.rollMode === 'advantage').join(' + ')) + (r && r.crit ? ' · critical hit, dice doubled' : '') +
          // extra damage with a condition the roll mode can't decide (the Advantage kind follows the mode on its own)
          a.damage.filter(function (d) { return d.cond && !d.adv; }).map(function (d) { return esc(' · +' + d.dice + ' ' + (d.when || 'if its condition is met') + ': add it yourself'); }).join('') + '</span></div>';
        if (f.damage != null && isDm) {
          out += f.targets.map(function (id) {
            var t = M().find(enc, id);
            var dn = f.perTarget[id] != null ? 'your amount' : defenseFor(id).note;
            return '<div class="cf-tablerow is-sub"><span class="cf-tablename">' + esc(t ? t.name : id) + ' takes</span><input id="cf-pt-' + esc(id) + '" class="cw-num" type="number" min="0" data-cb="pertarget" data-target="' + esc(id) + '" value="' + amountFor(id) + '" aria-label="Damage to ' + esc(t ? t.name : id) + '">' + (dn ? '<span class="cw-muted">' + esc(dn) + '</span>' : '') + '</div>';
          }).join('');
        }
      }
      var rolled = a.type === 'attack' ? f.d20.length > 0 : (!isDm || f.targets.every(function (id) { return f.saves[id] != null; }));
      var dmgOk = !a.damage.length || f.damage != null;
      var canApply = rolled && dmgOk && (a.type !== 'attack' || !isDm || f.targets.every(function (id) { return f.hit[id] != null; }));
      // On the creature's own turn, applying usually ends the turn too, so that is offered first (Apply alone stays, for extra attacks).
      var ownTurn = isDm && enc.status === 'active' && !enc.paused && enc.turnId === f.attackerId;
      out += '<div class="cf-tablerow">' + (isDm ? (ownTurn ? '<button type="button" class="btn ' + (lead === 'flow' ? 'btn-primary' : 'btn-secondary') + ' btn-sm" data-cb="apply-end"' + (canApply ? '' : ' disabled') + '>Apply and end turn</button><button type="button" class="btn btn-secondary btn-sm" data-cb="apply"' + (canApply ? '' : ' disabled') + '>Apply only</button>' : '<button type="button" class="btn ' + (lead === 'flow' ? 'btn-primary' : 'btn-secondary') + ' btn-sm" data-cb="apply"' + (canApply ? '' : ' disabled') + '>Apply</button>') : '<button type="button" class="btn btn-primary btn-sm" data-cb="send"' + (canApply ? '' : ' disabled') + '>Send to the DM</button>') + '</div>';
      return '<div class="cf-table">' + out + '</div>';
    }
    function resultHtml() {
      if (!lastResult || lastResult.key !== turnKey() || !lastResult.lines.length) return '';
      return '<div class="cf-result" role="status"><ul>' + lastResult.lines.map(function (l) { return '<li>' + esc(String(l).replace(/^🤖 /, '')) + '</li>'; }).join('') + '</ul>' +
        (isDm && undoStack.length && !archived ? '<button type="button" class="cv-link-btn" data-cb="undo">Undo</button>' : '') + '</div>';
    }
    /** This turn at a glance: the Action (and attacks) used and the creature's Speed (the feet left only with a map). */
    function turnTracker(c) {
      if (!enc || enc.status !== 'active' || enc.turnId !== c.id || enc.paused) return '';
      var info = turnInfo();
      if (!info || M().isDying(c)) return '';
      var mine = !isDm && c.userId === ctx.me.id;
      var per = isDm ? attacksPerAction(c) : null;
      var parts = [];
      parts.push('<li class="' + (info.acted ? 'is-used' : 'is-ready') + '">' + (info.acted ? 'Action used' : isDm && info.attacks && per && per.n !== 1 ? 'Attacks: ' + info.attacks + (per.n ? ' of ' + per.n : '') : 'Action ready') + '</li>');
      var sp = speedNow(c, info);
      var left = feetLeft(c);
      if (left != null) parts.push('<li class="' + (left === 0 || (isDm && info.moveDone) ? 'is-used' : 'is-ready') + '"><span class="cf-num">' + left + '</span>&nbsp;of ' + sp.ft + ' ft left' + (sp.modes.length > 1 ? ' (' + esc(sp.mode.toLowerCase()) + ')' : '') + (info.dash ? ' · Dash' : '') + (sp.why ? ' · ' + esc(sp.why) : '') + '</li>');
      else if (sp) parts.push('<li>Speed <span class="cf-num">' + sp.ft + '</span> ft' + (sp.why ? ' · ' + esc(sp.why) : '') + '</li>');
      var tools = '';
      if (MAP_IN_COMBAT && (isDm || mine)) tools += mapBtn();
      if (isDm && !archived && !playerRuns(c) && left != null && left > 0 && !info.moveDone) tools += '<button type="button" class="btn btn-secondary btn-sm" data-cb="move-done" title="No more movement this turn">Done moving</button>';
      return '<div class="cf-tracker"><ul class="cf-tracker-list" aria-label="This turn">' + parts.join('') + '</ul>' + (tools ? '<div class="cf-tracker-tools">' + tools + '</div>' : '') + '</div>';
    }
    /** A player's own requests, newest first (the automatic ones — end of turn, death save, Dash — aren't listed). */
    function myRequests(id) { return requests.filter(function (r) { return r.attackerId === id && !(r.action && SPECIAL[r.action.kind]); }).slice(-3).reverse(); }
    /** DM, online, a player's turn: a calm waiting state instead of the steps; what they send is the DM's to rule on. */
    function waitingHtml(c, dying) {
      var waiting = requests.filter(function (r) { return r.status === 'pending' && r.attackerId === c.id && !(r.action && SPECIAL[r.action.kind]); }).length;
      return '<div class="cf-note is-online cf-waiting" role="status"><p class="cf-waiting-t">' + esc(c.name) + (dying ? ' is rolling their Death Saving Throw from their own screen…' : ' is playing their turn from their own screen…') + '</p>' +
        '<p class="cf-waiting-sub">' + (waiting ? '<a href="#cb-requests" data-cb="goto-req">' + plural(waiting, 'action') + ' waiting for your ruling</a> under "Player actions waiting".'
          : dying ? 'Their roll comes to your screen by itself.'
          : 'What they send appears under "Player actions waiting" for you to apply or reject.') + '</p></div>';
    }
    /** The turn card: who acts, what the turn has used, then the three steps. */
    function turnCard(c) {
      if (!c) return '<section class="cf-turn is-empty"><p class="cf-hint">Everyone in the order is defeated or removed: add a creature after the turn order, or end the combat.</p></section>';
      var mine = !isDm && c.userId === ctx.me.id;
      var myTurn = enc.status === 'active' && enc.turnId === c.id && !enc.paused;
      var offTurn = isDm && enc.turnId !== c.id;
      var online = playMode() === 'online';
      var theirs = playerRuns(c); // online, a player's character: its player plays the turn
      var canAct = isDm ? !archived && !enc.paused && !theirs : mine && myTurn && online;
      var dyingNow = enc.turnId === c.id && M().isDying(c);
      if (flow && (flow.attackerId !== c.id || theirs)) flow = null;
      var f = flow;
      var entry = isDm ? monsterEntry(c) : null;
      var exact = isDm || c.kind === 'pc';
      var bare = isDm && !offTurn; // inside the red card: who, HP, AC, stat block and Guide are already there
      var head = bare ? deathBox(c) : ('<header class="cf-turn-head"><div class="cf-who"><span class="cf-eyebrow">' + (offTurn ? 'Acting out of turn' : mine ? 'Your turn' : esc(c.name)) + '</span>' +
        '<h3 class="cf-name">' + (isDm ? '<button type="button" class="cf-name-btn" data-cb="inspect" data-id="' + esc(c.id) + '" title="Hit points, conditions and more for ' + esc(c.name) + '">' + esc(c.name) + '</button>' : esc(c.name)) + '</h3>' +
        '<span class="cf-kind">' + KIND_LABEL[c.kind] + (entry ? ' · CR ' + esc(entry.cr) + ' · <button type="button" class="cv-link-btn" data-cb="statblock" data-id="' + esc(c.id) + '">Stat block</button>' : '') +
        (c.kind === 'pc' && c.userId && global.FogPartyGuide ? ' · <button type="button" class="cv-link-btn" data-cb="guide" data-user="' + esc(c.userId) + '">Quick guide</button>' : '') + '</span></div>' +
        '<div class="cf-vitals">' + (exact ? vitalsCompact(c) : publicVitals(c, false)) + '</div></header>' +
        (c.conditions.length ? '<div class="cw-row-conds cf-conds">' + conditionChips(c, isDm && !archived) + '</div>' : '') + statusTags(c, false) + deathBox(c));
      var wrap = function (inner, cls) { return '<section class="cf-turn' + (cls ? ' ' + cls : '') + (mine ? ' is-mine' : '') + '" id="cf-turn" aria-label="' + esc(c.name) + '\'s turn">' + inner + '</section>'; };
      if (enc.paused) return wrap(autoPassedHtml() + head + '<p class="cf-note">Combat is paused' + (isDm ? ': resume it to play the turn.' : '.') + '</p>');
      if (autoRun && !autoRun.stop && autoRun.id === c.id) {
        return wrap(head + '<div class="cw-autorun" role="status"><span class="cw-spin" aria-hidden="true"></span> <strong>' + esc(autoRun.status) + '</strong> <button type="button" class="btn btn-secondary btn-sm" data-cb="auto-stop">Stop — I\'ll play this turn</button></div>' + resultHtml(), 'is-auto');
      }
      var body, note = '';
      if (dyingNow) {
        // A dying character's whole turn is the Death Saving Throw (the DM's box is in the head); then the turn passes.
        body = isDm ? (theirs ? waitingHtml(c, true) : '') : online ? '<div class="cf-deathask"><p class="cf-note is-soon">You\'re dying: roll a d20 Death Saving Throw, where 10 or higher succeeds, a 1 counts twice and a 20 brings you back with 1 Hit Point.</p><button type="button" class="btn btn-primary" data-cb="my-death-roll">Roll death save</button></div>'
          : '<p class="cf-note is-soon">You\'re dying: roll a d20 Death Saving Throw, 10 or higher succeeds, and tell the Dungeon Master.</p>';
      } else if (theirs) {
        body = waitingHtml(c, false);
      } else if (mine && !online) {
        body = '<p class="cf-note is-soon">Your turn: tell the Dungeon Master what you do and roll your own dice for the DM to enter here.</p>';
      } else if (f && f.mode === 'manual') {
        body = '<div class="cf-manual"><div class="cf-manual-head"><h4 class="cf-step-title">Something else</h4><button type="button" class="cv-link-btn" data-cb="flow-cancel">Back to the actions</button></div>' + manualHtml(c, '<fieldset class="cw-flow-step"><legend>Who</legend>' + targetsBlock(c, f) + '</fieldset>') + '</div>';
      } else {
        var chosen = !!(f && f.action);
        var aimed = chosen && f.targets.length > 0;
        body = '<div class="cf-steps">' +
          step(1, 'Choose an action', actionsBlock(c, f, canAct), chosen ? 'done' : 'now') +
          step(2, chosen && isMulti(f) ? 'Choose the targets' : 'Choose a target', chosen ? targetsBlock(c, f) : '', !chosen ? 'later' : aimed ? 'done' : 'now') +
          step(3, aimed ? (isDm ? 'Do it' : 'Roll it') : 'Do it', aimed ? resolveBlock(c, f) : '', aimed ? 'now' : 'later') + '</div>';
      }
      var foot = '';
      var info = !offTurn ? turnInfo() : null;
      if (isDm && !archived) {
        var cur = M().currentCombatant(enc);
        foot = reportUp() && !offTurn ? '' : offTurn ? '<button type="button" class="btn btn-secondary" data-cb="act-done">Back to ' + esc(cur ? cur.name : 'the current') + '\'s turn</button>'
          // The player plays it; a stalled turn (the player is away or stuck) can still be passed on, after a confirmation.
          : theirs ? '<button type="button" class="btn btn-secondary cf-end" data-cb="skip" title="Pass the turn on without waiting for ' + esc(c.name) + '" aria-haspopup="dialog">Skip ' + esc(c.name) + '\'s turn</button>'
          // The lower turn control (no Next turn at the top since 2026-12-27): red once the turn is played (dmLead 'end').
          // On a phone the dock's Next turn takes its place (combat.css), so only one of them shows.
          : '<button type="button" class="btn ' + (lead === 'end' ? 'btn-primary' : 'btn-secondary') + ' cf-end cf-end-next" data-cb="next" title="End this turn (N)" aria-keyshortcuts="N">End ' + esc(c.name) + '\'s turn →</button>';
      } else if (mine && myTurn && online && !dyingNow) {
        foot = '<button type="button" class="btn btn-secondary cf-end" data-cb="end-my-turn" title="Tell the Dungeon Master you\'re done">End my turn</button>';
      }
      var mineReq = !isDm ? myRequests(c.id) : [];
      var reqHtml = mineReq.length ? '<div class="cw-myreqs"><h4>Sent to the DM</h4><ul>' + mineReq.map(function (r) {
        return '<li><strong>' + esc(r.action.name || 'Attack') + '</strong> → ' + esc(r.targetIds.map(nameOf).join(', ')) + ' <span class="cw-reqstate is-' + r.status + '">' + ({ pending: 'Waiting for the DM', applied: 'Applied', rejected: 'Rejected', cancelled: 'Cancelled' }[r.status] || r.status) + '</span>' + (r.note ? ' <span class="cw-muted">' + esc(r.note) + '</span>' : '') + (r.status === 'pending' ? ' <button type="button" class="cv-link-btn" data-cb="req-cancel" data-req="' + esc(r.id) + '">Cancel</button>' : '') + '</li>';
      }).join('') + '</ul></div>' : '';
      var guide = mine && c.userId && global.FogPartyGuide ? '<p class="cf-guide-row"><button type="button" class="btn btn-secondary btn-sm" data-cb="guide" data-user="' + esc(c.userId) + '">Guide</button></p>' : '';
      return wrap(autoPassedHtml() + head + turnTracker(c) + note + adviceHtml(c) + body + resultHtml() + reqHtml + guide + (foot ? '<footer class="cf-turn-foot">' + foot + '</footer>' : ''));
    }
    /** A player whose turn it isn't: their character, how long until their turn, and what they sent. */
    function waitCard(me, wait, cur) {
      var dying = me.kind === 'pc' && me.hpMax > 0 && me.hp === 0 && !me.stable && !me.defeated;
      var mineReq = myRequests(me.id);
      return '<section class="cf-turn is-waiting" aria-label="Your character"><header class="cf-turn-head"><div class="cf-who"><span class="cf-eyebrow">Your character</span><h3 class="cf-name">' + esc(me.name) + '</h3><span class="cf-kind">' + KIND_LABEL[me.kind] + '</span></div>' +
        '<div class="cf-vitals">' + vitalsCompact(me) + '</div></header>' +
        (me.conditions.length ? '<div class="cw-row-conds cf-conds">' + conditionChips(me, false) + '</div>' : '') +
        '<p class="cf-note' + (wait === 1 ? ' is-soon' : '') + '">' + (dying ? (playMode() === 'online' ? 'You\'re at 0 Hit Points: on your turn, roll your Death Saving Throw here, 10 or higher succeeds.' : 'You\'re at 0 Hit Points: on your turn, roll a d20 Death Saving Throw, 10 or higher succeeds, and tell the Dungeon Master.') : wait === 1 ? 'You\'re up next.' : wait != null ? 'Your turn comes in ' + wait + ' turns' + (cur ? ' while ' + esc(cur.name) + ' acts.' : '.') : 'You aren\'t in the turn order yet: tell the DM your initiative.') + '</p>' +
        (mineReq.length ? '<div class="cw-myreqs"><h4>Sent to the DM</h4><ul>' + mineReq.map(function (r) {
          return '<li><strong>' + esc(r.action.name || 'Attack') + '</strong> → ' + esc(r.targetIds.map(nameOf).join(', ')) + ' <span class="cw-reqstate is-' + r.status + '">' + ({ pending: 'Waiting for the DM', applied: 'Applied', rejected: 'Rejected', cancelled: 'Cancelled' }[r.status] || r.status) + '</span>' + (r.status === 'pending' ? ' <button type="button" class="cv-link-btn" data-cb="req-cancel" data-req="' + esc(r.id) + '">Cancel</button>' : '') + '</li>';
        }).join('') + '</ul></div>' : '') + '</section>';
    }
    function dmVitals(c) {
      return '<span class="cw-hp"><span class="cw-stat-l">HP</span><strong>' + c.hp + '</strong><span class="cw-hp-max"> / ' + c.hpMax + '</span>' + (c.tempHp ? ' <span class="cw-temp">+' + c.tempHp + ' temp</span>' : '') + '</span>' + hpBar(c) + acBadge(c.ac) + deathPips(c, !archived);
    }
    function rechargeSpent(c, a) { return !!(a.recharge && /Recharge/i.test(a.recharge) && enc.recharge && enc.recharge[c.id] && enc.recharge[c.id][a.id]); }
    function concentrationForm(c) {
      if (archived || c.dead) return '';
      return '<form class="cw-concform" data-cb-form="conc" data-id="' + esc(c.id) + '"><label class="cw-inline"><span>Concentrating on</span><input class="form-control" name="what" maxlength="60" value="' + esc(c.concentration || '') + '" placeholder="Spell or effect" aria-label="What ' + esc(c.name) + ' is concentrating on"></label>' +
        '<button type="submit" class="cw-mini-btn">Set</button>' + (c.concentration ? '<button type="button" class="cw-mini-btn" data-cb="conc-end" data-id="' + esc(c.id) + '">End</button>' : '') +
        (enc.status === 'active' ? '<button type="button" class="cw-mini-btn cw-react-btn" data-cb="reaction" data-id="' + esc(c.id) + '" aria-pressed="' + !!c.reactionUsed + '">' + (c.reactionUsed ? 'Reaction used: clear' : 'Mark Reaction used') + '</button>' : '') + '</form>';
    }
    /** One check waiting for the DM (a concentration save, massive damage), shown in the "To resolve" panel. */
    function checkItem(k) {
      var c = M().find(enc, k.who);
      if (!c) return '';
      if (k.kind === 'concentration') {
        var bonus = c.kind !== 'pc' ? saveBonus(c, 'con') : null;
        return '<li class="cw-check-item"><span><strong>' + esc(c.name) + '</strong>: Constitution save DC ' + k.dc + ' to keep Concentration on ' + esc(c.concentration || k.spell) + '</span><span class="cw-check-btns">' +
          (bonus != null ? '<button type="button" class="cw-mini-btn" data-cb="check-roll" data-check="' + esc(k.id) + '" data-bonus="' + bonus + '">Roll d20 ' + signed(bonus) + '</button>' : '') +
          '<button type="button" class="cw-mini-btn is-heal" data-cb="check" data-check="' + esc(k.id) + '" data-outcome="kept">Kept</button><button type="button" class="cw-mini-btn is-dmg" data-cb="check" data-check="' + esc(k.id) + '" data-outcome="lost">Lost</button></span></li>';
      }
      if (k.kind === 'save') {
        var sb = saveBonus(c, k.ability);
        return '<li class="cw-check-item is-save"><span><strong>' + esc(c.name) + '</strong>: DC ' + k.dc + ' ' + esc(k.abilityName || '') + ' save against ' + esc(k.src || 'the effect') + ', and a success ends ' + esc((k.conds || []).join(' and ') || 'it') + '.</span><span class="cw-check-btns">' +
          (sb != null ? '<button type="button" class="cw-mini-btn" data-cb="check-roll" data-check="' + esc(k.id) + '" data-bonus="' + sb + '">Roll d20 ' + signed(sb) + '</button>' : '') +
          '<button type="button" class="cw-mini-btn is-heal" data-cb="check" data-check="' + esc(k.id) + '" data-outcome="saved">Saved</button><button type="button" class="cw-mini-btn is-dmg" data-cb="check" data-check="' + esc(k.id) + '" data-outcome="failed">Failed</button></span></li>';
      }
      return '<li class="cw-check-item is-massive"><span><strong>' + esc(c.name) + '</strong>: massive damage, ' + k.amount + ' left over against a Hit Point maximum of ' + c.hpMax + ', so the rules say the character dies outright.</span><span class="cw-check-btns">' +
        '<button type="button" class="cw-mini-btn is-dmg" data-cb="check" data-check="' + esc(k.id) + '" data-outcome="dead">Dies</button><button type="button" class="cw-mini-btn" data-cb="check" data-check="' + esc(k.id) + '" data-outcome="ignore">Keep at 0 HP</button></span></li>';
    }
    function checksPanel() {
      var list = enc && enc.checks || [];
      if (!list.length || archived) return '';
      return '<section class="cw-card cw-checks-card" aria-label="Checks to resolve"><h3 class="cw-card-title">To resolve <span class="cv-pill is-warn">' + list.length + '</span></h3><ul class="cw-checks">' + list.map(checkItem).join('') + '</ul></section>';
    }
    function nameOf(id) { var c = enc && enc.combatants.find(function (x) { return x.id === id; }); return c ? c.name : 'someone'; }

    function adviceHtml(c) {
      if (!advice || advice.forId !== c.id) return '';
      if (advice.loading) return '<div class="cw-advice" role="status"><span class="cw-spin" aria-hidden="true"></span> Foggy is thinking…</div>';
      if (advice.error) return '<div class="cw-advice is-error" role="alert">' + esc(advice.error) + (advice.upgrade ? ' <a href="' + UPGRADE_URL + '">See DM Pro</a>' : '') + '</div>';
      return '<div class="cw-advice" role="status"><p class="cw-advice-h"><strong>Foggy suggests</strong>' + (advice.action ? ': ' + esc(advice.action) + (advice.targetIds.length ? ' → ' + esc(advice.targetIds.map(nameOf).join(', ')) : '') : '') + '</p>' +
        '<p>' + esc(advice.reply) + '</p>' + (advice.reason ? '<p class="cw-muted">' + esc(advice.reason) + '</p>' : '') +
        (advice.invented ? '<p class="cw-muted cw-fine">Foggy named an ability this creature doesn\'t have, so it was ignored.</p>' : '') +
        '<div class="cw-actions">' + (advice.action && !advice.prefilled ? '<button type="button" class="btn ' + (lead === 'advice' ? 'btn-primary' : 'btn-secondary') + ' btn-sm" data-cb="use-advice" data-id="' + esc(c.id) + '">Prepare this action</button>' : '') +
        '<button type="button" class="cv-link-btn" data-cb="dismiss-advice">Dismiss</button></div><p class="cw-muted cw-fine">' + (advice.prefilled ? 'Foggy picked the action and target below: check them, then press Roll &amp; apply.' : 'A suggestion only: nothing happens until you roll and apply it.') + '</p></div>';
    }

    // ---- the workflow ----
    function startFlow(c, action, targets) {
      flow = { mode: action ? 'attack' : 'manual', attackerId: c.id, actionId: action ? action.id : '', action: action || null, targets: targets || [], rollMode: 'normal', d20: [], attackTotal: null, hit: {}, saves: {}, damage: null, damageText: '', perTarget: {}, manual: { name: '', roll: '', rollText: '', amount: '', condition: '', note: '' },
        table: isDm && playMode() === 'table' }; // at the table the DM types the real dice by default
    }
    /** Advantage / disadvantage from the conditions, preselected (it can be changed before rolling). */
    function presetRollMode() {
      if (flow && flow.action && flow.action.type === 'attack' && !flow.d20.length && flow.targets.length === 1 && X()) {
        flow.rollMode = X().rollModeFor(M().find(enc, flow.attackerId), M().find(enc, flow.targets[0]), flow.action.attackKind).mode;
      }
    }
    function validTarget(actor, id) {
      var ch = targetChoices(actor, false);
      return ch.opp.concat(ch.own).some(function (t) { return t.id === id; });
    }
    /** Step 1: an action. The target picked before stays when it still fits; a lone enemy is picked for you. */
    function pickAction(actionId) {
      var actor = actorNow();
      if (!actor || (isDm ? playerRuns(actor) : !myTurnNow(actor))) return; // nobody plays someone else's turn
      var act = actionsOf(actor).find(function (x) { return x.id === actionId; });
      if (!act) return;
      if (flow && flow.attackerId === actor.id && flow.mode === 'attack' && flow.actionId === act.id) { flow = null; draw(); return; }
      var keep = flow && flow.attackerId === actor.id ? flow.targets.filter(function (id) { return validTarget(actor, id); }) : [];
      startFlow(actor, act, keep);
      if (!isMulti(flow) && flow.targets.length > 1) flow.targets = flow.targets.slice(0, 1);
      if (!flow.targets.length) { var ch = targetChoices(actor, false); if (ch.opp.length === 1) flow.targets = [ch.opp[0].id]; }
      presetRollMode();
      draw();
    }
    /** Step 2: a target (several for an area, or when played by hand). */
    function pickTarget(id) {
      var at = flow.targets.indexOf(id);
      if (isMulti(flow)) { if (at >= 0) flow.targets.splice(at, 1); else flow.targets.push(id); }
      else flow.targets = at >= 0 ? [] : [id];
      flow.hit = {}; flow.perTarget = {};
      presetRollMode();
      draw();
    }
    /** The log lines written after `ref` (the last line before a change): what the change did, for the turn card. */
    function linesSince(ref) {
      var at = ref ? enc.log.lastIndexOf(ref) : -1;
      return enc.log.slice(at + 1).map(function (l) { return l.text; });
    }
    /** Step 3: roll what is missing, check it against AC / the save DC, roll the damage, apply (DM) or send (players). */
    async function doIt() {
      var f = flow;
      if (!f || !f.action || !f.targets.length || busy) return;
      if (!mayPlay(f.attackerId)) { flow = null; draw(); return; }
      var fa = f.action;
      busy = true; draw();
      try {
        if (fa.type === 'attack' && !f.d20.length && !(await rollAttack())) return;
        if (!alive || flow !== f) return;
        if (!isDm) {
          if ((fa.damage || []).length && f.damage == null && !(await rollDamage())) return;
          await sendRequest(false);
          return;
        }
        if (fa.type === 'attack') f.targets.forEach(function (tid) { var tt = M().find(enc, tid); var rs = A().resolveAttack({ action: fa, d20: f.d20, mode: f.rollMode, ac: acNow(tt) }); if (f.hit[tid] == null) f.hit[tid] = rs.hit == null ? true : rs.hit; });
        if (fa.type === 'save') {
          for (var si = 0; si < f.targets.length; si++) {
            var tid2 = f.targets[si];
            if (f.saves[tid2] != null) continue;
            var bn = saveBonus(M().find(enc, tid2), fa.ability);
            if (bn == null) { f.table = true; UI().notice('Type ' + nameOf(tid2) + '\'s saving throw, which isn\'t on the sheet, then Apply.'); return; }
            if (!(await rollSave(tid2, bn))) return;
          }
        }
        var need = (fa.damage || []).length && f.damage == null && f.targets.some(function (tid) { return fa.type === 'save' ? true : f.hit[tid] === true; });
        if (need && !(await rollDamage())) return;
        if ((fa.damage || []).length && f.damage == null) f.damage = 0; // every attack missed: nothing to roll
        busy = false;
        applyFlow(false);
      } finally {
        if (busy) { busy = false; if (alive) draw(); }
      }
    }
    function targetPool(attacker) {
      var list = isDm ? inFightList() : enc.combatants.filter(function (c) { return !c.defeated; });
      return list.filter(function (c) { return c.id !== attacker.id || (flow && flow.mode === 'manual'); });
    }
    function rawAmountFor(id) {
      var f = flow, a = f.action;
      if (f.damage == null) return 0;
      if (a.type === 'attack') return f.hit[id] === false ? 0 : f.damage;
      var res = A().resolveAttack({ action: a, saveTotal: f.saves[id], damageRolled: f.damage });
      return res.damage || 0;
    }
    /** Damage for one target after immunity / resistance / vulnerability (monsters), unless the DM typed an override. */
    function defenseFor(id) {
      var t = M().find(enc, id);
      var raw = rawAmountFor(id);
      if (!X() || !t) return { amount: raw, note: '' };
      var types = (flow.action.damage || []).map(function (d) { return d.type; });
      if (t.kind === 'pc') {
        var dp = defensesOf(t);
        var ad = X().adjust(raw, types, dp);
        if (raw && !ad.note && dp && dp.note) ad.note = dp.note;
        return ad;
      }
      return X().adjust(raw, types, defensesOf(t));
    }
    function amountFor(id) {
      if (flow.perTarget[id] != null) return flow.perTarget[id];
      return defenseFor(id).amount;
    }
    /** Conditions the action imposes on a hit / failed save (from its text), minus the target's condition immunities. */
    function flowConditions() { return flow && flow.action && X() ? X().conditionsIn(flow.action.type === 'attack' ? flow.action.onHit : flow.action.onFail).filter(function (cn) { return conditions.indexOf(cn) >= 0; }) : []; }
    function affected(id) { var f = flow; return f.action.type === 'attack' ? f.hit[id] === true : f.saves[id] != null && f.saves[id] < f.action.dc; }
    function manualHtml(c, targetsHtml) {
      var f = flow, m = f.manual;
      var acts = actionsOf(c);
      var free = conditions;
      return '<fieldset class="cw-flow-step"><legend>What</legend><div class="cw-flow-row"><select class="cw-select" data-cb="man-action" aria-label="Action"><option value="">Other: type a name</option>' +
        acts.map(function (a) { return '<option value="' + esc(a.id) + '"' + (f.actionId === a.id ? ' selected' : '') + '>' + esc(a.name) + '</option>'; }).join('') + '</select>' +
        (f.actionId ? '' : '<input class="form-control cw-man-name" data-cb="man-name" maxlength="80" placeholder="Action name" value="' + esc(m.name) + '" aria-label="Action name">') + '</div></fieldset>' +
        targetsHtml +
        '<fieldset class="cw-flow-step"><legend>Roll, if any</legend><div class="cw-flow-row"><input class="form-control cw-man-dice" data-cb="man-dice" placeholder="e.g. d20+5 or 2d6+3" value="' + esc(m.roll) + '" aria-label="Dice to roll"><button type="button" class="btn btn-secondary btn-sm" data-cb="man-roll">Roll</button>' + (m.rollText ? '<span class="cw-flow-result">' + esc(m.rollText) + '</span>' : '') + '</div></fieldset>' +
        '<fieldset class="cw-flow-step"><legend>Result</legend><div class="cw-flow-row"><label class="cw-inline">Damage to each target <input class="cw-num" type="number" min="0" data-cb="man-amount" value="' + esc(m.amount) + '"></label>' +
        (isDm ? '<select class="cw-select" data-cb="man-cond" aria-label="Condition to apply"><option value="">No condition</option>' + free.map(function (n) { return '<option' + (m.condition === n ? ' selected' : '') + '>' + esc(n) + '</option>'; }).join('') + '</select>' : '') + '</div>' +
        '<input class="form-control" data-cb="man-note" maxlength="160" placeholder="Note for the log" value="' + esc(m.note) + '" aria-label="Note"></fieldset>' +
        '<div class="cw-actions">' + (isDm ? (enc.status === 'active' && enc.turnId === c.id ? '<button type="button" class="btn ' + (lead === 'flow' ? 'btn-primary' : 'btn-secondary') + ' btn-sm" data-cb="man-apply-end">Apply and end turn</button><button type="button" class="btn btn-secondary btn-sm" data-cb="man-apply">Apply only</button>' : '<button type="button" class="btn ' + (lead === 'flow' ? 'btn-primary' : 'btn-secondary') + ' btn-sm" data-cb="man-apply">Apply</button>') : '<button type="button" class="btn btn-primary btn-sm" data-cb="man-send">Send to the DM</button>') +
        '<button type="button" class="btn btn-secondary btn-sm" data-cb="flow-cancel">Cancel</button></div>';
    }

    // ---- DM: player requests ----
    function requestsPanel() {
      var pending = requests.filter(function (r) { return r.status === 'pending' && !(r.action && SPECIAL[r.action.kind]); });
      if (!pending.length) return '';
      return '<section class="cw-card cw-requests" aria-label="Player actions waiting"><h3 class="cw-card-title">Player actions waiting <span class="cv-pill is-warn">' + pending.length + '</span></h3><ul>' + pending.map(function (r) {
        var a = r.action || {};
        var attacker = nameOf(r.attackerId);
        return '<li class="cw-request" data-req="' + esc(r.id) + '"><p><strong>' + esc(attacker) + '</strong> uses <strong>' + esc(a.name || 'an attack') + '</strong> on ' + esc(r.targetIds.map(nameOf).join(', ')) + '</p>' +
          '<p class="cw-muted">' + (a.attackTotal != null ? 'Attack ' + a.attackTotal + (a.d20 ? ' (d20 ' + esc(String(a.d20)) + ' ' + signed(a.bonus || 0) + ')' : '') + (a.crit ? ', critical hit' : '') + '. ' : '') + (a.damage != null ? 'Damage ' + a.damage + (a.damageType ? ' ' + esc(a.damageType) : '') + (a.damageText ? ' (' + esc(a.damageText) + ')' : '') + '. ' : '') + (a.note ? esc(a.note) : '') + '</p>' +
          // Sent on the player's own turn (the server checks), but that turn is over now: still the DM's ruling, flagged.
          (enc && enc.status === 'active' && enc.turnId !== r.attackerId ? '<p class="cw-muted cw-fine">Sent during ' + esc(attacker) + '\'s turn, which has ended: apply it only if it still fits.</p>' : '') +
          r.targetIds.map(function (id) {
            var t = enc && enc.combatants.find(function (x) { return x.id === id; });
            var hit = a.attackTotal == null ? true : a.crit ? true : t && t.ac != null ? a.attackTotal >= t.ac : true;
            return '<div class="cw-flow-row"><span>' + esc(t ? t.name : 'Gone') + (t && t.ac != null ? ' (AC ' + t.ac + ')' : '') + '</span><select class="cw-select" data-req-hit="' + esc(id) + '"><option value="1"' + (hit ? ' selected' : '') + '>Hit</option><option value="0"' + (hit ? '' : ' selected') + '>Miss</option></select>' +
              '<input class="cw-num" type="number" min="0" data-req-dmg="' + esc(id) + '" value="' + (a.damage != null ? (hit ? a.damage : 0) : 0) + '" aria-label="Damage to ' + esc(t ? t.name : id) + '"></div>';
          }).join('') +
          '<div class="cw-actions"><button type="button" class="btn ' + (lead === 'req' && r === pending[0] ? 'btn-primary' : 'btn-secondary') + ' btn-sm" data-cb="req-apply" data-req="' + esc(r.id) + '">Apply</button><button type="button" class="btn btn-secondary btn-sm" data-cb="req-reject" data-req="' + esc(r.id) + '">Reject</button></div></li>';
      }).join('') + '</ul></section>';
    }

    // ---- DM view ------------------------------------------------------------------------------------------------
    function pickerResults() {
      var q = pickerQuery.trim().toLowerCase();
      if (!q) return '';
      var hits = monsters.filter(function (m) { return m.name.toLowerCase().indexOf(q) >= 0; }).slice(0, 8);
      if (!hits.length) return '<p class="cf-hint">No monster matches "' + esc(pickerQuery) + '".</p>';
      return '<ul class="cw-picker-list">' + hits.map(function (m) {
        return '<li><span><strong>' + esc(m.name) + '</strong> <span class="cw-muted">CR ' + esc(m.cr) + (m.dataset && m.dataset.origin === 'homebrew' ? ' · Homebrew' : '') + '</span></span>' +
          '<span class="cw-picker-add"><input class="cw-num" type="number" min="1" max="20" value="1" aria-label="How many ' + esc(m.name) + '" data-count="' + esc(m.key) + '"><button type="button" class="btn btn-secondary btn-sm" data-cb="addmonster" data-key="' + esc(m.key) + '">Add</button></span></li>';
      }).join('') + '</ul>';
    }
    // Who is at the table tonight: the running session's attendees (Overview → Start session notes the players who said
    // Yes), so "Add who's here" brings in only them. null when there is no running session or nobody was noted.
    var tableIds = null;
    async function loadTable() {
      if (!isDm || !D().listSessions || !D().getSessionNotes) return;
      var ses = await D().listSessions(ctx.id);
      if (!alive || !ses.ok) return;
      var act = (ses.sessions || []).find(function (x) { return x.status === 'active'; });
      if (!act) { if (tableIds) { tableIds = null; draw(); } return; }
      var n = await D().getSessionNotes(act.id);
      if (!alive || !n.ok) return;
      var ids = n.notes.details && Array.isArray(n.notes.details.attendees) ? n.notes.details.attendees : [];
      tableIds = ids.length ? ids : null;
      draw();
      autoSetup();
    }
    /** Arriving from "Start session" (a live session with the players who said Yes, and no fight yet): the setup opens with
     *  them already in, instead of an empty page and a "New fight" button. Once per visit; Discard removes it. */
    var autoSetupDone = false;
    var encLoaded = false;
    function autoSetup() {
      if (autoSetupDone || !isDm || archived || !encLoaded || enc || !tableIds) return;
      autoSetupDone = true;
      enc = M().newEncounter('Encounter');
      version = null;
      mutate(function (x) {
        ctx.campaign.roster.filter(function (m) { return m.role === 'player' && m.character && tableIds.indexOf(m.userId) >= 0; }).forEach(function (m) {
          M().addCombatant(x, Sess().pcCombatant(m, ctx.campaign));
        });
        return { ok: true };
      }, 'the new encounter');
    }
    function addBody() {
      var party = ctx.campaign.roster.filter(function (m) { return m.role === 'player' && m.character && !enc.combatants.some(function (c) { return c.kind === 'pc' && c.userId === m.userId; }); });
      var here = tableIds ? party.filter(function (m) { return tableIds.indexOf(m.userId) >= 0; }) : null;
      var partyBtn = here && here.length
        ? '<button type="button" class="btn btn-secondary btn-sm cf-addparty" data-cb="addparty" data-scope="table" title="The players who said Yes to tonight\'s session">Add who\'s here (' + here.length + ')</button>' +
          (party.length > here.length ? ' <button type="button" class="cv-link-btn" data-cb="addparty">Everyone (' + party.length + ')</button>' : '')
        : '<button type="button" class="btn btn-secondary btn-sm cf-addparty" data-cb="addparty"' + (party.length ? '' : ' disabled') + '>' + (party.length ? 'Add the party (' + party.length + ')' : 'The whole party is in') + '</button>';
      return partyBtn +
        '<label class="cw-field"><span>Monsters</span><input class="form-control" type="search" id="cb-search" value="' + esc(pickerQuery) + '" placeholder="Search monsters…" autocomplete="off"></label>' +
        '<div id="cb-picker">' + pickerResults() + '</div>' + customForm();
    }
    function customForm() {
      return '<details class="cf-more"><summary>A custom creature</summary><form class="cw-custom" data-cb-form="custom"><input class="form-control" name="name" placeholder="Name" maxlength="80" required aria-label="Custom combatant name"><input class="cw-num" name="hp" type="number" min="1" placeholder="HP" aria-label="Hit points"><input class="cw-num" name="ac" type="number" min="0" placeholder="AC" aria-label="Armor Class"><input class="cw-num" name="mod" type="number" placeholder="Init ±" aria-label="Initiative modifier">' +
        '<select class="cw-select" name="kind" aria-label="Kind"><option value="monster">Monster</option><option value="npc">NPC</option></select><button type="submit" class="btn btn-secondary btn-sm">Add</button></form></details>';
    }
    var MODE_SUB = { manual: 'You play them', assist: 'Foggy AI suggests, you confirm', auto: 'The tracker plays them' };
    /** Who plays the monsters: Manual, Auto (rules engine, no AI), and Foggy (AI, DM Pro) only while Foggy is available. */
    function modeSeg(compact) {
      var mode = effectiveMode();
      return '<div class="cw-turnmodes cf-modes' + (compact ? ' is-compact' : '') + '" role="group" aria-label="Who plays the monsters\' turns">' + modeList().map(function (k) {
        var on = mode === k;
        var locked = k === 'assist' && !modeAllowed(k);
        return '<button type="button" class="cw-modebtn cf-mode' + (on ? ' is-on' : '') + (locked ? ' is-locked' : '') + '" data-cb="mode" data-mode="' + k + '" aria-pressed="' + on + '"' + (archived ? ' disabled' : '') +
          ' title="' + esc(locked ? (assistBlock() || {}).title || MODE_HINT[k] : MODE_HINT[k]) + '"><span class="cf-mode-name">' + MODE_NAME[k] + (k === 'assist' ? '<span class="cf-credit-tag">' + (locked && !foggyPro ? 'DM Pro' : '<span class="fod-coin" aria-hidden="true"></span> Gold Coins') + '</span>' : '') + '</span>' +
          (compact ? '' : '<span class="cf-mode-sub">' + (locked && !foggyPro ? 'DM Pro: Foggy AI suggests' : MODE_SUB[k]) + '</span>') + '</button>';
      }).join('') + '</div>';
    }
    /** Foggy chosen (here or in Campaign Settings) while Foggy isn't available plays manually: said once, quietly. */
    function modeNote() {
      var chosen = chosenMode();
      return chosen !== effectiveMode() ? '<p class="cf-hint cf-modenote">Monster turns are set to <strong>' + esc(MODE_NAME[chosen] || chosen) + '</strong>, but ' + (foggyPro ? 'Foggy isn\'t available right now' : 'Foggy monster turns are part of DM Pro') + ', so they are played manually.' + (foggyPro ? '' : ' <a href="' + UPGRADE_URL + '">See DM Pro</a>') + '</p>' : '';
    }
    function setupRow(c) {
      var miss = c.initiative == null;
      return '<li class="cf-srow' + (miss ? ' is-missing' : '') + '" data-id="' + esc(c.id) + '"><label class="cw-visually-hidden" for="ini-' + esc(c.id) + '">Initiative for ' + esc(c.name) + '</label>' +
        '<input id="ini-' + esc(c.id) + '" class="cw-num cf-ini' + (miss ? ' is-missing' : '') + '" type="number" inputmode="numeric" data-cb="init" data-id="' + esc(c.id) + '" value="' + (miss ? '' : c.initiative) + '" placeholder="—" title="Initiative"' + (archived ? ' disabled' : '') + '>' +
        '<button type="button" class="cw-mini-btn cf-roll" data-cb="roll" data-id="' + esc(c.id) + '" title="Roll initiative: d20 ' + signed(c.initMod) + '"' + (archived ? ' disabled' : '') + '>d20 ' + signed(c.initMod) + '</button>' +
        '<span class="cf-srow-who"><strong>' + esc(c.name) + '</strong><span class="cf-kind">' + KIND_LABEL[c.kind] + (c.hpMax ? ' · ' + c.hpMax + ' HP' : '') + (c.ac != null ? ' · AC ' + c.ac : '') +
        (miss ? ' · rolls at start' : '') + '</span></span>' +
        (archived ? '' : '<button type="button" class="cf-x" data-cb="remove" data-id="' + esc(c.id) + '" aria-label="Remove ' + esc(c.name) + '">×</button>') + '</li>';
    }
    function plural(n, one, many) { return n + ' ' + (n === 1 ? one : (many || one + 's')); }
    function nameList(l) { var n = l.map(function (c) { return c.name; }); return n.length > 1 ? n.slice(0, -1).join(', ') + ' and ' + n[n.length - 1] : n.join(''); }
    /** One block of the setup (2026-12-24: no numbered checklist, no Done / Needs attention badges): title, a count, body. */
    function setupStep(n, title, state, stateText, body) {
      return '<li class="cf-cstep is-' + state + ' is-plain"><div class="cf-cstep-body">' +
        '<div class="cf-cstep-head"><h4 class="cf-cstep-title">' + title + '</h4>' +
        (stateText ? '<span class="cf-cstate-t">' + stateText + '</span>' : '') + '</div>' + body + '</div></li>';
    }
    /** The monsters (and NPCs) in the fight, grouped by stat block: "2 × Goblin Warrior" with one less / one more. */
    function monsterGroups(foes) {
      var groups = [], byKey = {};
      foes.forEach(function (c) {
        var k = c.ref ? 'ref:' + c.ref : 'id:' + c.id;
        var g = byKey[k];
        if (!g) { var e = monsterEntry(c); g = byKey[k] = { key: k, ref: c.ref || null, name: e ? e.name : c.name, entry: e, list: [] }; groups.push(g); }
        g.list.push(c);
      });
      return groups;
    }
    /** Set up: Party, Monsters, Initiative (folded), who plays the monsters, then one Start. */
    function setupView() {
      var list = M().turnOrder(enc).concat(enc.combatants.filter(function (c) { return !c.removed && c.initiative == null; }));
      var seen = {};
      list = list.filter(function (c) { if (seen[c.id] || c.removed) return false; seen[c.id] = 1; return true; });
      var pcs = list.filter(function (c) { return c.kind === 'pc'; });
      var foes = list.filter(function (c) { return c.kind !== 'pc'; });
      var npcs = foes.filter(function (c) { return c.kind === 'npc'; }).length;
      var missing = M().missingInitiative(enc);
      var missPc = missing.filter(function (c) { return c.kind === 'pc'; });
      var missFoe = missing.filter(function (c) { return c.kind !== 'pc'; });
      var ro = archived;

      // 1. Party: the campaign's characters, each a toggle
      var roster = ctx.campaign.roster.filter(function (m) { return m.role === 'player' && m.character; });
      var noSheet = ctx.campaign.roster.filter(function (m) { return m.role === 'player' && !m.character; }).length;
      var inFight = function (m) { return enc.combatants.find(function (c) { return c.kind === 'pc' && c.userId === m.userId && !c.removed; }); };
      var partyIn = roster.filter(inFight).length;
      var party = roster.length ? '<div class="cf-toggles" role="group" aria-label="Characters in the fight">' + roster.map(function (m) {
        var on = !!inFight(m);
        return '<button type="button" class="cf-toggle' + (on ? ' is-on' : '') + '" data-cb="party-toggle" data-user="' + esc(m.userId) + '" aria-pressed="' + on + '"' + (ro ? ' disabled' : '') + '>' +
          '<span class="cf-toggle-box" aria-hidden="true"></span><span class="cf-toggle-t"><strong>' + esc(m.characterName || m.displayName) + '</strong>' + (m.characterName && m.displayName ? '<span>' + esc(m.displayName) + (tableIds && tableIds.indexOf(m.userId) >= 0 ? ' · said Yes' : '') + '</span>' : '') + '</span></button>';
      }).join('') + '</div>' : '<p class="cf-hint">Nobody in this campaign has a character yet: players make one on the Party page.</p>';
      // Tonight's table (Overview → Start session noted who said Yes): one tap brings exactly them in.
      var hereOut = tableIds ? roster.filter(function (m) { return tableIds.indexOf(m.userId) >= 0 && !inFight(m); }) : [];
      if (hereOut.length && !ro) party = '<div class="cf-here"><button type="button" class="btn btn-secondary btn-sm cf-addparty" data-cb="addparty" data-scope="table" title="The players who said Yes to tonight\'s session">Add who\'s here (' + hereOut.length + ')</button></div>' + party;
      if (noSheet && roster.length) party += '<p class="cf-hint">' + plural(noSheet, 'player has', 'players have') + ' no character yet.</p>';
      var s1 = setupStep(1, 'Party', partyIn ? 'done' : roster.length ? 'todo' : 'optional',
        roster.length ? partyIn + ' of ' + plural(roster.length, 'character') + ' in the fight' : 'no characters yet', party);

      // 2. Monsters: what was loaded, one less / one more, search, a custom creature
      var groups = monsterGroups(foes);
      var mons = groups.length ? '<ul class="cf-groups">' + groups.map(function (g) {
        var hid = g.list.filter(function (c) { return c.hidden; }).length;
        var last = g.list[g.list.length - 1];
        return '<li class="cf-group"><span class="cf-group-n">' + g.list.length + ' ×</span><span class="cf-group-who"><strong>' + esc(g.name) + '</strong><span class="cf-kind">' + KIND_LABEL[last.kind] +
          (g.entry && g.entry.cr ? ' · CR ' + esc(g.entry.cr) : '') + (last.hpMax ? ' · ' + last.hpMax + ' HP' : '') + (last.ac != null ? ' · AC ' + last.ac : '') + (hid ? ' · ' + hid + ' hidden from players' : '') + '</span></span>' +
          (ro ? '' : '<span class="cf-group-tools"><button type="button" class="cw-mini-btn" data-cb="group-less" data-id="' + esc(last.id) + '" aria-label="One ' + esc(g.name) + ' less">−</button>' +
            (g.ref && monsters.some(function (m) { return m.key === g.ref; }) ? '<button type="button" class="cw-mini-btn" data-cb="group-more" data-key="' + esc(g.ref) + '" aria-label="One more ' + esc(g.name) + '">+</button>' : '') + '</span>') + '</li>';
      }).join('') + '</ul>' : '<p class="cf-hint">No monsters yet: search below or build a balanced encounter.</p>';
      // The bestiary search stays in sight: type a name, tap Add (the number defaults to one).
      if (!ro) {
        mons += '<div class="cf-addmon"><label class="cw-field"><span class="cf-subhead">Add monsters</span><input class="form-control cf-search" type="search" id="cb-search" value="' + esc(pickerQuery) + '" placeholder="Search ' + monsters.length + ' monsters: goblin, wolf, dragon…" autocomplete="off"></label>' +
          '<div id="cb-picker">' + pickerResults() + '</div>' + customForm() +
          '<p class="cf-hint"><a class="cf-browse" href="#bestiary">Browse the full Bestiary</a> and use "Add to encounter" to send a monster here.</p></div>';
      }
      var foeText = groups.length ? plural(foes.length - npcs, 'monster') + (npcs ? ' and ' + plural(npcs, 'NPC') : '') : 'none yet';
      var s2 = setupStep(2, 'Monsters', foes.length ? 'done' : 'todo', foeText, mons);

      // Who plays the monsters: the same one compact control as during the fight (no At the table / Online since 2026-12-27)
      var how = topSettings();

      // Initiative (2026-12-24): rolled automatically for everyone still missing when you press Start. The rows stay,
      // folded, for typing what a player rolled at the table; during the fight a creature's More changes it too.
      var s3 = list.length ? '<details class="cf-opts cf-ini-opts"><summary><span class="cf-opts-t">Initiative</span><span class="cf-opts-v">' +
        (missing.length ? 'auto-rolls at start' + (missing.length < list.length ? ' · ' + (list.length - missing.length) + ' typed' : '') : 'all set') + '</span></summary>' +
        '<div class="cf-opts-body"><ol class="cf-srows">' + list.map(setupRow).join('') + '</ol></div></details>' : '';

      // 4. Map (only with MAP_IN_COMBAT, off since 2026-12-27, and a campaign map): open it to place the tokens
      var s4 = '';
      var cm = MAP_IN_COMBAT ? combatMap() : null;
      if (cm) {
        var noTok = tokenless(cm);
        var shown = maps.shownId === cm.id;
        s4 = setupStep(4, 'Map', noTok.length && list.length ? 'optional' : 'done', noTok.length && list.length ? plural(noTok.length, 'creature') + ' without a token' : 'tokens placed, ' + (shown ? 'shown to players' : 'not shown to players yet'),
          '<p class="cf-hint">"' + esc(cm.title) + '" ' + (shown ? 'is shown to players.' : 'isn\'t shown to players yet.') + '</p>' +
          '<div class="cf-initools">' + mapBtn() + (noTok.length && list.length && !ro ? '<button type="button" class="btn btn-secondary btn-sm" data-cb="map-sync">Add tokens (' + noTok.length + ')</button>' : '') + '</div>');
      }

      // the summary and the one Start
      var canStart = list.length >= 2;
      var sum = plural(pcs.length, 'character') + ' vs ' + plural(foes.length - npcs, 'monster') + (npcs ? ' and ' + plural(npcs, 'NPC') : '') + ' · ' +
        (!list.length ? 'nobody added yet' : missing.length ? 'initiative rolls at start' : 'initiative set');
      var why = !canStart ? 'Add at least two creatures.' : '';
      return '<section class="cf-setup" aria-label="Set up the encounter">' +
        '<header class="cf-setup-head"><span class="cf-eyebrow">Set up</span><h3 class="cf-setup-title">' + esc(enc.name) + '</h3>' +
        '</header>' +
        '<ol class="cf-checklist">' + s1 + s2 + s4 + '</ol>' + s3 + how +
        (ro ? '' : '<footer class="cf-setup-go"><p class="cf-setup-sum" id="cf-setup-sum">' + sum + '</p>' +
          '<div class="cf-setup-start"><button type="button" class="btn btn-primary cf-start" data-cb="start"' + (canStart ? '' : ' disabled') + ' aria-describedby="cf-setup-why">Start combat</button>' +
          '<span class="cf-hint" id="cf-setup-why">' + why + '</span></div>' +
          '<span class="cf-setup-links">' + (hasAdventure() && enc.combatants.some(function (c) { return c.kind === 'monster'; }) ? '<button type="button" class="cv-link-btn" data-cb="save-to-adv">Save to the adventure</button>' : '') +
          '<button type="button" class="cv-link-btn cv-danger" data-cb="clear">Discard</button></span></footer>') + '</section>';
    }
    /** The Map toggle (see hasMap: the DM with any map, players with a shown map): opens the floating map over Combat. */
    function mapBtn(extra) {
      if (!hasMap()) return '';
      return '<button type="button" class="btn btn-secondary btn-sm cf-ibtn cf-mapbtn' + (extra ? ' ' + extra : '') + '" data-cb="map-toggle" aria-pressed="' + mapOpen + '" aria-controls="cf-mapdock" title="' + (mapOpen ? 'Close the map' : 'Open the map over Combat') + '">' + ICON_MAP + 'Map</button>';
    }
    /** Where the encounter comes from and its music, under the creature's name in the bar. */
    function barMeta() {
      var src = enc.source;
      var Cat = global.FogAudioCatalog;
      var track = enc.music && Cat && Cat.get ? Cat.get(String(enc.music).replace(/^rec:/, '')) : null;
      var out = (src && src.adventureTitle ? '<a class="cf-meta-link" href="' + esc('#content' + (src.sectionId ? '/' + encodeURIComponent(src.sectionId) : '')) + '">Adventure: ' + esc(src.adventureTitle) + '</a>' : '') +
        (isDm && enc.music ? '<button type="button" class="cv-link-btn cf-meta-link" data-cb="enc-music">' + ICON_MUSIC + 'Play the encounter music' + (track ? ': ' + esc(track.name) : '') + '</button>' : '');
      return out ? '<span class="cf-meta">' + out + '</span>' : '';
    }
    /** What Undo reverts, short enough for its button ("Goblin Warrior's turn", "Brienne takes 4 damage"). */
    function undoWhat(label) {
      var t = String(label || '').replace(/^(Full )?Auto: /, '').replace(/^the /, '').replace(/^🤖\s*/, '').replace(/[.:]\s*$/, '');
      return t.length > 40 ? t.slice(0, 39) + '…' : t;
    }
    /** The fight's one bar: round, whose turn, and every control in sight (no menu). */
    function dmBar() {
      var cur = M().currentCombatant(enc), up = M().nextUp(enc);
      var u = undoStack[undoStack.length - 1];
      var tools = archived ? '' : '<div class="cf-bar-tools">' +
        '<button type="button" class="btn btn-secondary btn-sm cf-ibtn cw-undo" data-cb="undo"' + (u ? ' title="Undo: ' + esc(u.label.slice(0, 120)) + ' (U)"' : ' disabled title="Nothing to undo yet"') + ' aria-keyshortcuts="U">' + ICON_UNDO + '<span class="cf-undo-t">Undo' + (u ? ' <span class="cf-undo-what">' + esc(undoWhat(u.label)) + '</span>' : '') + '</span></button>' +
        // No Previous or Pause (owner, 2026-12-04: "there is no need"); Undo covers a wrong Next turn. A fight saved as paused
        // before this change still gets Resume, so it can't stay frozen.
        (enc.paused ? '<button type="button" class="btn btn-secondary btn-sm cf-ibtn" data-cb="resume">' + ICON_PLAY + 'Resume</button>' : '') +
        (MAP_IN_COMBAT ? mapBtn() : '') +
        // End combat is the core way out of the fight; it is the red button when nobody is left in the order (dmLead
        // 'finish'). No Next turn here (owner, 2026-12-27): the turn moves on from the turn card below and, on a phone,
        // from the dock.
        '<button type="button" class="btn ' + (lead === 'finish' ? 'btn-primary' : 'btn-danger') + ' btn-sm cf-ibtn cf-bar-end" data-cb="end" title="End the fight and review the result">' + ICON_END + 'End combat</button>' +
        // Auto counting down or playing: Stop stays in the bar, always in sight (the dock has its own on a phone).
        (autoRun && !autoRun.stop && !enc.paused ? '<button type="button" class="btn btn-secondary cf-bar-stop" data-cb="auto-stop">Stop Auto</button>' : '') + '</div>';
      return '<section class="cf-bar' + (enc.paused ? ' is-paused' : '') + '" role="status" aria-label="Current turn">' +
        '<div class="cf-round"><span>Round</span><strong>' + enc.round + '</strong></div>' +
        '<div class="cf-now"><span class="cf-eyebrow">' + esc(enc.name) + (enc.paused ? ' · <span class="cw-warn-text">Paused</span>' : '') + '</span>' +
        '<strong class="cf-now-name"' + (cur ? ' title="' + esc(cur.name) + '"' : '') + '>' + (cur ? esc(cur.name) : 'Nobody left in the order') + '</strong>' + (up && cur && up.id !== cur.id ? '<span class="cf-next" title="then ' + esc(up.name) + '">then ' + esc(up.name) + '</span>' : '') + barMeta() + '</div>' +
        tools + '</section>';
    }
    /** Who plays the monsters' turns (Manual, Auto, Foggy): one compact control, in the setup and at the top of the fight. */
    function topSettings() {
      if (archived) return '';
      return '<div class="cf-top"><div class="cf-setting"><span class="cf-setting-l">Monster turns</span>' + modeSeg(true) + '</div>' + modeNote() + '</div>';
    }
    /** Phones: Undo, whose turn (a tap jumps to the turn card) and Next turn, stuck to the bottom of the screen. */
    function dock() {
      if (archived || enc.status !== 'active') return '';
      var cur = M().currentCombatant(enc);
      var u = undoStack[undoStack.length - 1];
      return '<div class="cf-dock" role="group" aria-label="Turn controls">' +
        '<button type="button" class="btn btn-secondary cf-ibtn cf-dock-undo" data-cb="undo"' + (u ? ' title="Undo: ' + esc(u.label.slice(0, 120)) + '"' : ' disabled') + '>' + ICON_UNDO + '<span class="cf-undo-t">Undo' + (u ? '<span class="cf-undo-what">' + esc(undoWhat(u.label)) + '</span>' : '') + '</span></button>' +
        // the dice stay one tap away while the page scrolls (they open as a sheet above the dock)
        '<button type="button" class="btn btn-secondary cf-dock-dice" data-cb="dice-toggle" aria-expanded="' + diceOpen + '" aria-controls="cb-rail">Dice</button>' +
        // whose turn (the round is in the bar above): a tap goes to the turn card
        '<button type="button" class="cf-dock-now" data-cb="goto-turn" title="Round ' + enc.round + ': show the turn card"><strong>' + (cur ? esc(cur.name) : '—') + '</strong></button>' +
        // Next turn here is the phone's lower turn control (the turn card's End …'s turn is hidden on phones, combat.css),
        // red once the turn is played (dmLead 'end'). Auto counting down or playing: Stop sits under the thumb instead.
        (autoRun && !autoRun.stop ? '<button type="button" class="btn btn-secondary cf-dock-next cf-dock-stop" data-cb="auto-stop">Stop</button>'
          : reportUp() ? '<button type="button" class="btn btn-secondary cf-dock-next" disabled title="Continue the report above first">Next turn →</button>'
          : enc.paused ? '<button type="button" class="btn btn-secondary cf-dock-next" data-cb="resume">Resume</button>'
          : cur && playerRuns(cur) ? '<button type="button" class="btn btn-secondary cf-dock-next" data-cb="skip" aria-haspopup="dialog">Skip turn</button>'
          : '<button type="button" class="btn ' + (lead === 'end' ? 'btn-primary' : 'btn-secondary') + ' cf-dock-next" data-cb="next">Next turn →</button>') + '</div>';
    }
    function dmView() {
      if (!enc) {
        var advEnc = advEncounters();
        var advBtn = '';
        if (!archived && hasAdventure()) {
          if (advEnc.length) {
            advBtn = '<details class="cw-adv-enc"><summary class="btn btn-secondary">Load from adventure (' + advEnc.length + ')</summary><ul class="cw-enc-pick">' +
              advEnc.map(function (e) { return '<li><button type="button" class="cw-enc-pick-btn" data-cb="load-enc" data-enc-id="' + esc(e.id) + '"><strong>' + esc(e.name) + '</strong>' + (e.difficulty ? ' <span class="cw-muted">· ' + esc(e.difficulty) + '</span>' : '') + (e.monsters.length ? '<br><span class="cw-muted">' + e.monsters.map(function (m) { return m.count + '× ' + esc(m.name); }).join(', ') + '</span>' : '') + '</button></li>'; }).join('') +
              '</ul></details>';
          } else if (!advCache) {
            advBtn = '<button type="button" class="btn btn-secondary" data-cb="load-adv"' + (advLoading ? ' disabled' : '') + '>' + (advLoading ? 'Loading adventure…' : 'Load from adventure') + '</button>';
          }
        }
        return '<div class="cw-card cw-empty cw-empty-lg">' + UI().emptyArt('dice') + '<h3>No fight yet</h3>' + (archived ? '<p>This campaign is archived.</p>' : '') +
          (archived ? '' : '<div class="cw-actions cw-empty-actions"><button type="button" class="btn btn-primary" data-cb="new">New fight</button>' + advBtn + '</div>') + '</div>';
      }
      if (enc.status === 'setup') return setupView() + '<div id="cb-requests">' + requestsPanel() + '</div>';
      var order = M().turnOrder(enc);
      var ids = {};
      order.forEach(function (c) { ids[c.id] = 1; });
      var rest = enc.combatants.filter(function (c) { return !ids[c.id] && !c.removed; });
      if (enc.status === 'ended') return resultPanel() + roster(order.concat(rest), null, null, { add: false }) + logCard();
      // The creature whose turn it is comes first; the order goes on from there and wraps into the next round.
      var at = order.findIndex(function (c) { return c.id === enc.turnId; });
      var wrapAt = at > 0 ? order.length - at : -1;
      if (at > 0) order = order.slice(at).concat(order.slice(0, at));
      var all = order.concat(rest);
      var up = M().nextUp(enc);
      // Reinforcements: creatures can join a running fight; monsters and NPCs roll their initiative as they join.
      var midAdd = addOpen && !archived ? '<section class="cf-addmid" id="cf-addmid" aria-label="Add a creature"><header class="cf-inspect-head"><div><span class="cf-eyebrow">Reinforcements</span><h3 class="cf-name">Add a creature to the fight</h3><span class="cf-kind">Monsters and NPCs roll initiative as they join; characters type theirs.</span></div><button type="button" class="cf-x" data-cb="add-close" aria-label="Close">×</button></header>' + addBody() + '</section>' : '';
      // The bar, what waits for the DM (checks, player actions), the order with its cards, the turn card, the folded
      // settings and the log; on a phone the dock (Undo, Next turn) stays at the bottom of the screen.
      var cur = M().currentCombatant(enc);
      var offTurn = actorId && cur && actorId !== cur.id ? actorNow() : null; // "Act now" for another creature
      return dmBar() + topSettings() + iniNoteHtml() + turnReportHtml() + checksPanel() + '<div id="cb-requests">' + requestsPanel() + '</div>' +
        (offTurn ? turnCard(offTurn) : '') + roster(all, enc.turnId, up && up.id, { add: !archived, wrapAt: wrapAt }) + midAdd +
        (!cur ? turnCard(null) : '') + logCard() + dock();
    }

    // ---- player view --------------------------------------------------------------------------------------------
    function playerView() {
      if (!enc || !enc.combatants || !enc.combatants.length) return '<div class="cw-card cw-empty cw-empty-lg">' + UI().emptyArt('dice') + '<h3>No fight right now</h3><p>When the Dungeon Master starts one, the turn order appears here.</p></div>';
      var byId = {};
      enc.combatants.forEach(function (c) { byId[c.id] = c; });
      var orderIds = enc.order || [];
      var ordered = orderIds.map(function (id) { return byId[id]; }).filter(Boolean);
      var cur = enc.turnId ? byId[enc.turnId] : null;
      var mine = cur && cur.userId === ctx.me.id;
      var nextC = enc.nextId ? byId[enc.nextId] : null;
      var me = enc.combatants.find(function (c) { return c.userId === ctx.me.id; });
      var wait = me && cur ? turnsUntil(orderIds, cur.id, me.id) : null;
      if (enc.status === 'ended') return publicResult(enc) + playerOrder(ordered.length ? ordered : enc.combatants, null, null);
      if (enc.status !== 'active') {
        return '<section class="cf-bar is-ended" role="status"><div class="cf-now"><span class="cf-eyebrow">' + esc(enc.name || 'Encounter') + '</span><strong class="cf-now-name">The encounter is being set up</strong>' +
          '<span class="cf-next">Roll initiative when the DM asks and tell them the result.</span></div>' + (hasMap() ? '<div class="cf-bar-tools">' + mapBtn() + '</div>' : '') + '</section>';
      }
      var bar = '<section class="cf-bar' + (mine ? ' is-mine' : '') + (enc.paused ? ' is-paused' : '') + '" role="status" aria-label="Current turn">' +
        '<div class="cf-round"><span>Round</span><strong>' + enc.round + '</strong></div>' +
        '<div class="cf-now"><span class="cf-eyebrow">' + esc(enc.name) + (enc.paused ? ' · <span class="cw-warn-text">Paused by the DM</span>' : '') + '</span>' +
        '<strong class="cf-now-name">' + (mine ? 'It\'s your turn!' : cur ? esc(cur.name) + '\'s turn' : 'Waiting…') + '</strong>' +
        (nextC ? '<span class="cf-next">then ' + esc(nextC.name) + (nextC.userId === ctx.me.id ? ' · you' : '') + '</span>' : '') + barMeta() + '</div>' +
        // the shared map opens over Combat (only when the DM shows one)
        (hasMap() ? '<div class="cf-bar-tools">' + mapBtn() + '</div>' : '') + '</section>';
      var railHtml = playerOrder(ordered, enc.turnId, enc.nextId);
      var card = me ? (mine ? turnCard(me) : waitCard(me, wait, cur)) : '';
      return bar + railHtml + card;
    }

    function draw() {
      if (!alive) return;
      var focus = document.activeElement && document.activeElement.id;
      var scrollY = global.scrollY;
      if (loadError) body.innerHTML = '<div class="cw-card cw-empty"><p>' + esc(loadError) + '</p><button type="button" class="btn btn-secondary btn-sm" data-cb="reload">Try again</button></div>';
      else { lead = isDm ? dmLead() : ''; body.innerHTML = isDm ? dmView() : playerView(); }
      drawSave();
      drawMap();
      if (focus && focus !== 'cb-search' && !/^cf-tok-/.test(focus)) { var el = host.querySelector('#' + cssEsc(focus)); if (el) el.focus(); }
      global.scrollTo(0, scrollY);
      if (diceOpen && !host.querySelector('.cf-dock')) setDiceOpen(false); // the dock (and its Dice) left with the fight
      maybeAuto();
    }
    /** Phones: the dice rail opens from the dock as a sheet above it (its place at the top is kept, so nothing jumps). */
    function setDiceOpen(open) {
      diceOpen = !!open;
      var page = host.querySelector('.cw-combat'), side = host.querySelector('.cf-side');
      if (side) side.style.minHeight = diceOpen ? side.offsetHeight + 'px' : '';
      if (page) page.classList.toggle('is-dice-open', diceOpen);
      host.querySelectorAll('.cf-dock-dice').forEach(function (b) { b.setAttribute('aria-expanded', String(diceOpen)); });
      if (diceOpen) { var d1 = host.querySelector('.cf-rail .cw-die-btn'); if (d1) d1.focus({ preventScroll: true }); }
    }

    // ---- the floating map ------------------------------------------------------------------------------------------
    function currentForMap() { return enc && enc.status === 'active' && enc.turnId ? enc.combatants.find(function (c) { return c.id === enc.turnId; }) || null : null; }
    function myCombatant() { return enc ? enc.combatants.find(function (c) { return c.userId === ctx.me.id; }) || null : null; }
    function isMoverToken(t, c) { return !!(t && c && (t.combatantId === c.id || (c.kind === 'pc' && c.userId && t.kind === 'pc' && t.userId === c.userId))); }
    /**
     * Who may drag a token: the DM any token (freely during setup, to place them before Start); during the fight a player only
     * their own, on their own turn, when the map allows it, with feet left.
     */
    function canDrag(t, m) {
      if (archived || !enc || (enc.status !== 'active' && enc.status !== 'setup')) return false;
      if (isDm) return true;
      if (enc.status !== 'active') return false;
      var me = myCombatant();
      if (!me || !m.playersMove || t.userId !== ctx.me.id || enc.turnId !== me.id || enc.paused) return false;
      var left = feetLeft(me);
      return left == null || left > 0;
    }
    function mapPanel() {
      var m = combatMap();
      var cols = m.grid.cols || 20, rows = m.grid.rows || 20;
      var cur = currentForMap();
      var info = turnInfo();
      var me = !isDm ? myCombatant() : null;
      var myTurn = !!(me && cur && cur.id === me.id && !enc.paused);
      var curTok = cur ? tokenOf(cur, m) : null;
      var left = cur ? feetLeft(cur) : null;
      var sp = cur && info ? speedNow(cur, info) : null;
      var mover = isDm || myTurn;
      var reach = '';
      if (curTok && left != null && mover) {
        var n = Math.floor(left / 5);
        var x0 = Math.max(0, Math.floor(curTok.x) - n), x1 = Math.min(cols - 1, Math.floor(curTok.x) + n), y0 = Math.max(0, Math.floor(curTok.y) - n), y1 = Math.min(rows - 1, Math.floor(curTok.y) + n);
        reach = '<div class="cf-reach" aria-hidden="true" style="left:' + (x0 / cols * 100) + '%;top:' + (y0 / rows * 100) + '%;width:' + ((x1 - x0 + 1) / cols * 100) + '%;height:' + ((y1 - y0 + 1) / rows * 100) + '%"></div>';
      }
      var tokens = mapTokens(m).map(function (t) {
        var mov = canDrag(t, m);
        var now = isMoverToken(t, cur);
        return '<button type="button" id="cf-tok-' + esc(t.id) + '" class="mp-token is-' + esc(t.kind) + (t.hidden ? ' is-hidden' : '') + (t.userId === ctx.me.id ? ' is-mine' : '') + (mov ? ' is-movable' : '') + (now ? ' is-now' : '') + '" data-token="' + esc(t.id) + '"' +
          ' style="left:' + ((t.x + 0.5) / cols * 100) + '%;top:' + ((t.y + 0.5) / rows * 100) + '%;' + (t.color ? '--tok:' + esc(t.color) : '') + '" title="' + esc(t.label + (t.hidden ? ' · hidden from players' : '') + (now ? ' · acting now' : '') + (mov ? ' — drag, or use the arrow keys, to move' : '')) + '"' + (mov ? '' : ' aria-disabled="true"') + '>' +
          '<span>' + esc((t.label || '?').split(/\s+/).map(function (w) { return w.charAt(0); }).join('').slice(0, 2).toUpperCase()) + '</span></button>';
      }).join('');
      var line;
      var setup = enc.status === 'setup';
      var missing = isDm ? tokenless(m).length : 0;
      if (setup) line = isDm ? (missing ? missing + ' of the creatures in this fight ' + (missing === 1 ? 'has' : 'have') + ' no token yet.' : 'Drag the tokens to where the fight begins.') + ' Movement is limited only once the fight starts.' : 'The Dungeon Master is placing the tokens.';
      else if (!cur) line = 'Nobody is acting right now.';
      else if (!curTok) line = esc(cur.name) + ' has no token on this map' + (isDm ? ': use "Add tokens" above.' : '.');
      else if (!mover) line = esc(cur.name) + ' is acting' + (me && m.playersMove ? ', and you can move your token on your turn.' : ', and the Dungeon Master moves the tokens.');
      else if (!isDm && !m.playersMove) line = 'The Dungeon Master moves the tokens on this map: tell them where you go.';
      else if (left == null) line = esc(cur.name) + (sp ? '' : '\'s Speed isn\'t on its stat block or sheet, so its moves aren\'t limited.');
      else line = '<strong>' + esc(isDm ? cur.name : 'You') + '</strong>' + (isDm ? ' has ' : ' have ') + '<strong class="cf-num">' + left + ' ft</strong> left of ' + sp.ft + ' ft' + (info.dash ? ' with Dash' : '') + (sp.why ? ' · ' + esc(sp.why) : '') + '.';
      var ctrls = '';
      var online = playMode() === 'online';
      if (cur && curTok && mover && info && !archived) {
        if (isDm && sp && sp.modes.length > 1) ctrls += '<label class="cf-field is-inline"><span>Moves by</span><select class="cw-select" data-cb="speed-mode" aria-label="How ' + esc(cur.name) + ' moves">' + sp.modes.map(function (x) { return '<option value="' + esc(x.mode) + '"' + (x.mode === sp.mode ? ' selected' : '') + '>' + esc(x.mode) + ' ' + x.ft + ' ft</option>'; }).join('') + '</select></label>';
        var ruled = playerRuns(cur); // online, a player's turn: Dash and Done moving are the player's to choose
        if (sp && !info.dash && !info.acted && ((isDm && !ruled) || (online && myTurn))) ctrls += '<button type="button" class="btn btn-secondary btn-sm" data-cb="dash" title="The Dash action uses the Action for extra movement equal to the Speed">Dash</button>';
        if (isDm && !ruled && left != null && left > 0 && !info.moveDone) ctrls += '<button type="button" class="btn btn-secondary btn-sm" data-cb="move-done">Done moving</button>';
      }
      // The DM: which map (when there are several), whether the players see it, and tokens for creatures that have none.
      var pick = isDm && maps.list.length > 1 ? '<select class="cw-select cf-mappick" data-cb="map-pick" aria-label="Which map">' + maps.list.map(function (x) {
        return '<option value="' + esc(x.id) + '"' + (x.id === m.id ? ' selected' : '') + '>' + esc(x.title) + (x.id === maps.shownId ? ' · shown to players' : '') + '</option>';
      }).join('') + '</select>' : '<strong>' + esc(m.title) + '</strong>';
      var shown = maps.shownId === m.id;
      var dmRow = isDm ? '<div class="cf-mapshow">' + (shown ? '<span class="cf-cstate is-done">Shown to players</span>' : '<span class="cf-cstate is-todo">Not shown to players</span>' +
          (archived ? '' : '<button type="button" class="btn btn-secondary btn-sm" data-cb="map-show">Show to players</button>')) +
        (missing && !archived ? '<button type="button" class="btn btn-secondary btn-sm" data-cb="map-sync">Add tokens (' + missing + ')</button>' : '') + '</div>' : '';
      return '<aside class="cf-mapdock" id="cf-mapdock" aria-label="Battle map">' +
        '<header class="cf-mapdock-head"><div class="cf-mapdock-title"><span class="cf-eyebrow">Map</span>' + pick + '</div>' +
        (isDm ? '<a class="cv-link-btn cf-mapdock-link" href="#map">Map page</a>' : '') + '<button type="button" class="cf-x" data-cb="map-toggle" aria-pressed="true" aria-label="Close the map">×</button></header>' +
        dmRow + '<p class="cf-moveline" role="status">' + line + '</p>' + (ctrls ? '<div class="cf-movectrls">' + ctrls + '</div>' : '') +
        '<div class="mp-viewport cf-mapview"><div class="mp-board" id="cf-board" style="--cols:' + cols + ';--rows:' + rows + ';width:100%;aspect-ratio:' + cols + ' / ' + rows + '">' +
        (maps.urls[m.imagePath] ? '<img class="mp-img" src="' + esc(maps.urls[m.imagePath]) + '" alt="' + esc(m.title) + '" draggable="false">' : '<div class="mp-img mp-img-ph">' + (m.imagePath ? 'Loading the map…' : 'No picture') + '</div>') +
        '<div class="mp-grid" aria-hidden="true"></div>' + reach + tokens + '</div></div>' +
        '</aside>';
    }
    function drawMap() {
      var open = mapOpen && hasMap();
      var page = host.firstElementChild;
      if (page) page.classList.toggle('has-map', open);
      if (!open) { if (mapHtml) { mapEl.innerHTML = ''; mapHtml = ''; } return; }
      if (mapDrag) return;
      var html = mapPanel();
      if (html === mapHtml) return;
      var focus = document.activeElement && document.activeElement.id;
      mapEl.innerHTML = html;
      mapHtml = html;
      if (focus && /^cf-tok-/.test(focus)) { var el = mapEl.querySelector('#' + cssEsc(focus)); if (el) el.focus(); }
    }
    function setMapOpen(v) {
      mapOpen = !!v;
      try { global.localStorage.setItem('fog_combat_map_open', mapOpen ? '1' : '0'); } catch (e) { /* preference only */ }
      draw();
      // As a floating panel (below 1280px) the map takes the focus, so the keyboard lands on it; Close gives it back.
      var x = mapOpen && global.innerWidth < 1280 ? host.querySelector('#cf-mapdock .cf-x') : null;
      if (x) x.focus();
    }
    function setTokenPos(m, id, p) {
      [m.tokens, maps.hidden[m.id] || []].forEach(function (l) { l.forEach(function (t) { if (t.id === id) { t.x = p.x; t.y = p.y; } }); });
    }
    function clampAxis(v, n) { return Math.max(-n, Math.min(n, v)); }
    /** Moves a token to a square; the creature whose turn it is goes no further than its feet left (the move is clamped). */
    async function moveTokenTo(id, cell) {
      var m = combatMap();
      var t = m ? mapTokens(m).find(function (x) { return x.id === id; }) : null;
      if (!t || !canDrag(t, m)) { mapHtml = ''; drawMap(); return; }
      var from = { x: t.x, y: t.y }, to = { x: cell.x, y: cell.y };
      var cur = currentForMap();
      var limited = isMoverToken(t, cur);
      if (limited) {
        var left = feetLeft(cur);
        if (left != null) {
          var n = Math.floor(left / 5);
          if (cheb(from, to) > n) {
            if (!n) { UI().notice((isDm ? cur.name + ' has' : 'You have') + ' no movement left this turn.', 'error'); mapHtml = ''; drawMap(); return; }
            to = { x: from.x + clampAxis(to.x - from.x, n), y: from.y + clampAxis(to.y - from.y, n) };
            UI().notice((isDm ? cur.name + ' has ' : 'You have ') + left + ' ft left: the move stops there.');
          }
        }
      }
      if (to.x === from.x && to.y === from.y) { mapHtml = ''; drawMap(); return; }
      setTokenPos(m, id, to);
      mapHtml = ''; drawMap();
      var r = await D().moveToken(m.id, id, to.x, to.y);
      if (!alive) return;
      if (!r.ok) { UI().notice(r.message, 'error'); setTokenPos(m, id, from); mapHtml = ''; drawMap(); loadMaps(); return; }
      if (limited) {
        if (isDm) observeMover();
        else { var inf = turnInfo(); localMove.used = (inf ? inf.moved : 0) + cheb(from, to) * 5; draw(); }
      }
      loadMaps();
    }
    function boardCell(ev) {
      var m = combatMap();
      var b = host.querySelector('#cf-board').getBoundingClientRect();
      var x = Math.floor((ev.clientX - b.left) / b.width * m.grid.cols), y = Math.floor((ev.clientY - b.top) / b.height * m.grid.rows);
      return { x: Math.max(0, Math.min(m.grid.cols - 1, x)), y: Math.max(0, Math.min(m.grid.rows - 1, y)) };
    }
    mapEl.addEventListener('pointerdown', function (ev) {
      var el = ev.target.closest('.mp-token.is-movable');
      if (!el) return;
      mapDrag = { el: el, id: el.getAttribute('data-token'), moved: false, start: { x: ev.clientX, y: ev.clientY } };
      try { el.setPointerCapture(ev.pointerId); } catch (e) { /* synthetic events */ }
      ev.preventDefault();
      el.classList.add('is-dragging');
    });
    mapEl.addEventListener('pointermove', function (ev) {
      if (!mapDrag) return;
      if (Math.abs(ev.clientX - mapDrag.start.x) + Math.abs(ev.clientY - mapDrag.start.y) > 4) mapDrag.moved = true;
      var b = host.querySelector('#cf-board').getBoundingClientRect();
      mapDrag.el.style.left = Math.max(0, Math.min(100, (ev.clientX - b.left) / b.width * 100)) + '%';
      mapDrag.el.style.top = Math.max(0, Math.min(100, (ev.clientY - b.top) / b.height * 100)) + '%';
    });
    function endDrag(ev, cancel) {
      var d = mapDrag;
      if (!d) return;
      mapDrag = null;
      d.el.classList.remove('is-dragging');
      if (cancel || !d.moved || !combatMap()) { mapHtml = ''; drawMap(); return; }
      moveTokenTo(d.id, boardCell(ev));
    }
    mapEl.addEventListener('pointerup', function (ev) { endDrag(ev, false); });
    mapEl.addEventListener('pointercancel', function (ev) { endDrag(ev, true); });
    // Arrow keys move a focused token one square (the same limits as dragging).
    mapEl.addEventListener('keydown', function (ev) {
      var el = ev.target.closest && ev.target.closest('.mp-token.is-movable');
      var d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[ev.key];
      if (!el || !d) return;
      ev.preventDefault();
      var m = combatMap();
      var t = m && mapTokens(m).find(function (x) { return x.id === el.getAttribute('data-token'); });
      if (!t) return;
      moveTokenTo(t.id, { x: Math.max(0, Math.min(m.grid.cols - 1, t.x + d[0])), y: Math.max(0, Math.min(m.grid.rows - 1, t.y + d[1])) });
    });

    // ---- Foggy Assist / Full Auto ---------------------------------------------------------------------------------
    function maybeAuto() {
      if (!isDm || archived || !enc || enc.status !== 'active' || enc.paused || !X()) return;
      var cur = M().currentCombatant(enc);
      var k = X().turnKey(enc);
      var mode = effectiveMode();
      // Full Auto: Legendary Actions due after the turn that just ended come first (also before a character's turn).
      if (mode === 'auto' && !autoRun && enc.legendDue && enc.legendDue.key === k && !(enc.turnReport && enc.turnReport.key === k)) {
        var lr = autoRun = { key: k, id: null, legend: true, stop: false, status: 'Legendary Actions…' };
        setTimeout(function () { runAuto(lr); }, 700);
        setTimeout(draw, 0);
        return;
      }
      if (!cur || cur.kind === 'pc') return;
      if (mode === 'assist') {
        if (foggyOk && assistFor !== k && !flow && !(advice && advice.forId === cur.id)) { assistFor = k; askFoggy(cur); }
        return;
      }
      if (mode !== 'auto' || autoRun || M().wasPlayed(enc, k) || (enc.turnReport && enc.turnReport.key === k)) return;
      var ar = autoRun = { key: k, id: cur.id, stop: false, status: 'Auto will play ' + cur.name + '\'s turn…' };
      setTimeout(function () { runAuto(ar); }, 1200); // a moment to press Stop before anything happens
      setTimeout(draw, 0);
    }
    /**
     * Plays one monster turn (Full Auto, or "Run turn" when run.manual). The turn is recorded as played (enc.autoPlayed)
     * before anything happens, and also when the DM stops it during the countdown, so it is never played twice. Undo
     * right after it reverts exactly that turn ("Full Auto: <name>'s turn") without it being played again.
     */
    async function runAuto(run) {
      run = run || autoRun;
      if (!alive || !run || run !== autoRun) return; // a run that was stopped and replaced never starts late
      if (run.stop || !enc || X().turnKey(enc) !== run.key || enc.status !== 'active' || enc.paused || (!run.manual && effectiveMode() !== 'auto')) {
        // Stopped during the countdown: the DM plays this turn, so Full Auto doesn't start it again.
        if (run.stop && !run.legend && enc && X().turnKey(enc) === run.key) { M().markPlayed(enc, run.key); persist(); }
        if (run.stop && !run.legend) idleStop = run.key; // nothing was played: no red Next turn until the DM acts
        autoRun = null; draw(); return;
      }
      if (run.legend) { await runLegendary(run); return; }
      var cur = M().find(enc, run.id);
      if (!cur || cur.removed) { autoRun = null; draw(); return; }
      run.started = true;
      // One Undo reverts exactly this turn (and says so); the turn stays played, so it isn't played again by itself.
      undoStack.push({ enc: M().clone(enc), label: 'Auto: ' + cur.name + '\'s turn' });
      if (undoStack.length > 25) undoStack.shift();
      M().markPlayed(enc, run.key); // claimed before anything happens: this turn is never played twice (also after a reload)
      // Saved while it plays: after a reload (or on another DM device) it shows what was done before the page closed.
      enc.turnReport = { key: run.key, name: cur.name, lines: [], kinds: [], running: true, steps: [] };
      persist();
      var acts = actionsOf(cur);
      // Recharge is rolled once per turn: not again when it was rolled as the turn began ("Run turn" in Manual).
      if (enc.rechargeFor !== run.key) { enc.rechargeFor = run.key; X().startOfTurn(enc, cur, acts).forEach(function (l) { M().log(enc, l); }); }
      // Full Auto is the local rules engine only (free core, 2026-12-22): it never asks Foggy, so it never spends credits.
      var endRun = function () { if (enc && enc.turnReport && enc.turnReport.running && enc.turnReport.key === run.key) delete enc.turnReport; autoRun = null; draw(); persist(); };
      if (run.stop) {
        M().log(enc, '🤖 Stopped by the Dungeon Master before ' + cur.name + ' acted.');
        if (enc.turnReport && enc.turnReport.running && enc.turnReport.key === run.key) delete enc.turnReport;
        if (X().turnKey(enc) === run.key) enc.turnReport = stoppedReport(run.key, cur.name, []);
        idleStop = run.key;
        autoRun = null; draw(); persist(); return;
      }
      var entry = monsterEntry(cur);
      var pos = positionsNow();
      var sp = speedNow(cur, null);
      var p;
      try { p = X().plan({ enc: enc, actor: cur, actions: acts, entry: entry, advice: null, saveBonus: saveBonus, defensesOf: defensesOf, positions: pos, speedFt: sp ? sp.ft : null }); }
      catch (err) { p = { ok: false, reason: 'Auto couldn\'t read ' + cur.name + '\'s stat block.' }; }
      if (!p.ok) {
        M().log(enc, '🤖 ' + p.reason + ' Over to you.');
        UI().notice(p.reason + ' Over to you.', 'error');
        endRun(); return;
      }
      run.status = 'Auto is playing ' + cur.name + '\'s turn…'; draw();
      // It stops between steps when the DM presses Stop or Next, pauses the fight, or the page closes.
      var encAt = enc; // the fight this turn is played on: an Undo or a reload replaces it, and nothing is written there
      var here = function () { return alive && enc === encAt && X().turnKey(enc) === run.key && enc.status === 'active' && !enc.paused; };
      var res;
      try {
        res = await X().execute({ enc: enc, actor: cur, plan: p, M: M(), dice: global.FogDice, saveBonus: saveBonus, defensesOf: defensesOf, reactionsOf: pcReactions, conditionNames: conditions, entry: entry, positions: pos, speedFt: sp ? sp.ft : null,
          shouldStop: function () { return run.stop || !here(); },
          onStep: function (t) { var tr = enc && enc.turnReport; if (tr && tr.running && tr.key === run.key) tr.steps.push(String(t).slice(0, 300)); draw(); persist(); }, delayMs: 900 });
      } catch (err) {
        res = { ok: false, stopped: true, summary: [] };
        M().log(enc, '🤖 Auto stopped on ' + cur.name + '\'s turn at an ability it couldn\'t read, so the rest of the turn is yours.');
        UI().notice('Auto stopped on ' + cur.name + '\'s turn, so the rest of the turn is yours.', 'error');
      }
      if (!alive) return;
      if (enc !== encAt) { if (autoRun === run) autoRun = null; draw(); return; } // replaced while it played: no report on it
      if (enc.turnReport && enc.turnReport.running && enc.turnReport.key === run.key) delete enc.turnReport;
      // The turn waits on a short report (who acted, on whom, how much) with one Continue, instead of passing unseen.
      // A stopped turn gets one too: what was done before the stop, and the rest of the turn is the DM's.
      if (X().turnKey(enc) === run.key) {
        if (res.stopped) enc.turnReport = stoppedReport(run.key, cur.name, res.summary || []);
        else enc.turnReport = { key: X().turnKey(enc), name: cur.name, lines: res.summary || [], kinds: (res.summary && res.summary.kinds) || [] };
        if (res.stopped && /^Stopped before /.test(enc.turnReport.head || '')) idleStop = run.key; // stopped before its first step: nothing was played
      }
      autoRun = null;
      actorId = null;
      draw(); persist();
      checkOutcome();
    }
    /** The report of a turn the DM stopped: "Stopped after: …" with what was done (summary lines), or nothing done yet. */
    function stoppedReport(key, name, summary) {
      var kinds = (summary && summary.kinds) || [];
      // the steps by name ("Scimitar on Brienne"); what each did is in the report's list
      var done = (summary || []).filter(function (l, i) { return kinds[i] !== 'note' && kinds[i] !== 'hp'; })
        .map(function (l) { return String(l).split(':')[0].trim(); }).filter(function (t, i, l) { return t && l.indexOf(t) === i; });
      var head = done.length ? 'Stopped after: ' + done.join(', ') + '.' : 'Stopped before ' + name + ' acted.';
      return { key: key, name: name, lines: (summary || []).slice(), kinds: kinds.slice(), stopped: true, head: head.slice(0, 400) };
    }
    /** Full Auto: the Legendary Actions due after the turn that just ended, one per legendary monster, then one report. */
    async function runLegendary(run) {
      var due = enc.legendDue;
      delete enc.legendDue; // claimed: played once, also after a reload
      persist();
      if (!due || due.key !== run.key) { autoRun = null; draw(); return; }
      var lines = [], kinds = [];
      var encAt = enc;
      var list = legendaryNow(due.endedId);
      for (var i = 0; i < list.length; i++) {
        if (run.stop || !alive || !enc || enc !== encAt || X().turnKey(enc) !== run.key || enc.paused || enc.status !== 'active') break;
        var c = list[i].c;
        // planned again: the one before it may have changed the fight
        var p = X().planLegendary({ enc: enc, actor: c, endedId: due.endedId, order: M().turnOrder(enc), actions: actionsOf(c), entry: monsterEntry(c), saveBonus: saveBonus, defensesOf: defensesOf, positions: positionsNow() });
        if (!p || !p.ok) continue;
        run.status = c.name + ' uses a Legendary Action…'; draw();
        var res;
        try {
          res = await X().execute({ enc: enc, actor: c, plan: p, M: M(), dice: global.FogDice, saveBonus: saveBonus, defensesOf: defensesOf, conditionNames: conditions, entry: monsterEntry(c), positions: positionsNow(),
            shouldStop: function () { return run.stop || !alive || !enc || X().turnKey(enc) !== run.key || enc.paused; }, onStep: function () { draw(); persist(); }, delayMs: 700 });
        } catch (err) { res = { summary: [] }; M().log(enc, '🤖 ' + c.name + '\'s Legendary Action couldn\'t be played.'); }
        var sk = (res.summary && res.summary.kinds) || [];
        (res.summary || []).forEach(function (l, j) { lines.push(sk[j] === 'legendary' ? c.name + ': ' + l : l); kinds.push(sk[j] || 'note'); });
      }
      if (!alive) return;
      if (lines.length && enc && enc === encAt && X().turnKey(enc) === run.key) enc.turnReport = { key: run.key, name: 'Legendary Actions', lines: lines, kinds: kinds, legendary: true };
      autoRun = null;
      draw(); persist();
      checkOutcome();
    }
    /**
     * The rules engine plays this one monster turn, then the report card (no AI). Its "Run turn" button was removed on
     * 2026-12-27 (owner: Manual, Auto and Foggy instead), so nothing on the page calls it now; it is kept, with its
     * press guard (ONCE / SETTLES 'run-turn') and the "already took this turn" check, for a later one-turn control.
     */
    async function runTurn(id) {
      var cur = M().currentCombatant(enc);
      if (!cur || cur.id !== id || cur.kind === 'pc' || autoRun || !X()) return;
      var k = X().turnKey(enc);
      if (enc.turnReport && enc.turnReport.key === k) { draw(); return; } // already played: its report is on screen
      if (M().wasPlayed(enc, k) && idleStop !== k && !(await UI().confirm({ title: cur.name + ' already took this turn', message: 'Play it again?', confirmLabel: 'Play again' }))) return;
      if (!enc || X().turnKey(enc) !== k || autoRun) return; // the fight moved on while the question was open
      var mr = autoRun = { key: k, id: cur.id, stop: false, manual: true, status: 'Playing ' + cur.name + '\'s turn…' };
      draw();
      runAuto(mr);
    }
    async function askFoggy(c2) {
      advice = { forId: c2.id, loading: true };
      draw();
      var r2 = await global.FogFoggy.combatAdvice({ campaignId: ctx.id, state: combatStateFor(c2), question: '' });
      if (!alive) return;
      if (!r2.ok && r2.code === 'dm_pro') foggyPro = false; // the server's answer wins over what this page read
      advice = r2.ok ? Object.assign({ forId: c2.id }, r2.result || {}) : { forId: c2.id, error: r2.message, upgrade: r2.code === 'dm_pro' };
      if (advice.targetIds == null) advice.targetIds = [];
      // Foggy Assist: the suggestion is picked in the steps (action and target); nothing happens until the DM rolls.
      var cur2 = actorNow();
      if (isDm && advice.action && !advice.error && effectiveMode() === 'assist' && !flow && cur2 && cur2.id === c2.id) {
        var act2 = actionsOf(c2).find(function (x) { return x.name === advice.action && x.type !== 'text'; });
        if (act2) { startFlow(c2, act2, advice.targetIds.filter(function (id) { return validTarget(c2, id); })); presetRollMode(); advice.prefilled = true; }
      }
      draw();
    }

    /** The finished fight goes into the active session's record (Logbook), once per encounter. */
    /** The battle as the players saw it, for the Logbook: who fought, who fell, and the big moments from the log. */
    function battleStory(e) {
      var shown = e.combatants.filter(function (c) { return !c.removed && !c.hidden; });
      var hidden = e.combatants.filter(function (c) { return c.hidden && !c.removed; }).map(function (c) { return c.name; });
      var party = shown.filter(function (c) { return c.kind === 'pc'; });
      var foes = shown.filter(function (c) { return c.kind !== 'pc'; });
      // "Goblin Warrior 1", "Goblin Warrior 2" → "Goblin Warrior (×2)"
      var grouped = function (cs) {
        var n = {}, order = [];
        cs.forEach(function (c) { var base = c.kind === 'pc' ? c.name : c.name.replace(/\s+\d+$/, ''); if (!n[base]) { n[base] = 0; order.push(base); } n[base]++; });
        return order.map(function (b) { return n[b] > 1 ? b + ' (×' + n[b] + ')' : b; });
      };
      var fell = grouped(foes.filter(function (c) { return M().isDefeated(c); }));
      var standing = grouped(foes.filter(function (c) { return !M().isDefeated(c); }));
      var list = function (l) { return l.length < 2 ? l.join('') : l.slice(0, -1).join(', ') + ' and ' + l[l.length - 1]; };
      var BIG = /critical hit|natural 1\b|drops to 0 Hit Points|is defeated|stabiliz|dies\b|is dead|regains consciousness|Legendary Resistance/i;
      var moments = e.log.filter(function (l) { return BIG.test(l.text) && !hidden.some(function (n) { return l.text.indexOf(n) >= 0; }); })
        .map(function (l) { return '• Round ' + l.round + ': ' + l.text; });
      if (moments.length > 12) moments = moments.slice(0, 4).concat(['• …'], moments.slice(-7));
      var paras = [];
      paras.push(list(party.map(function (c) { return c.name; })) + (party.length ? ' fought ' : 'A fight against ') + (foes.length ? list(grouped(foes)) : 'their foes') + ' for ' + e.round + ' round' + (e.round === 1 ? '' : 's') + '.');
      if (fell.length || standing.length) paras.push((fell.length ? 'Fell: ' + list(fell) + '.' : '') + (standing.length ? (fell.length ? ' ' : '') + 'Still standing at the end: ' + list(standing) + '.' : ''));
      var hurt = party.map(function (c) { return c.name + ' ' + c.hp + '/' + c.hpMax + ' HP' + (c.hp <= 0 ? (c.dead ? ' · dead' : ' · down') : ''); });
      if (hurt.length) paras.push('The party after the fight: ' + hurt.join(', ') + '.');
      var res = e.result;
      if (res && res.saved) paras.push(res.outcome === 'victory' ? 'Victory.' + (res.xp ? ' ' + res.xp + ' XP' + (res.survivors.length ? ' (' + res.each + ' each)' : '') + '.' : '') + (res.items ? ' Loot: ' + res.items.replace(/\s+/g, ' ') : '')
        : res.outcome === 'defeat' ? 'The party fell.' : (res.xp ? res.xp + ' XP' + (res.survivors.length ? ' (' + res.each + ' each)' : '') + '.' : '') + (res.items ? ' Loot: ' + res.items.replace(/\s+/g, ' ') : ''));
      if (moments.length) paras.push('The big moments:\n' + moments.join('\n'));
      return { title: e.name && e.name !== 'Encounter' ? e.name : 'Battle: ' + (foes.length ? list(grouped(foes).slice(0, 3)) : 'a fight'), content: paras.join('\n\n').slice(0, 4000) };
    }

    async function recordResult() {
      if (!D().listSessions || !enc) return;
      var ses = await D().listSessions(ctx.id);
      var active = ses.ok ? ses.sessions.find(function (s) { return s.status === 'active'; }) : null;
      // The battle goes into the Logbook as a draft by itself (with or without a session); the DM publishes it or deletes it.
      var bm = null;
      if (ctx.isDm && D().saveMemory) {
        var story = battleStory(enc);
        bm = await D().saveMemory(ctx.id, { kind: 'battle', title: story.title, content: story.content, occurredOn: new Date().toISOString().slice(0, 10), subject: '', imagePath: null, visibility: 'players', status: 'draft', sessionId: active ? active.id : undefined });
        if (alive) UI().notice(bm.ok ? 'The battle was written into the Logbook as a draft.' : 'The battle couldn\'t be written into the Logbook: ' + bm.message, bm.ok ? undefined : 'error');
      }
      if (!active) return;
      if (!enc.key) { enc.key = 'cb' + Date.now().toString(36); persist(); }
      // The session row is readable by the players: only what they saw goes there (no hidden creatures, no DM log).
      var shown = enc.combatants.filter(function (c) { return !c.removed && !c.hidden; });
      var result = {
        combatKey: enc.key, encounterId: enc.source ? enc.source.encounterId : null, adventureId: enc.source ? enc.source.adventureId : null, title: enc.name, rounds: enc.round,
        defeated: shown.filter(function (c) { return M().isDefeated(c); }).map(function (c) { return c.name; }),
        survivors: shown.filter(function (c) { return c.kind !== 'pc' && !M().isDefeated(c); }).map(function (c) { return c.name; }),
        party: shown.filter(function (c) { return c.kind === 'pc'; }).map(function (c) { return { name: c.name, hp: c.hp, hpMax: c.hpMax }; }),
        memoryId: bm && bm.ok ? bm.memory.id : null,   // its battle in the Logbook (the session recap tells it once)
      };
      if (enc.result && enc.result.saved) result.rewards = { outcome: enc.result.outcome, xp: enc.result.xp || 0, each: enc.result.each || 0, items: enc.result.items || '' };
      var u = await D().updateSession(active.id, { result: result });
      // The full picture (hidden creatures, the end of the log) goes into the DM-only session notes. A failure there is
      // said (the result itself is already in the session), never swallowed.
      var notesProblem = '';
      if (u.ok && D().getSessionNotes) {
        var nt = await D().getSessionNotes(active.id);
        if (!nt.ok) notesProblem = nt.message || 'the DM notes could not be read';
        else {
          var det = nt.notes.details || {};
          det.combat = det.combat || {};
          det.combat[enc.key] = { title: enc.name, hidden: enc.combatants.filter(function (c) { return c.hidden && !c.removed; }).map(function (c) { return c.name + (M().isDefeated(c) ? ' (defeated)' : ''); }), log: enc.log.slice(-12).map(function (l) { return l.text; }) };
          var keys = Object.keys(det.combat);
          if (keys.length > 20) delete det.combat[keys[0]];
          var sv = await D().saveSessionNotes(ctx.id, active.id, nt.notes.notes, det);
          if (!sv || !sv.ok) notesProblem = (sv && sv.message) || 'the DM notes could not be saved';
        }
      }
      if (!alive) return;
      if (!u.ok) UI().notice('The result couldn\'t be added to the session: ' + u.message, 'error');
      else if (notesProblem) UI().notice('The result was added to session ' + active.number + ' in the Logbook, but the hidden creatures and the log weren\'t saved to your DM notes: ' + notesProblem, 'error');
      else UI().notice('The result was added to session ' + active.number + ' in the Logbook.');
    }

    async function load() {
      var res = await Sess().load(ctx);
      if (!alive) return;
      if (!res.ok) { loadError = res.message; draw(); return; }
      loadError = null;
      enc = res.encounter;
      version = res.version;
      encLoaded = true;
      saveState = { status: 'idle' };
      if (flow && enc && !enc.combatants.some(function (c) { return c.id === flow.attackerId; })) flow = null;
      draw();
      if (isDm && enc && enc.status === 'ended') loadLoot();
      if (isDm) observeMover();
      autoSetup();
    }
    async function loadRequests() {
      if (!D().listCombatRequests) return;
      var r = await D().listCombatRequests(ctx.id, isDm ? ['pending'] : null);
      if (!alive || !r.ok) return;
      requests = r.requests;
      draw();
      handleSpecial();
    }

    // ---- applying -----------------------------------------------------------------------------------------------
    function applyFlow(endTurn) {
      var f = flow, a = f.action;
      var attacker = M().find(enc, f.attackerId);
      if (!mayPlay(f.attackerId)) { flow = null; draw(); return; }
      if (!attacker || !f.targets.length) { UI().notice('Choose a target first.', 'error'); return; }
      var lastRef = enc.log[enc.log.length - 1];
      var hints = [];
      mutate(function () {
        if (a.group === 'legendary') { var lu = spendLegendary(attacker, a); if (!lu.ok) return lu; }
        if (a.recharge && /Recharge/i.test(a.recharge)) { enc.recharge = enc.recharge || {}; enc.recharge[attacker.id] = enc.recharge[attacker.id] || {}; enc.recharge[attacker.id][a.id] = 'spent'; }
        f.targets.forEach(function (id) {
          var t = M().find(enc, id);
          if (!t) return;
          var part, crit = false, react = { used: false, text: '' };
          if (a.type === 'attack') {
            var r = A().resolveAttack({ action: a, d20: f.d20, mode: f.rollMode, ac: acNow(t) });
            if (f.hit[id] && f.perTarget[id] == null) { react = monsterReaction(t, a, r.total, r.nat, hints); if (react.used) f.hit[id] = false; }
          }
          var amount = amountFor(id);
          if (a.type === 'attack') {
            crit = !!(r.crit && f.hit[id]);
            part = attacker.name + ' attacks ' + t.name + ' with ' + a.name + ': ' + r.total + (t.ac != null ? ' vs AC ' + acNow(t) : '') + ' — ' + (f.hit[id] ? (r.crit ? 'critical hit' : 'hit') : 'miss') + (f.hit[id] && amount ? ', ' + amount + ' ' + dmgTypes(a) + ' damage' : '') + '.' + (react.used ? ' ' + react.text : '');
          } else {
            var ok = f.saves[id] >= a.dc;
            part = t.name + ' ' + (ok ? 'succeeds' : 'fails') + ' on a DC ' + a.dc + ' ' + a.abilityName + ' save (' + f.saves[id] + ') against ' + attacker.name + '\'s ' + a.name + (amount ? ': ' + amount + ' ' + dmgTypes(a) + ' damage' : '') + '.';
          }
          var dn = f.perTarget[id] != null ? '' : defenseFor(id).note;
          if (dn && amount !== rawAmountFor(id)) part = part.replace(/\.$/, '') + ' (' + dn + ').';
          M().log(enc, part);
          if (amount > 0) M().damage(enc, id, amount, { crit: crit });
          if (crit) announce('fod:combat-crit'); // Supporter battle effects (fod-perks.js)
          if (f.applyCond && affected(id)) {
            var def = defensesOf(t);
            flowConditions().forEach(function (cn) {
              if (def && def.condImmune.indexOf(cn) >= 0) { M().log(enc, t.name + ' is immune to ' + cn + '.'); return; }
              if (t.conditions.indexOf(cn) < 0) { M().toggleCondition(enc, id, cn, conditions); M().log(enc, t.name + ' has the ' + cn + ' condition from ' + a.name + '.'); }
            });
          }
        });
        lastResult = { key: turnKey(), actionId: a.id, lines: linesSince(lastRef) };
        markAction(attacker, a);
        // The same action stays picked, at the same targets, for a second attack (Multiattack); not after a recharge or Legendary use.
        var again = !endTurn && !a.recharge && a.group !== 'legendary' ? f.targets.filter(function (id) { return validTarget(attacker, id); }) : [];
        flow = null;
        if (again.length) { startFlow(attacker, a, again); presetRollMode(); }
        if (endTurn && enc.status === 'active' && enc.turnId === attacker.id) { M().advanceTurn(enc); turnStarted(attacker.id); actorId = null; }
        return { ok: true };
      }, null, { pass: !endTurn });
      hints.forEach(function (h) { UI().notice(h); });
    }
    /** Legendary Action uses (stored on the combatant from its first use for encounters made before they were tracked). */
    function spendLegendary(c, a) {
      if (!c.legendary) { var lg = legendaryOf(c); if (!lg) return { ok: true }; c.legendary = { max: lg.max, left: lg.left }; }
      var r = M().useLegendary(enc, c.id, a.cost || 1);
      if (r.ok) M().log(enc, c.name + ' uses a Legendary Action: ' + a.name + ', ' + c.legendary.left + ' of ' + c.legendary.max + ' left this round.');
      return r;
    }
    /**
     * A new turn began (Next turn, Apply and end turn): monsters roll their recharges, unless Full Auto plays the turn.
     * endedId: the creature whose turn just ended. In Full Auto, a legendary monster may then use a Legendary Action
     * (enc.legendDue, played by maybeAuto before the new turn; saved so a reload plays it once).
     */
    function turnStarted(endedId) {
      var cur = M().currentCombatant(enc);
      if (endedId && X() && X().planLegendary && effectiveMode() === 'auto' && enc.status === 'active') {
        var due = legendaryNow(endedId);
        if (due.length) enc.legendDue = { key: X().turnKey(enc), endedId: endedId }; else delete enc.legendDue;
      } else delete enc.legendDue;
      if (!cur || cur.kind === 'pc' || !X() || effectiveMode() === 'auto') return;
      enc.rechargeFor = X().turnKey(enc); // rolled once: "Run turn" on this turn doesn't roll it again
      X().startOfTurn(enc, cur, actionsOf(cur)).forEach(function (l) { M().log(enc, l); });
    }
    /** The legendary monsters that would use a Legendary Action now (after endedId's turn), with their plans. */
    function legendaryNow(endedId) {
      var order = M().turnOrder(enc);
      var out = [];
      enc.combatants.forEach(function (c) {
        // not the creature whose turn just started: its uses came back at the start of its turn
        if (c.kind === 'pc' || c.removed || c.id === endedId || c.id === enc.turnId || playerRuns(c)) return;
        if (!c.legendary && legendaryOf(c)) { var lg0 = legendaryOf(c); c.legendary = { max: lg0.max, left: lg0.left }; }
        if (!c.legendary || c.legendary.left < 1) return;
        var p = X().planLegendary({ enc: enc, actor: c, endedId: endedId, order: order, actions: actionsOf(c), entry: monsterEntry(c), saveBonus: saveBonus, defensesOf: defensesOf, positions: positionsNow() });
        if (p && p.ok) out.push({ c: c, plan: p });
      });
      return out;
    }
    function applyManual(endTurn) {
      var f = flow, m = f.manual;
      if (!mayPlay(f.attackerId)) { flow = null; draw(); return; }
      var attacker = M().find(enc, f.attackerId);
      var action = f.actionId ? actionsOf(attacker).find(function (x) { return x.id === f.actionId; }) : null;
      var name = action ? action.name : (m.name.trim() || 'an action');
      var amount = parseInt(m.amount, 10);
      var lastRef = enc.log[enc.log.length - 1];
      mutate(function () {
        M().log(enc, attacker.name + ' uses ' + name + (f.targets.length ? ' on ' + f.targets.map(nameOf).join(', ') : '') + (m.rollText ? ' (' + m.rollText + ')' : '') + (m.note ? ' — ' + m.note : '') + '.');
        f.targets.forEach(function (id) {
          if (amount > 0) M().damage(enc, id, amount);
          var t = M().find(enc, id);
          if (m.condition && t && t.conditions.indexOf(m.condition) < 0) M().toggleCondition(enc, id, m.condition, conditions);
        });
        lastResult = { key: turnKey(), actionId: null, lines: linesSince(lastRef) };
        markAction(attacker, action || null);
        flow = null;
        if (endTurn && enc.status === 'active' && enc.turnId === attacker.id) { M().advanceTurn(enc); turnStarted(attacker.id); actorId = null; }
        return { ok: true };
      }, null, { pass: !endTurn });
    }
    async function sendRequest(manual) {
      var f = flow;
      var me = M().find ? enc.combatants.find(function (c) { return c.id === f.attackerId; }) : null;
      if (!me || !f.targets.length) { UI().notice('Choose a target first.', 'error'); return; }
      if (!myTurnNow(me)) { flow = null; UI().notice('Wait for your turn.', 'error'); draw(); return; } // the server refuses it too
      var a = f.action;
      var payload;
      if (manual) {
        var act = f.actionId ? actionsOf(me).find(function (x) { return x.id === f.actionId; }) : null;
        payload = { name: act ? act.name : (f.manual.name.trim() || 'Action'), note: [f.manual.rollText, f.manual.note].filter(Boolean).join(' — ').slice(0, 300), damage: f.manual.amount === '' ? null : Number(f.manual.amount) };
      } else {
        var r = a.type === 'attack' ? A().resolveAttack({ action: a, d20: f.d20, mode: f.rollMode }) : null;
        payload = { name: a.name, type: a.type, bonus: a.bonus, d20: f.d20.join('/'), mode: f.rollMode, attackTotal: r ? r.total : null, crit: r ? r.crit : false, damage: f.damage, damageText: f.damageText, damageType: dmgTypes(a) };
      }
      var res = await D().submitCombatRequest(ctx.id, { clientKey: f.key || (f.key = key()), attackerId: me.id, targetIds: f.targets, action: payload });
      if (!alive) return;
      if (!res.ok) { UI().notice(res.message, 'error'); return; }
      lastResult = { key: turnKey(), actionId: null, lines: ['Sent to the Dungeon Master: ' + payload.name + ' → ' + f.targets.map(nameOf).join(', ') + (payload.attackTotal != null ? ', ' + payload.attackTotal + ' to hit' + (payload.crit ? ', critical hit' : '') : '') + (payload.damage != null ? ', ' + payload.damage + ' damage' : '') + ', for the DM to apply.'] };
      flow = null;
      UI().notice('Sent to the Dungeon Master.');
      loadRequests();
    }
    async function applyRequest(id) {
      var r = requests.find(function (x) { return x.id === id; });
      var li = host.querySelector('[data-req="' + id + '"]');
      if (!r || !li) return;
      var picks = r.targetIds.map(function (t) {
        var hitSel = li.querySelector('[data-req-hit="' + t + '"]');
        var dmgIn = li.querySelector('[data-req-dmg="' + t + '"]');
        return { id: t, hit: hitSel ? hitSel.value === '1' : true, dmg: dmgIn ? Math.max(0, parseInt(dmgIn.value, 10) || 0) : 0 };
      });
      var d = await D().decideCombatRequest(id, 'applied');
      if (!alive) return;
      if (!d.ok) { UI().notice(d.message, 'error'); return; }
      if (d.status !== 'applied') { UI().notice('That request was already answered.'); loadRequests(); return; }
      var hints = [];
      mutate(function () {
        var a = r.action || {};
        var src = M().find(enc, r.attackerId);
        var srcAct = src ? actionsOf(src).find(function (x) { return x.name === a.name; }) : null;
        picks.forEach(function (p) {
          var t = M().find(enc, p.id);
          if (!t) return;
          var react = p.hit && a.type === 'attack' ? monsterReaction(t, srcAct || a, a.attackTotal, a.crit ? 20 : null, hints) : { used: false, text: '' };
          if (react.used) p.hit = false;
          M().log(enc, nameOf(r.attackerId) + ' → ' + t.name + ' with ' + (a.name || 'an attack') + (a.attackTotal != null ? ': ' + a.attackTotal + (t.ac != null ? ' vs AC ' + acNow(t) : '') : '') + ' — ' + (p.hit ? (a.crit ? 'critical hit' : 'hit') : 'miss') + (p.hit && p.dmg ? ', ' + p.dmg + (a.damageType ? ' ' + a.damageType : '') + ' damage' : '') + ', sent by the player.' + (react.used ? ' ' + react.text : ''));
          if (p.hit && p.dmg > 0) M().damage(enc, p.id, p.dmg, { crit: !!a.crit });
          if (p.hit && a.crit) announce('fod:combat-crit');
        });
        var who = M().find(enc, r.attackerId);
        if (who) markAction(who, actionsOf(who).find(function (x) { return x.name === a.name; }) || null);
        requests = requests.filter(function (x) { return x.id !== id; });
        return { ok: true };
      }, null, { pass: true });
      hints.forEach(function (h) { UI().notice(h); });
    }

    function combatStateFor(c) {
      var acts = actionsOf(c).map(function (a) { return { name: a.name, text: a.text.slice(0, 700) }; });
      var others = enc.combatants.filter(function (o) { return o.id !== c.id && !o.removed; }).map(function (o) {
        return { id: o.id, name: o.name, kind: o.kind, health: isDm ? (M().isDefeated(o) ? 'defeated' : M().bloodied(o) ? 'bloodied' : 'unhurt') + ' (' + o.hp + '/' + o.hpMax + ' HP)' : (o.kind === 'pc' ? o.hp + '/' + o.hpMax + ' HP' : o.health || ''), conditions: o.conditions, ac: isDm ? o.ac : (o.kind === 'pc' ? o.ac : null) };
      });
      return { round: enc.round, actor: { id: c.id, name: c.name, kind: c.kind, hp: isDm || c.kind === 'pc' ? c.hp : null, hpMax: isDm || c.kind === 'pc' ? c.hpMax : null, conditions: c.conditions, actions: acts }, others: others };
    }

    // ---- helpers: dialogs ----------------------------------------------------------------------------------------
    function cssEsc(v) { return global.CSS && CSS.escape ? CSS.escape(v) : String(v).replace(/"/g, '\\"'); }
    function setTemp(id, v) {
      var r = M().setTempHp(enc, id, v);
      var c = M().find(enc, id);
      if (r.ok && c) M().log(enc, c.name + (c.tempHp ? ' has ' + c.tempHp + ' Temporary Hit Points.' : ' has no Temporary Hit Points.'));
      return r;
    }
    function rulesHtml(text) {
      var R = global.FogCompendiumRender;
      if (R && R.rich) return '<div class="cw-cond-rules">' + R.rich(text) + '</div>';
      return '<div class="cw-cond-rules">' + String(text).split(/\n{2,}/).map(function (p) { return '<p>' + esc(p.replace(/_/g, '')) + '</p>'; }).join('') + '</div>';
    }
    /** A condition's rules text (SRD 5.2.1 glossary) and, for the DM, how long it lasts on this creature. */
    function condDialog(id, name) {
      var c = enc && enc.combatants.find(function (x) { return x.id === id; });
      if (!c) return;
      var text = Sess().conditionText(name) || 'No rules text found for this condition.';
      var canEdit = isDm && !archived && c.conditions.indexOf(name) >= 0;
      var left = c.condTimers && c.condTimers[name] || 0;
      var html = '<div class="cw-dialog-body cw-conddlg"><p class="cw-eyebrow">Condition · ' + esc(c.name) + '</p><h2 class="cw-dialog-title">' + esc(name) + '</h2>' + rulesHtml(text) +
        (canEdit ? '<fieldset class="cw-durations"><legend>How long it lasts on ' + esc(c.name) + '</legend><div class="cw-durations-btns">' + DURATIONS.map(function (d) {
          return '<button type="button" class="cw-mode' + (left === d[0] || (!left && !d[0]) ? ' is-on' : '') + '" data-dur="' + d[0] + '" aria-pressed="' + (left === d[0] || (!left && !d[0])) + '">' + d[1] + '</button>';
        }).join('') + '</div><p class="cw-muted cw-fine">' + (left ? left + ' round' + (left === 1 ? '' : 's') + ' left: ' : '') + 'counts down at the end of each of ' + esc(c.name) + '\'s turns and ends by itself.</p></fieldset>' : '') +
        '<div class="cw-dialog-actions">' + (canEdit ? '<button type="button" class="btn btn-secondary btn-sm" data-cond-remove>Remove ' + esc(name) + '</button>' : '') + '<button type="button" class="btn btn-primary btn-sm" data-dialog-close>Close</button></div></div>';
      var d = UI().dialog(html, { label: name });
      d.el.addEventListener('click', function (e) {
        var dur = e.target.closest('[data-dur]');
        if (dur) { var n = Number(dur.getAttribute('data-dur')); d.close(); mutate(function () { var r = M().setConditionTimer(enc, id, name, n); if (r.ok) M().log(enc, c.name + '\'s ' + name + ': ' + (n ? n + ' round' + (n === 1 ? '' : 's') : 'until removed') + '.'); return r; }); return; }
        if (e.target.closest('[data-cond-remove]')) { d.close(); mutate(function () { return M().toggleCondition(enc, id, name, conditions); }); }
      });
    }
    /** The monster's full stat block (Monsters & Spells), without leaving the fight. */
    function statblockDialog(id) {
      var c = M().find(enc, id);
      var entry = monsterEntry(c);
      if (!entry || !global.FogCompendiumRender) { UI().notice('This custom creature has no stat block.', 'error'); return; }
      var d = UI().dialog('<div class="cw-dialog-body compendium-page cw-statblock">' + global.FogCompendiumRender.monster(entry) +
        '<div class="cw-dialog-actions"><a class="btn btn-secondary btn-sm" href="#bestiary/monster/' + encodeURIComponent(entry.key) + '">Open in the Bestiary</a><button type="button" class="btn btn-primary btn-sm" data-dialog-close>Close</button></div></div>', { label: entry.name + ' stat block' });
      d.el.classList.add('cw-dialog-wide');
      d.el.addEventListener('click', function (e) { if (e.target.closest('a[href^="#"]')) d.close(); });
    }

    // ---- events -------------------------------------------------------------------------------------------------
    var rollRng = null;
    async function rollAttack() {
      var r3 = await global.FogDice.roll(flow.rollMode === 'normal' ? 'd20' : '2d20', { label: flow.action.name });
      if (!r3.ok || !alive || !flow) return false;
      flow.d20 = flow.rollMode === 'normal' ? [r3.rolls[0]] : r3.rolls.slice(0, 2);
      flow.manualD20 = false;
      flow.hit = {};
      return true;
    }
    async function rollSave(targetId, bonus) {
      var r4 = await global.FogDice.roll('d20', { label: 'Saving throw' });
      if (!r4.ok || !alive || !flow) return false;
      flow.saves[targetId] = r4.rolls[0] + (Number(bonus) || 0);
      flow.perTarget = {};
      return true;
    }
    async function rollDamage() {
      var crit = flow.action.type === 'attack' && A().resolveAttack({ action: flow.action, d20: flow.d20, mode: flow.rollMode }).crit;
      var parts = A().damageDice(flow.action, crit, flow.rollMode === 'advantage');
      var total = 0, texts = [];
      for (var i = 0; i < parts.length; i++) {
        var rr = /d/.test(parts[i]) ? await global.FogDice.roll(parts[i], { label: flow.action.name + ' damage' }) : { ok: true, total: Number(parts[i]), text: parts[i] };
        if (!rr.ok || !alive || !flow) return false;
        total += rr.total; texts.push(rr.text);
      }
      flow.damage = total; flow.damageText = texts.join(' + '); flow.perTarget = {};
      return true;
    }
    function roll(c) { var r = M().rollInitiative(c, rollRng); M().setInitiative(enc, c.id, r.total); return r; }
    /** A monster or NPC that joins a running fight rolls its initiative now (characters type the result they roll). */
    function joinFight(c) {
      if (!enc || enc.status !== 'active' || !c) return;
      var r = roll(c);
      M().log(enc, c.name + ' joins the fight with initiative ' + r.roll + ' ' + signed(c.initMod) + ' = ' + r.total + (c.kind === 'pc' ? ', which you can change in More.' : '.'));
    }
    /** Adds n of a monster, numbered after the highest number already used for it ("Goblin Warrior 3"). */
    function addMonsters(entry, n) {
      mutate(function (x) {
        var same = x.combatants.filter(function (c) { return c.ref === entry.key; });
        var top = same.reduce(function (mx, c) { var m = / (\d+)$/.exec(c.name); return Math.max(mx, m ? Number(m[1]) : 1); }, 0);
        for (var j = 0; j < n; j++) {
          var r = M().addCombatant(x, Sess().monsterCombatant(entry, n > 1 || same.length ? entry.name + ' ' + (top + j + 1) : entry.name));
          if (!r.ok) return r;
          joinFight(r.combatant);
        }
        return { ok: true };
      });
    }
    function nextTurnNow(skipped) {
      if (!isDm || archived || !enc || enc.status !== 'active') return;
      flow = null; advice = null; actorId = null; iniNote = '';
      if (autoRun) { autoRun.stop = true; autoRun.status = 'Stopping…'; } // Next during Full Auto: it stops before its next step
      var ended = enc.turnId;
      mutate(function () {
        if (skipped) M().log(enc, 'The Dungeon Master skips ' + skipped.name + '\'s turn.');
        var r = M().advanceTurn(enc);
        if (!r.ok) return r;
        M().log(enc, 'Turn: ' + r.combatant.name + '.');
        delete enc.turnReport; // a report from an earlier turn never lingers in the saved fight
        turnStarted(ended);
        return r;
      }, 'the move to the next turn');
    }

    /**
     * Next turn (the bar, the turn card, N). Online, on a player's turn, the DM doesn't end it for them: it can only be
     * skipped, after a confirmation, so a fight doesn't stall when a player is away (switching the Party to "At the table"
     * is the other way: then the DM types in that player's rolls).
     */
    var skipAsking = false;
    async function endOrSkipTurn() {
      if (!isDm || archived || !enc || enc.status !== 'active' || enc.paused || skipAsking) return;
      var cur = M().currentCombatant(enc);
      if (!cur || !playerRuns(cur)) { nextTurnNow(); return; }
      skipAsking = true;
      var ok = await UI().confirm({ title: 'Skip ' + cur.name + '\'s turn?', message: cur.name + ' plays this turn from their own screen, so skip it only when the player is away or stuck.', confirmLabel: 'Skip the turn' });
      skipAsking = false;
      if (!ok || !alive || !enc || enc.status !== 'active' || enc.turnId !== cur.id) return;
      nextTurnNow(cur);
    }
    /** Who may play this creature's action here: the DM any creature except, online, a player's character; a player only their own, on their turn. */
    function mayPlay(id) {
      var c = enc && M().find(enc, id);
      if (!c) return false;
      return isDm ? !playerRuns(c) : myTurnNow(c);
    }

    /** One action per press (clicks and the N key): false when this press must be ignored, see ONCE / SETTLES above. */
    function pressOk(a, key, detail) {
      var nowMs = Date.now();
      if (isDm && nowMs < settleUntil && !(SETTLE_FREE[a] && detail <= 1)) return false;
      if (!ONCE[a]) return true;
      if (detail > 1) return false;
      if (ONCE[a] === 1) {
        if (lastAct.k === key && nowMs - lastAct.at < 450) return false;
        lastAct = { k: key, at: nowMs };
      }
      if (SETTLES[a]) settleUntil = nowMs + 400;
      return true;
    }
    var openGuide = null; // the quick guide dialog: closed when the page is left
    host.addEventListener('click', async function (e) {
      var b = e.target.closest('[data-cb]');
      if (!b) return;
      var a = b.getAttribute('data-cb');
      var id = b.getAttribute('data-id');
      // One action per press: the second click of a double-click, a repeat within 450 ms, or a click that lands on what a
      // redraw just put under the pointer (400 ms after Next / Run turn / Continue) is ignored.
      // The repeat is keyed by action + kind + creature (the strike row: its chosen target), so Damage on one creature
      // never holds back Heal or − on another.
      var pressId = id || '';
      if (a === 'strike') { var ptg = host.querySelector(b.getAttribute('data-kind') === 'heal' ? '#cf-tgt-heal' : '#cf-tgt-dmg'); pressId = ptg ? ptg.value : ''; }
      if (!pressOk(a, a + ':' + (b.getAttribute('data-kind') || '') + ':' + pressId, e.detail || 1)) return;
      if (a === 'reload') { load(); return; }
      if (a === 'ini-note-x') { iniNote = ''; draw(); return; }
      if (a === 'cond-info') { condDialog(id, b.getAttribute('data-name')); return; }
      if (a === 'retry-save') { persist(); return; }
      // workflow (DM and players)
      if (a === 'pick-act') { pickAction(b.getAttribute('data-action')); return; }
      if (a === 'pick-target' && flow) { pickTarget(b.getAttribute('data-target')); return; }
      if (a === 'rmode' && flow) { flow.rollMode = b.getAttribute('data-mode'); flow.d20 = []; flow.hit = {}; draw(); return; }
      if (a === 'hitset' && flow) { flow.hit[b.getAttribute('data-target')] = b.getAttribute('data-v') === '1'; flow.perTarget = {}; draw(); return; }
      if (a === 'table' && flow) { flow.table = !flow.table; draw(); return; }
      if (a === 'doit' && flow) { doIt(); return; }
      // A card's "More" (the turn card's name opens it too, and brings the card into view).
      if (a === 'more' && isDm) { moreOpen[id] = !moreOpen[id]; draw(); return; }
      if (a === 'inspect' && isDm) {
        moreOpen[id] = true;
        draw();
        var ip = host.querySelector('#cf-c-' + cssEsc(id));
        if (ip && ip.scrollIntoView) ip.scrollIntoView({ block: 'center', behavior: 'smooth' });
        return;
      }
      if (a === 'sb-toggle') { if (id) sbOpen[id] = !sbOpen[id]; draw(); return; }
      if (a === 'strike' && isDm) {
        var heal = b.getAttribute('data-kind') === 'heal';
        var amtEl = host.querySelector('#cf-amt'), tgtEl = host.querySelector(heal ? '#cf-tgt-heal' : '#cf-tgt-dmg');
        var amt = amtEl && amtEl.value.trim() ? amtEl.value.trim() : '1';
        var tid = tgtEl ? tgtEl.value : null;
        if (!tid) return;
        var by = strikeKeep.forId;
        if (!heal && by && tid !== by) lastHit[by] = tid; // its next Damage starts at the same creature while it stands
        strikeKeep = { forId: null, amt: '', tgt: null, healTgt: null }; // the amount empties; the targets start from their defaults
        mutate(function () { return heal ? M().heal(enc, tid, amt) : M().damage(enc, tid, amt); });
        return;
      }
      if (a === 'run-turn' && isDm) { runTurn(id); return; }
      // A stopped Full Auto turn: the report goes away and the turn stays (it is not played again by itself).
      if (a === 'report-stay' && isDm) { delete enc.turnReport; draw(); persist(); return; }
      if (a === 'report-go' && isDm) {
        var wasLegend = !!(enc.turnReport && enc.turnReport.legendary);
        delete enc.turnReport;
        if (wasLegend) { draw(); persist(); return; } // the turn that was starting goes on (Full Auto plays it if it is a monster's)
        var curR = M().currentCombatant(enc);
        if (curR && enc.status === 'active' && !enc.paused && !M().outcome(enc)) nextTurnNow(false); else { draw(); persist(); }
        return;
      }
      if (a === 'goto-turn') { var gt = host.querySelector('#cf-turn'); if (gt && gt.scrollIntoView) gt.scrollIntoView({ block: 'start', behavior: 'smooth' }); return; }
      if (a === 'add-close') { addOpen = false; draw(); return; }
      if (a === 'add-open') { addOpen = !addOpen; draw(); if (!addOpen) return; var am = host.querySelector('#cf-addmid'); if (am && am.scrollIntoView) am.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); var sr = host.querySelector('#cb-search'); if (sr) sr.focus(); return; }
      if (a === 'map-toggle') { setMapOpen(!mapOpen); return; }
      if (a === 'act-as' && isDm && !playerRuns(M().find(enc, id))) { actorId = id; flow = null; advice = null; moreOpen[id] = false; draw(); var tc = host.querySelector('#cf-turn'); if (tc && tc.scrollIntoView) tc.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); return; }
      if (a === 'act-done') { actorId = null; flow = null; draw(); return; }
      if (a === 'manual') { var c1 = enc.combatants.find(function (x) { return x.id === id; }); if (c1 && mayPlay(c1.id)) { startFlow(c1, null, []); draw(); } return; }
      if (a === 'flow-cancel') { flow = null; draw(); return; }
      if (a === 'dismiss-advice') { advice = null; draw(); return; }
      if (a === 'ask-foggy') {
        var c2 = enc.combatants.find(function (x) { return x.id === id; });
        if (c2 && isDm && !playerRuns(c2)) await askFoggy(c2);
        return;
      }
      if (a === 'dice-toggle') { var wasOpen = diceOpen; setDiceOpen(!diceOpen); if (wasOpen) { var db = host.querySelector('.cf-dock-dice'); if (db) db.focus({ preventScroll: true }); } return; }
      if (a === 'auto-stop') {
        if (autoRun && isDm && !autoRun.legend && !autoRun.started && enc && X().turnKey(enc) === autoRun.key) {
          // Stopped during the countdown: nothing was played; the turn is the DM's and Full Auto won't start it again.
          var sc = M().find(enc, autoRun.id);
          M().markPlayed(enc, autoRun.key);
          idleStop = autoRun.key;
          M().log(enc, '🤖 Stopped by the Dungeon Master before ' + (sc ? sc.name : 'the creature') + ' acted.');
          autoRun = null;
          draw(); persist();
          return;
        }
        if (autoRun) { autoRun.stop = true; autoRun.status = 'Stopping…'; }
        draw(); return;
      }
      if (a === 'enc-music' && enc && enc.music) {
        try { if (!global.FogMusicPlayer && global.FogScriptSets) await global.FogCampaignRouter.loadScripts(global.FogScriptSets.MUSIC); } catch (err) { /* reported below */ }
        if (!global.FogMusicPlayer) { UI().notice('The music player couldn\'t be loaded.', 'error'); return; }
        var okm = await global.FogMusicPlayer.play(enc.music);
        if (okm === false) UI().notice((global.FogMusicPlayer.state().error || 'That track couldn\'t be played.'), 'error');
        else UI().notice('Playing the encounter music.');
        return;
      }
      if (a === 'use-advice' && advice && advice.action) {
        var c3 = enc.combatants.find(function (x) { return x.id === id; });
        if (!c3 || !mayPlay(c3.id)) return;
        var act3 = actionsOf(c3).find(function (x) { return x.name === advice.action; });
        if (act3) { startFlow(c3, act3.type === 'text' ? null : act3, advice.targetIds.slice()); if (act3.type === 'text') flow.actionId = act3.id; advice = null; draw(); }
        return;
      }
      if (a === 'roll-attack' && flow) { if (await rollAttack()) draw(); return; }
      if (a === 'roll-save' && flow) { if (await rollSave(b.getAttribute('data-target'), Number(b.getAttribute('data-bonus')))) draw(); return; }
      if (a === 'roll-damage' && flow) { if (await rollDamage()) draw(); return; }
      if (a === 'auto-resolve' && flow && isDm) {
        // One click: roll what's missing, compare with AC / DC, roll damage when something was hit or failed. Nothing is applied
        // until the DM presses Apply (the numbers stay editable).
        var fa = flow.action;
        if (fa.type === 'attack' && !flow.d20.length && !(await rollAttack())) return;
        if (fa.type === 'attack') flow.targets.forEach(function (tid) { var tt = M().find(enc, tid); var rs = A().resolveAttack({ action: fa, d20: flow.d20, mode: flow.rollMode, ac: acNow(tt) }); if (flow.hit[tid] == null && rs.hit != null) flow.hit[tid] = rs.hit; });
        if (fa.type === 'save') {
          for (var si = 0; si < flow.targets.length; si++) {
            var tid2 = flow.targets[si];
            if (flow.saves[tid2] != null) continue;
            var bn = saveBonus(M().find(enc, tid2), fa.ability);
            if (bn == null || !(await rollSave(tid2, bn))) { draw(); return; }
          }
        }
        var need = (fa.damage || []).length && flow.damage == null && flow.targets.some(function (tid) { return fa.type === 'save' ? true : flow.hit[tid] === true; });
        if (need && !(await rollDamage())) return;
        draw();
        return;
      }
      if (a === 'man-roll' && flow) {
        var spec = flow.manual.roll.trim() || 'd20';
        var r5 = await global.FogDice.roll(spec, { label: 'Manual roll' });
        if (!alive || !flow) return;
        if (!r5.ok) { UI().notice(r5.error || 'Write a roll like d20+5 or 2d6+3.', 'error'); return; }
        flow.manual.rollText = r5.text;
        draw();
        return;
      }
      if (a === 'send' && flow) { sendRequest(false); return; }
      if (!isDm && (a === 'end-my-turn' || a === 'my-death-roll' || (a === 'dash' && playMode() === 'online'))) { await sendSpecial(a); return; }
      if (a === 'man-send' && flow) { sendRequest(true); return; }
      if (a === 'req-cancel') { var rc = await D().decideCombatRequest(b.getAttribute('data-req'), 'cancelled'); if (!rc.ok) UI().notice(rc.message, 'error'); loadRequests(); return; }
      if (a === 'goto-req') { e.preventDefault(); var rq = host.querySelector('#cb-requests'); if (rq) rq.scrollIntoView({ behavior: 'smooth' }); return; }
      if (a === 'guide') {
        // Combat → Quick-Guide (2026-12-22): everyone at the table can see what a character can do on their turn.
        var gu = global.FogPartyGuide ? await global.FogPartyGuide.open(ctx, b.getAttribute('data-user'), { from: 'combat', fromLabel: 'Combat' }) : { ok: false, message: 'The character guide couldn\'t be loaded.' };
        if (!alive) { if (gu.dialog) gu.dialog.close(); return; }
        if (!gu.ok) { UI().notice(gu.message, 'error'); return; }
        openGuide = gu.dialog;
        return;
      }
      if (!isDm) return;
      if (a === 'statblock') { statblockDialog(id); return; }
      if (archived) { UI().notice('This campaign is archived: restore it to run combat.', 'error'); return; }
      if (a === 'apply' && flow) applyFlow(false);
      else if (a === 'apply-end' && flow) applyFlow(true);
      else if (a === 'man-apply' && flow) applyManual(false);
      else if (a === 'man-apply-end' && flow) applyManual(true);
      else if (a === 'req-apply') applyRequest(b.getAttribute('data-req'));
      else if (a === 'undo') undo();
      else if (a === 'move-done') { if (enc && enc.status === 'active' && !playerRuns(M().currentCombatant(enc))) { turnState().moveDone = true; persist(); draw(); checkAutoPass(); } }
      else if (a === 'dash') {
        var dc = M().currentCombatant(enc);
        if (!dc || playerRuns(dc)) return; // online, the player takes the Dash from their own screen
        mutate(function () { var st = turnState(); if (st.dash) return { ok: false, message: dc.name + ' already took the Dash action.' }; st.dash = true; st.acted = true; M().log(enc, dc.name + ' takes the Dash action.'); return { ok: true }; }, dc.name + '\'s Dash', { pass: true });
      }
      else if (a === 'result-save') saveResult();
      else if (a === 'not-over') resumeFight();
      else if (a === 'mode') {
        var mk2 = b.getAttribute('data-mode');
        if (mk2 === 'assist' && !modeAllowed('assist')) {
          var why = assistBlock();
          if (!why) return;
          if (why.link) { if (await UI().confirm({ title: why.title, message: why.message, confirmLabel: 'See DM Pro' })) global.location.href = UPGRADE_URL; }
          else UI().notice(why.title + '. ' + why.message, 'error');
          return;
        }
        if (!enc || !MODE_NAME[mk2] || !modeAllowed(mk2)) return;
        Sess().rememberMonsterMode(ctx.id, mk2); // the campaign's choice: Campaign Settings shows it, the next fight starts with it
        if (enc.autoMode === mk2) { draw(); return; }
        mutate(function () { enc.autoMode = mk2; M().log(enc, 'Monster turns: ' + MODE_NAME[mk2] + '.'); return { ok: true }; });
      }
      else if (a === 'qdmg' || a === 'qheal' || a === 'qtemp') {
        var qel = host.querySelector((a === 'qtemp' ? '[data-qtemp="' : '[data-qhp="') + cssEsc(id) + '"]');
        var qv = qel ? qel.value.trim() : '';
        if (qel) qel.value = '';
        if (qv === '' && a !== 'qtemp') qv = '1'; // − / + with an empty box: one hit point
        mutate(function () { return a === 'qdmg' ? M().damage(enc, id, qv) : a === 'qheal' ? M().heal(enc, id, qv) : setTemp(id, qv); });
      }
      else if (a === 'pip') {
        var pc = M().find(enc, id);
        if (!pc) return;
        var ds = pc.deathSaves || { s: 0, f: 0 }, kind = b.getAttribute('data-kind'), pn = Number(b.getAttribute('data-n'));
        var nv = ds[kind] >= pn ? pn - 1 : pn; // clicking the last filled mark clears it
        mutate(function () { return M().setDeathSaves(enc, id, kind === 's' ? nv : ds.s, kind === 'f' ? nv : ds.f); }, pc.name + '\'s death save marks');
      }
      else if (a === 'death-roll') {
        var dr = await global.FogDice.roll('d20', { label: 'Death saving throw' });
        if (!dr.ok || !alive) return;
        mutate(function () { return deathSaveNow(id, dr.rolls[0]); }, null, { pass: true });
      }
      else if (a === 'reaction') mutate(function () { return M().toggleReaction(enc, id); }, 'the Reaction mark');
      else if (a === 'check') mutate(function () { return M().resolveCheck(enc, b.getAttribute('data-check'), b.getAttribute('data-outcome')); });
      else if (a === 'check-roll') {
        var ck = (enc.checks || []).find(function (k) { return k.id === b.getAttribute('data-check'); });
        var ckc = ck && M().find(enc, ck.who);
        if (!ck || !ckc) return;
        var cb = Number(b.getAttribute('data-bonus')) || 0;
        var isSave = ck.kind === 'save';
        var cr = await global.FogDice.roll('d20', { label: isSave ? (ck.abilityName || 'Saving') + ' save' : 'Constitution save' });
        if (!cr.ok || !alive) return;
        var ct = cr.rolls[0] + cb;
        mutate(function () {
          M().log(enc, ckc.name + ' rolls ' + (isSave ? 'a ' + (ck.abilityName || '') + ' save against ' + (ck.src || 'the effect') : 'a Constitution save for Concentration') + ': ' + cr.rolls[0] + ' ' + signed(cb) + ' = ' + ct + ' vs DC ' + ck.dc + '.');
          return M().resolveCheck(enc, ck.id, isSave ? (ct >= ck.dc ? 'saved' : 'failed') : (ct >= ck.dc ? 'kept' : 'lost'));
        });
      }
      else if (a === 'conc-end') mutate(function () { return M().setConcentration(enc, id, ''); });
      else if (a === 'req-reject') {
        var rj = await D().decideCombatRequest(b.getAttribute('data-req'), 'rejected', 'The DM rejected this attack.');
        if (!rj.ok) UI().notice(rj.message, 'error');
        loadRequests();
      }
      else if (a === 'use-text') {
        var c4 = M().find(enc, id);
        var act4 = actionsOf(c4).find(function (x) { return x.id === b.getAttribute('data-action'); });
        var ref4 = enc.log[enc.log.length - 1];
        if (c4 && act4) mutate(function () { var r = act4.group === 'legendary' ? spendLegendary(c4, act4) : M().log(enc, c4.name + ' uses ' + act4.name + '.'); if (r.ok) { lastResult = { key: turnKey(), actionId: act4.id, lines: linesSince(ref4) }; markAction(c4, act4); } return r; }, null, { pass: true });
      }
      else if (a === 'new') {
        var keepMode = enc && enc.autoMode; // the last fight's monster turns carry on (else the campaign's choice, see chosenMode)
        enc = M().newEncounter('Encounter'); version = null;
        if (keepMode) enc.autoMode = keepMode;
        // The party is in from the start (2026-12-28): tonight's players when the session knows them, else everyone with
        // a character. Initiative is rolled for all of them at Start combat; Remove takes anyone out.
        mutate(function (x) {
          var players = ctx.campaign.roster.filter(function (m) { return m.role === 'player' && m.character; });
          var here = tableIds ? players.filter(function (m) { return tableIds.indexOf(m.userId) >= 0; }) : [];
          (here.length ? here : players).forEach(function (m) { M().addCombatant(x, Sess().pcCombatant(m, ctx.campaign)); });
          return { ok: true };
        }, 'the new encounter');
      }
      else if (a === 'save-to-adv') {
        if (!hasAdventure() || !enc) return;
        var scripts2 = ['Dashboard/adventures/adventure-model.js', 'Dashboard/content-images.js', 'Dashboard/adventures/adventure-store.js'];
        try { await global.FogCampaignRouter.loadScripts(scripts2); } catch (err) { UI().notice('Could not load the adventure tools.', 'error'); return; }
        var advRes2 = advCache ? { ok: true, adventure: advCache } : await global.FogAdventureStore.get(ctx.campaign.adventureId);
        if (!advRes2.ok) { UI().notice(advRes2.message || 'Could not load the adventure.', 'error'); return; }
        var adv2 = advRes2.adventure;
        advCache = adv2;
        var AM2 = global.FogAdventureModel;
        var ne = AM2.newEncounter(enc.name || 'Encounter');
        enc.combatants.filter(function (c) { return c.kind === 'monster' && c.ref; }).forEach(function (c) {
          var have = ne.monsters.find(function (m) { return m.ref === c.ref; });
          if (have) have.count = Math.min(20, have.count + 1);
          else ne.monsters.push({ ref: c.ref, name: c.name.replace(/ \d+$/, ''), count: 1 });
        });
        if (!adv2.content.encounters) adv2.content.encounters = [];
        adv2.content.encounters.push(ne);
        var saveRes = await global.FogAdventureStore.save(adv2);
        if (!alive) return;
        if (saveRes.ok) { adv2.version = saveRes.version != null ? saveRes.version : adv2.version; UI().notice('Saved "' + ne.name + '" to the adventure encounters.'); }
        else UI().notice(saveRes.message || 'Could not save to the adventure.', 'error');
      }
      else if (a === 'load-adv') {
        if (advLoading || advCache) return;
        advLoading = true; draw();
        try {
          var scripts = ['Dashboard/adventures/adventure-model.js', 'Dashboard/content-images.js', 'Dashboard/adventures/adventure-store.js', 'Campaign/encounter-launcher.js', 'Campaign/campaign-maps.js'];
          await global.FogCampaignRouter.loadScripts(scripts);
          var advRes = await global.FogAdventureStore.get(ctx.campaign.adventureId);
          if (!alive) return;
          if (advRes.ok) advCache = advRes.adventure;
          else UI().notice(advRes.message || 'Could not load the adventure.', 'error');
        } catch (err) { if (alive) UI().notice('Could not load the adventure.', 'error'); }
        advLoading = false; draw();
      }
      else if (a === 'load-enc') {
        var encId = b.getAttribute('data-enc-id');
        var ae = advEncounters().find(function (x) { return x.id === encId; });
        if (!ae || !advCache) return;
        if (!global.FogEncounterLauncher) {
          try { await global.FogCampaignRouter.loadScripts(['Campaign/encounter-launcher.js', 'Campaign/campaign-maps.js']); } catch (err) { UI().notice('Could not load the encounter launcher.', 'error'); return; }
        }
        var r2 = await global.FogEncounterLauncher.start(ctx, advCache, ae);
        if (r2 && r2.ok) { await load(); draw(); }
        else if (r2 && !r2.ok && !r2.cancelled) UI().notice(r2.message, 'error');
      }
      else if (a === 'addparty') {
        var onlyHere = b.getAttribute('data-scope') === 'table' && tableIds;
        mutate(function (x) {
          ctx.campaign.roster.filter(function (m) { return m.role === 'player' && m.character && (!onlyHere || tableIds.indexOf(m.userId) >= 0); }).forEach(function (m) {
            if (!x.combatants.some(function (c) { return c.kind === 'pc' && c.userId === m.userId; })) { var ar = M().addCombatant(x, Sess().pcCombatant(m, ctx.campaign)); if (ar.ok) joinFight(ar.combatant); }
          });
          return { ok: true };
        });
      }
      else if (a === 'addmonster') {
        var mk = b.getAttribute('data-key');
        var entry = monsters.find(function (m) { return m.key === mk; });
        var countEl = host.querySelector('[data-count="' + (global.CSS && CSS.escape ? CSS.escape(mk) : mk) + '"]');
        var n = Math.max(1, Math.min(20, Number(countEl && countEl.value) || 1));
        if (entry) addMonsters(entry, n);
      }
      else if (a === 'group-more') {
        var ge = monsters.find(function (m) { return m.key === b.getAttribute('data-key'); });
        if (ge) addMonsters(ge, 1);
      }
      else if (a === 'group-less') {
        var gc = M().find(enc, id);
        if (gc) mutate(function () { M().removeCombatant(enc, id); return { ok: true }; }, 'the removal of ' + gc.name);
      }
      else if (a === 'party-toggle') {
        var mu = ctx.campaign.roster.find(function (m) { return m.userId === b.getAttribute('data-user'); });
        if (!mu || !mu.character || !enc) return;
        var pin = enc.combatants.find(function (c) { return c.kind === 'pc' && c.userId === mu.userId; });
        if (pin) mutate(function () { M().removeCombatant(enc, pin.id); return { ok: true }; }, pin.name + ' leaving the fight');
        else mutate(function (x) { var ar = M().addCombatant(x, Sess().pcCombatant(mu, ctx.campaign)); if (ar.ok) joinFight(ar.combatant); return ar; });
      }
      else if (a === 'rollmissing') {
        var miss = M().missingInitiative(enc);
        if (!miss.length) return;
        mutate(function () { miss.forEach(function (c) { roll(c); }); return { ok: true }; }, 'the initiative rolls');
        UI().notice('Initiative rolled for ' + miss.map(function (c) { return c.name + ' (' + c.initiative + ')'; }).join(', ') + '.');
      }
      else if (a === 'map-show') {
        var sm = combatMap();
        if (!sm) return;
        var shr = await D().showMap(ctx.id, sm.id);
        if (!alive) return;
        if (!shr.ok) { UI().notice(shr.message, 'error'); return; }
        UI().notice('Everyone in the campaign now sees "' + sm.title + '".');
        maps.viewId = null; maps.shownId = sm.id;
        mapHtml = ''; draw();
        loadMaps();
      }
      else if (a === 'map-sync') {
        var tm = combatMap();
        if (!tm || !enc) return;
        if (!global.FogCampaignMaps) { try { await global.FogCampaignRouter.loadScripts(['Campaign/campaign-maps.js']); } catch (err) { /* reported below */ } }
        if (!global.FogCampaignMaps) { UI().notice('The map tools couldn\'t be loaded.', 'error'); return; }
        var tk = global.FogCampaignMaps.tokensFromCombat(enc, { tokens: tm.tokens, hidden: maps.hidden[tm.id] || [] }, tm.grid);
        var svr = await D().saveMap(ctx.id, { key: tm.key, title: tm.title, imagePath: tm.imagePath, grid: tm.grid, tokens: tk.tokens, hidden: tk.hidden, playersMove: tm.playersMove }, tm.version);
        if (!alive) return;
        if (!svr.ok) UI().notice(svr.message, 'error');
        else UI().notice('Every creature in this fight has a token on "' + tm.title + '", and hidden monsters stay hidden from the players.');
        loadMaps();
      }
      else if (a === 'roll') {
        var c5 = M().find(enc, id);
        if (!c5) return;
        var r6 = await global.FogDice.roll('d20', { label: c5.name + ' (d20)' });
        if (!r6.ok || !alive) return;
        mutate(function () {
          var t = r6.rolls[0] + c5.initMod;
          M().setInitiative(enc, id, t);
          UI().notice(c5.name + ' rolled ' + r6.rolls[0] + ' ' + signed(c5.initMod) + ' = ' + t + ' for initiative.');
          return { ok: true };
        });
      }
      else if (a === 'rollall') mutate(function () { enc.combatants.forEach(function (c) { if (c.kind !== 'pc' && c.initiative == null && !c.removed) roll(c); }); return { ok: true }; });
      else if (a === 'start') {
        // Everyone without initiative rolls it now (2026-12-24: no question first). A typed roll is kept; any number can be
        // changed afterwards from the creature's initiative number.
        var autoRolled = M().missingInitiative(enc).map(function (c) { return c.id; });
        mutate(function () {
          M().missingInitiative(enc).forEach(function (c) { roll(c); });
          var st = M().start(enc);
          // enc.playMode isn't written any more (always at the table, see playMode()); an older fight keeps its value.
          if (st.ok) M().skipUnable(enc);
          return st;
        }, 'the start of combat');
        if (enc && enc.status === 'active') announce('fod:combat-start'); // Supporter battle effects (fod-perks.js)
        if (enc && enc.status === 'active' && autoRolled.length) {
          var rolledPcs = enc.combatants.filter(function (c) { return c.kind === 'pc' && autoRolled.indexOf(c.id) >= 0; });
          // a quiet line above the order (a toast would cover the active card on a phone)
          if (rolledPcs.length) { iniNote = 'Initiative rolled for ' + rolledPcs.map(function (c) { return c.name + ' ' + c.initiative; }).join(', ') + ', and you can tap a number to change it.'; draw(); }
        }
      }
      else if (a === 'next' || a === 'skip') endOrSkipTurn();
      else if (a === 'prev') { flow = null; actorId = null; mutate(function () { return M().previousTurn(enc); }, 'the move back a turn', { noSkip: true }); }
      else if (a === 'pause') mutate(function () { return M().pause(enc); });
      else if (a === 'resume') mutate(function () { return M().resume(enc); });
      else if (a === 'end') {
        var okEnd = await UI().confirm({ title: 'End combat?', message: 'You review the result and the rewards before saving them; "Back to the fight" stays possible until then.', confirmLabel: 'End combat', danger: true });
        if (okEnd && enc && enc.status === 'active') finishFight(M().outcome(enc) || 'ended', false);
      }
      else if (a === 'back-to-adv') {
        if (enc && enc.source && enc.source.adventureId) {
          var sid = enc.source.sectionId;
          if (global.FogCampaignReturn) global.FogCampaignReturn.go('content', sid ? [sid] : [], 'Combat');
          else global.FogCampaignRouter.navigateTo('content', sid ? [sid] : []);
        }
      }
      else if (a === 'reopen') mutate(function () { M().reopen(enc); return { ok: true }; });
      else if (a === 'clear') {
        var okClear = await UI().confirm({ title: 'Clear this encounter?', message: 'Everyone\'s combat view is emptied and it can\'t be undone.', confirmLabel: 'Clear encounter', danger: true });
        if (!okClear) return;
        var res = await D().clearCombat(ctx.id);
        if (!res.ok) { UI().notice(res.message, 'error'); return; }
        enc = null; version = null; flow = null; saveState = { status: 'idle' }; draw();
      }
      else if (a === 'cond') mutate(function () { return M().toggleCondition(enc, id, b.getAttribute('data-name'), conditions); });
      else if (a === 'hide') mutate(function () { var c = M().find(enc, id); c.hidden = !c.hidden; return { ok: true }; });
      else if (a === 'remove') {
        var c6 = M().find(enc, id);
        var okRm = await UI().confirm({ title: 'Remove ' + (c6 ? c6.name : 'this combatant') + '?', message: 'They leave the encounter.', confirmLabel: 'Remove', danger: true });
        if (okRm) mutate(function () { M().removeCombatant(enc, id); return { ok: true }; });
      }
    });

    host.addEventListener('change', function (e) {
      var t = e.target;
      if (t.id === 'cf-tgt-dmg') { strikeKeep.tgt = t.value; return; }
      if (t.id === 'cf-tgt-heal') { strikeKeep.healTgt = t.value; return; }
      var a = t.getAttribute && t.getAttribute('data-cb');
      if (flow) {
        if (a === 'd20') { var n = parseInt(t.value, 10); flow.d20 = n >= 1 && n <= 20 ? [n] : []; flow.manualD20 = true; flow.hit = {}; draw(); return; }
        if (a === 'save') { var s = parseInt(t.value, 10); flow.saves[t.getAttribute('data-target')] = isFinite(s) ? s : null; if (!isFinite(s)) delete flow.saves[t.getAttribute('data-target')]; flow.perTarget = {}; draw(); return; }
        if (a === 'dmgtotal') { var d = parseInt(t.value, 10); flow.damage = isFinite(d) && d >= 0 ? d : null; flow.damageText = ''; flow.perTarget = {}; draw(); return; }
        if (a === 'pertarget') { var pt = parseInt(t.value, 10); flow.perTarget[t.getAttribute('data-target')] = isFinite(pt) && pt >= 0 ? pt : 0; return; }
        if (a === 'man-action') { flow.actionId = t.value; draw(); return; }
        if (a === 'man-cond') { flow.manual.condition = t.value; return; }
        if (a === 'applycond') { flow.applyCond = t.checked; return; }
      }
      if (a === 'map-pick' && isDm) { maps.viewId = t.value || null; mapHtml = ''; loadMapImage().then(function () { if (alive) { mapHtml = ''; draw(); } }); draw(); return; }
      if (!isDm || archived) return;
      if (a === 'death-d20' && enc) { var dv = t.value; if (dv === '') return; t.value = ''; mutate(function () { return deathSaveNow(t.getAttribute('data-id'), dv); }, null, { pass: true }); return; }
      if (a === 'speed-mode' && enc && enc.status === 'active') { turnState().mode = t.value; persist(); draw(); return; }
      if (a === 'init') mutate(function () { return M().setInitiative(enc, t.getAttribute('data-id'), t.value); });
      else if (a === 'addcond' && t.value) mutate(function () { return M().toggleCondition(enc, t.getAttribute('data-id'), t.value, conditions); });
    });

    host.addEventListener('input', function (e) {
      var t = e.target;
      if (t.id === 'cf-amt') { strikeKeep.amt = t.value; return; }
      if (t.id === 'cb-search') { pickerQuery = t.value; host.querySelector('#cb-picker').innerHTML = pickerResults(); return; }
      if ((t.id === 'cf-xp' || t.id === 'cf-items') && isDm && enc && enc.result && !enc.result.saved) {
        var rr = enc.result;
        if (t.id === 'cf-items') { rr.items = t.value; rr.itemsEdited = true; return; }
        rr.xp = Math.max(0, parseInt(t.value, 10) || 0);
        var eachEl = host.querySelector('#cf-xp-each');
        if (eachEl && rr.survivors.length) eachEl.textContent = Math.floor(rr.xp / rr.survivors.length).toLocaleString('en-US') + ' XP each for ' + rr.survivors.join(', ') + ' · ' + rr.survivors.length + ' character' + (rr.survivors.length === 1 ? '' : 's') + ' alive';
        return;
      }
      if (!flow) return;
      var a = t.getAttribute && t.getAttribute('data-cb');
      if (a === 'man-name') flow.manual.name = t.value;
      else if (a === 'man-dice') flow.manual.roll = t.value;
      else if (a === 'man-amount') flow.manual.amount = t.value;
      else if (a === 'man-note') flow.manual.note = t.value;
    });

    host.addEventListener('keydown', function (e) {
      // Quick hit points on a card: Enter deals the damage, Shift+Enter heals.
      if (e.key === 'Enter' && e.target.hasAttribute && e.target.hasAttribute('data-qhp') && isDm && !archived) {
        e.preventDefault();
        var qid = e.target.getAttribute('data-qhp');
        var qv2 = e.target.value;
        e.target.value = '';
        mutate(function () { return e.shiftKey ? M().heal(enc, qid, qv2) : M().damage(enc, qid, qv2); });
        return;
      }
    });

    host.addEventListener('submit', function (e) {
      var cf = e.target.closest('[data-cb-form="conc"]');
      if (cf && isDm && !archived) {
        e.preventDefault();
        var what = cf.what.value;
        mutate(function () { return M().setConcentration(enc, cf.getAttribute('data-id'), what); });
        return;
      }
      var f = e.target.closest('[data-cb-form="custom"]');
      if (!f || !isDm) return;
      e.preventDefault();
      mutate(function (x) {
        var r = M().addCombatant(x, { kind: f.kind.value, name: f.name.value, hpMax: f.hp.value || 1, hp: f.hp.value || 1, ac: f.ac.value, initMod: f.mod.value });
        if (r.ok) { f.reset(); joinFight(r.combatant); }
        return r;
      });
    });

    // ---- start --------------------------------------------------------------------------------------------------
    body.innerHTML = '<div class="cw-card cw-empty" aria-busy="true"><p class="cw-muted">Loading the encounter…</p></div>';
    await global.FogCompendium.ready();
    if (isDm) {
      if (global.FogCompendiumPage && global.FogCompendiumPage.loadHomebrew) await global.FogCompendiumPage.loadHomebrew();
      monsters = global.FogCompendium.monsters().filter(function (m) { return m.complete; }).sort(function (x, y) { return x.name.localeCompare(y.name); });
    }
    conditions = Sess().conditionNames();
    if (global.FogFoggy && global.FogFoggy.access) {
      try {
        var acc = await global.FogFoggy.access(null);
        foggyOk = !!(acc.ok && acc.access && acc.access.dashboard && (acc.source === 'local' || acc.access.enabled));
        // DM Pro: the plan's rank (server ids, or this browser's when the database can't be asked); the server checks again.
        var rk = acc.ok && acc.access ? (isFinite(Number(acc.access.rank)) && acc.access.rank != null ? Number(acc.access.rank) : global.FogFoggy.planRank ? global.FogFoggy.planRank(acc.access.plan, acc.source === 'local') : 0) : 0;
        foggyPro = rk >= DM_PRO_RANK;
      } catch (err) { foggyOk = false; foggyPro = false; }
    }
    await load();
    if (isDm) checkOutcome(); // a fight won or lost while this page was closed ends here, as it would have
    loadRequests();

    var offs = [];
    var unmountDice = global.FogDice ? global.FogDice.mountTray(host.querySelector('#cb-dice')) : function () {};
    if (!isDm) offs.push(ctx.on('combat', load));
    offs.push(ctx.on('combat-request', function () { loadRequests(); }));
    var mapTimer = null;
    offs.push(ctx.on('map', function () { clearTimeout(mapTimer); mapTimer = setTimeout(loadMaps, 150); }));
    offs.push(function () { clearTimeout(mapTimer); });
    loadMaps();
    loadTable();
    if (isDm) offs.push(ctx.on('session', loadTable));
    // The log keeps its open state across redraws.
    var onToggle = function (e) { var cl = e.target.classList; if (cl && cl.contains('cf-log')) logOpen = e.target.open; };
    host.addEventListener('toggle', onToggle, true);
    // Desktop shortcuts for the DM: N next turn, P previous turn, U undo (not while typing or in a dialog).
    var onKey = function (e) {
      if (!isDm || archived || !enc || e.ctrlKey || e.metaKey || e.altKey || !host.isConnected) return;
      var t = e.target;
      if (t && (t.closest && t.closest('input, textarea, select, [contenteditable="true"], dialog'))) return;
      if (document.querySelector('dialog[open]')) return;
      var k = (e.key || '').toLowerCase();
      // a held key, or N again within 450 ms of N / Next turn, never moves on twice
      if (k === 'n' && enc.status === 'active' && !enc.paused) { e.preventDefault(); if (!e.repeat && pressOk('next', 'next::', 1)) endOrSkipTurn(); }
      else if (k === 'u') { e.preventDefault(); if (!e.repeat) undo(); }
    };
    document.addEventListener('keydown', onKey);
    // Escape closes the floating map (everyone), unless a dialog is open.
    var onEsc = function (e) {
      if (e.key === 'Escape' && diceOpen && host.isConnected && !document.querySelector('dialog[open]')) { setDiceOpen(false); var dk = host.querySelector('.cf-dock-dice'); if (dk) dk.focus({ preventScroll: true }); return; }
      if (e.key === 'Escape' && mapOpen && host.isConnected && !document.querySelector('dialog[open]')) { setMapOpen(false); var mb = host.querySelector('[data-cb="map-toggle"]'); if (mb) mb.focus(); } };
    document.addEventListener('keydown', onEsc);
    offs.push(function () { document.removeEventListener('keydown', onEsc); });
    offs.push(function () { document.removeEventListener('keydown', onKey); host.removeEventListener('toggle', onToggle, true); });
    return function cleanup() {
      if (openGuide && openGuide.el && openGuide.el.isConnected) openGuide.close();
      openGuide = null;
      alive = false;
      unmountDice();
      offs.forEach(function (off) { off(); });
    };
  }

  global.FogCampaignPages = global.FogCampaignPages || {};
  global.FogCampaignPages.combat = { render: render };
})(window);
