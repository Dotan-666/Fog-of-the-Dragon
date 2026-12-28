/**
 * The campaign's current encounter, shared by the Combat page and the Bestiary ("Add to encounter").
 *
 * The DM loads and saves the full encounter (FogCombatModel); players only ever get the public view the DM's browser
 * wrote alongside it (no monster hit points, AC or notes; see publicView in combat-model.js). Saves carry the version
 * that was loaded, so a second tab or device can't silently overwrite newer changes.
 */
(function (global) {
  'use strict';

  var M = function () { return global.FogCombatModel; };
  var D = function () { return global.FogCampaignData; };

  /**
   * The conditions of the active rules as [{ name, text }]: the 2014 rules (SRD 5.1, a 2014 campaign) have their own
   * list; the 2024 rules (SRD 5.2.1) keep them in the rules glossary as the entries tagged "Condition".
   */
  function conditionEntries() {
    var R = global.FogRules || {};
    var E = global.FogEditions;
    if (E && R.meta && E.normalize(R.meta.edition) === '5e-2014') {
      var raw = R.conditions || (R.srd && R.srd.conditions) || (global.FogRules2014 && global.FogRules2014.conditions) || [];
      if (Array.isArray(raw) && raw.length) return raw.map(function (c) { return { name: c.name, text: c.description || '' }; });
    }
    var d = E && E.rulesFor ? E.rulesFor('5e-2024') : null;
    var g = R.glossary || (d && d.glossary) || {};
    return Object.keys(g).map(function (k) { return g[k]; }).filter(function (e) { return e.tag === 'Condition'; }).map(function (e) { return { name: e.name, text: e.text }; });
  }
  function conditionNames() { return conditionEntries().map(function (e) { return e.name; }).sort(); }

  function conditionText(name) {
    var hit = conditionEntries().filter(function (e) { return e.name === name; })[0];
    return hit ? hit.text : '';
  }

  function firstInt(v, fallback) {
    var n = parseInt(String(v == null ? '' : v).replace(/[^\d+-]/g, ''), 10);
    return isFinite(n) ? n : fallback;
  }

  /** A compendium monster (SRD or homebrew) → a combatant. Numbers come from the stat block, never invented. */
  function monsterCombatant(entry, label) {
    var hp = entry.hpAverage != null ? entry.hpAverage : firstInt(entry.hp, 0);
    var dex = entry.abilities && entry.abilities.dex ? firstInt(entry.abilities.dex.mod, 0) : 0;
    var out = {
      kind: 'monster', name: label || entry.name, hpMax: hp, hp: hp, ac: firstInt(entry.ac, null),
      initMod: entry.initiative != null && /^[+-]?\d/.test(String(entry.initiative)) ? firstInt(String(entry.initiative).split(' ')[0], dex) : dex,
      ref: entry.key || null,
    };
    var uses = legendaryUses(entry);
    if (uses) out.legendary = { max: uses, left: uses };
    return out;
  }

  /**
   * Legendary Action uses per round, as the stat block states them: "Legendary Action Uses: 3 (4 in Lair)" (2024; the
   * number outside a lair) or "can take 3 legendary actions" (2014). The SRD 5.1 data has no intro line, and every
   * legendary creature in SRD 5.1 takes 3, so those entries get 3. null when the stat block has none or doesn't say.
   */
  function legendaryUses(entry) {
    if (!entry || !entry.legendaryActions || !entry.legendaryActions.length) return null;
    var t = String(entry.legendaryIntro || '');
    var m = /Legendary Action Uses:\s*(\d+)/i.exec(t) || /can take (\d+) legendary actions/i.exec(t);
    if (m) return Number(m[1]);
    var ds = entry.dataset || {};
    return !t && ds.origin === 'official-srd' && /5\.1/.test(String(ds.edition || ds.id || '')) ? 3 : null;
  }

  function pcCombatant(member, campaign) {
    var s = global.FogCampaignParty.summarize(member.character, campaign);
    return {
      kind: 'pc', name: member.characterName || member.displayName, userId: member.userId,
      hpMax: s && s.hpMax != null ? s.hpMax : 0, hp: s && s.hpMax != null ? s.hpMax : 0,
      ac: s && s.ac != null ? s.ac : null, initMod: s && s.initMod != null ? s.initMod : 0,
    };
  }

  /** Loads the encounter: the DM gets the full one (with its version), players the public view. */
  async function load(ctx) {
    var res = await D().getCombat(ctx.id, ctx.isDm);
    if (!res.ok) return res;
    return { ok: true, encounter: res.encounter, version: res.version == null ? null : res.version };
  }

  /** Adds `count` copies of a monster to the encounter (creating one if needed) and saves. Names get 1, 2, 3 when several. */
  async function addMonsters(ctx, entry, count) {
    if (!ctx.isDm) return { ok: false, message: 'Only the Dungeon Master can run combat.' };
    if (ctx.campaign.status === 'archived') return { ok: false, message: 'Restore the campaign before running combat.' };
    var cur = await load(ctx);
    if (!cur.ok) return cur;
    var enc = cur.encounter && cur.encounter.status !== 'ended' ? cur.encounter : M().newEncounter('Encounter');
    var n = Math.max(1, Math.min(20, Number(count) || 1));
    var existing = enc.combatants.filter(function (c) { return c.ref === entry.key; }).length;
    for (var i = 0; i < n; i++) {
      var label = n > 1 || existing ? entry.name + ' ' + (existing + i + 1) : entry.name;
      var added = M().addCombatant(enc, monsterCombatant(entry, label));
      if (!added.ok) return added;
      if (enc.status === 'active') {
        // Joining a fight in progress: it rolls initiative now, so it takes its place in the order.
        var r = M().rollInitiative(added.combatant);
        M().setInitiative(enc, added.combatant.id, r.total);
        M().log(enc, added.combatant.name + ' joins the fight with initiative ' + r.roll + (added.combatant.initMod >= 0 ? ' +' : ' ') + added.combatant.initMod + ' = ' + r.total + '.');
      }
    }
    var saved = await D().saveCombat(ctx.id, enc, cur.encounter && cur.encounter.status !== 'ended' ? cur.version : null);
    if (!saved.ok) return saved;
    return { ok: true, count: n, started: enc.status === 'active' };
  }

  /**
   * Monster turns (owner, 2026-12-27): Manual (the DM plays them), Auto (the rules engine in combat-auto.js: no AI, no
   * Gold Coins) or Foggy (Foggy suggests each monster's action: DM Pro, Gold Coins, checked by Combat and the server).
   * The keys are the encounter's existing enc.autoMode values ('assist' is Foggy), so saved fights load unchanged.
   * Where it is kept, with no database change (campaigns have no settings column): the current encounter's autoMode
   * (saved with the fight, so every DM device sees it) and, for the next new fight, this browser's copy for the campaign
   * (localStorage 'fog_monster_mode:<campaign id>'). Combat's control and Campaign Settings read and write both.
   */
  var MONSTER_MODES = ['manual', 'auto', 'assist'];
  var MONSTER_MODE_NAME = { manual: 'Manual', auto: 'Auto', assist: 'Foggy' };
  function validMode(m) { return MONSTER_MODES.indexOf(m) >= 0 ? m : null; }
  function storedMonsterMode(campaignId) {
    try { return validMode(global.localStorage.getItem('fog_monster_mode:' + campaignId)); } catch (e) { return null; }
  }
  function rememberMonsterMode(campaignId, mode) {
    if (!validMode(mode)) return;
    try { global.localStorage.setItem('fog_monster_mode:' + campaignId, mode); } catch (e) { /* preference only */ }
  }
  /** The campaign's monster-turn mode: the encounter's own when it has one, else this browser's copy, else Manual. */
  function monsterMode(campaignId, enc) {
    return (enc && validMode(enc.autoMode)) || storedMonsterMode(campaignId) || 'manual';
  }
  /**
   * Campaign Settings: sets the mode for the campaign and, when the campaign has an encounter, for that encounter too
   * (logged during a fight, as Combat's own control does). Needs FogCombatModel (for the players' view it saves).
   */
  async function saveMonsterMode(ctx, mode) {
    if (!ctx.isDm || !validMode(mode)) return { ok: false, message: 'Only the Dungeon Master chooses who plays the monsters.' };
    rememberMonsterMode(ctx.id, mode);
    var cur = await load(ctx);
    if (!cur.ok) return cur;
    var enc = cur.encounter;
    if (!enc || enc.autoMode === mode) return { ok: true };
    enc.autoMode = mode;
    if (enc.status === 'active') M().log(enc, 'Monster turns: ' + MONSTER_MODE_NAME[mode] + '.');
    return D().saveCombat(ctx.id, enc, cur.version);
  }

  global.FogCombatSession = { conditionNames: conditionNames, conditionText: conditionText, monsterCombatant: monsterCombatant, legendaryUses: legendaryUses, pcCombatant: pcCombatant, load: load, addMonsters: addMonsters,
    MONSTER_MODES: MONSTER_MODES, MONSTER_MODE_NAME: MONSTER_MODE_NAME, monsterMode: monsterMode, rememberMonsterMode: rememberMonsterMode, saveMonsterMode: saveMonsterMode };
})(window);
