/**
 * Combat automation (no UI, no database): resolving attacks and saves against the real numbers, and playing a monster's
 * turn for the Dungeon Master ("Full Auto"). Everything comes from the stat block, the character sheet, the SRD spell list
 * and the encounter; nothing is invented. What the engine can't know is not simulated: the report says so and leaves it to
 * the DM (who is inside an area, cover, opportunity attacks, text-only abilities, the source of a Charmed or Grappled
 * condition). Map positions are used when the Combat page passes them (tokens on the shown map); otherwise every standing
 * character is treated as reachable and the report says so.
 *
 *   FogCombatAuto.defenses(entry)              stat block → { resist, immune, vuln (damage types), condImmune (conditions) }
 *   FogCombatAuto.adjust(amount, types, def)   damage after immunity / resistance / vulnerability → { amount, note }
 *   FogCombatAuto.pcDefenses(features)         a character's always-on resistances from its sheet → defenses + { unsure, note }
 *   FogCombatAuto.earlyEnd(text)               an ending the tracker can't see ("until it takes damage") → clause | ''
 *   FogCombatAuto.conditionsIn(text)           SRD conditions an action imposes ("has the Prone condition", "is Grappled")
 *   FogCombatAuto.rollModeFor(attacker, target, attackKind) → { mode, why[] }    from SRD 5.2.1 conditions
 *   FogCombatAuto.rechargeMin(text)            "Recharge 5–6" → 5
 *   FogCombatAuto.multiattack(entry, actions)  the Multiattack routine → [action, …] (only when it names real actions)
 *   FogCombatAuto.routine(entry, actions, extra)  the full routine → { slots:[[options]], uses, replace, alt, notes } | null
 *   FogCombatAuto.spellActions(entry)          the damaging / healing spells of a 2024 "Spellcasting" entry → actions
 *   FogCombatAuto.plan(o)                      what the creature does this turn → { ok, steps:[{ action, targetIds, slot }], why, notes }
 *   FogCombatAuto.planLegendary(o)             one Legendary Action after another creature's turn → plan | null
 *   FogCombatAuto.execute(o)                   rolls and applies a plan step by step (stoppable) → Promise<{ ok, stopped, lines, summary }>
 *                                              (o.reactionsOf(pc) → [{ id: 'shield' | 'uncanny-dodge' }]: the report names
 *                                              a character's Reaction that could change a hit, for the DM to ask about)
 *   FogCombatAuto.reactionOnHit(o)             a monster's AC Reaction (Parry, Shield) that turns a hit into a miss → { … } | null
 *   FogCombatAuto.startOfTurn(enc, actor, actions, rng)  recharge rolls → [log lines]
 *   FogCombatAuto.turnKey(enc)                 identifies this exact turn (guards against playing it twice)
 *
 * State the engine keeps in the encounter (optional fields, written only when used; publicView never copies them):
 *   enc.recharge[cid][actionId] = 'spent'      a Recharge ability used (rolled back at the start of the creature's turn)
 *   enc.uses[cid][key] = n                     uses of an X/Day ability or spell
 *   enc.legendLock[cid] = [actionId]           Legendary Actions that "can't be taken again until the start of its next turn"
 *   enc.fx = [{ id, who, conds, until, of, … }] condition durations from the action text (FogCombatModel ends them)
 *
 * Never for player characters: plan() refuses them.
 */
(function (global) {
  'use strict';

  var DAMAGE_TYPES = ['Acid', 'Bludgeoning', 'Cold', 'Fire', 'Force', 'Lightning', 'Necrotic', 'Piercing', 'Poison', 'Psychic', 'Radiant', 'Slashing', 'Thunder'];
  var CONDITIONS = ['Blinded', 'Charmed', 'Deafened', 'Exhaustion', 'Frightened', 'Grappled', 'Incapacitated', 'Invisible', 'Paralyzed', 'Petrified', 'Poisoned', 'Prone', 'Restrained', 'Stunned', 'Unconscious'];
  // Conditions that stop a creature from taking actions (SRD 5.2.1: Incapacitated, and the conditions that include it)
  var NO_ACTIONS = ['Incapacitated', 'Paralyzed', 'Petrified', 'Stunned', 'Unconscious'];
  // SRD 5.2.1: these make a creature fail Strength and Dexterity saving throws automatically
  var AUTO_FAIL_STR_DEX = ['Paralyzed', 'Petrified', 'Stunned', 'Unconscious'];
  // How much a condition is worth to the monster, as a share of its best single hit (used only to rank choices)
  var COND_VALUE = { Paralyzed: 1, Stunned: 1, Petrified: 1.2, Unconscious: 1, Incapacitated: 0.7, Restrained: 0.5, Blinded: 0.4, Frightened: 0.3, Poisoned: 0.3, Prone: 0.25, Grappled: 0.2, Charmed: 0.3, Deafened: 0.05 };
  var ABIL = { Strength: 'str', Dexterity: 'dex', Constitution: 'con', Intelligence: 'int', Wisdom: 'wis', Charisma: 'cha' };
  var NUM = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, once: 1, twice: 2, thrice: 3 };

  function words(s) { return String(s || '').split(/[,;]|\band\b/).map(function (w) { return w.trim(); }).filter(Boolean); }
  function pick(list, s) { var out = []; words(s).forEach(function (w) { list.forEach(function (t) { if (new RegExp('^' + t + '\\b', 'i').test(w) && out.indexOf(t) < 0) out.push(t); }); }); return out; }
  function cap(t) { t = String(t || ''); return t.charAt(0).toUpperCase() + t.slice(1).toLowerCase(); }
  function slug(s) { return String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'x'; }
  function clean(t) { return String(t || '').replace(/_/g, '').replace(/\*\*/g, '').replace(/−/g, '-'); }
  function baseName(n) { return String(n || '').replace(/\s*\(.*\)\s*$/, '').trim().toLowerCase(); }

  /** Stat block strings ("Acid, Cold; Charmed, Frightened": damage types before ";", conditions after). */
  function defenses(entry) {
    var d = { resist: [], immune: [], vuln: [], condImmune: [] };
    if (!entry) return d;
    var imm = String(entry.immunities || '');
    if (entry.conditionImmunities != null) {
      // 2014 stat blocks (SRD 5.1): damage and condition immunities are separate, and ";" separates damage groups
      d.immune = pick(DAMAGE_TYPES, imm.replace(/;/g, ','));
      d.condImmune = pick(CONDITIONS, String(entry.conditionImmunities || '').replace(/;/g, ','));
    } else {
      var i = imm.indexOf(';');
      d.immune = pick(DAMAGE_TYPES, i >= 0 ? imm.slice(0, i) : imm);
      d.condImmune = pick(CONDITIONS, i >= 0 ? imm.slice(i + 1) : imm);
    }
    var twenty14 = entry.conditionImmunities != null; // 2014: ";" separates damage groups, not damage from conditions
    d.resist = pick(DAMAGE_TYPES, twenty14 ? String(entry.resistances || '').replace(/;/g, ',') : String(entry.resistances || '').split(';')[0]);
    d.vuln = pick(DAMAGE_TYPES, twenty14 ? String(entry.vulnerabilities || '').replace(/;/g, ',') : String(entry.vulnerabilities || '').split(';')[0]);
    return d;
  }

  /**
   * One damage roll against one creature. types: the action's damage types. When an action deals several types the total
   * can't be split reliably, so it is applied unchanged unless all of them are affected the same way (then it's said why).
   * (execute() rolls each damage type separately and calls this per type, so mixed damage is exact there.)
   */
  function adjust(amount, types, def) {
    amount = Math.max(0, Math.round(Number(amount) || 0));
    if (!def || !types || !types.length || !amount) return { amount: amount, note: '' };
    var uniq = types.filter(function (t, i, l) { return l.indexOf(t) === i; });
    var how = uniq.map(function (t) { return def.immune.indexOf(t) >= 0 ? 'immune' : def.resist.indexOf(t) >= 0 ? 'resist' : def.vuln.indexOf(t) >= 0 ? 'vuln' : 'normal'; });
    var same = how.every(function (h) { return h === how[0]; });
    if (!same) return { amount: amount, note: 'mixed damage types (' + uniq.join(', ') + '): check resistances by hand' };
    if (how[0] === 'immune') return { amount: 0, note: 'immune to ' + uniq.join('/') };
    if (how[0] === 'resist') return { amount: Math.floor(amount / 2), note: 'resistant to ' + uniq.join('/') + ' (halved from ' + amount + ')' };
    if (how[0] === 'vuln') return { amount: amount * 2, note: 'vulnerable to ' + uniq.join('/') + ' (doubled from ' + amount + ')' };
    return { amount: amount, note: '' };
  }

  /**
   * A character's defenses from the features on its sheet (FogDeriveCharacter's derived.features). Only plain, always-on
   * wording from species traits and feats counts ("You have Resistance to Poison damage", "You are immune to the Poisoned
   * condition"). Any other feature that mentions Resistance or immunity (Rage, a resistance chosen by ancestry) is named
   * in `unsure`, and `note` tells the DM those resistances were not applied.
   */
  function pcDefenses(features) {
    var d = { resist: [], immune: [], vuln: [], condImmune: [], unsure: [], note: '' };
    (features || []).forEach(function (f) {
      var txt = clean(f && f.description);
      if (!/resistan|immun/i.test(txt)) return;
      var plain = f.kind === 'species' || f.kind === 'feat';
      var unsure = false;
      txt.split(/\n+|\.\s+/).forEach(function (raw) {
        var st = raw.replace(/^[\s*-]+/, '').trim();
        if (!/resistan|immun/i.test(st)) return;
        var cond = /\b(?:while|during|until|when|whenever|if|as a reaction|can|choose|chosen|determined|associated)\b/i.test(st);
        var r = /^you have resistance to ([a-z ,]+?) damage\b/i.exec(st);
        var ci = /^you (?:are|have) immun(?:e|ity) to (?:the )?([a-z ,]+?) conditions?\b/i.exec(st);
        var di = /^you (?:are|have) immun(?:e|ity) to ([a-z ,]+?) damage\b/i.exec(st);
        var got = false;
        if (plain && !cond && r) { pick(DAMAGE_TYPES, r[1]).forEach(function (x) { got = true; if (d.resist.indexOf(x) < 0) d.resist.push(x); }); }
        if (plain && !cond && di) { pick(DAMAGE_TYPES, di[1]).forEach(function (x) { got = true; if (d.immune.indexOf(x) < 0) d.immune.push(x); }); }
        if (plain && !cond && ci) { pick(CONDITIONS, ci[1]).forEach(function (x) { got = true; if (d.condImmune.indexOf(x) < 0) d.condImmune.push(x); }); }
        if (!got && /resistance to|immune to|immunity to/i.test(st)) unsure = true;
      });
      if (unsure && d.unsure.indexOf(f.name) < 0) d.unsure.push(String(f.name || 'a feature'));
    });
    if (d.unsure.length) d.note = 'resistances not applied from ' + d.unsure.join(', ') + ' (the tracker can\'t tell when they apply): adjust by hand if needed.';
    return d;
  }

  function conditionsIn(text) {
    var t = String(text || '');
    var out = [];
    // Only wording that IMPOSES a condition ("the target has the Grappled condition", "is knocked Prone"); a check such as
    // "if the target is Prone" is not counted.
    CONDITIONS.forEach(function (c) {
      var re = new RegExp('\\b(?:has|have|gains?) the ' + c + ' condition' + (c === 'Prone' ? '|\\b(?:knocked|falls?) Prone' : ''), 'i');
      if (re.test(t) && !new RegExp('\\b(?:doesn.t|don.t|not) (?:have|has) the ' + c, 'i').test(t) && out.indexOf(c) < 0) out.push(c);
    });
    return out;
  }

  /** Advantage / disadvantage from SRD 5.2.1 conditions (only what the conditions themselves say). */
  function rollModeFor(attacker, target, attackKind) {
    var adv = [], dis = [];
    var ac = (attacker && attacker.conditions) || [], tc = (target && target.conditions) || [];
    if (ac.indexOf('Blinded') >= 0) dis.push(attacker.name + ' is Blinded');
    if (ac.indexOf('Poisoned') >= 0) dis.push(attacker.name + ' is Poisoned');
    if (ac.indexOf('Frightened') >= 0) dis.push(attacker.name + ' is Frightened (if the source is in sight)');
    if (ac.indexOf('Prone') >= 0) dis.push(attacker.name + ' is Prone');
    if (ac.indexOf('Restrained') >= 0) dis.push(attacker.name + ' is Restrained');
    if (ac.indexOf('Invisible') >= 0) adv.push(attacker.name + ' is Invisible');
    if (tc.indexOf('Blinded') >= 0) adv.push(target.name + ' is Blinded');
    if (tc.indexOf('Restrained') >= 0) adv.push(target.name + ' is Restrained');
    if (tc.indexOf('Paralyzed') >= 0) adv.push(target.name + ' is Paralyzed');
    if (tc.indexOf('Stunned') >= 0) adv.push(target.name + ' is Stunned');
    if (tc.indexOf('Unconscious') >= 0) adv.push(target.name + ' is Unconscious');
    if (tc.indexOf('Petrified') >= 0) adv.push(target.name + ' is Petrified');
    if (tc.indexOf('Invisible') >= 0) dis.push(target.name + ' is Invisible');
    if (tc.indexOf('Prone') >= 0) (attackKind === 'ranged' ? dis : adv).push(target.name + ' is Prone (' + (attackKind === 'ranged' ? 'ranged' : 'assumed within 5 feet') + ')');
    var mode = adv.length && !dis.length ? 'advantage' : dis.length && !adv.length ? 'disadvantage' : 'normal';
    return { mode: mode, why: adv.concat(dis), cancelled: !!(adv.length && dis.length), adv: adv, dis: dis };
  }

  function rechargeMin(text) { var m = /Recharge\s+(\d)/i.exec(String(text || '')); return m ? Number(m[1]) : null; }

  /** "makes two Claw attacks and one Bite attack" → [Claw, Claw, Bite]; null when it can't be read with certainty. */
  function multiattack(entry, actions) {
    var ma = entry && (entry.actions || []).find(function (a) { return /^Multiattack/i.test(a.name || ''); });
    if (!ma) return null;
    var text = String(ma.text || '').replace(/_/g, '');
    var byName = function (n) { n = n.toLowerCase(); return actions.find(function (a) { return a.type !== 'text' && a.group === 'action' && a.name.toLowerCase().replace(/\s*\(.*\)$/, '') === n; }); };
    var out = [];
    var re = /\b(one|two|three|four|five|six)\s+([A-Z][\w' -]*?)\s+attacks?\b/g, m;
    while ((m = re.exec(text))) {
      var a = byName(m[2].trim());
      if (!a) return null; // a name we can't match exactly: let the DM run it
      for (var i = 0; i < NUM[m[1].toLowerCase()]; i++) out.push(a);
    }
    if (!out.length) {
      // "makes two attacks, using X or Y": use the strongest of the named ones
      var n = /makes\s+(one|two|three|four|five|six)\s+attacks/i.exec(text);
      var named = actions.filter(function (a) { return a.type === 'attack' && a.group === 'action' && text.indexOf(a.name.replace(/\s*\(.*\)$/, '')) >= 0; });
      if (n && named.length) { var best = named.sort(function (x, y) { return avg(y) - avg(x); })[0]; for (var j = 0; j < NUM[n[1].toLowerCase()]; j++) out.push(best); }
    }
    return out.length ? out : null;
  }

  function diceAvg(dice) {
    var s = String(dice || '').replace(/\s+/g, '').replace(/−/g, '-');
    var m = /^(\d+)d(\d+)([+-]\d+)?$/.exec(s);
    return m ? Number(m[1]) * (Number(m[2]) + 1) / 2 + Number(m[3] || 0) : Number(s) || 0;
  }
  function diceOnlyAvg(dice) { var m = /^(\d+)d(\d+)/.exec(String(dice || '').replace(/\s+/g, '')); return m ? Number(m[1]) * (Number(m[2]) + 1) / 2 : 0; }
  function avg(a) { return (a.damage || []).reduce(function (s, d) { return s + (Number(d.average) || diceAvg(d.dice)); }, 0); }
  function standing(c) { return c && !c.removed && c.hp > 0; }
  function abilityMod(entry, key) {
    var v = entry && entry.abilities && entry.abilities[key] ? parseInt(String(entry.abilities[key].mod || '0').replace('−', '-'), 10) : NaN;
    return isFinite(v) ? v : 0;
  }
  function intScore(entry) { var v = entry && entry.abilities && entry.abilities.int ? Number(entry.abilities.int.score) : NaN; return isFinite(v) ? v : 10; }

  function turnKey(enc) { return enc ? enc.round + ':' + enc.turnId : ''; }

  // ---- limited uses, recharge, Legendary locks ---------------------------------------------------------------------------
  /** { key, max } for an X/Day ability (or a spell with its own count); "Recharge after a Short or Long Rest" is once. */
  function usesOf(a) {
    if (!a) return null;
    if (a.uses) return a.uses;
    var m = /(\d+)\/Day/i.exec(String(a.recharge || '') + ' ' + String(a.name || ''));
    if (m) return { key: a.id, max: Number(m[1]) };
    if (/Recharge after a (?:Short|Long)/i.test(String(a.recharge || '') + ' ' + String(a.name || ''))) return { key: a.id, max: 1 };
    return null;
  }
  function usedCount(enc, cid, key) { return (enc.uses && enc.uses[cid] && enc.uses[cid][key]) || 0; }
  function usesLeft(enc, cid, a) { var u = usesOf(a); return u ? Math.max(0, u.max - usedCount(enc, cid, u.key)) : Infinity; }
  function spendUse(enc, cid, a) {
    var u = usesOf(a);
    if (!u) return;
    enc.uses = enc.uses || {}; enc.uses[cid] = enc.uses[cid] || {};
    enc.uses[cid][u.key] = (enc.uses[cid][u.key] || 0) + 1;
  }
  function charged(enc, cid, a) { return !(rechargeMin(a.recharge) && enc.recharge && enc.recharge[cid] && enc.recharge[cid][a.id]); }
  function locked(enc, cid, a) { return !!(enc.legendLock && enc.legendLock[cid] && enc.legendLock[cid].indexOf(a.id) >= 0); }
  function selfLocks(a) { return /can.t (?:take|use) this action again until the start of its next turn/i.test(String(a.text || '')); }
  function available(enc, c, a) { return charged(enc, c.id, a) && usesLeft(enc, c.id, a) > 0 && !locked(enc, c.id, a); }

  // ---- what the text of an action says beyond its numbers ------------------------------------------------------------------
  var DMG_RE = /(\d+)\s*\((\d+d\d+(?:\s*[+−-]\s*\d+)?)\)\s*([A-Za-z]+)\s+damage/g;
  var SAVE_RE = /(Strength|Dexterity|Constitution|Intelligence|Wisdom|Charisma) Saving Throw:?\s*DC\s*(\d+)/i;

  /**
   * When a sentence starts with "If …", what decides it. Sizes and "is a creature" hold for player characters (Small or
   * Medium); "isn't an Undead or elf" holds unless the character is one (said in the notes); anything that depends on
   * movement or something the tracker doesn't know is NOT applied.
   */
  function gateOf(sentence) {
    var s = String(sentence || '').trim();
    var m = /^If ([^,]+),/i.exec(s);
    if (!m) return { ok: true };
    var c = m[1];
    if (/attack roll had Advantage|had Advantage on the attack roll/i.test(c) && !/\band\b/.test(c)) return { adv: true };
    var failing = function () { var ps = c.split(/\s+and\s+/); return (ps.find(function (x) { return !/^(?:the )?target is (?:a |an )?(?:(?:Tiny|Small|Medium|Large|Huge|Gargantuan)(?: or (?:smaller|larger))?\s+)?creature$/i.test(x.trim()); }) || c).trim(); };
    if (/moved|was|wasn.t|took|isn.t (?:in|on)|in (?:dim|bright)|sunlight|ally|allies|is (?:Prone|Grappled|Restrained|Bloodied)|Hit Points|lair|underwater|fails? (?:the|a) save by|had Advantage/i.test(c)) return { ok: false, why: failing() };
    if (/^(?:the )?target is (?:a |an )?(?:(?:Tiny|Small|Medium|Large|Huge|Gargantuan)(?: or (?:smaller|larger))?\s+)?creature\b(?:\s+that isn.t (?:an? )?([\w ,]+?))?\s*$/i.test(c)) {
      var not = /that isn.t (?:an? )?([\w ,]+)$/i.exec(c);
      return { ok: true, check: not ? 'unless the target is ' + not[1].replace(/\s+or\s+/g, ' or ') : '' };
    }
    if (/^(?:the )?target is (?:a |an )?(?:Tiny|Small|Medium|Large|Huge|Gargantuan)(?: or (?:smaller|larger))?\b/i.test(c)) return { ok: true };
    return { ok: false, why: c };
  }

  /**
   * The riders of an attack's Hit text (or a save's Failure text): damage pieces with what decides them, conditions with
   * their duration, an embedded saving throw ("… subjected to the following effect. Constitution Saving Throw: DC 10.
   * Failure: Paralyzed"), and healing the attacker gains from the damage ("regains Hit Points equal to that amount").
   */
  function riders(a, actorName) {
    var cache = a.__riders;
    if (cache && cache.forName === (actorName || '')) return cache;
    var text = clean(a.type === 'attack' ? (a.onHit || '') : a.type === 'save' ? (a.onFail || '') : '');
    var out = { parts: [], conds: [], save: null, heal: null, notes: [], forName: actorName || '' };
    // "Second Failure: …" (Sleep Breath, Petrifying Bite, Petrifying Gaze…) happens on a LATER failed save, never now:
    // it is cut off here and handed to the DM as a note.
    var second = /\s*Second Failure:\s*([\s\S]*)$/i.exec(text);
    if (second) {
      text = text.slice(0, second.index);
      var said = second[1].trim().split(/(?<=\.)\s+(?=[A-Z])/)[0];
      if (said.length > 200) said = said.slice(0, 200).replace(/\s+\S*$/, '') + '…';
      else if (!/[.!?)]$/.test(said)) said = said.replace(/\s+\S*$/, '') + '…'; // the source text was cut short mid-word
      out.notes.push('On a second failed save: ' + said + ' Apply it yourself if that happens.');
    }
    var sv = SAVE_RE.exec(text);
    var before = sv ? text.slice(0, sv.index) : text;
    var after = sv ? text.slice(sv.index + sv[0].length) : '';
    if (sv) {
      var fail = /Failure:\s*([\s\S]*?)(?:Success:|Failure or Success:|Second Failure:|$)/i.exec(after);
      out.save = { dc: Number(sv[2]), ability: ABIL[cap(sv[1])], abilityName: cap(sv[1]) };
      after = fail ? fail[1] : after;
    }
    function scan(chunk, viaSave) {
      // sentence by sentence, so "If … , the target has the Prone condition" is decided by its own "If"
      String(chunk || '').split(/(?<=\.)\s+(?=[A-Z])/).forEach(function (sentence) {
        var g = gateOf(sentence);
        var m;
        DMG_RE.lastIndex = 0;
        var prevEnd = 0;
        while ((m = DMG_RE.exec(sentence))) {
          var tail = sentence.slice(m.index + m[0].length, m.index + m[0].length + 80);
          var lead = sentence.slice(prevEnd, m.index);
          prevEnd = m.index + m[0].length;
          var ADV = /^\s*,?\s*if (?:the attack roll had Advantage|the [\w' -]+? had Advantage on the attack roll)/i;
          var adv = !!g.adv || ADV.test(tail);
          var ok = g.ok !== false && !/^\s*,?\s*if /i.test(tail);
          var part = { average: Number(m[1]), dice: m[2].replace(/\s+/g, ''), type: cap(m[3]), adv: adv, ok: ok || adv, viaSave: !!viaSave, why: ok || adv ? '' : (g.why || tail.replace(/^\s*,?\s*if\s*/i, '').split(/[.,]/)[0]).slice(0, 90) };
          // "11 (2d6 + 4) Piercing damage, or 18 (4d6 + 4) Piercing damage if … had Advantage": the second replaces the first
          if (/^\s*,?\s*or\s*$/i.test(lead) && out.parts.length && adv) out.parts[out.parts.length - 1].notAdv = true;
          out.parts.push(part);
        }
        var cs = conditionsIn(sentence);
        if (cs.length) {
          var dur = durationIn(sentence, actorName) || durationIn(chunk, actorName);
          if (dur && (dur.until === 'rounds' || dur.until === 'save') && !dur.early) { var early2 = earlyEnd(chunk); if (early2) dur = Object.assign({}, dur, { early: early2 }); }
          cs.forEach(function (cn) { if (!out.conds.some(function (x) { return x.name === cn; })) out.conds.push({ name: cn, ok: g.ok !== false && !g.adv, viaSave: !!viaSave, duration: dur, why: g.ok === false ? String(g.why || '').slice(0, 90) : '', check: g.check || '' }); });
        }
        if (g.ok === false && !cs.length && /condition/i.test(sentence)) out.notes.push('Not applied (the tracker can\'t tell): ' + sentence.trim().slice(0, 140));
        if (g.check) out.notes.push('Applied ' + g.check + ': undo it if that is the case.');
        var h = /regains? Hit Points equal to (half )?(?:that amount|the (?:(\w+) )?damage (?:dealt|taken))/i.exec(sentence);
        if (h && !out.heal) { var ht = h[2] || (/equal to the (\w+) damage (?:taken|dealt)/i.exec(sentence) || [])[1]; out.heal = { half: !!h[1], type: ht && DAMAGE_TYPES.indexOf(cap(ht)) >= 0 ? cap(ht) : null }; }
        if (/Hit Point maximum (?:decreases|is reduced)/i.test(sentence)) out.notes.push('Its Hit Point maximum reduction isn\'t tracked: lower it by hand.');
      });
    }
    scan(before, false);
    if (sv) scan(after, true);
    // Nothing found by sentence (unusual wording): fall back to the parsed damage of the action, unconditionally.
    if (!out.parts.length && (a.damage || []).length) out.parts = a.damage.map(function (d) { return { average: Number(d.average) || diceAvg(d.dice), dice: d.dice, type: d.type, adv: false, ok: true, viaSave: false }; });
    try { Object.defineProperty(a, '__riders', { value: out, enumerable: false, configurable: true, writable: true }); } catch (e) { /* frozen */ }
    return out;
  }

  /** How long an imposed condition lasts, from the wording. */
  function durationIn(text, actorName) {
    var t = String(text || '');
    if (/repeats? the save at the end of each of (?:its|their) turns/i.test(t)) return { until: 'save', rounds: /\b1 minute\b/i.test(t) ? 10 : null };
    // Basilisk / Medusa / Gorgon / Cockatrice: one repeat at the end of its next turn; a success ends it (a second failure is the DM's note)
    if (/repeats? the save at the end of (?:its|the target's) next turn/i.test(t) && !/until the end of (?:its|the target's) next turn/i.test(t)) return { until: 'save', rounds: null };
    var st = /until the start of (?:the )?([\w' -]+?)'s next turn/i.exec(t);
    if (st && !/target/i.test(st[1])) return { until: 'start', of: 'actor' };
    if (st) return { until: 'start', of: 'target' };
    if (/until the end of (?:its|the target's) next turn/i.test(t)) return { until: 'end', of: 'target' };
    if (/until the end of your next turn/i.test(t)) return { until: 'end', of: 'actor' };
    if (/until the start of its next turn/i.test(t)) return { until: 'start', of: 'target' };
    var esc = /escape DC (\d+)/i.exec(t);
    if (esc) return { until: 'escape', dc: Number(esc[1]) };
    if (/\bfor 1 minute\b/i.test(t)) return { until: 'rounds', rounds: 10, early: earlyEnd(t) };
    // longer than a fight: 10 rounds a minute, kept for the whole encounter
    var long = /\bfor (10 minutes|1 hour|8 hours|24 hours)\b/i.exec(t);
    if (long) return { until: 'rounds', rounds: { '10 minutes': 100, '1 hour': 600, '8 hours': 4800, '24 hours': 14400 }[long[1].toLowerCase()], early: earlyEnd(t) };
    return null;
  }
  /**
   * An ending the tracker can't see ("until it takes damage", "ends early if…", "or until the shrieker dies"): the
   * condition lasts its full duration and the report tells the DM to end it by hand. → the clause, or ''.
   */
  function earlyEnd(text) {
    var t = clean(text);
    var m = /\b(?:ends? (?:early )?(?:for (?:the|that) (?:target|creature) )?if [^.]+|(?:,|\bor) until (?!the (?:start|end) of)[^.]+)/i.exec(t);
    return m ? m[0].replace(/^,\s*/, '').replace(/\s+/g, ' ').trim().slice(0, 120) : '';
  }

  /** Who an action may target, from its wording ("one creature within 5 feet that has the Prone condition"). */
  function targetRule(a) {
    var t = clean(String(a.area || '') + ' ' + (a.type === 'attack' ? '' : ''));
    var r = { conds: null, zeroHp: false, note: '' };
    var m = /that (?:is willing or that )?has the ([A-Z][a-z]+(?:,? (?:or )?[A-Z][a-z]+)*) condition/.exec(t);
    if (m) r.conds = m[1].split(/,\s*|\s+or\s+/).map(function (x) { return x.replace(/^or\s+/, '').trim(); }).filter(Boolean);
    var g = /(?:creature|target)[^.]*?\bGrappled by the\b/i.exec(t);
    if (g) { r.conds = ['Grappled']; r.note = 'who is grappling whom isn\'t tracked'; }
    if (/has 0 Hit Points/i.test(t)) r.zeroHp = true;
    return r;
  }
  function allowedTarget(a, t) {
    var r = targetRule(a);
    if (r.zeroHp) return false; // never finishes off a character: the tracker leaves that to the DM
    if (r.conds && !r.conds.some(function (cn) { return (t.conditions || []).indexOf(cn) >= 0; })) return false;
    return true;
  }

  // ---- spells (2024 "Spellcasting" entries; the SRD 5.2.1 spell list) -------------------------------------------------------
  var spellIndexCache = null;
  function spellIndex() {
    var src = global.FogRules && global.FogRules.spells;
    if (!src) return null;
    if (spellIndexCache && spellIndexCache.src === src) return spellIndexCache.map;
    var map = {};
    Object.keys(src).forEach(function (k) { var s = src[k]; if (s && s.name) map[s.name.toLowerCase()] = s; });
    spellIndexCache = { src: src, map: map };
    return map;
  }

  /** The spell names of a list ("_Detect Magic, Fireball_ (level 5 version), _Shield_") with the level each is cast at. */
  function spellNames(line) {
    var out = [];
    var re = /_([^_]+)_(\s*\(level (\d+) version\))?/g, m;
    while ((m = re.exec(line))) {
      var names = m[1].split(/,\s*/).map(function (n) { return n.replace(/^or\s+/i, '').replace(/[,.]$/, '').trim(); }).filter(Boolean);
      names.forEach(function (n, i) { out.push({ name: n, level: i === names.length - 1 && m[3] ? Number(m[3]) : null }); });
    }
    return out;
  }

  /** A 2024 "Spellcasting" action or trait → { dc, attack, ability, mod, groups:[{ perDay, each, spells }] } (null: none / 2014 slots). */
  function spellcasting(entry) {
    if (!entry) return null;
    var sc = (entry.actions || []).concat(entry.traits || []).find(function (a) { return /^Spellcasting/i.test(a.name || ''); });
    if (!sc) return null;
    var t = String(sc.text || '');
    var dc = /spell save DC (\d+)/i.exec(t);
    if (!dc) return null;
    var hit = /([+−-]\d+) to hit with spell attacks/i.exec(t);
    var ab = /using (Strength|Dexterity|Constitution|Intelligence|Wisdom|Charisma) as the spellcasting ability/i.exec(t);
    var key = ab ? ABIL[cap(ab[1])] : null;
    var out = { dc: Number(dc[1]), attack: hit ? Number(hit[1].replace('−', '-')) : Number(dc[1]) - 8, ability: key, mod: key ? abilityMod(entry, key) : 0, groups: [], inActions: (entry.actions || []).indexOf(sc) >= 0 };
    t.split('\n').forEach(function (line) {
      var m = /^\s*\*\*([^*]+?):?\*\*:?\s*(.*)$/.exec(line);
      if (!m) return;
      var label = m[1].replace(/:$/, '').trim();
      var pd = /(\d+)\/Day/i.exec(label);
      if (!/At Will/i.test(label) && !pd) return;
      out.groups.push({ perDay: pd ? Number(pd[1]) : null, each: /Each/i.test(label), label: label, spells: spellNames(m[2]) });
    });
    return out;
  }

  /** One SRD spell as an action the engine can resolve (null when its effect isn't plain damage or healing). */
  function spellAction(spell, level, sc, group, uses) {
    if (!spell || spell.concentration) return null;
    var desc = clean(spell.description || '').replace(/\s+/g, ' ');
    var L = Math.max(spell.level || 0, level || spell.level || 0);
    var hl = String(spell.higherLevels || '');
    var up = /(?:damage|healing) increases by (\d+)d(\d+) for each (?:spell )?slot level above (\d+)/i.exec(hl);
    var plus = function (dice) {
      if (!up || L <= Number(up[3])) return dice;
      var m = /^(\d+)d(\d+)(.*)$/.exec(dice);
      if (!m || m[2] !== up[2]) return dice;
      return (Number(m[1]) + (L - Number(up[3])) * Number(up[1])) + 'd' + m[2] + m[3];
    };
    var label = spell.name + (level && level > (spell.level || 0) ? ' (level ' + level + ')' : '');
    var base = { id: 'spell:' + slug(spell.name) + (L !== spell.level ? '-' + L : ''), name: label, group: group || 'action', spell: true, level: L, text: desc.slice(0, 400), damage: [], uses: uses || null, recharge: null };
    var area = /(\d+)-foot(?:-radius)?(?:, \d+-foot-high)? (Sphere|Cone|Cube|Line|Cylinder|Emanation)/i.exec(desc);
    var heal = /regains (?:a number of )?Hit Points equal to (\d+d\d+) plus your spellcasting ability modifier/i.exec(desc);
    if (heal) {
      var hd = plus(heal[1]);
      return Object.assign(base, { type: 'heal', healDice: hd + (sc.mod ? (sc.mod > 0 ? '+' : '') + sc.mod : ''), healAvg: diceAvg(hd) + sc.mod, multi: false, reach: spell.range || '' });
    }
    var rays = /\b(one|two|three|four) [\w ]*?rays?\b[\s\S]*?Make a (ranged|melee) spell attack for each ray\. On a hit, the target takes (\d+d\d+) (\w+) damage/i.exec(desc);
    if (rays) {
      var n = NUM[rays[1].toLowerCase()];
      var more = /one additional ray for each (?:spell )?slot level above (\d+)/i.exec(hl);
      if (more && L > Number(more[1])) n += L - Number(more[1]);
      return Object.assign(base, { type: 'attack', attackKind: rays[2].toLowerCase(), bonus: sc.attack, reach: spell.range || '', hits: n, damage: [{ dice: rays[3], average: diceAvg(rays[3]), type: cap(rays[4]) }], onHit: '' });
    }
    var atk = /Make a (melee|ranged) spell attack against the target\. On a hit, (?:the target|it) takes (\d+d\d+) (\w+) damage/i.exec(desc);
    if (atk) {
      var tail = desc.slice(atk.index + atk[0].length, atk.index + atk[0].length + 200);
      var ad = plus(atk[2]);
      return Object.assign(base, { type: 'attack', attackKind: atk[1].toLowerCase(), bonus: sc.attack, reach: spell.range || '', damage: [{ dice: ad, average: Math.floor(diceAvg(ad)), type: cap(atk[3]) }], onHit: Math.floor(diceAvg(ad)) + ' (' + ad + ') ' + cap(atk[3]) + ' damage' + tail.split(/(?<=\.)\s/)[0] });
    }
    var sv = /makes? an? (Strength|Dexterity|Constitution|Intelligence|Wisdom|Charisma) saving throw(?:,|\.)?\s*(?:On a failed save, (?:a creature|it|the target) takes|A creature takes|taking) (\d+d\d+(?: \+ \d+)?) (\w+) damage(?: and (\d+d\d+) (\w+) damage)?/i.exec(desc);
    if (sv) {
      var dmg = [{ dice: plus(sv[2].replace(/\s+/g, '')), type: cap(sv[3]) }];
      if (sv[4]) dmg.push({ dice: sv[4], type: cap(sv[5]) });
      dmg.forEach(function (d) { d.average = diceAvg(d.dice); });
      var head = desc.slice(Math.max(0, sv.index - 220), sv.index + 40);
      return Object.assign(base, { type: 'save', ability: ABIL[cap(sv[1])], abilityName: cap(sv[1]), dc: sc.dc, area: area ? area[0] : '', multi: /\bEach creature\b/i.test(head), half: /half as much damage/i.test(desc), damage: dmg, onFail: '', onSuccess: /half as much damage/i.test(desc) ? 'Half damage.' : '' });
    }
    return null;
  }

  /**
   * The damaging and healing spells a creature can cast (2024 stat blocks): the Spellcasting action's lists (At Will,
   * X/Day, X/Day Each) and bonus actions that cast spells ("Divine Aid (3/Day): casts Bless … Healing Word"). Spells the
   * engine can't resolve (control, summons, concentration) are left out; the plan says the creature has them.
   */
  function spellActions(entry) {
    var idx = spellIndex();
    var sc = spellcasting(entry);
    if (!idx || !sc) return [];
    var out = [], seen = {};
    function add(a) { if (a && !seen[a.id + ':' + a.group]) { seen[a.id + ':' + a.group] = true; out.push(a); } }
    if (sc.inActions) sc.groups.forEach(function (g, gi) {
      g.spells.forEach(function (s) {
        var uses = g.perDay ? { key: g.each || g.spells.length === 1 ? 'spell:' + slug(s.name) : 'spells:' + gi, max: g.perDay } : null;
        add(spellAction(idx[s.name.toLowerCase()], s.level, sc, 'action', uses));
      });
    });
    (entry.bonusActions || []).forEach(function (b) {
      if (!/\bcasts?\b/i.test(b.text || '') || !/same spellcasting ability as Spellcasting|spellcasting ability/i.test(b.text || '')) return;
      var pd = /(\d+)\/Day/i.exec(b.name || '');
      var uses = pd ? { key: 'bonus:' + slug(b.name), max: Number(pd[1]) } : null;
      spellNames(b.text).forEach(function (s) { add(spellAction(idx[s.name.toLowerCase()], s.level, sc, 'bonus', uses)); });
    });
    return out;
  }

  // ---- the Multiattack routine ---------------------------------------------------------------------------------------------
  /**
   * The routine, read from its own words: attack slots (each with the actions it may use), "and uses X" slots, "It can
   * replace one attack with …", and "… or uses X twice" (an alternative). null when it can't be read with certainty.
   *   extra: spell actions (for "Spellcasting to cast _Scorching Ray_").
   */
  function routine(entry, actions, extra) {
    var ma = entry && (entry.actions || []).find(function (a) { return /^Multiattack/i.test(a.name || ''); });
    if (!ma) return null;
    var all = (actions || []).concat(extra || []);
    var byName = function (n) {
      n = baseName(String(n).replace(/^(?:a use of|a|an|the|its)\s+/i, '').replace(/\s+(?:attack|attacks)$/i, '').replace(/\s+if available$/i, ''));
      return all.find(function (a) { return a.group === 'action' && a.type !== 'text' && baseName(a.name) === n; }) || null;
    };
    var spellRef = function (s) {
      var m = /Spellcasting(?: to cast)?\s*_?([^_.(]+)_?(?:\s*\(level (\d+) version\))?/i.exec(s);
      if (!m) return null;
      var name = (m[1] || '').trim();
      if (!name) return (extra || []).filter(function (a) { return a.group === 'action'; });
      var lvl = m[2] ? Number(m[2]) : null;
      return (extra || []).filter(function (a) { return a.group === 'action' && baseName(a.name) === baseName(name) && (!lvl || a.level >= lvl); });
    };
    var raw = String(ma.text || '');
    var text = raw.replace(/_/g, '');
    var notes = [];
    var out = { slots: [], uses: [], replace: null, alt: null, notes: notes };
    var replaceM = /It can replace (one|two|any|the [A-Z][\w' -]*?) attacks? with ([^.]*)\./i.exec(raw);
    var main = text.split(/\.\s/)[0].replace(/\.$/, '');
    var altM = /attacks? or uses? ([A-Z][\w' -]+?) (twice|once|thrice)$/i.exec(main);
    if (altM) {
      var alt = byName(altM[1]);
      if (alt) out.alt = { slots: Array.apply(null, Array(NUM[altM[2].toLowerCase()])).map(function () { return [alt]; }), uses: [], replace: null };
      main = main.slice(0, altM.index) + 'attacks';
    }
    var re = /\b(one|two|three|four|five|six|seven|eight)\s+([A-Z][\w' -]*?(?:\s+or\s+[A-Z][\w' -]*?)?)\s+attacks?\b/g, m;
    while ((m = re.exec(main))) {
      var opts = m[2].split(/\s+or\s+/).map(byName);
      if (opts.some(function (x) { return !x; })) return null; // a name we can't match exactly: let the DM run it
      for (var i = 0; i < NUM[m[1].toLowerCase()]; i++) out.slots.push(opts);
    }
    var any = /makes\s+(one|two|three|four|five|six|seven|eight)\s+attacks,\s+using\s+([^.]+?)\s+in any combination/i.exec(main);
    if (any) {
      var named = any[2].split(/,\s*(?:or\s+|and\s+)?|\s+or\s+|\s+and\s+/).map(byName).filter(Boolean);
      if (!named.length) return null;
      for (var j = 0; j < NUM[any[1].toLowerCase()]; j++) out.slots.push(named);
    }
    if (!out.slots.length && !out.alt) return null;
    // "… and uses Dreadful Glare", "uses either A or B if available", "uses Antennae twice", "can use Entangling Rope"
    var ure = /\b(?:can )?uses? (?:either )?(.+?)(?=,? and makes\b|,? and it\b|$)/g, u;
    var tail = main.replace(re, '').replace(any ? any[0] : '\u0000', '');
    while ((u = ure.exec(tail))) {
      var list = u[1].replace(/\s+if available$/i, '').trim();
      var times = 1;
      var tw = /\s+(twice|thrice)$/i.exec(list);
      if (tw) { times = NUM[tw[1].toLowerCase()]; list = list.slice(0, tw.index); }
      var names = list.split(/,\s*(?:or\s+)?|\s+or\s+/).filter(Boolean);
      var options = [];
      names.forEach(function (n) {
        if (/^Spellcasting/i.test(n)) (spellRef(n) || []).forEach(function (s) { options.push(s); });
        else { var a = byName(n); if (a) options.push(a); }
      });
      if (options.length) for (var k = 0; k < times; k++) out.uses.push(options);
      else notes.push('Its Multiattack also uses ' + list + ': run that part yourself.');
    }
    if (replaceM) {
      var rep = clean(replaceM[2]).replace(/\s+if available$/i, '');
      var parts = rep.split(/\s*\((?:A|B|C)\)\s*|\s+or\s+(?=\(|Spellcasting|a use|an? [A-Z])/).map(function (x) { return x.trim().replace(/^or\s+/, ''); }).filter(Boolean);
      var ropts = [];
      parts.forEach(function (p) {
        p = p.replace(/^a use of\s+/i, '');
        if (/^Spellcasting/i.test(p)) (spellRef(replaceM[2].slice(replaceM[2].indexOf('Spellcasting'))) || []).forEach(function (s) { ropts.push(s); });
        else { var a = byName(p); if (a) ropts.push(a); }
      });
      var only = /^the (.+)$/i.exec(replaceM[1]);
      if (ropts.length) out.replace = { count: replaceM[1].toLowerCase() === 'two' ? 2 : 1, options: ropts, slot: only ? baseName(only[1]) : null };
    }
    return out;
  }

  // ---- expected values (only to rank choices; the dice decide) -------------------------------------------------------------
  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
  function pHit(bonus, ac, mode) {
    if (ac == null) return 0.6;
    var p = clamp((21 - (ac - (Number(bonus) || 0))) / 20, 0.05, 0.95);
    return mode === 'advantage' ? 1 - (1 - p) * (1 - p) : mode === 'disadvantage' ? p * p : p;
  }
  function pCrit(mode) { return mode === 'advantage' ? 0.0975 : mode === 'disadvantage' ? 0.0025 : 0.05; }
  function pFail(dc, bonus) { return clamp((dc - 1 - (Number(bonus) || 0)) / 20, 0.05, 0.95); }

  function distCells(a, b) { return a && b ? Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y)) : null; }
  function feetIn(text, re) { var m = re.exec(String(text || '')); return m ? Number(m[1]) : null; }
  function reachFt(a) { return feetIn(a.reach, /reach (\d+) ft/i) || (a.attackKind === 'melee' ? 5 : null); }
  function rangeFt(a) { var m = /range (\d+)(?:\/(\d+))? ft/i.exec(String(a.reach || '')); return m ? { normal: Number(m[1]), long: m[2] ? Number(m[2]) : Number(m[1]) } : null; }

  /** The context the engine decides in (built once per plan / execute). */
  function ctxOf(o) {
    var enc = o.enc, c = o.actor;
    var entry = o.entry || null;
    var pos = o.positions || null;
    var me = pos ? pos[c.id] : null;
    var speed = o.speedFt != null ? o.speedFt : feetIn(entry && entry.speed, /^\s*(\d+)\s*ft/i);
    var smart = intScore(entry) >= 6;
    var traits = (entry && entry.traits || []).map(function (t) { return String(t.name || ''); });
    return {
      enc: enc, actor: c, entry: entry, pos: pos, me: me, speed: speed, smart: smart,
      packTactics: traits.some(function (n) { return /^Pack Tactics/i.test(n); }),
      saveBonus: o.saveBonus || function () { return null; },
      defensesOf: o.defensesOf || function () { return null; },
      notes: [],
    };
  }

  /** Where the attacker stands relative to a target: { ok, mode extras, note } (all reachable when positions are unknown). */
  function reachFor(cx, a, t) {
    if (!cx.pos || !cx.me || !cx.pos[t.id] || a.type === 'heal') return { ok: true, known: false };
    var d = distCells(cx.me, cx.pos[t.id]) * 5;
    var move = cx.speed != null ? cx.speed : 30;
    if ((cx.actor.conditions || []).some(function (n) { return n === 'Grappled' || n === 'Restrained'; })) move = 0;
    if (a.type === 'attack') {
      var rch = reachFt(a), rng = rangeFt(a);
      var meleeOk = a.attackKind !== 'ranged' && rch != null && d <= move + rch;
      var rangedOk = rng && d <= rng.long + move;
      if (!meleeOk && !rangedOk) return { ok: false, known: true, d: d };
      var useRanged = !meleeOk || (rng && d > rch && a.attackKind !== 'melee');
      var out = { ok: true, known: true, d: d, ranged: !!useRanged, move: useRanged ? Math.max(0, d - (rng ? rng.normal : d)) : Math.max(0, d - rch) };
      if (useRanged && rng && d - Math.min(move, Math.max(0, d - rng.normal)) > rng.normal) out.long = true;
      return out;
    }
    var within = feetIn(a.area, /within (\d+) (?:feet|ft)/i) || feetIn(a.area, /(\d+)-foot (?:Emanation|Cone|Line)/i);
    if (within != null && d > within + move) return { ok: false, known: true, d: d };
    return { ok: true, known: true, d: d };
  }

  /** The roll mode against a target, with what positions add (long range, a foe next to a ranged attacker, Pack Tactics). */
  function modeFor(cx, a, t, where) {
    var kind = where && where.known ? (where.ranged ? 'ranged' : 'melee') : (a.attackKind === 'ranged' ? 'ranged' : 'melee');
    var rm = rollModeFor(cx.actor, t, kind);
    var adv = rm.adv.slice(), dis = rm.dis.slice();
    if (where && where.long) dis.push('beyond normal range');
    if (where && where.known && where.ranged && cx.pos) {
      var near = cx.enc.combatants.some(function (x) { return x.kind === 'pc' && standing(x) && cx.pos[x.id] && distCells(cx.me, cx.pos[x.id]) <= 1 && NO_ACTIONS.every(function (n) { return (x.conditions || []).indexOf(n) < 0; }); });
      if (near) dis.push('an enemy is next to ' + cx.actor.name + ' (ranged attack)');
    }
    if (cx.packTactics && cx.pos && cx.pos[t.id]) {
      var ally = cx.enc.combatants.some(function (x) { return x.id !== cx.actor.id && x.kind !== 'pc' && standing(x) && cx.pos[x.id] && distCells(cx.pos[x.id], cx.pos[t.id]) <= 1 && (x.conditions || []).indexOf('Incapacitated') < 0; });
      if (ally) adv.push('Pack Tactics (an ally is next to ' + t.name + ')');
    }
    var mode = adv.length && !dis.length ? 'advantage' : dis.length && !adv.length ? 'disadvantage' : 'normal';
    return { mode: mode, why: adv.concat(dis), kind: kind };
  }

  function condWorth(cx, cn, t, best, dmg) {
    if ((t.conditions || []).indexOf(cn) >= 0) return 0;
    var def = cx.defensesOf(t);
    if (def && def.condImmune.indexOf(cn) >= 0) return 0;
    var survive = dmg != null && dmg >= effHp(t) ? 0.2 : 1; // a character who drops is Unconscious anyway
    return (COND_VALUE[cn] || 0.2) * best * survive;
  }

  /** Expected damage-equivalent of one action against one target (0 when it can't be used on it). */
  function expect(cx, a, t, best) {
    if (!a || !t) return 0;
    if (a.type === 'heal') return 0;
    if (!allowedTarget(a, t)) return 0;
    var where = reachFor(cx, a, t);
    if (!where.ok) return 0;
    var def = cx.defensesOf(t);
    var R = riders(a, cx.actor.name);
    var dmgOf = function (parts, withAdv) {
      return parts.filter(function (p) { return p.ok && (!p.adv || withAdv) && !(p.notAdv && withAdv); }).reduce(function (s, p) { return s + adjust(p.average || diceAvg(p.dice), [p.type], def).amount; }, 0);
    };
    var worth = best || avg(a) || 5;
    if (a.type === 'attack') {
      var mm = modeFor(cx, a, t, where);
      var p = pHit(a.bonus, t.ac, mm.mode), pc = pCrit(mm.mode);
      var auto = mm.kind === 'melee' && (t.conditions || []).some(function (n) { return n === 'Paralyzed' || n === 'Unconscious'; });
      var direct = R.parts.filter(function (x) { return !x.viaSave; }), saved = R.parts.filter(function (x) { return x.viaSave; });
      var base = dmgOf(direct, mm.mode === 'advantage');
      var critExtra = direct.filter(function (x) { return x.ok && (!x.adv || mm.mode === 'advantage') && !(x.notAdv && mm.mode === 'advantage'); }).reduce(function (s, x) { return s + diceOnlyAvg(x.dice); }, 0);
      var ev = p * base + (auto ? p : pc) * critExtra;
      var pf = R.save ? pFail(R.save.dc, cx.saveBonus(t, R.save.ability)) : 1;
      ev += p * pf * dmgOf(saved, false);
      R.conds.forEach(function (cd) { if (cd.ok) ev += p * (cd.viaSave ? pf : 1) * condWorth(cx, cd.name, t, worth, base); });
      return ev * (a.hits || 1);
    }
    if (a.type === 'save') {
      var bonus = cx.saveBonus(t, a.ability);
      var autoFail = (a.ability === 'str' || a.ability === 'dex') && (t.conditions || []).some(function (n) { return AUTO_FAIL_STR_DEX.indexOf(n) >= 0; });
      var f = autoFail ? 1 : pFail(a.dc, bonus);
      if (!autoFail && a.ability === 'dex' && (t.conditions || []).indexOf('Restrained') >= 0) f = 1 - (1 - f) * (1 - f);
      var full = dmgOf(R.parts, false);
      var ev2 = f * full + (1 - f) * (a.half ? Math.floor(full / 2) : 0);
      R.conds.forEach(function (cd) { if (cd.ok) ev2 += f * condWorth(cx, cd.name, t, worth, full); });
      return ev2;
    }
    return 0;
  }

  /** Area actions: how many characters the area is assumed to catch (positions inside areas aren't tracked). */
  function areaCap(a, n) {
    var t = String(a.area || '');
    var r = /(\d+)-foot(?:-radius)? (Sphere|Cylinder|Emanation|Cube|Cone|Line)/i.exec(t);
    if (!r) return /\beach\b|creatures/i.test(t) ? Math.min(n, 2) : n;
    var ft = Number(r[1]), shape = r[2].toLowerCase();
    var k = shape === 'cone' ? (ft >= 60 ? n : ft >= 30 ? 3 : 2) : shape === 'line' ? 2 : ft >= 20 ? n : ft >= 15 ? 3 : ft >= 10 ? 2 : 1;
    return Math.max(1, Math.min(n, k));
  }

  function effHp(t) { return Math.max(0, (t.hp || 0) + (t.tempHp || 0)); }

  /** The best target for one action: the most expected damage, plus dropping a character, Concentration, focus fire. */
  function bestTarget(cx, a, targets, best, exclude) {
    var top = null, topScore = 0;
    targets.forEach(function (t) {
      if (exclude && exclude.indexOf(t.id) >= 0) return;
      var ev = expect(cx, a, t, best);
      if (ev <= 0) return;
      var score = ev;
      var hit = a.type === 'attack' ? pHit(a.bonus, t.ac, 'normal') : 1;
      var onHit = avg(a) * (a.hits || 1);
      if (onHit >= effHp(t)) score += hit * 8;                       // can drop them this action
      if (cx.smart && t.concentration) score += 4;                    // break a spell
      if (t.hpMax) score += 2 * (1 - effHp(t) / t.hpMax);             // focus the wounded
      if (score > topScore) { topScore = score; top = t; }
    });
    return top ? { target: top, ev: expect(cx, a, top, best), score: topScore } : null;
  }

  function targetsOf(enc) { return enc.combatants.filter(function (t) { return t.kind === 'pc' && standing(t) && !t.hidden; }); }
  function alliesOf(enc, c) { return enc.combatants.filter(function (t) { return t.kind !== 'pc' && !t.removed && t.hp > 0 && t.hpMax > 0; }); }

  /** Who a healing action should heal: the most hurt ally (by share of its maximum), only when it needs it. */
  function healTarget(cx, a) {
    var amount = a.healAvg || 0;
    var list = alliesOf(cx.enc, cx.actor).filter(function (t) { return t.hp * 2 <= t.hpMax && t.hpMax - t.hp >= Math.max(3, amount * 0.6); });
    if (/\btouch\b/i.test(a.reach || '') && cx.pos && cx.me) list = list.filter(function (t) { return !cx.pos[t.id] || distCells(cx.me, cx.pos[t.id]) * 5 <= (cx.speed || 30) + 5; });
    list.sort(function (x, y) { return (x.hp / x.hpMax) - (y.hp / y.hpMax); });
    return list[0] || null;
  }

  /** The value of a whole routine (each slot's best option against its best target). */
  function routineValue(cx, r, targets, best) {
    var total = 0, chosen = [];
    var slotBest = function (opts) {
      var top = null;
      opts.forEach(function (a) {
        if (!available(cx.enc, cx.actor, a)) return;
        var bt = a.type === 'save' && a.multi ? areaValue(cx, a, targets, best) : bestTarget(cx, a, targets, best);
        if (bt && (!top || bt.ev > top.ev)) top = { action: a, ev: bt.ev };
      });
      return top;
    };
    r.slots.forEach(function (opts) { var b = slotBest(opts); chosen.push(b ? Object.assign({ opts: opts }, b) : null); total += b ? b.ev : 0; });
    r.uses.forEach(function (opts) {
      var b = slotBest(opts);
      if (b) { chosen.push(Object.assign({ use: true, opts: opts }, b)); total += b.ev; return; }
      // "… and uses Bite" (Bite needs a Grappled target): the attacks before it may grapple, so it stays in the routine
      var later = opts.find(function (a) { return available(cx.enc, cx.actor, a) && targetRule(a).conds; });
      if (later) chosen.push({ use: true, opts: opts, action: later, ev: 0 });
    });
    if (r.replace && chosen.length) {
      var rb = slotBest(r.replace.options);
      if (rb) {
        var atk = chosen.map(function (x, i) { return { x: x, i: i }; }).filter(function (o) { return o.x && !o.x.use && (!r.replace.slot || baseName(o.x.action.name) === r.replace.slot); }).sort(function (p, q) { return p.x.ev - q.x.ev; });
        var lose = atk.slice(0, r.replace.count).reduce(function (s, o) { return s + o.x.ev; }, 0);
        if (atk.length >= r.replace.count && rb.ev > lose * 1.05) {
          var drop = atk.slice(0, r.replace.count).map(function (o) { return o.i; });
          chosen = chosen.filter(function (x, i) { return drop.indexOf(i) < 0; });
          chosen.unshift(Object.assign({ replaced: true, opts: [rb.action] }, rb));
          total += rb.ev - lose;
        }
      }
    }
    return { total: total, chosen: chosen.filter(Boolean) };
  }
  function areaValue(cx, a, targets, best) {
    var evs = targets.map(function (t) { return { t: t, ev: expect(cx, a, t, best) }; }).filter(function (x) { return x.ev > 0; }).sort(function (x, y) { return y.ev - x.ev; });
    if (!evs.length) return null;
    var k = areaCap(a, evs.length);
    var pickd = evs.slice(0, k);
    return { target: pickd[0].t, targets: pickd.map(function (x) { return x.t; }), ev: pickd.reduce(function (s, x) { return s + x.ev; }, 0), assumed: k };
  }

  /**
   * o: { enc, actor, actions, entry, advice?, saveBonus?, defensesOf?, positions?, speedFt? }
   * Targets are the player characters still standing (hidden creatures and other monsters are never targeted). With no
   * positions, reach and range are assumed; the report says so.
   */
  function plan(o) {
    var enc = o.enc, c = o.actor;
    if (!c) return { ok: false, reason: 'Nobody is acting.' };
    if (c.kind === 'pc') return { ok: false, reason: 'Full Auto never plays player characters.' };
    if (c.removed || (c.hpMax > 0 && c.hp <= 0)) return { ok: false, reason: c.name + ' is out of the fight.', skip: true };
    var blocked = (c.conditions || []).filter(function (x) { return NO_ACTIONS.indexOf(x) >= 0; });
    if (blocked.length) return { ok: false, reason: c.name + ' is ' + blocked.join(' and ') + ' and can\'t take actions this turn.', skip: true };
    var targets = targetsOf(enc);
    var cx = ctxOf(o);
    var spells = o.spells || spellActions(o.entry);
    var acts = (o.actions || []).concat(spells.filter(function (s) { return !(o.actions || []).some(function (a) { return a.id === s.id && a.group === s.group; }); }));
    if (!targets.length) {
      // Nobody to attack: a healer still looks after its allies (an action, then a bonus action), otherwise over to the DM.
      var hs = [];
      ['action', 'bonus'].forEach(function (g) {
        var h = acts.filter(function (a) { return a.group === g && a.type === 'heal' && available(enc, c, a); })[0];
        var who = h && healTarget(cx, h);
        if (who) hs.push({ action: h, targetIds: [who.id], slot: g });
      });
      if (hs.length) return { ok: true, steps: hs, why: 'No character is standing, so ' + c.name + ' heals: ' + hs.map(function (x) { return nm(x.action); }).join(' and ') + '.', notes: [], best: 5 };
      return { ok: false, reason: 'No player character is standing for ' + c.name + ' to attack.' };
    }
    var mainOpts = acts.filter(function (a) { return a.group === 'action' && (a.type === 'attack' || a.type === 'save' || a.type === 'heal') && available(enc, c, a) && (a.type === 'heal' || riders(a, c.name).parts.some(function (p) { return p.ok; }) || riders(a, c.name).conds.some(function (x) { return x.ok; })); });
    if (!mainOpts.length) {
      if (!(o.actions || []).length && !spells.length) return { ok: false, reason: c.name + ' has no stat block linked (a custom creature), so there is nothing to play from. Run this turn yourself.' };
      return { ok: false, reason: c.name + ' has no attack or saving-throw action Full Auto can resolve (only text abilities, or none). Run this turn yourself.' };
    }
    var best = mainOpts.filter(function (a) { return a.type !== 'heal'; }).reduce(function (m, a) { return Math.max(m, avg(a)); }, 0) || 5;
    var notes = [];
    if ((c.conditions || []).indexOf('Charmed') >= 0) notes.push(c.name + ' is Charmed: who charmed it isn\'t tracked, so check it didn\'t attack its charmer.');
    if ((c.conditions || []).indexOf('Grappled') >= 0) notes.push(c.name + ' is Grappled: attacks against anyone but the grappler have Disadvantage (the grappler isn\'t tracked).');
    if (cx.packTactics && !cx.pos) notes.push('Pack Tactics isn\'t applied: there are no map positions to check its allies.');

    // 1. Foggy's suggestion, when it names a real, usable action and real targets
    if (o.advice && o.advice.action) {
      var sug = mainOpts.find(function (a) { return a.name === o.advice.action && a.type !== 'heal'; });
      var tids = (o.advice.targetIds || []).filter(function (id) { return targets.some(function (t) { return t.id === id; }); });
      if (sug) {
        var w0 = bestTarget(cx, sug, targets, best) || { target: targets[0] };
        if (!tids.length) tids = [w0.target.id];
        if (sug.type === 'save' && sug.multi) return { ok: true, steps: [{ action: sug, targetIds: tids, slot: 'action' }], byFoggy: true, notes: notes, why: 'Foggy chose ' + sug.name + '.' };
        return { ok: true, steps: [{ action: sug, targetIds: [tids[0]], slot: 'action' }], byFoggy: true, notes: notes, why: 'Foggy chose ' + sug.name + ' against ' + targets.find(function (t) { return t.id === tids[0]; }).name + '.' };
      }
    }

    // 2. Every option, valued: the Multiattack routine, each single action, an area, a heal
    var cands = [];
    var r = routine(o.entry, o.actions || [], spells);
    if (r) {
      var rv = routineValue(cx, r, targets, best);
      var av = r.alt ? routineValue(cx, r.alt, targets, best) : null;
      var useAlt = av && av.total > rv.total;
      var pickR = useAlt ? av : rv;
      if (pickR.total > 0) cands.push({ kind: 'routine', value: pickR.total, chosen: pickR.chosen, notes: r.notes });
    } else if (o.entry && (o.entry.actions || []).some(function (a) { return /^Multiattack/i.test(a.name || ''); })) {
      notes.push('Its Multiattack couldn\'t be read with certainty, so it makes one action. Add the rest by hand if needed.');
    }
    mainOpts.forEach(function (a) {
      if (a.type === 'heal') {
        var ht = healTarget(cx, a);
        if (ht) cands.push({ kind: 'heal', value: Math.min(ht.hpMax - ht.hp, a.healAvg) * (ht.hp * 4 <= ht.hpMax ? 1.4 : 0.9), action: a, target: ht });
        return;
      }
      if (a.type === 'save' && a.multi) {
        var area = areaValue(cx, a, targets, best);
        if (area) cands.push({ kind: 'area', value: area.ev, action: a, targets: area.targets, assumed: area.assumed, total: targets.length });
        return;
      }
      var bt = bestTarget(cx, a, targets, best);
      if (bt) cands.push({ kind: 'single', value: bt.ev, action: a, target: bt.target });
    });
    if (!cands.length) {
      var far = cx.pos && cx.me ? ' (none is within its reach or range on the map)' : '';
      return { ok: false, reason: c.name + ' has no target it can affect' + far + '. Run this turn yourself.' };
    }
    // Recharge abilities are worth using while charged; X/Day ones are kept for when they clearly beat the routine
    // or the creature is Bloodied.
    var bloodied = c.hpMax > 0 && c.hp * 2 <= c.hpMax;
    var unlimited = cands.filter(function (x) { return !x.action || !usesOf(x.action); }).reduce(function (m, x) { return Math.max(m, x.value); }, 0);
    cands.forEach(function (x) {
      x.score = x.value;
      if (x.action && rechargeMin(x.action.recharge)) x.score *= 1.15;
      if (x.action && usesOf(x.action) && !bloodied && x.value < unlimited * 1.25) x.score *= 0.6;
    });
    cands.sort(function (p, q) { return q.score - p.score; });
    var top = cands[0];
    var steps = [], why;
    if (top.kind === 'routine') {
      top.chosen.forEach(function (ch) {
        if (ch.action.type === 'save' && ch.action.multi) { var ar = areaValue(cx, ch.action, targets, best); steps.push({ action: ch.action, targetIds: ar ? ar.targets.map(function (t) { return t.id; }) : [], slot: 'action', area: true }); return; }
        var n = ch.action.hits || 1;
        var alts = (ch.opts || []).filter(function (x) { return !(x.type === 'save' && x.multi) && !x.hits; });
        for (var h = 0; h < n; h++) steps.push({ action: ch.action, options: n === 1 && alts.length > 1 ? alts : null, targetIds: [], slot: 'action', retarget: true });
      });
      why = 'Multiattack: ' + summarize(top.chosen.map(function (ch) {
        var alts = (ch.opts || []).filter(function (x) { return !(x.type === 'save' && x.multi) && !x.hits; });
        if (!ch.action.hits && alts.length > 1) return alts.map(nm).join(' or ');
        return nm(ch.action) + (ch.action.hits > 1 ? ' (' + ch.action.hits + ' attacks)' : '');
      })) + '.';
      (top.notes || []).forEach(function (n2) { notes.push(n2); });
    } else if (top.kind === 'area') {
      steps.push({ action: top.action, targetIds: top.targets.map(function (t) { return t.id; }), slot: 'action', area: true });
      why = nm(top.action) + (rechargeMin(top.action.recharge) ? ' is ready' : '') + ': ' + top.targets.map(function (t) { return t.name; }).join(', ') + '.';
      notes.push('Who is inside ' + nm(top.action) + '\'s area isn\'t tracked: ' + (top.assumed >= top.total ? 'every standing character is' : top.assumed + ' of the ' + top.total + ' characters are') + ' assumed. Adjust on the map if that is wrong.');
    } else if (top.kind === 'heal') {
      steps.push({ action: top.action, targetIds: [top.target.id], slot: 'action' });
      why = nm(top.action) + ' on ' + top.target.name + ', who is badly hurt.';
    } else {
      var n3 = top.action.hits || 1;
      for (var h3 = 0; h3 < n3; h3++) steps.push({ action: top.action, targetIds: [top.target.id], slot: 'action', retarget: h3 > 0 });
      why = nm(top.action) + ' against ' + top.target.name + (top.target.hp * 2 <= top.target.hpMax ? ', who is wounded' : '') + '.';
    }

    // 3. A bonus action: healing a hurt ally, a bonus attack or save it can make, else what it could do (positions)
    var bonus = acts.filter(function (a) { return a.group === 'bonus' && available(enc, c, a); });
    var bStep = null;
    bonus.forEach(function (a) {
      if (bStep) return;
      if (a.type === 'heal') { var ht2 = healTarget(cx, a); if (ht2) bStep = { action: a, targetIds: [ht2.id], slot: 'bonus' }; return; }
      if ((a.type === 'attack' || a.type === 'save') && riders(a, c.name).parts.concat(riders(a, c.name).conds).some(function (p) { return p.ok; }) && bestTarget(cx, a, targets, best)) bStep = { action: a, targetIds: [], slot: 'bonus', retarget: true, optional: true };
    });
    if (bStep) steps.push(bStep);
    var textBonus = bonus.filter(function (a) { return a.type === 'text' && !(bStep && bStep.action === a); });
    if (textBonus.length && !bStep) notes.push('Bonus action available: ' + textBonus.map(function (a) { return nm(a) + ' (' + gist(a.text) + ')'; }).join('; ') + '. The tracker doesn\'t move creatures: your call.');
    if (!cx.pos || !cx.me) notes.push('No map positions: every standing character was treated as within reach.');
    return { ok: true, steps: steps, why: why, notes: notes, value: top.value, best: best };
  }

  /** An action's name without its usage tag: "Fire Breath (Recharge 5–6)" → "Fire Breath". */
  function nm(a) { return String(a && a.name || '').replace(/\s*\((?:Recharge [^)]*|\d+\/Day[^)]*)\)\s*$/i, '').trim(); }
  /** What a text ability does, in a few words: "The goblin takes the Disengage or Hide action." → "Disengage or Hide". */
  function gist(text) {
    var t = clean(text).replace(/\s+/g, ' ').trim();
    var m = /^The [\w' -]+? (?:takes|can take) the ([\w ,]+?) actions?\b/i.exec(t);
    if (m) return m[1];
    var k = /^The [\w' -]+? (casts|moves|teleports|leaps|jumps|flies|swims|climbs|uses|becomes|turns|summons|shape-shifts)\s+([^.,;]+)/i.exec(t);
    if (k) return (k[1].toLowerCase() + ' ' + k[2]).slice(0, 60);
    var first = t.split(/[.;]/)[0];
    return first.length > 60 ? first.slice(0, 57).replace(/\s+\S*$/, '') + '…' : first;
  }

  function summarize(names) {
    var n = {}, order = [];
    names.forEach(function (x) { if (!n[x]) { n[x] = 0; order.push(x); } n[x]++; });
    return order.map(function (x) { return (n[x] > 1 ? n[x] + ' × ' : '') + x; }).join(', ');
  }

  /**
   * One Legendary Action, immediately after another creature's turn. o: { enc, actor, endedId, actions, entry, … }
   * Spends a use after a character's turn, or when the uses would otherwise be lost before its own turn. Only actions the
   * engine can resolve: a damaging attack or save, "makes one Rend attack", "uses Spellcasting to cast Scorching Ray".
   */
  function planLegendary(o) {
    var enc = o.enc, c = o.actor;
    if (!c || c.kind === 'pc' || c.removed || !(c.hp > 0) || !c.legendary || c.legendary.left < 1) return null;
    if (o.endedId === c.id || enc.status !== 'active' || enc.paused) return null;
    if ((c.conditions || []).some(function (n) { return NO_ACTIONS.indexOf(n) >= 0; })) return null;
    var targets = targetsOf(enc);
    if (!targets.length) return null;
    var ended = (enc.combatants || []).find(function (x) { return x.id === o.endedId; });
    var order = (o.order || []).map(function (x) { return x.id || x; });
    var nowAt = order.indexOf(enc.turnId), meAt = order.indexOf(c.id);
    var chances = nowAt >= 0 && meAt >= 0 ? (meAt - nowAt + order.length) % order.length : 1;
    var urgent = c.legendary.left > chances;
    if (!(ended && ended.kind === 'pc') && !urgent) return null;
    var cx = ctxOf(o);
    var spells = o.spells || spellActions(o.entry);
    var acts = o.actions || [];
    var best = acts.filter(function (a) { return a.group === 'action'; }).reduce(function (m, a) { return Math.max(m, avg(a)); }, 0) || 5;
    var opts = [];
    acts.filter(function (a) { return a.group === 'legendary' && (a.cost || 1) <= c.legendary.left && !locked(enc, c.id, a); }).forEach(function (la) {
      if ((la.type === 'attack' || la.type === 'save') && riders(la, c.name).parts.concat(riders(la, c.name).conds).some(function (p) { return p.ok; })) {
        var v = la.type === 'save' && la.multi ? areaValue(cx, la, targets, best) : bestTarget(cx, la, targets, best);
        if (v) opts.push({ la: la, steps: [{ action: la, targetIds: v.targets ? v.targets.map(function (t) { return t.id; }) : [v.target.id], slot: 'legendary', area: !!v.targets }], value: v.ev / (la.cost || 1) });
        return;
      }
      if (la.type !== 'text') return;
      var t = clean(la.text);
      var sp = /Spellcasting to cast\s+([A-Z][\w' -]+?)(?:\s*\(level (\d+) version\))?(?:[.,]|$)/i.exec(t) || /\bcasts\s+([A-Z][\w' -]+?)(?:\s*\(level (\d+) version\))?(?:[.,]|$)/i.exec(t);
      var ref = null;
      if (sp) {
        var nm = baseName(sp[1]);
        ref = spells.find(function (s) { return baseName(s.name) === nm && s.type !== 'heal'; });
        if (!ref) { var idx = spellIndex(); var sc = spellcasting(o.entry); if (idx && sc) ref = spellAction(idx[nm], sp[2] ? Number(sp[2]) : null, sc, 'legendary', null); }
      } else {
        var mk = /makes one ([A-Z][\w' -]+?) attack/i.exec(t);
        if (mk) ref = acts.find(function (a) { return a.group === 'action' && a.type !== 'text' && baseName(a.name) === baseName(mk[1]); });
      }
      if (!ref || !available(enc, c, ref)) return;
      var v2 = ref.type === 'save' && ref.multi ? areaValue(cx, ref, targets, best) : bestTarget(cx, ref, targets, best);
      if (!v2) return;
      var n = ref.hits || 1, st = [];
      for (var i = 0; i < n; i++) st.push({ action: ref, targetIds: v2.targets ? v2.targets.map(function (x) { return x.id; }) : [v2.target.id], slot: 'legendary', retarget: i > 0, area: !!v2.targets, via: la });
      var moveNote = /moves? up to|teleports?|flies|fly up to/i.test(t) ? la.name + ' includes movement: move ' + c.name + ' on the map if needed.' : '';
      opts.push({ la: la, steps: st, value: (v2.ev * (ref.hits ? 1 : 1)) / (la.cost || 1), note: moveNote });
    });
    if (!opts.length) return null;
    opts.sort(function (p, q) { return q.value - p.value; });
    var pk = opts[0];
    return { ok: true, best: best, legendary: pk.la, cost: pk.la.cost || 1, steps: pk.steps, why: c.name + ' uses a Legendary Action: ' + nm(pk.la) + '.', notes: pk.note ? [pk.note] : [] };
  }

  /**
   * A monster's Reaction against an attack roll that hits it, when its stat block says it raises its AC (Parry: "adds 2 to
   * its AC against that attack" on a melee hit while holding a weapon; Protective Magic / Shield: +5 until the start of its
   * next turn). Used only when the higher AC turns the hit into a miss (a natural 20 still hits).
   * o: { enc, defender, actions, attackKind, total, nat } → { action, bonus, until, text } | null
   */
  function reactionOnHit(o) {
    var d = o.defender, enc = o.enc;
    if (!d || d.kind === 'pc' || d.reactionUsed || !(d.hp > 0) || d.removed || d.ac == null || o.nat === 20) return null;
    if ((d.conditions || []).some(function (n) { return NO_ACTIONS.indexOf(n) >= 0; })) return null;
    var ac = acOf(enc, d);
    var found = null;
    (o.actions || []).filter(function (a) { return a.group === 'reaction' && available(enc, d, a); }).forEach(function (a) {
      if (found) return;
      var t = clean(a.text);
      var add = /adds? (\d+) to its AC against (?:that|the) attack/i.exec(t);
      if (add) {
        if (/melee attack/i.test(t) && o.attackKind === 'ranged') return;
        if (o.total < ac + Number(add[1])) found = { action: a, bonus: Number(add[1]), until: 'attack', text: d.name + ' uses ' + baseName(a.name).replace(/^./, function (x) { return x.toUpperCase(); }) + ' (+' + add[1] + ' AC against this attack)' };
        return;
      }
      if (/\bShield\b/.test(String(a.text || '')) && o.total < ac + 5) found = { action: a, bonus: 5, until: 'start', text: d.name + ' casts Shield (+5 AC until the start of its next turn)' };
    });
    return found;
  }
  /** Armor Class with what the engine added (Shield until the start of the creature's turn). */
  function acOf(enc, c) {
    if (!c || c.ac == null) return c ? c.ac : null;
    var add = (enc && enc.fx || []).filter(function (f) { return f.who === c.id && f.ac; }).reduce(function (s, f) { return s + f.ac; }, 0);
    return c.ac + add;
  }
  /** Spends the Reaction found by reactionOnHit (logged; Shield's +5 stays until the start of its next turn). */
  function useReaction(o, r) {
    var enc = o.enc, d = o.defender, M = o.M;
    if (M && M.toggleReaction && !d.reactionUsed) M.toggleReaction(enc, d.id); else d.reactionUsed = true;
    spendUse(enc, d.id, r.action);
    if (r.until === 'start') {
      if (M && M.addEffect) M.addEffect(enc, { who: d.id, ac: r.bonus, until: 'start', of: d.id, src: r.action.name });
      else { enc.fx = enc.fx || []; enc.fx.push({ id: 'fx' + Date.now().toString(36), who: d.id, ac: r.bonus, until: 'start', of: d.id, src: r.action.name, conds: [] }); }
    }
  }

  function startOfTurn(enc, actor, actions, rng) {
    var lines = [];
    var spent = (enc.recharge && enc.recharge[actor.id]) || {};
    actions.forEach(function (a) {
      var min = rechargeMin(a.recharge);
      if (!min || !spent[a.id]) return;
      var r = 1 + Math.floor((rng ? rng() : Math.random()) * 6);
      if (r >= min) { delete spent[a.id]; lines.push(actor.name + '\'s ' + a.name + ' recharges (rolled ' + r + ').'); }
      else lines.push(actor.name + '\'s ' + a.name + ' doesn\'t recharge (rolled ' + r + ', needs ' + min + '+).');
    });
    return lines;
  }

  function rollDice(rollSpec, parse, text, rng) {
    if (/^\d+$/.test(String(text))) return { total: Number(text), text: String(text) };
    var spec = parse(text);
    if (spec.error) return { total: 0, text: text };
    var r = rollSpec(spec, rng);
    return { total: r.total, text: r.text, rolls: r.rolls };
  }
  function critDice(dice, crit) {
    var m = /^(\d+)d(\d+)([+-]\d+)?$/.exec(String(dice || '').replace(/\s+/g, ''));
    return m ? (crit ? Number(m[1]) * 2 : Number(m[1])) + 'd' + m[2] + (m[3] || '') : String(dice || '').replace(/\s+/g, '');
  }

  /**
   * o: { enc, actor, plan, M (FogCombatModel), dice: { parse, rollSpec }, rng?, saveBonus(c, ability), defensesOf(c),
   *      conditionNames, shouldStop(), onStep(line), delayMs?, entry?, positions?, speedFt?, reactionsOf(c)? }
   * Each step is applied to the encounter immediately (and logged) so a stop leaves a consistent state.
   * summary: the report card lines ("Scimitar on Brienne: hit (17 vs AC 15), 6 Slashing damage."); summary.kinds says
   * what each line is (hit, crit, miss, save, fail, heal, cond, down, bonus, legendary, reaction, recharge, note).
   */
  async function execute(o) {
    var enc = o.enc, c = o.actor, M = o.M, lines = [];
    var summary = []; // one plain line per target: "Scimitar on Brienne: hit, 5 damage." (the report card)
    var kinds = []; summary.kinds = kinds;
    var wait = function () { return new Promise(function (r) { setTimeout(r, o.delayMs == null ? 700 : o.delayMs); }); };
    var cx = ctxOf({ enc: enc, actor: c, entry: o.entry, positions: o.positions, speedFt: o.speedFt, saveBonus: o.saveBonus, defensesOf: o.defensesOf });
    var best = o.plan.best || 5;
    function say(t) { lines.push(t); M.log(enc, '🤖 ' + t); if (o.onStep) o.onStep(t); }
    function rep(k, t) { summary.push(t); kinds.push(k); }
    var legend = o.plan.legendary;
    say((o.plan.byFoggy ? 'Foggy plays ' : legend ? 'Full Auto: ' : 'Full Auto plays ') + (legend ? '' : c.name + '\'s turn: ') + o.plan.why);
    if (legend) {
      if (c.legendary && M.useLegendary) {
        var lu = M.useLegendary(enc, c.id, o.plan.cost || 1);
        if (!lu.ok) { say(lu.message); return { ok: false, stopped: false, lines: lines, summary: summary }; }
      }
      if (selfLocks(legend)) { enc.legendLock = enc.legendLock || {}; enc.legendLock[c.id] = (enc.legendLock[c.id] || []).concat([legend.id]); }
      rep('legendary', 'Legendary Action: ' + nm(legend) + (c.legendary ? ' (' + c.legendary.left + ' of ' + c.legendary.max + ' uses left this round).' : '.'));
    }
    var hitIds = {}, notedFor = {}, defNoted = {}, rxNoted = {};
    // a character's defenses the tracker couldn't apply, once per character hurt this turn
    function defNote(t, def, dealtNow) { if (dealtNow > 0 && def && def.note && !defNoted[t.id]) { defNoted[t.id] = true; rep('note', t.name + ': ' + def.note); } }
    for (var s = 0; s < o.plan.steps.length; s++) {
      if (o.shouldStop && o.shouldStop()) { say('Stopped by the Dungeon Master: the rest of the turn is yours.'); return { ok: true, stopped: true, lines: lines, summary: summary }; }
      var step = o.plan.steps[s], a = step.action;
      var slot = step.slot || 'action';
      var ids = step.targetIds.slice();
      if (step.options && step.retarget) {
        // a Multiattack slot ("Scimitar or Shortbow", "Eldritch Burst or Paralyzing Touch"): the best one now, as the fight stands
        var topPick = null;
        step.options.forEach(function (opt) {
          if (!available(enc, c, opt)) return;
          var bt2 = bestTarget(cx, opt, targetsOf(enc), best);
          if (bt2 && (!topPick || bt2.ev > topPick.ev)) topPick = { a: opt, id: bt2.target.id, ev: bt2.ev };
        });
        if (topPick) { a = topPick.a; ids = [topPick.id]; }
      }
      if (a.uses || usesOf(a)) { if (usesLeft(enc, c.id, a) <= 0) { rep('note', a.name + ' has no uses left.'); continue; } }
      var R = riders(a, c.name);
      if (step.retarget || !ids.length) {
        var still = ids.map(function (id) { return M.find(enc, id); }).filter(function (t) { return t && standing(t) && t.kind === 'pc' && allowedTarget(a, t); });
        if (!still.length && a.type !== 'heal') {
          var nb = bestTarget(cx, a, targetsOf(enc), best);
          ids = nb ? [nb.target.id] : [];
        }
        if (!ids.length) {
          var tr = targetRule(a);
          if (!step.optional) rep('note', nm(a) + ': ' + (tr.conds ? 'nobody it can use it on (it needs a creature that is ' + tr.conds.join(', ').replace(/, ([^,]*)$/, ' or $1') + ').' : 'no target left.'));
          continue;
        }
      }
      if (slot === 'bonus') rep('bonus', 'Bonus action: ' + nm(a) + '.');
      var used = false, dealt = false, landed = false; // landed: a hit or a failed save, even for 0 damage
      for (var ti = 0; ti < ids.length; ti++) {
        var t = M.find(enc, ids[ti]);
        if (!t || t.removed) continue;
        if (a.type === 'heal') {
          if (t.hp <= 0 && t.kind !== 'pc') continue; // a defeated monster is out of the fight
          var hr = rollDice(o.dice.rollSpec, o.dice.parse, a.healDice, o.rng);
          var before = t.hp;
          if (hr.total > 0) M.heal(enc, t.id, hr.total);
          used = true;
          say(c.name + ' → ' + t.name + ', ' + a.name + ': regains ' + (t.hp - before) + ' Hit Points (' + hr.total + ' rolled: ' + a.healDice + ').');
          rep('heal', a.name + ' on ' + t.name + ': regains ' + (t.hp - before) + ' HP (' + t.hp + '/' + t.hpMax + ').');
          continue;
        }
        if (!standing(t)) continue;
        var def = o.defensesOf ? o.defensesOf(t) : null;
        var hpBefore = t.hp, concBefore = t.concentration;
        var checksBefore = (enc.checks || []).length;
        if (a.type === 'attack') {
          var where = reachFor(cx, a, t);
          var rm = modeFor(cx, a, t, where);
          var d20 = rollDice(o.dice.rollSpec, o.dice.parse, rm.mode === 'normal' ? '1d20' : '2d20', o.rng).rolls || [10];
          var nat = rm.mode === 'advantage' ? Math.max.apply(null, d20) : rm.mode === 'disadvantage' ? Math.min.apply(null, d20) : d20[0];
          var total = nat + (Number(a.bonus) || 0);
          var tac = acOf(enc, t);
          var autoCrit = rm.kind === 'melee' && (t.conditions || []).some(function (n) { return n === 'Paralyzed' || n === 'Unconscious'; });
          var hit = nat === 20 || (nat !== 1 && tac != null && total >= tac);
          var crit = nat === 20 || (hit && autoCrit);
          var head = c.name + ' → ' + t.name + ', ' + a.name + ': ' + (rm.mode !== 'normal' ? rm.mode + ' (' + rm.why.join('; ') + '), d20 ' + d20.join('/') + ' → ' : 'd20 ' + nat + ' ') + (a.bonus >= 0 ? '+' : '') + a.bonus + ' = ' + total + (tac != null ? ' vs AC ' + tac : ' (no AC recorded)');
          used = true;
          if (where.known && where.move > 0) rep('note', c.name + ' moves about ' + where.move + ' ft toward ' + t.name + ': move its token on the map.');
          if (tac == null && nat !== 20 && nat !== 1) { say(head + ' — no AC to compare with: decide it yourself.'); rep('note', a.name + ' on ' + t.name + ': ' + total + ' to hit, no AC recorded: decide it yourself.'); continue; }
          if (!hit) { say(head + ' — ' + (nat === 1 ? 'natural 1, miss.' : 'miss.')); summary.push(a.name + ' on ' + t.name + ': miss (' + (nat === 1 ? 'natural 1' : total + ' vs AC ' + tac) + ').'); kinds.push('miss'); continue; }
          var dmgText = [], dmg = 0, notesD = [];
          R.parts.forEach(function (p) {
            if (p.viaSave) return;
            if (p.notAdv && rm.mode === 'advantage') return;
            if (!p.ok || (p.adv && rm.mode !== 'advantage')) { if (!p.adv && p.why) notesD.push('+' + p.dice + ' ' + p.type + ' damage only if ' + p.why); return; }
            var r = rollDice(o.dice.rollSpec, o.dice.parse, critDice(p.dice, crit), o.rng);
            var ad = adjust(r.total, [p.type], def);
            dmg += ad.amount; dmgText.push(ad.amount + ' ' + p.type + (ad.note ? ' (' + ad.note + ')' : ''));
          });
          // an embedded saving throw ("… subjected to the following effect. Constitution Saving Throw: DC 10")
          var riderTxt = '';
          var riderFailed = true;
          if (R.save) {
            var sb = o.saveBonus ? o.saveBonus(t, R.save.ability) : null;
            var auto2 = (R.save.ability === 'str' || R.save.ability === 'dex') && (t.conditions || []).some(function (n) { return AUTO_FAIL_STR_DEX.indexOf(n) >= 0; });
            var rr = auto2 ? 0 : rollDice(o.dice.rollSpec, o.dice.parse, '1d20', o.rng).total;
            var tot = rr + (sb || 0);
            riderFailed = auto2 || tot < R.save.dc;
            riderTxt = ' ' + t.name + ' ' + (auto2 ? 'automatically fails' : riderFailed ? 'fails' : 'succeeds on') + ' the DC ' + R.save.dc + ' ' + R.save.abilityName + ' save' + (auto2 ? '' : ' (' + tot + ')') + '.';
            if (riderFailed) R.parts.forEach(function (p) {
              if (!p.viaSave || !p.ok) return;
              var r2 = rollDice(o.dice.rollSpec, o.dice.parse, p.dice, o.rng);
              var ad2 = adjust(r2.total, [p.type], def);
              dmg += ad2.amount; dmgText.push(ad2.amount + ' ' + p.type + (ad2.note ? ' (' + ad2.note + ')' : ''));
            });
          }
          if (dmg > 0) { M.damage(enc, t.id, dmg, { crit: crit }); dealt = true; }
          // a character's Reaction that could change this hit (Shield, Uncanny Dodge): the DM asks the player
          var rxList = t.kind === 'pc' && !t.reactionUsed && o.reactionsOf && !rxNoted[t.id] ? (o.reactionsOf(t) || []) : [];
          var rxText = rxList.map(function (r) {
            if (r.id === 'shield' && nat !== 20 && total < tac + 5) return 'Shield (+5 AC: ' + total + ' would miss AC ' + (tac + 5) + ')';
            if (r.id === 'uncanny-dodge' && dmg > 0) return 'Uncanny Dodge (halves the ' + dmg + ' damage to ' + Math.floor(dmg / 2) + ')';
            return '';
          }).filter(Boolean);
          var condTxt = applyRiders(o, cx, t, R.conds.filter(function (cd) { return !cd.viaSave || riderFailed; }), def, a);
          var healTxt = selfHeal(o, R, dmgText, dmg);
          say(head + ' — ' + (crit ? 'critical hit! ' : 'hit: ') + dmg + ' damage' + (dmgText.length ? ' (' + dmgText.join(' + ') + ')' : '') + '.' + riderTxt + condTxt.log + healTxt);
          summary.push(a.name + ' on ' + t.name + ': ' + (crit ? 'critical hit' + (autoCrit && nat !== 20 ? ' (' + t.name + ' can\'t defend)' : '') + ', ' : 'hit (' + total + ' vs AC ' + tac + '), ') + dmg + ' ' + typeWord(dmgText) + 'damage' + (riderTxt ? ';' + riderTxt.replace(/\.$/, '') : '') + '.');
          kinds.push(crit ? 'crit' : 'hit');
          notesD.forEach(function (n4) { rep('note', a.name + ': ' + n4 + ' (not added).'); });
          condTxt.lines.forEach(function (l) { rep('cond', l); });
          (condTxt.notes || []).forEach(function (n5) { rep('note', n5); });
          if (healTxt) rep('heal', healTxt.trim());
          if (rxText.length) { rxNoted[t.id] = true; rep('reaction', t.name + ' could use a Reaction: ' + rxText.join(' or ') + '. Ask the player; if they use it, adjust the hit by hand (Undo reverts this turn).'); }
          defNote(t, def, dmg);
          hitIds[t.id] = true;
          landed = true;
        } else if (a.type === 'save') {
          var bonus = o.saveBonus ? o.saveBonus(t, a.ability) : null;
          var autoFail = (a.ability === 'str' || a.ability === 'dex') && (t.conditions || []).some(function (n) { return AUTO_FAIL_STR_DEX.indexOf(n) >= 0; });
          var disSave = !autoFail && a.ability === 'dex' && (t.conditions || []).indexOf('Restrained') >= 0;
          var srs = disSave ? (rollDice(o.dice.rollSpec, o.dice.parse, '2d20', o.rng).rolls || [10]) : null;
          var sr = autoFail ? 0 : disSave ? Math.min.apply(null, srs) : rollDice(o.dice.rollSpec, o.dice.parse, '1d20', o.rng).total;
          var st = sr + (bonus || 0);
          var ok = !autoFail && st >= a.dc;
          var raw = 0, parts = [], got = 0;
          R.parts.forEach(function (p) {
            if (!p.ok) return;
            var r3 = rollDice(o.dice.rollSpec, o.dice.parse, p.dice, o.rng);
            raw += r3.total;
            var share = ok ? (a.half ? Math.floor(r3.total / 2) : 0) : r3.total;
            var ad3 = adjust(share, [p.type], def);
            got += ad3.amount;
            parts.push(r3.total + ' ' + p.type + (ad3.note ? ' (' + ad3.note + ')' : ''));
          });
          used = true;
          if (got > 0) { M.damage(enc, t.id, got); dealt = true; }
          var condTxt2 = ok ? { log: '', lines: [] } : applyRiders(o, cx, t, R.conds, def, a);
          var healTxt2 = selfHeal(o, R, parts, got);
          summary.push(a.name + ' on ' + t.name + ': ' + (autoFail ? 'fails automatically (' + (t.conditions || []).filter(function (n) { return AUTO_FAIL_STR_DEX.indexOf(n) >= 0; })[0] + ')' : ok ? 'saved (' + st + ' vs DC ' + a.dc + ')' : 'failed the save (' + st + ' vs DC ' + a.dc + ')') + ', ' + got + ' ' + typeWord(parts) + 'damage.');
          kinds.push(ok ? 'save' : 'fail');
          if (!ok) landed = true;
          say(t.name + ' makes a DC ' + a.dc + ' ' + a.abilityName + ' save against ' + a.name + ': ' + (autoFail ? 'automatic failure' : (disSave ? 'Disadvantage (Restrained), d20 ' + srs.join('/') + ' → ' : '') + sr + (bonus != null ? (bonus >= 0 ? ' +' : ' ') + bonus : ' (no save bonus known: +0 used)') + ' = ' + st) + ' — ' + (ok ? 'success' : 'failure') + ', ' + got + ' damage' + (raw ? ' (' + parts.join(' + ') + (ok && a.half ? ', halved' : '') + ')' : '') + '.' + condTxt2.log + healTxt2);
          condTxt2.lines.forEach(function (l) { rep('cond', l); });
          (condTxt2.notes || []).forEach(function (n6) { rep('note', n6); });
          if (healTxt2) rep('heal', healTxt2.trim());
          defNote(t, def, got);
          hitIds[t.id] = true;
        }
        // What the damage did: down, death saves, a Concentration check
        if (hpBefore > 0 && t.hp === 0) rep('down', t.name + (t.kind === 'pc' ? ' drops to 0 Hit Points and falls Unconscious.' : ' is defeated.'));
        else if (t.hp > 0 && t.hpMax) { /* still up: the HP is in the line */ }
        if (concBefore && !t.concentration && t.hp === 0) rep('note', t.name + ' loses Concentration on ' + concBefore + '.');
        var newChecks = (enc.checks || []).slice(checksBefore).filter(function (k) { return k.who === t.id && k.kind === 'concentration'; });
        newChecks.forEach(function (k) { rep('conc:' + t.id, t.name + ' must make a DC ' + k.dc + ' Constitution save to keep Concentration on ' + (k.spell || t.concentration) + ' (under "To resolve").'); });
        if (s === o.plan.steps.length - 1 || a.type !== 'attack') { /* hp summary below */ }
      }
      if (used && (dealt || landed) && R.notes.length && !notedFor[a.id]) { notedFor[a.id] = true; R.notes.filter(function (n, i, l) { return l.indexOf(n) === i; }).forEach(function (n) { rep('note', nm(a) + ': ' + n); }); }
      if (used) {
        if (rechargeMin(a.recharge)) { enc.recharge = enc.recharge || {}; enc.recharge[c.id] = enc.recharge[c.id] || {}; enc.recharge[c.id][a.id] = 'spent'; }
        spendUse(enc, c.id, a);
      }
      if (s < o.plan.steps.length - 1) await wait();
    }
    // Where everyone stands after the turn (only the characters it touched)
    Object.keys(hitIds).forEach(function (id) {
      var t = M.find(enc, id);
      if (t && t.kind === 'pc' && t.hp > 0) rep('hp', t.name + ' is at ' + t.hp + '/' + t.hpMax + ' HP' + (t.tempHp ? ' (+' + t.tempHp + ' temporary)' : '') + '.');
    });
    (o.plan.notes || []).forEach(function (n) { rep('note', n); });
    // A Concentration save asked for a character who then dropped (Concentration already lost) is not repeated; a later
    // check replaces an earlier one, so only the last line per character stays.
    for (var q = summary.length - 1; q >= 0; q--) {
      var mk = /^conc:(.+)$/.exec(kinds[q] || '');
      if (!mk) continue;
      var tc = M.find(enc, mk[1]);
      var later = kinds.slice(q + 1).indexOf(kinds[q]) >= 0;
      if (!tc || !tc.concentration || later) { summary.splice(q, 1); kinds.splice(q, 1); } else kinds[q] = 'conc';
    }
    if (/\b(within|feet|ft\.)/.test(o.plan.steps.map(function (x) { return x.action.reach || x.action.area || ''; }).join(' ')) && !(o.positions && o.positions[c.id])) say('Movement and range aren\'t tracked: move ' + c.name + ' on the map if needed.');
    return { ok: true, stopped: false, lines: lines, summary: summary };
  }

  function typeWord(parts) {
    var types = (parts || []).map(function (p) { var m = /^\d+ (\w+)/.exec(p); return m ? m[1] : ''; }).filter(function (x, i, l) { return x && l.indexOf(x) === i; });
    return types.length === 1 ? types[0] + ' ' : '';
  }

  /** "the vampire regains Hit Points equal to that amount": the attacker heals by the damage it just dealt. */
  function selfHeal(o, R, parts, dealt) {
    if (!R.heal || !(dealt > 0)) return '';
    var c = o.actor;
    var amount = dealt;
    if (R.heal.type) amount = (parts || []).reduce(function (s, p) { var m = new RegExp('^(\\d+) ' + R.heal.type).exec(p); return s + (m ? Number(m[1]) : 0); }, 0);
    if (R.heal.half) amount = Math.floor(amount / 2);
    if (!(amount > 0) || c.hp >= c.hpMax) return '';
    var before = c.hp;
    o.M.heal(o.enc, c.id, amount);
    return ' ' + c.name + ' regains ' + (c.hp - before) + ' Hit Points.';
  }

  /** Conditions from the action text, with their duration recorded (FogCombatModel ends them at the right moment). */
  function applyRiders(o, cx, t, conds, def, a) {
    var out = { log: '', lines: [], notes: [] };
    if (!conds.length) return out;
    var added = [], skipped = [], notApplied = [];
    conds.forEach(function (cd) {
      var cn = cd.name;
      if (!cd.ok) { notApplied.push(cn + (cd.why ? ' (only if ' + cd.why + ')' : '')); return; }
      if (def && def.condImmune.indexOf(cn) >= 0) { skipped.push(cn + ' (immune)'); return; }
      if ((o.conditionNames || CONDITIONS).indexOf(cn) < 0) return;
      if (t.conditions.indexOf(cn) < 0) o.M.toggleCondition(o.enc, t.id, cn, o.conditionNames || CONDITIONS);
      added.push(cd);
    });
    // one duration record per action and target (a save that ends "the effect" ends all of its conditions)
    var groups = {};
    added.forEach(function (cd) { var k = cd.duration ? cd.duration.until + ':' + (cd.duration.of || '') : 'none'; (groups[k] = groups[k] || []).push(cd); });
    Object.keys(groups).forEach(function (k) {
      var list = groups[k], d = list[0].duration, names = list.map(function (x) { return x.name; });
      var how = '';
      if (d && o.M.addEffect && (d.until === 'start' || d.until === 'end' || d.until === 'save' || d.until === 'rounds')) {
        var save = d.until === 'save' ? { dc: a.type === 'save' ? a.dc : (riders(a, cx.actor.name).save || {}).dc, ability: a.type === 'save' ? a.ability : (riders(a, cx.actor.name).save || {}).ability, abilityName: a.type === 'save' ? a.abilityName : (riders(a, cx.actor.name).save || {}).abilityName } : null;
        if (d.until !== 'save' || (save && save.dc)) {
          // "for 1 minute": counted down over the target's turns (until 'rounds'), never ended at the end of its next turn
          o.M.addEffect(o.enc, { who: t.id, conds: names, until: d.until, of: d.of === 'actor' ? cx.actor.id : t.id, rounds: d.rounds || (d.until === 'rounds' ? 10 : null), dc: save ? save.dc : null, ability: save ? save.ability : null, abilityName: save ? save.abilityName : null, src: cx.actor.name + '\'s ' + a.name });
        }
        how = d.until === 'start' ? (d.of === 'actor' ? ' until the start of ' + cx.actor.name + '\'s next turn' : ' until the start of its next turn') :
          d.until === 'end' ? ' until the end of its next turn' : d.until === 'save' ? ' (DC ' + (save && save.dc) + ' ' + (save && save.abilityName) + ' save at the end of each of its turns' + (d.rounds ? ', 1 minute at most' : '') + ')' : ' for 1 minute';
      } else if (d && d.until === 'escape') how = ' (escape DC ' + d.dc + ')';
      out.lines.push(t.name + ' is ' + names.join(' and ') + how + '.');
      if (d && d.early) out.notes.push(t.name + '\'s ' + names.join(' and ') + ' may end sooner (' + d.early + '): the tracker can\'t tell, so end it by hand if that happens.');
    });
    if (added.length) out.log += ' ' + t.name + ' now has: ' + added.map(function (x) { return x.name; }).join(', ') + '.';
    if (skipped.length) { out.log += ' Not applied: ' + skipped.join(', ') + '.'; out.lines.push(t.name + ' is immune to ' + skipped.map(function (x) { return x.replace(/ \(immune\)$/, ''); }).join(', ') + '.'); }
    if (notApplied.length) { out.log += ' Not applied (the tracker can\'t tell): ' + notApplied.join(', ') + '.'; out.lines.push('Not applied to ' + t.name + ': ' + notApplied.join(', ') + ' (apply it by hand if it happened).'); }
    return out;
  }

  global.FogCombatAuto = {
    DAMAGE_TYPES: DAMAGE_TYPES, CONDITIONS: CONDITIONS, NO_ACTIONS: NO_ACTIONS,
    defenses: defenses, adjust: adjust, pcDefenses: pcDefenses, earlyEnd: earlyEnd, conditionsIn: conditionsIn, rollModeFor: rollModeFor, rechargeMin: rechargeMin,
    multiattack: multiattack, routine: routine, spellcasting: spellcasting, spellActions: spellActions, riders: riders, targetRule: targetRule,
    durationIn: durationIn, usesOf: usesOf, usesLeft: usesLeft, available: available, acOf: acOf,
    plan: plan, planLegendary: planLegendary, execute: execute, reactionOnHit: reactionOnHit, useReaction: useReaction,
    startOfTurn: startOfTurn, turnKey: turnKey,
    _expect: function (o, a, t) { return expect(ctxOf(o), a, t, avg(a) || 5); },
  };
})(typeof window !== 'undefined' ? window : globalThis);
