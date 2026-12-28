/**
 * Combat tracker model (no UI, no database): the bookkeeping of one encounter.
 *
 * This is a tracker, not a rules engine. It remembers who is in the fight, their initiative, whose turn it is,
 * hit points, temporary hit points and conditions. It does not roll attacks, apply damage types, resistances,
 * saving throws or any other rule: the table does that and the Dungeon Master types the result in.
 * The only rules it applies are the SRD 5.2.1 ones for the numbers it holds:
 *   - Temporary Hit Points absorb damage first; healing never exceeds the maximum and never adds Temporary HP.
 *   - Initiative is a d20 + the Dexterity modifier (rolled on request; advantage and bonuses are typed in).
 *   - A creature is Bloodied while it has half its Hit Points or fewer (what players see for monsters).
 *   - Dropping to 0 Hit Points: a character falls Unconscious and makes Death Saving Throws (10+ succeeds, a 1 counts
 *     as two failures, a 20 brings it back with 1 HP; three successes = Stable, three failures = dead). Damage at 0 HP
 *     is a failure (two on a critical hit); any healing ends it. Massive damage (what is left after reaching 0 is at
 *     least the Hit Point maximum) is flagged for the DM to confirm, never applied by itself.
 *   - Concentration: damage to a concentrating creature asks for a Constitution save, DC 10 or half the damage
 *     (whichever is higher, at most 30); the DM records kept / lost. Dropping to 0 HP ends it.
 *   - Reactions and Legendary Action uses come back at the start of the creature's turn.
 * Convenience (not a rule): a monster at 0 HP is marked defeated and skipped; player characters at 0 HP stay in
 * the order, because their turns still matter (Death Saving Throws). A condition can be given a duration in rounds,
 * counted down at the end of that creature's turns (the DM picks it from the effect's text).
 *
 * Encounter: { schema: 1, name, status: 'setup' | 'active' | 'ended', paused, round, turnId, combatants: [...], log: [...],
 *              checks?: [{ id, kind: 'concentration' | 'massive', who, dc?, spell?, amount? }] }
 * Combatant: { id, kind: 'pc' | 'monster' | 'npc', name, userId, initiative, initMod, ac, hpMax, hp, tempHp,
 *              conditions: [name], hidden, removed, notes, ref,
 *              optional: condTimers: { name: rounds left }, deathSaves: { s, f }, stable, dead, concentration (text),
 *                        reactionUsed, legendary: { max, left } }
 * The optional fields are added only when used, so encounters saved before them load unchanged.
 * Optional encounter fields written by the Combat page: playMode ('table' | 'online'), turn ({ key, acted, attacks, moved,
 * at, moveDone, dash, mode }: what the current creature used this turn), result ({ outcome, rounds, xp, each, survivors,
 * items, saved, ... } once the fight ends), outcomeSetAside (outcomeKey of a result the DM set aside).
 * Turn helpers: cannotAct(c) (Incapacitated, Paralyzed, Petrified, Stunned, Unconscious, stable at 0 HP), skipUnable and
 * advanceTurn pass those turns with a log line; outcome(enc) → 'victory' | 'defeat' | null; experience(enc, statOf) sums
 * the XP of the defeated creatures (stat block XP, else the SRD XP-by-CR table).
 *
 * Effects (written by the rules engine, JS/Campaign/combat-auto.js, from the text of the action that caused them):
 * enc.fx = [{ id, who, conds: [name], ac?, until: 'start' | 'end' | 'save', of, rounds?, dc?, ability?, abilityName?, src, at }]
 *   until 'start': the conditions end at the start of `of`'s next turn ("until the start of the lich's next turn");
 *   until 'end':   at the end of `of`'s next turn (not the turn it was applied in: `at` is that turn's key);
 *   until 'save':  at the end of each of `who`'s turns a saving throw is asked for (a check of kind 'save' the DM resolves);
 *   until 'rounds': only the countdown below ends it ("for 1 minute": 10 of `who`'s turns), not the end of a next turn;
 *   rounds:        a cap counted down at the end of `who`'s turns ("1 minute"). ac: an Armor Class bonus (Shield).
 * A condition removed by hand drops its effect. enc.legendLock[cid] (Legendary Actions used "until the start of its next
 * turn") is cleared at the start of that creature's turn.
 *
 * Full Auto bookkeeping: enc.autoPlayed = [turn key] (newest last, at most 50) lists the monster turns already played, so
 * none is played twice, also after an Undo or a reload (markPlayed, wasPlayed, mergePlayed; enc.autoRanFor, the single
 * key older pages wrote, is read as part of it and kept as the newest key). strikeDefaults(enc, actorId, lastId) says
 * whom the Damage and Heal buttons on the active creature's card aim at first.
 *
 * publicView(encounter) is what players receive: monster hit points, AC, notes and hidden combatants are left out.
 */
(function (global) {
  'use strict';

  var MAX_COMBATANTS = 60;
  var MAX_LOG = 150;
  var KINDS = ['pc', 'monster', 'npc'];

  function clone(x) { return JSON.parse(JSON.stringify(x)); }
  function int(v, fallback) {
    var n = parseInt(v, 10);
    return isFinite(n) ? n : fallback;
  }
  function uid() { return 'c' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7); }

  function newEncounter(name) {
    return { schema: 1, name: String(name || 'Encounter').slice(0, 80), status: 'setup', paused: false, round: 0, turnId: null, combatants: [], log: [] };
  }

  function normalizeCombatant(c) {
    var hpMax = Math.max(0, int(c.hpMax, 0));
    var hp = c.hp == null || c.hp === '' ? hpMax : int(c.hp, hpMax);
    var out = {
      id: c.id || uid(),
      kind: KINDS.indexOf(c.kind) >= 0 ? c.kind : 'monster',
      name: String(c.name || 'Creature').trim().slice(0, 80) || 'Creature',
      userId: c.userId || null,
      initiative: c.initiative == null || c.initiative === '' ? null : int(c.initiative, null),
      initMod: int(c.initMod, 0),
      ac: c.ac == null || c.ac === '' ? null : Math.max(0, int(c.ac, 0)),
      hpMax: hpMax,
      hp: Math.max(0, Math.min(hpMax, hp)),
      tempHp: Math.max(0, int(c.tempHp, 0)),
      conditions: Array.isArray(c.conditions) ? c.conditions.filter(function (x, i, a) { return typeof x === 'string' && a.indexOf(x) === i; }).slice(0, 20) : [],
      hidden: !!c.hidden,
      removed: !!c.removed,
      notes: String(c.notes || '').slice(0, 500),
      ref: c.ref || null, // for example the compendium entry the monster came from
    };
    var lmax = c.legendary ? int(c.legendary.max, 0) : 0;
    if (lmax > 0) out.legendary = { max: lmax, left: Math.max(0, Math.min(lmax, int(c.legendary.left, lmax))) };
    if (c.concentration) out.concentration = String(c.concentration).slice(0, 60);
    return out;
  }

  function find(enc, id) {
    for (var i = 0; i < enc.combatants.length; i++) if (enc.combatants[i].id === id) return enc.combatants[i];
    return null;
  }

  function addCombatant(enc, data) {
    if (enc.combatants.length >= MAX_COMBATANTS) return { ok: false, message: 'An encounter can hold up to ' + MAX_COMBATANTS + ' combatants.' };
    var c = normalizeCombatant(data);
    if (c.kind === 'pc' && c.userId && enc.combatants.some(function (x) { return x.kind === 'pc' && x.userId === c.userId; })) {
      return { ok: false, message: c.name + ' is already in this encounter.' };
    }
    enc.combatants.push(c);
    return { ok: true, combatant: c };
  }

  function removeCombatant(enc, id) {
    var wasTurn = enc.turnId === id;
    var order = turnOrder(enc);
    var idx = order.findIndex(function (c) { return c.id === id; });
    enc.combatants = enc.combatants.filter(function (c) { return c.id !== id; });
    if (enc.checks) enc.checks = enc.checks.filter(function (k) { return k.who !== id; });
    if (enc.fx) { enc.fx = enc.fx.filter(function (f) { return f.who !== id && f.of !== id; }); if (!enc.fx.length) delete enc.fx; }
    if (wasTurn && enc.status === 'active') {
      var after = turnOrder(enc);
      enc.turnId = after.length ? (after[idx % after.length] || after[0]).id : null;
    }
  }

  /** Monsters and NPCs at 0 HP; player characters only when they died (three failed Death Saving Throws). */
  function isDefeated(c) { return c.kind === 'pc' ? !!c.dead : c.hpMax > 0 && c.hp === 0; }
  /** A character at 0 HP who still rolls Death Saving Throws. */
  function isDying(c) { return c.kind === 'pc' && c.hpMax > 0 && c.hp === 0 && !c.dead && !c.stable; }
  function inFight(c) { return !c.removed && !isDefeated(c); }

  /** Everyone still in the fight, highest initiative first; ties go to the higher modifier, then to who was added first. */
  function turnOrder(enc) {
    return enc.combatants
      .map(function (c, i) { return { c: c, i: i }; })
      .filter(function (x) { return inFight(x.c) && x.c.initiative != null; })
      .sort(function (a, b) {
        return (b.c.initiative - a.c.initiative) || (b.c.initMod - a.c.initMod) || (a.i - b.i);
      })
      .map(function (x) { return x.c; });
  }

  function missingInitiative(enc) {
    return enc.combatants.filter(function (c) { return inFight(c) && c.initiative == null; });
  }

  function pushLog(enc, text) {
    enc.log.push({ at: Date.now(), round: enc.round, text: String(text).slice(0, 200) });
    if (enc.log.length > MAX_LOG) enc.log = enc.log.slice(-MAX_LOG);
  }

  function start(enc) {
    if (enc.status === 'active') return { ok: false, message: 'The encounter is already running.' };
    var fighting = enc.combatants.filter(inFight);
    if (fighting.length < 2) return { ok: false, message: 'Add at least two combatants before starting.' };
    var missing = missingInitiative(enc);
    if (missing.length) return { ok: false, message: 'Initiative is missing for ' + missing.map(function (c) { return c.name; }).join(', ') + '.' };
    enc.status = 'active';
    enc.round = 1;
    enc.turnId = turnOrder(enc)[0].id;
    pushLog(enc, 'Combat started.');
    startOfTurn(enc, find(enc, enc.turnId));
    return { ok: true };
  }

  function currentCombatant(enc) {
    return enc.status === 'active' && enc.turnId ? find(enc, enc.turnId) : null;
  }

  // ---- effects with a duration from the action text (see the header) ---------------------------------------------------
  function turnKeyOf(enc) { return enc.round + ':' + enc.turnId; }
  /** Records an effect the rules engine applied (its conditions are already on the creature). */
  function addEffect(enc, f) {
    if (!f || !f.who || !find(enc, f.who)) return { ok: false, message: 'Unknown combatant.' };
    var fx = { id: 'fx' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), who: f.who, conds: (f.conds || []).slice(0, 6), until: f.until === 'save' || f.until === 'end' || f.until === 'rounds' ? f.until : 'start', of: f.of || f.who, src: String(f.src || '').slice(0, 80), at: enc.status === 'active' ? turnKeyOf(enc) : null };
    if (f.ac) fx.ac = int(f.ac, 0);
    if (f.rounds || fx.until === 'rounds') fx.rounds = Math.max(1, Math.min(100, int(f.rounds, 10)));
    if (fx.until === 'save') { fx.dc = int(f.dc, 10); fx.ability = f.ability || null; fx.abilityName = f.abilityName || ''; }
    // the same conditions from the same source replace the older record (a second hit doesn't stack durations)
    enc.fx = (enc.fx || []).filter(function (x) { return !(x.who === fx.who && x.src === fx.src && String(x.conds) === String(fx.conds) && !!x.ac === !!fx.ac); });
    enc.fx.push(fx);
    if (enc.fx.length > 60) enc.fx = enc.fx.slice(-60);
    return { ok: true, effect: fx };
  }
  /** Ends an effect: its conditions leave the creature (those still on it) and its pending save is dropped. */
  function expireEffect(enc, fx, why) {
    var c = find(enc, fx.who);
    enc.fx = (enc.fx || []).filter(function (x) { return x.id !== fx.id; });
    if (!enc.fx.length) delete enc.fx;
    if (enc.checks) { enc.checks = enc.checks.filter(function (k) { return k.fx !== fx.id; }); if (!enc.checks.length) delete enc.checks; }
    if (!c) return;
    var gone = fx.conds.filter(function (n) {
      // another effect still holding the same condition keeps it
      var held = (enc.fx || []).some(function (x) { return x.who === c.id && x.conds.indexOf(n) >= 0; });
      var i = c.conditions.indexOf(n);
      if (i < 0 || held) return false;
      c.conditions.splice(i, 1);
      if (c.condTimers) { delete c.condTimers[n]; if (!Object.keys(c.condTimers).length) delete c.condTimers; }
      return true;
    });
    if (gone.length) pushLog(enc, c.name + '\'s ' + gone.join(' and ') + ' condition' + (gone.length > 1 ? 's end' : ' ends') + (why ? ' (' + why + ')' : '') + '.');
    else if (fx.ac) pushLog(enc, c.name + '\'s ' + (fx.src || 'Armor Class bonus') + ' ends' + (why ? ' (' + why + ')' : '') + '.');
  }
  /** Effects whose conditions were all removed by hand are dropped quietly. */
  function pruneEffects(enc) {
    if (!enc.fx) return;
    enc.fx = enc.fx.filter(function (f) { var c = find(enc, f.who); return c && (f.ac || f.conds.some(function (n) { return c.conditions.indexOf(n) >= 0; })); });
    if (!enc.fx.length) delete enc.fx;
  }
  function effectsAtStart(enc, c) {
    if (enc.legendLock && enc.legendLock[c.id]) { delete enc.legendLock[c.id]; if (!Object.keys(enc.legendLock).length) delete enc.legendLock; }
    pruneEffects(enc);
    (enc.fx || []).slice().forEach(function (f) { if (f.until === 'start' && f.of === c.id) expireEffect(enc, f, 'start of ' + c.name + '\'s turn'); });
  }
  function effectsAtEnd(enc, c) {
    pruneEffects(enc);
    var now = turnKeyOf(enc);
    (enc.fx || []).slice().forEach(function (f) {
      if (!find(enc, f.who)) return;
      // A duration in rounds ("for 1 minute") ends only by its countdown below, never at the end of the next turn.
      if (f.until === 'end' && f.of === c.id && !f.rounds) {
        if (f.at === now) { f.at = null; return; } // applied during this very turn: it lasts until the end of the next one
        expireEffect(enc, f, 'end of ' + c.name + '\'s turn');
        return;
      }
      if (f.who !== c.id) return;
      if (f.rounds) {
        f.rounds -= 1;
        if (f.rounds <= 0) { expireEffect(enc, f, 'its duration ran out'); return; }
      }
      if (f.until === 'save') {
        addCheck(enc, { kind: 'save', who: c.id, dc: f.dc, ability: f.ability, abilityName: f.abilityName, conds: f.conds.slice(), fx: f.id, src: f.src });
        pushLog(enc, c.name + ' repeats the DC ' + f.dc + ' ' + (f.abilityName || '') + ' save against ' + (f.src || 'the effect') + ' (' + f.conds.join(', ') + ').');
      }
    });
  }

  /** End of a creature's turn: condition durations count down (a condition ends when its rounds run out). */
  function endOfTurn(enc, c) {
    if (c) effectsAtEnd(enc, c);
    if (!c || !c.condTimers) return;
    Object.keys(c.condTimers).forEach(function (name) {
      if (c.conditions.indexOf(name) < 0) { delete c.condTimers[name]; return; }
      c.condTimers[name] = int(c.condTimers[name], 1) - 1;
      if (c.condTimers[name] <= 0) {
        delete c.condTimers[name];
        c.conditions.splice(c.conditions.indexOf(name), 1);
        pushLog(enc, c.name + '\'s ' + name + ' condition ends: its duration ran out.');
      }
    });
    if (!Object.keys(c.condTimers).length) delete c.condTimers;
  }

  /** Start of a creature's turn: its Reaction and Legendary Action uses come back. */
  function startOfTurn(enc, c) {
    if (!c) return;
    if (c.reactionUsed) delete c.reactionUsed;
    if (c.legendary) c.legendary.left = c.legendary.max;
    effectsAtStart(enc, c);
  }

  /** Moves to the next creature in the order; a new round starts after the last one. */
  function nextTurn(enc) {
    if (enc.status !== 'active') return { ok: false, message: 'Start the encounter first.' };
    if (enc.paused) return { ok: false, message: 'Combat is paused: resume it first.' };
    var order = turnOrder(enc);
    if (!order.length) return { ok: false, message: 'Nobody is left in the fight.' };
    var idx = order.findIndex(function (c) { return c.id === enc.turnId; });
    var next = idx < 0 ? 0 : idx + 1;
    if (idx < 0 && enc.turnId) {
      // The creature whose turn it was left the order during its turn (died, was removed from initiative): continue
      // with whoever comes after it in the full initiative order.
      var all = enc.combatants.map(function (c, i) { return { c: c, i: i }; }).filter(function (x) { return !x.c.removed && x.c.initiative != null; })
        .sort(function (a, b) { return (b.c.initiative - a.c.initiative) || (b.c.initMod - a.c.initMod) || (a.i - b.i); }).map(function (x) { return x.c; });
      var at = all.findIndex(function (c) { return c.id === enc.turnId; });
      if (at >= 0) {
        var later = all.slice(at + 1).find(inFight);
        next = later ? order.indexOf(later) : order.length;
      }
    }
    endOfTurn(enc, find(enc, enc.turnId));
    if (next >= order.length) {
      next = 0;
      enc.round += 1;
      pushLog(enc, 'Round ' + enc.round + ' begins.');
    }
    enc.turnId = order[next].id;
    startOfTurn(enc, order[next]);
    return { ok: true, combatant: order[next] };
  }

  function previousTurn(enc) {
    if (enc.status !== 'active') return { ok: false, message: 'Start the encounter first.' };
    if (enc.paused) return { ok: false, message: 'Combat is paused: resume it first.' };
    var order = turnOrder(enc);
    if (!order.length) return { ok: false, message: 'Nobody is left in the fight.' };
    var idx = order.findIndex(function (c) { return c.id === enc.turnId; });
    var prev = idx - 1;
    if (prev < 0) {
      if (enc.round <= 1) return { ok: false, message: 'This is the first turn of the first round.' };
      prev = order.length - 1;
      enc.round -= 1;
    }
    enc.turnId = order[prev].id;
    return { ok: true, combatant: order[prev] };
  }

  /** Who acts after the current creature (null when nobody else is in the fight). */
  function nextUp(enc) {
    if (enc.status !== 'active') return null;
    var order = turnOrder(enc);
    if (order.length < 2) return null;
    var idx = order.findIndex(function (c) { return c.id === enc.turnId; });
    return order[(idx + 1) % order.length];
  }

  function pause(enc) {
    if (enc.status !== 'active') return { ok: false, message: 'Only a running combat can be paused.' };
    enc.paused = true;
    pushLog(enc, 'Combat paused.');
    return { ok: true };
  }

  function resume(enc) {
    enc.paused = false;
    pushLog(enc, 'Combat resumed.');
    return { ok: true };
  }

  function end(enc) {
    enc.paused = false;
    enc.status = 'ended';
    enc.turnId = null;
    pushLog(enc, 'Combat ended after ' + enc.round + ' round' + (enc.round === 1 ? '' : 's') + '.');
  }

  function reopen(enc) {
    // Back to setup: keeps the combatants (and their initiative), resets the round counter.
    enc.status = 'setup';
    enc.paused = false;
    enc.round = 0;
    enc.turnId = null;
  }

  function addCheck(enc, check) {
    enc.checks = (enc.checks || []).filter(function (k) { return !(k.who === check.who && k.kind === check.kind && (check.kind !== 'save' || k.fx === check.fx)); });
    check.id = 'k' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    enc.checks.push(check);
    if (enc.checks.length > 20) enc.checks = enc.checks.slice(-20);
  }
  function dropChecks(enc, id, kind) {
    if (!enc.checks) return;
    enc.checks = enc.checks.filter(function (k) { return !(k.who === id && (!kind || k.kind === kind)); });
    if (!enc.checks.length) delete enc.checks;
  }
  function addFailures(enc, c, n) {
    c.deathSaves = c.deathSaves || { s: 0, f: 0 };
    c.deathSaves.f = Math.min(3, c.deathSaves.f + n);
    if (c.deathSaves.f >= 3) { c.dead = true; delete c.stable; dropChecks(enc, c.id); pushLog(enc, c.name + ' dies after three failed Death Saving Throws.'); }
  }
  function endConcentration(enc, c, why) {
    if (!c.concentration) return;
    pushLog(enc, c.name + ' loses Concentration on ' + c.concentration + (why ? ' (' + why + ')' : '') + '.');
    delete c.concentration;
    dropChecks(enc, c.id, 'concentration');
  }

  /**
   * Damage: Temporary Hit Points go first, then Hit Points (never below 0). opts.crit: the damage came from a critical
   * hit (two Death Saving Throw failures for a character already at 0 HP).
   */
  function damage(enc, id, amount, opts) {
    var c = find(enc, id);
    var n = int(amount, NaN);
    if (!c || !(n > 0)) return { ok: false, message: 'Enter an amount greater than 0.' };
    var before = c.hp;
    var left = n;
    var absorbed = Math.min(c.tempHp, left);
    c.tempHp -= absorbed;
    left -= absorbed;
    c.hp = Math.max(0, c.hp - left);
    pushLog(enc, c.name + ' takes ' + n + ' damage' + (absorbed ? ', ' + absorbed + ' of it absorbed by Temporary Hit Points' : '') + '.');
    if (c.kind === 'pc' && c.hpMax > 0 && !c.dead && left > 0) {
      var overflow = before > 0 ? left - before : left;
      if (before > 0 && c.hp === 0) {
        c.deathSaves = { s: 0, f: 0 };
        delete c.stable;
        if (c.conditions.indexOf('Unconscious') < 0) c.conditions.push('Unconscious');
        pushLog(enc, c.name + ' drops to 0 Hit Points and falls Unconscious.');
        endConcentration(enc, c, 'dropped to 0 Hit Points');
      } else if (before === 0) {
        delete c.stable;
        addFailures(enc, c, opts && opts.crit ? 2 : 1);
        if (!c.dead) pushLog(enc, c.name + ' suffers ' + (opts && opts.crit ? 'two Death Saving Throw failures from a critical hit' : 'a Death Saving Throw failure') + ' (' + c.deathSaves.f + ' of 3).');
      }
      if (!c.dead && c.hp === 0 && overflow >= c.hpMax) {
        addCheck(enc, { kind: 'massive', who: c.id, amount: overflow });
        pushLog(enc, 'Massive damage: ' + overflow + ' damage remains after ' + c.name + ' reached 0 HP against a Hit Point maximum of ' + c.hpMax + ', so by the rules the character dies outright once the DM confirms.');
      }
    }
    if (c.kind !== 'pc' && c.hp === 0) endConcentration(enc, c, 'dropped to 0 Hit Points');
    if (c.concentration && c.hp > 0) {
      var dc = Math.min(30, Math.max(10, Math.floor(n / 2)));
      addCheck(enc, { kind: 'concentration', who: c.id, dc: dc, spell: c.concentration });
      pushLog(enc, c.name + ' must make a DC ' + dc + ' Constitution saving throw to keep Concentration on ' + c.concentration + '.');
    }
    if (isDefeated(c)) {
      pushLog(enc, c.name + ' is defeated.');
      if (enc.status === 'active' && enc.turnId === c.id) {
        var order = turnOrder(enc);
        if (order.length) {
          // The defeated creature's turn is over: continue with whoever comes next in the original order.
          var all = enc.combatants.filter(function (x) { return !x.removed && x.initiative != null; }).sort(function (a, b) { return (b.initiative - a.initiative) || (b.initMod - a.initMod); });
          var at = all.findIndex(function (x) { return x.id === c.id; });
          for (var k = 1; k <= all.length; k++) {
            var cand = all[(at + k) % all.length];
            if (inFight(cand)) {
              if (at + k >= all.length) { enc.round += 1; pushLog(enc, 'Round ' + enc.round + ' begins.'); }
              enc.turnId = cand.id;
              startOfTurn(enc, cand); // its Reaction, Legendary Action uses and "until the start of its turn" effects
              break;
            }
          }
        }
      }
    }
    return { ok: true };
  }

  function heal(enc, id, amount) {
    var c = find(enc, id);
    var n = int(amount, NaN);
    if (!c || !(n > 0)) return { ok: false, message: 'Enter an amount greater than 0.' };
    if (c.dead) return { ok: false, message: c.name + ' is dead: healing doesn\'t bring a character back.' };
    var before = c.hp;
    c.hp = Math.min(c.hpMax, c.hp + n);
    pushLog(enc, c.name + ' regains ' + (c.hp - before) + ' Hit Points.');
    // Healing past the maximum becomes Temporary Hit Points (owner, 2026-12-28), shown in blue. They don't stack: the
    // larger of the old and the new amount stays.
    var over = before + n - c.hpMax;
    if (over > 0 && over > (c.tempHp || 0)) {
      c.tempHp = over;
      pushLog(enc, c.name + ' has ' + over + ' Temporary Hit Points from the healing above the maximum.');
    }
    if (c.kind === 'pc' && before === 0 && c.hp > 0) revive(enc, c);
    return { ok: true };
  }

  /** Back above 0 HP: Death Saving Throws reset and the Unconscious condition from dropping to 0 ends. */
  function revive(enc, c) {
    delete c.deathSaves; delete c.stable;
    var u = c.conditions.indexOf('Unconscious');
    if (u >= 0) c.conditions.splice(u, 1);
    if (c.condTimers) { delete c.condTimers.Unconscious; if (!Object.keys(c.condTimers).length) delete c.condTimers; }
    dropChecks(enc, c.id, 'massive');
    pushLog(enc, c.name + ' is conscious again.');
  }

  /** One Death Saving Throw (the d20 as rolled): 10+ success, 1 = two failures, 20 = back with 1 HP. */
  function deathSave(enc, id, d20) {
    var c = find(enc, id);
    var r = int(d20, NaN);
    if (!c || !isDying(c)) return { ok: false, message: 'Only a character at 0 Hit Points who isn\'t stable rolls Death Saving Throws.' };
    if (!(r >= 1 && r <= 20)) return { ok: false, message: 'Enter a d20 result from 1 to 20.' };
    c.deathSaves = c.deathSaves || { s: 0, f: 0 };
    if (r === 20) {
      c.hp = 1;
      pushLog(enc, c.name + ' rolls a 20 on a Death Saving Throw and regains 1 Hit Point.');
      revive(enc, c);
      return { ok: true, result: 'revived' };
    }
    if (r === 1) { pushLog(enc, c.name + ' rolls a 1 on a Death Saving Throw: two failures.'); addFailures(enc, c, 2); }
    else if (r >= 10) {
      c.deathSaves.s = Math.min(3, c.deathSaves.s + 1);
      pushLog(enc, c.name + ' succeeds on a Death Saving Throw (' + r + '; ' + c.deathSaves.s + ' of 3).');
      if (c.deathSaves.s >= 3) { c.stable = true; pushLog(enc, c.name + ' is Stable (no more Death Saving Throws; still Unconscious at 0 HP).'); }
    } else { pushLog(enc, c.name + ' fails a Death Saving Throw (' + r + ').'); addFailures(enc, c, 1); }
    return { ok: true, result: c.dead ? 'dead' : c.stable ? 'stable' : r >= 10 ? 'success' : 'failure' };
  }

  /** The DM sets the marks directly (a roll made at the table, a correction). */
  function setDeathSaves(enc, id, s, f) {
    var c = find(enc, id);
    if (!c || c.kind !== 'pc') return { ok: false, message: 'Unknown character.' };
    c.deathSaves = { s: Math.max(0, Math.min(3, int(s, 0))), f: Math.max(0, Math.min(3, int(f, 0))) };
    if (c.deathSaves.f >= 3) { if (!c.dead) { c.dead = true; dropChecks(enc, c.id); pushLog(enc, c.name + ' dies after three failed Death Saving Throws.'); } }
    else if (c.dead) { delete c.dead; pushLog(enc, c.name + ' is no longer marked dead.'); }
    if (c.deathSaves.s >= 3 && !c.dead) { if (!c.stable) pushLog(enc, c.name + ' is Stable.'); c.stable = true; } else delete c.stable;
    return { ok: true };
  }

  /** Concentration (a spell or effect name; empty ends it). */
  function setConcentration(enc, id, what) {
    var c = find(enc, id);
    if (!c) return { ok: false, message: 'Unknown combatant.' };
    var t = String(what || '').trim().slice(0, 60);
    if (!t) { if (!c.concentration) return { ok: false, message: c.name + ' isn\'t concentrating.' }; endConcentration(enc, c, 'ended'); return { ok: true }; }
    if (c.concentration && c.concentration !== t) endConcentration(enc, c, 'started concentrating on ' + t);
    c.concentration = t;
    pushLog(enc, c.name + ' is concentrating on ' + t + '.');
    return { ok: true };
  }

  /** The DM's answer to a pending check: concentration 'kept' | 'lost'; massive damage 'dead' | 'ignore'. */
  function resolveCheck(enc, checkId, outcome) {
    var k = (enc.checks || []).find(function (x) { return x.id === checkId; });
    if (!k) return { ok: false, message: 'That check was already answered.' };
    var c = find(enc, k.who);
    enc.checks = enc.checks.filter(function (x) { return x.id !== checkId; });
    if (!enc.checks.length) delete enc.checks;
    if (!c) return { ok: true };
    if (k.kind === 'concentration') {
      if (outcome === 'lost') endConcentration(enc, c, 'failed the DC ' + k.dc + ' Constitution save');
      else pushLog(enc, c.name + ' keeps Concentration on ' + (c.concentration || k.spell) + ', DC ' + k.dc + ' Constitution save.');
    } else if (k.kind === 'save') {
      var fx = (enc.fx || []).find(function (x) { return x.id === k.fx; });
      if (outcome === 'saved') { if (fx) expireEffect(enc, fx, 'succeeded on the DC ' + k.dc + ' ' + (k.abilityName || '') + ' save'); else pushLog(enc, c.name + ' succeeds on the save.'); }
      else pushLog(enc, c.name + ' fails the DC ' + k.dc + ' ' + (k.abilityName || '') + ' save: ' + (k.conds || []).join(', ') + ' continue' + ((k.conds || []).length === 1 ? 's' : '') + '.');
    } else if (k.kind === 'massive' && outcome === 'dead') {
      var wasTurn = enc.status === 'active' && enc.turnId === c.id;
      var order = turnOrder(enc);
      var at = order.findIndex(function (x) { return x.id === c.id; });
      c.dead = true; delete c.stable;
      pushLog(enc, c.name + ' dies outright from massive damage.');
      if (wasTurn) { var after = turnOrder(enc); enc.turnId = after.length ? (after[at % after.length] || after[0]).id : null; }
    }
    return { ok: true };
  }

  function toggleReaction(enc, id) {
    var c = find(enc, id);
    if (!c) return { ok: false, message: 'Unknown combatant.' };
    if (c.reactionUsed) delete c.reactionUsed; else { c.reactionUsed = true; pushLog(enc, c.name + ' uses its Reaction.'); }
    return { ok: true };
  }

  /** Spends Legendary Action uses (most cost 1; some 2014 actions cost 2 or 3). */
  function useLegendary(enc, id, cost) {
    var c = find(enc, id);
    var n = Math.max(1, int(cost, 1));
    if (!c || !c.legendary) return { ok: false, message: 'This creature has no Legendary Actions.' };
    if (c.legendary.left < n) return { ok: false, message: c.name + ' has ' + c.legendary.left + ' Legendary Action use' + (c.legendary.left === 1 ? '' : 's') + ' left this round.' };
    c.legendary.left -= n;
    return { ok: true };
  }

  /** A duration in rounds for one of the creature's conditions (0 or empty: until removed). */
  function setConditionTimer(enc, id, name, rounds) {
    var c = find(enc, id);
    if (!c || c.conditions.indexOf(name) < 0) return { ok: false, message: 'That condition isn\'t on this creature.' };
    var n = int(rounds, 0);
    if (n > 0) { c.condTimers = c.condTimers || {}; c.condTimers[name] = Math.min(100, n); }
    else if (c.condTimers) { delete c.condTimers[name]; if (!Object.keys(c.condTimers).length) delete c.condTimers; }
    return { ok: true };
  }

  function setTempHp(enc, id, amount) {
    var c = find(enc, id);
    var n = int(amount, NaN);
    if (!c || !(n >= 0)) return { ok: false, message: 'Enter 0 or more.' };
    // Temporary Hit Points don't stack: a new amount replaces the old one only if the DM chooses to; the tracker just sets it.
    c.tempHp = n;
    return { ok: true };
  }

  function toggleCondition(enc, id, name, conditionNames) {
    var c = find(enc, id);
    if (!c) return { ok: false, message: 'Unknown combatant.' };
    if (conditionNames && conditionNames.indexOf(name) < 0) return { ok: false, message: 'Unknown condition.' };
    var i = c.conditions.indexOf(name);
    if (i >= 0) {
      c.conditions.splice(i, 1);
      if (c.condTimers) { delete c.condTimers[name]; if (!Object.keys(c.condTimers).length) delete c.condTimers; }
      pruneEffects(enc);
      if (enc.checks) enc.checks = enc.checks.filter(function (k) { return k.kind !== 'save' || (enc.fx || []).some(function (f) { return f.id === k.fx; }); });
      if (enc.checks && !enc.checks.length) delete enc.checks;
      pushLog(enc, c.name + ' is no longer ' + name + '.');
    } else {
      c.conditions.push(name);
      pushLog(enc, c.name + ' is ' + name + '.');
    }
    return { ok: true };
  }

  function setInitiative(enc, id, value) {
    var c = find(enc, id);
    if (!c) return { ok: false, message: 'Unknown combatant.' };
    c.initiative = value === '' || value == null ? null : int(value, null);
    return { ok: true };
  }

  /** d20 + modifier. `rng` is injectable for tests (returns [0,1)). */
  function rollInitiative(c, rng) {
    var roll = Math.floor((rng || Math.random)() * 20) + 1;
    return { roll: roll, total: roll + c.initMod };
  }

  function bloodied(c) { return c.hpMax > 0 && c.hp > 0 && c.hp * 2 <= c.hpMax; }

  // ---- who can act, how the fight ends, what it is worth (added for the automatic turn end and victory) ----------------

  /** SRD 5.2.1 conditions that take away a creature's actions (Paralyzed, Petrified, Stunned and Unconscious include Incapacitated). */
  var NO_ACTIONS = ['Incapacitated', 'Paralyzed', 'Petrified', 'Stunned', 'Unconscious'];

  /**
   * Why a creature can't take its turn, or null when it can. A dying character (0 HP, not stable) CAN: its turn is the
   * Death Saving Throw. A stable character at 0 HP is unconscious; a dead one or a defeated monster is out of the order.
   */
  function cannotAct(c) {
    if (!c || c.removed) return 'not in the fight';
    if (isDefeated(c)) return c.kind === 'pc' ? 'dead' : 'defeated';
    if (isDying(c)) return null;
    if (c.kind === 'pc' && c.hpMax > 0 && c.hp === 0) return 'Unconscious';
    var blocked = (c.conditions || []).filter(function (n) { return NO_ACTIONS.indexOf(n) >= 0; });
    return blocked.length ? blocked[0] : null;
  }

  /**
   * From the current creature on, turns that can't be taken are passed (each one logged), so the order stops on a creature
   * that can act. At most one lap: when nobody can act, it stops where it began and says so.
   */
  function skipUnable(enc) {
    var skipped = [];
    if (enc.status !== 'active' || enc.paused) return skipped;
    var n = turnOrder(enc).length;
    for (var i = 0; i < n; i++) {
      var cur = currentCombatant(enc);
      var why = cannotAct(cur);
      if (!cur || !why) return skipped;
      if (i === n - 1) { pushLog(enc, 'Nobody in the order can act right now.'); return skipped; }
      pushLog(enc, cur.name + ' can\'t act (' + why + '): turn skipped.');
      skipped.push(cur.name);
      var r = nextTurn(enc);
      if (!r.ok) return skipped;
    }
    return skipped;
  }

  /** The next turn, passing the creatures that can't act (Next turn, the automatic end of a turn, Full Auto). */
  function advanceTurn(enc) {
    var r = nextTurn(enc);
    if (!r.ok) return r;
    var skipped = skipUnable(enc);
    return { ok: true, combatant: currentCombatant(enc) || r.combatant, skipped: skipped };
  }

  /**
   * How the fight stands: 'victory' when every hostile creature (monsters and NPCs, as the target lists count them) is
   * defeated and at least one character is still standing; 'defeat' when every character is at 0 HP or dead; else null.
   */
  function outcome(enc) {
    if (!enc || enc.status !== 'active') return null;
    var here = enc.combatants.filter(function (c) { return !c.removed; });
    var pcs = here.filter(function (c) { return c.kind === 'pc' && c.hpMax > 0; });
    var foes = here.filter(function (c) { return c.kind !== 'pc'; });
    var standing = pcs.filter(function (c) { return !c.dead && c.hp > 0; });
    if (pcs.length && !standing.length) return 'defeat';
    if (foes.length && standing.length && foes.every(isDefeated)) return 'victory';
    return null;
  }
  /** A fingerprint of who is down, so a result the DM set aside ("Not over yet") doesn't come back until something changes. */
  function outcomeKey(enc) {
    return enc.combatants.filter(function (c) { return !c.removed; }).map(function (c) { return c.id + ':' + (isDefeated(c) ? 'd' : c.hp > 0 ? 'u' : '0'); }).sort().join(',');
  }

  /** Experience Points by Challenge Rating (SRD 5.2.1 "Challenge Rating" table; the same numbers as SRD 5.1). */
  var XP_BY_CR = { '0': 10, '1/8': 25, '1/4': 50, '1/2': 100, '1': 200, '2': 450, '3': 700, '4': 1100, '5': 1800, '6': 2300, '7': 2900, '8': 3900, '9': 5000, '10': 5900, '11': 7200, '12': 8400, '13': 10000, '14': 11500, '15': 13000, '16': 15000, '17': 18000, '18': 20000, '19': 22000, '20': 25000, '21': 33000, '22': 41000, '23': 50000, '24': 62000, '25': 75000, '26': 90000, '27': 105000, '28': 120000, '29': 135000, '30': 155000 };
  function xpForCr(cr) { var k = String(cr == null ? '' : cr).trim().replace(/\s+/g, '').replace(/^0\.125$/, '1/8').replace(/^0\.25$/, '1/4').replace(/^0\.5$/, '1/2'); return XP_BY_CR[k] != null ? XP_BY_CR[k] : null; }

  /**
   * The experience the defeated creatures are worth. statOf(c) → { cr, xp } from the creature's stat block (or null for a
   * custom creature): the stat block's XP when it has one, else the table for its CR. Shared by the characters still alive.
   */
  function experience(enc, statOf) {
    var lines = enc.combatants.filter(function (c) { return !c.removed && c.kind !== 'pc' && isDefeated(c); }).map(function (c) {
      var s = statOf ? statOf(c) : null;
      var xp = s && s.xp != null && isFinite(Number(s.xp)) ? Number(s.xp) : s ? xpForCr(s.cr) : null;
      return { id: c.id, name: c.name, cr: s && s.cr != null ? String(s.cr) : null, xp: xp, hidden: !!c.hidden };
    });
    var total = lines.reduce(function (t, l) { return t + (l.xp || 0); }, 0);
    var survivors = enc.combatants.filter(function (c) { return !c.removed && c.kind === 'pc' && !c.dead; }).map(function (c) { return c.name; });
    return { lines: lines, total: total, survivors: survivors, each: survivors.length ? Math.floor(total / survivors.length) : 0 };
  }

  // ---- Full Auto: the turns already played ------------------------------------------------------------------------------
  var PLAYED_MAX = 50;
  function playedKeys(enc) {
    var list = enc && Array.isArray(enc.autoPlayed) ? enc.autoPlayed.filter(function (k) { return typeof k === 'string' && k; }) : [];
    if (enc && enc.autoRanFor && list.indexOf(enc.autoRanFor) < 0) list.push(enc.autoRanFor);
    return list;
  }
  /** Records a monster turn as played by Full Auto (or stopped by the DM): it is not played again by itself. */
  function markPlayed(enc, key) {
    if (!enc || !key) return;
    var list = playedKeys(enc).filter(function (k) { return k !== key; });
    list.push(String(key));
    enc.autoPlayed = list.slice(-PLAYED_MAX);
    enc.autoRanFor = String(key);
  }
  function wasPlayed(enc, key) { return !!key && playedKeys(enc).indexOf(key) >= 0; }
  /** Undo: the restored fight keeps every turn already played (from) as played, so an undone turn isn't replayed. */
  function mergePlayed(into, from) {
    if (!into) return;
    var newest = from && from.autoRanFor;
    playedKeys(from).forEach(function (k) { if (k !== newest) markPlayed(into, k); });
    if (newest) markPlayed(into, newest);
  }

  /**
   * The Damage / Heal row on the active creature's card. Damage aims at the last creature it hit (lastId) while that one
   * is still standing, else at the first standing opponent after it in the turn order (characters against everyone
   * else), else at anyone else standing; Heal aims at the creature itself. → { dmg, heal } (ids).
   */
  function strikeDefaults(enc, actorId, lastId) {
    var actor = enc && find(enc, actorId);
    if (!actor) return { dmg: null, heal: null };
    var side = function (c) { return c.kind === 'pc' ? 'party' : 'foes'; };
    var standing = function (c) { return !c.removed && !isDefeated(c) && !(c.hpMax > 0 && c.hp === 0); };
    var order = turnOrder(enc);
    var at = order.indexOf(actor);
    var ring = at >= 0 ? order.slice(at + 1).concat(order.slice(0, at)) : order.slice();
    enc.combatants.forEach(function (c) { if (c !== actor && ring.indexOf(c) < 0) ring.push(c); });
    ring = ring.filter(function (c) { return c !== actor && standing(c); });
    var last = lastId ? ring.find(function (c) { return c.id === lastId; }) : null;
    var opp = ring.find(function (c) { return side(c) !== side(actor); });
    var pick = last || opp || ring[0] || actor;
    return { dmg: pick.id, heal: actor.id };
  }

  /** What the players see. Monster numbers, notes and hidden combatants never leave the DM's browser. */
  function publicView(enc) {
    var view = { schema: 1, name: enc.name, status: enc.status, paused: !!enc.paused, round: enc.round, turnId: null, nextId: null, combatants: [] };
    if (enc.playMode) view.playMode = enc.playMode;
    var shown = {};
    var order = turnOrder(enc);
    enc.combatants.forEach(function (c) {
      if (c.hidden || c.removed) return;
      shown[c.id] = true;
      var p = { id: c.id, kind: c.kind, name: c.name, userId: c.kind === 'pc' ? c.userId : null, initiative: c.initiative, conditions: c.conditions.slice(), defeated: isDefeated(c) };
      if (c.condTimers) p.condTimers = clone(c.condTimers);
      if (c.kind === 'pc') {
        p.hp = c.hp; p.hpMax = c.hpMax; p.tempHp = c.tempHp; p.ac = c.ac;
        if (c.deathSaves) p.deathSaves = clone(c.deathSaves);
        if (c.stable) p.stable = true;
        if (c.concentration) p.concentration = c.concentration;
        if (c.reactionUsed) p.reactionUsed = true;
      } else {
        p.health = isDefeated(c) ? 'defeated' : bloodied(c) ? 'bloodied' : 'unhurt';
      }
      view.combatants.push(p);
    });
    var cur = enc.turnId;
    if (cur && shown[cur]) view.turnId = cur;
    else if (cur) view.turnId = null; // a hidden creature's turn: nobody is highlighted
    var up = nextUp(enc);
    if (up && shown[up.id]) view.nextId = up.id;
    view.order = order.filter(function (c) { return shown[c.id]; }).map(function (c) { return c.id; });
    // The movement and action already used this turn (the players' map counts the feet left from it).
    if (enc.turn && view.turnId && enc.turn.key === enc.round + ':' + enc.turnId) view.turn = { key: enc.turn.key, moved: enc.turn.moved || 0, dash: !!enc.turn.dash, acted: !!enc.turn.acted };
    // The result of a finished fight: the outcome at once; the rewards when the DM saved them (never the hidden creatures' names).
    if (enc.status === 'ended' && enc.result) {
      var r = enc.result;
      view.result = { outcome: r.outcome, rounds: r.rounds, saved: !!r.saved };
      if (r.saved) { view.result.xp = r.xp || 0; view.result.each = r.each || 0; view.result.survivors = (r.survivors || []).slice(); view.result.items = r.items || ''; }
    }
    return view;
  }

  /** A line in the event log (attacks, saves, effects). */
  function log(enc, text) { pushLog(enc, text); return { ok: true }; }

  global.FogCombatModel = {
    log: log,
    MAX_COMBATANTS: MAX_COMBATANTS,
    newEncounter: newEncounter,
    normalizeCombatant: normalizeCombatant,
    addCombatant: addCombatant,
    removeCombatant: removeCombatant,
    find: find,
    turnOrder: turnOrder,
    missingInitiative: missingInitiative,
    start: start,
    nextTurn: nextTurn,
    previousTurn: previousTurn,
    end: end,
    reopen: reopen,
    currentCombatant: currentCombatant,
    nextUp: nextUp,
    pause: pause,
    resume: resume,
    damage: damage,
    heal: heal,
    setTempHp: setTempHp,
    toggleCondition: toggleCondition,
    setInitiative: setInitiative,
    rollInitiative: rollInitiative,
    isDefeated: isDefeated,
    isDying: isDying,
    deathSave: deathSave,
    setDeathSaves: setDeathSaves,
    setConcentration: setConcentration,
    resolveCheck: resolveCheck,
    toggleReaction: toggleReaction,
    addEffect: addEffect,
    expireEffect: expireEffect,
    startOfTurn: startOfTurn,
    endOfTurn: endOfTurn,
    useLegendary: useLegendary,
    setConditionTimer: setConditionTimer,
    bloodied: bloodied,
    NO_ACTIONS: NO_ACTIONS,
    cannotAct: cannotAct,
    skipUnable: skipUnable,
    advanceTurn: advanceTurn,
    outcome: outcome,
    outcomeKey: outcomeKey,
    xpForCr: xpForCr,
    experience: experience,
    publicView: publicView,
    markPlayed: markPlayed,
    wasPlayed: wasPlayed,
    mergePlayed: mergePlayed,
    strikeDefaults: strikeDefaults,
    clone: clone,
  };
})(typeof window !== 'undefined' ? window : globalThis);
