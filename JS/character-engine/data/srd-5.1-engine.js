/**
 * D&D 5e 2014 rules (SRD 5.1) in the shape the character engine reads.
 *
 * Load after srd-5.1-core.js and srd-5.1-spells.js (generated data). This hand-written adapter turns that data into the
 * same structure as the 2024 rules (FogRules), so rules-api / character-options / validate / derive work with both;
 * the few rules that really differ are branches in the engine that ask FogRulesApi.edition().
 * It registers the result as FogEditions '5e-2014'; the raw generated data stays available as rules.srd.
 *
 * How 2014 maps onto the engine:
 *   races → species; a subrace is the 'lineage' choice; racial ability increases are abilityBonuses (+ the subrace's);
 *     Half-Elf: two 'asi' picks and two Skill Versatility picks; racial skills, weapons, languages and tools are fields.
 *   backgrounds give skills, languages, equipment and a feature (no ability increase, no feat).
 *   Fighting Style = the engine's fighting-style feat slot (Fighter 1, Paladin 2, Ranger 2), each style limited to its classes.
 *   Ability Score Improvement levels → featLevels (an ASI or, optionally, a feat: Grappler is the SRD's only feat).
 *   Known casters (Bard, Ranger, Sorcerer, Warlock) use the Spells Known table; prepared casters (Cleric, Druid, Paladin,
 *     Wizard) prepare ability modifier + level (Paladin: half level) — computed in character-options.
 *   Invocations keep their 2014 prerequisites (a level, the eldritch blast cantrip, a Pact Boon); the Pact Boon is a choice.
 */
(function (global) {
  'use strict';

  var raw = global.FogRules2014;
  if (!raw) return;

  var STYLE_CLASSES = {};
  var ALL_LISTS = ['bard', 'cleric', 'druid', 'paladin', 'ranger', 'sorcerer', 'warlock', 'wizard'];
  var CAST = { '1 action': 'Action', '1 bonus action': 'Bonus Action', '1 reaction': 'Reaction' };
  var SKILL_IDS = raw.skills.map(function (s) { return s.id; });
  function clone(x) { return JSON.parse(JSON.stringify(x)); }
  function dice(o) { return o ? o.dice_count + 'd' + o.dice_value : null; }
  function profIds(list, prefix) { return (list || []).filter(function (p) { return p.indexOf(prefix) === 0; }).map(function (p) { return p.slice(prefix.length); }); }
  // Proficiency ids are plural ("longswords", "hand-crossbows"); weapon ids are singular ("longsword", "crossbow-hand").
  var WEAPON_PROF = { 'hand-crossbows': 'crossbow-hand', 'crossbows-light': 'crossbow-light', 'crossbows-heavy': 'crossbow-heavy' };
  function weaponIdOf(p) { var id = WEAPON_PROF[p] || p.replace(/s$/, ''); return raw.weapons[id] ? id : null; }
  function traitProfs(traits) { return (traits || []).reduce(function (all, t) { return all.concat(t.proficiencies || []); }, []); }

  // ---------------------------------------------------------------------------------------------------------------
  // Feats: Ability Score Improvement, Grappler and the Fighting Styles (each limited to the classes that offer it)
  var feats = {};
  var asiFeature = raw.classes.fighter.features.find(function (f) { return f.name === 'Ability Score Improvement'; });
  feats['ability-score-improvement'] = {
    id: 'ability-score-improvement', name: 'Ability Score Improvement', category: 'general', prerequisite: null, minLevel: null, repeatable: true,
    description: asiFeature ? asiFeature.description : 'Increase one ability score by 2, or two ability scores by 1. You can\'t increase an ability score above 20 using this feature.',
  };
  Object.keys(raw.feats).forEach(function (id) { feats[id] = Object.assign({}, raw.feats[id], { minLevel: null }); });
  Object.keys(raw.classes).forEach(function (cid) {
    var styles = raw.classes[cid].featureOptions[cid + '-fighting-style'] || [];
    styles.forEach(function (s) {
      var id = s.name.toLowerCase().replace(/[^a-z]+/g, '-').replace(/^-|-$/g, '');
      (STYLE_CLASSES[id] = STYLE_CLASSES[id] || []).push(cid);
      feats[id] = { id: id, name: s.name, category: 'fighting-style', prerequisite: 'Fighting Style feature', minLevel: null, repeatable: false, description: s.description, classes: STYLE_CLASSES[id] };
    });
  });

  // ---------------------------------------------------------------------------------------------------------------
  // Backgrounds
  var backgrounds = {};
  Object.keys(raw.backgrounds).forEach(function (id) {
    var b = raw.backgrounds[id];
    var items = b.equipment.map(function (e) { return { name: e.name, count: e.count }; });
    backgrounds[id] = {
      id: id, name: b.name, abilities: [], feat: { id: null }, skills: b.skills.slice(), tool: {}, languageChoices: b.languageChoices,
      equipmentText: items.map(function (i) { return (i.count > 1 ? i.count + ' ' : '') + i.name; }).concat(b.equipmentChoices, b.gold ? [b.gold + ' GP'] : []).join(', '),
      equipmentOptions: [{ id: 'A', label: 'Starting equipment', items: items, gp: b.gold || 0 }],
      feature: b.feature, personalityTraits: b.personalityTraits, ideals: b.ideals, bonds: b.bonds, flaws: b.flaws,
    };
  });

  // ---------------------------------------------------------------------------------------------------------------
  // Species (races)
  var species = {};
  var DARKVISION = /darkvision/i;
  Object.keys(raw.races).forEach(function (id) {
    var r = raw.races[id];
    var choices = [];
    if (r.subraces.length) {
      choices.push({ id: 'lineage', label: 'Subrace', required: true, options: r.subraces.map(function (s) {
        return { id: s.id, name: s.name, description: s.description + (s.traits.length ? '\n\n' + s.traits.map(function (t) { return t.name + '. ' + t.description; }).join('\n\n') : ''),
          abilityBonuses: s.abilityBonuses, traits: s.traits,
          skills: profIds(s.proficiencies.concat(traitProfs(s.traits)), 'skill-'),
          weaponProficiencies: s.proficiencies.concat(traitProfs(s.traits)).map(weaponIdOf).filter(Boolean),
          languageChoices: s.languageChoices };
      }) });
    }
    if (r.traitOptions.length) {
      choices.push({ id: 'ancestry', label: 'Draconic Ancestry', required: true, options: r.traitOptions.map(function (t) {
        return { id: t.id.replace(/^draconic-ancestry-/, ''), name: t.name.replace(/^Draconic Ancestry \(([^)]+)\)$/, '$1 Dragon'), damageType: t.damageType, description: t.description };
      }) });
    }
    if (r.abilityBonusChoice) {
      [1, 2].forEach(function (n) { choices.push({ id: 'asi' + n, label: 'Ability Score Increase (+1) #' + n, required: true, abilities: r.abilityBonusChoice.from.slice() }); });
    }
    // Proficiency choices come from the race or from one of its traits (Skill Versatility, the Dwarf's Tool Proficiency)
    var traitChoice = r.traits.map(function (t) { return t.proficiencyChoices; }).filter(Boolean)[0];
    if (!r.proficiencyChoices && traitChoice) r = Object.assign({}, r, { proficiencyChoices: traitChoice });
    if (r.proficiencyChoices && r.proficiencyChoices.from.some(function (p) { return p.indexOf('skill-') === 0; })) {
      // Half-Elf Skill Versatility: two skills of your choice
      for (var n = 1; n <= r.proficiencyChoices.choose; n++) choices.push({ id: n === 1 ? 'skill' : 'skill' + n, label: 'Skill Versatility #' + n, required: true, skills: SKILL_IDS.slice() });
    } else if (r.proficiencyChoices) {
      // Dwarf: one artisan's tool
      choices.push({ id: 'tool', label: 'Tool Proficiency', required: true, options: r.proficiencyChoices.from.map(function (t) {
        var tool = raw.tools.find(function (x) { return x.id === t; });
        return { id: t, name: tool ? tool.name : t, description: 'You are proficient with ' + (tool ? tool.name : t) + '.' };
      }) });
    }
    var traitText = r.traits.map(function (t) { return t.name + ' ' + t.description; }).join(' ');
    species[id] = {
      id: id, name: r.name, creatureType: 'Humanoid', sizeText: r.sizeText, sizeOptions: [r.size], speed: r.speed,
      darkvision: DARKVISION.test(traitText) ? 60 : null,
      traits: r.traits.map(function (t) { return { name: t.name, description: t.description }; }),
      choices: choices,
      abilityBonuses: r.abilityBonuses,
      skills: profIds(r.proficiencies.concat(traitProfs(r.traits)), 'skill-'),
      weaponProficiencies: r.proficiencies.concat(traitProfs(r.traits)).map(weaponIdOf).filter(Boolean),
      languages: r.languages.slice(), languageChoices: r.languageChoices,
      ageText: r.ageText, alignmentText: r.alignmentText,
    };
  });
  if (species.dwarf) species.dwarf.hpPerLevel = 1; // Hill Dwarf (the SRD's only dwarf subrace): Dwarven Toughness
  if (species.tiefling) Object.assign(species.tiefling, { cantrips: ['thaumaturgy'], spells: { 3: 'hellish-rebuke', 5: 'darkness' }, spellAbility: 'cha' }); // Infernal Legacy
  if (species.elf && species.elf.choices[0]) species.elf.choices[0].options.forEach(function (o) {
    if (o.id === 'high-elf') o.cantripChoice = { list: 'wizard', count: 1, ability: 'int' }; // High Elf: one wizard cantrip
  });
  // High Elf Cantrip: one wizard cantrip (Intelligence). High Elf is the SRD's only elf subrace, so the choice is always shown.
  if (species.elf && raw.classes.wizard) {
    var wizCantrips = raw.classes.wizard.spellList.filter(function (sid) { return raw.spells[sid] && raw.spells[sid].level === 0; });
    species.elf.choices.push({ id: 'cantrip', label: 'High Elf Cantrip (wizard, Intelligence)', required: true, spellAbility: 'int', options: wizCantrips.map(function (sid) {
      var sp = raw.spells[sid];
      var first = String(sp.description || '').split(/(?<=\.)\s/)[0];
      return { id: sid, name: sp.name, spellId: sid, description: sp.school + ' cantrip. ' + (first.length > 160 ? first.slice(0, 157) + '…' : first) };
    }) });
  }

  // ---------------------------------------------------------------------------------------------------------------
  // Classes
  function resources(cid, l, cs) {
    var out = {};
    cs = cs || {};
    if (cid === 'barbarian') { out.rages = cs.rageCount >= 9999 ? 'Unlimited' : cs.rageCount; out.rageDamage = cs.rageDamageBonus; }
    if (cid === 'bard' && cs.bardicInspirationDie) out.bardicDie = 'd' + cs.bardicInspirationDie;
    if (cid === 'cleric' && cs.channelDivinityCharges) out.channelDivinity = cs.channelDivinityCharges;
    if (cid === 'paladin' && l >= 3) out.channelDivinity = 1;
    if (cid === 'druid' && l >= 2) out.wildShape = 2;
    if (cid === 'fighter') out.secondWind = 1;
    if (cid === 'monk') { if (cs.martialArts) out.martialArts = dice(cs.martialArts); if (cs.kiPoints) out.focusPoints = cs.kiPoints; if (cs.unarmoredMovement) out.unarmoredMovement = cs.unarmoredMovement; }
    if (cid === 'ranger' && cs.favoredEnemies) out.favoredEnemy = cs.favoredEnemies;
    if (cid === 'rogue' && cs.sneakAttack) out.sneakAttack = dice(cs.sneakAttack);
    if (cid === 'sorcerer' && cs.sorceryPoints) out.sorceryPoints = cs.sorceryPoints;
    if (cid === 'warlock') out.invocations = cs.invocationsKnown || 0;
    return out;
  }
  function spellLevelFromPrereq(reqs, cid) {
    var m = (reqs || []).map(function (r) { return new RegExp('^' + cid + '-(\\d+)$').exec(r); }).filter(Boolean)[0];
    return m ? Number(m[1]) : null;
  }
  var classes = {};
  Object.keys(raw.classes).forEach(function (cid) {
    var rc = raw.classes[cid];
    var sc = rc.spellcasting;
    var levels = {};
    Object.keys(rc.levels).forEach(function (k) {
      var L = rc.levels[k];
      var lvl = Number(k);
      var e = Object.assign({ proficiencyBonus: L.proficiencyBonus, features: L.features.slice() }, resources(cid, lvl, L.classSpecific));
      if (L.cantrips != null) e.cantrips = L.cantrips;
      if (sc && sc.preparation !== 'prepared') e.preparedSpells = L.spellsKnown || 0; // known casters: the Spells Known column
      if (cid === 'warlock' && L.slots) {
        var lvlIdx = L.slots.findIndex(function (n) { return n > 0; });
        if (lvlIdx >= 0) { e.pactSlots = L.slots[lvlIdx]; e.pactSlotLevel = lvlIdx + 1; }
      } else if (L.slots) {
        e.slots = L.slots.slice();
      }
      levels[lvl] = e;
    });
    var profs = rc.proficiencies.map(function (p) { return p.id; });
    var weaponIds = profs.map(weaponIdOf).filter(Boolean);
    var spellList = {};
    for (var s = 0; s <= 9; s++) spellList[s] = [];
    rc.spellList.forEach(function (id) { var sp = raw.spells[id]; if (sp) spellList[sp.level].push(id); });
    var choices = [];
    var style = { fighter: 1, paladin: 2, ranger: 2 }[cid];
    if (style) choices.push({ id: 'fightingStyle', level: style, label: 'Fighting Style', type: 'feat', featCategory: 'fighting-style' });
    if (cid === 'rogue') choices.push({ id: 'expertise1', level: 1, label: 'Expertise (level 1)', type: 'expertise', count: 2 }, { id: 'expertise6', level: 6, label: 'Expertise (level 6)', type: 'expertise', count: 2 });
    if (cid === 'bard') {
      choices.push({ id: 'instruments', level: 1, label: 'Musical instruments', type: 'tools', count: 3, families: ['instrument'] });
      choices.push({ id: 'expertise3', level: 3, label: 'Expertise (level 3)', type: 'expertise', count: 2 }, { id: 'expertise10', level: 10, label: 'Expertise (level 10)', type: 'expertise', count: 2 });
      [10, 14, 18].forEach(function (l) {
        choices.push({ id: 'magicalSecrets' + l, level: l, label: 'Magical Secrets (level ' + l + ')', type: 'spells', count: 2, lists: ALL_LISTS.filter(function (x) { return x !== 'bard'; }).concat(['bard']), alwaysPrepared: true,
          note: 'Two spells from any class. They count as bard spells and are included in your Spells Known.' });
      });
      // the Magical Secrets spells are part of the Spells Known column, so the other known spells are two fewer per pick
      Object.keys(levels).forEach(function (k) {
        var l = Number(k);
        var picks = (l >= 10 ? 2 : 0) + (l >= 14 ? 2 : 0) + (l >= 18 ? 2 : 0);
        if (picks && levels[k].preparedSpells != null) levels[k].preparedSpells = Math.max(0, levels[k].preparedSpells - picks);
      });
    }
    if (cid === 'monk') choices.push({ id: 'monkTool', level: 1, label: 'Artisan\'s tool or musical instrument', type: 'tools', count: 1, families: ['artisan', 'instrument'] });
    if (cid === 'sorcerer') choices.push({ id: 'metamagic', level: 3, label: 'Metamagic options', type: 'multi-option', counts: { 3: 2, 10: 3, 17: 4 }, optionsFrom: 'metamagic' });
    if (cid === 'warlock') {
      choices.push({ id: 'invocations', level: 2, label: 'Eldritch Invocations', type: 'invocations', column: 'invocations' });
      choices.push({ id: 'pactBoon', level: 3, label: 'Pact Boon', type: 'option', options: (rc.featureOptions['pact-boon'] || []).map(function (o) { return { id: o.id, name: o.name, description: o.description }; }) });
    }
    var sub = rc.subclass;
    var subChoices = [];
    Object.keys(sub.featureOptions || {}).forEach(function (parent) {
      var opts = sub.featureOptions[parent];
      var lvl = Math.min.apply(null, opts.map(function (o) { return o.level; }));
      var parentFeature = sub.features.find(function (f) { return f.id === parent; });
      var label = parentFeature ? parentFeature.name : parent.replace(/-/g, ' ').replace(/\b[a-z]/g, function (m) { return m.toUpperCase(); });
      var ch = { id: parent.replace(/-([a-z])/g, function (m, c) { return c.toUpperCase(); }), level: lvl, subclass: true, label: label, type: 'option', options: opts.map(function (o) { return { id: o.id, name: o.name, description: o.description }; }) };
      if (parent === 'circle-of-the-land') {
        // Circle Spells depend on the land chosen: always prepared from druid levels 3, 5, 7, 9
        ch.label = 'Land (Circle Spells)';
        ch.options.forEach(function (o) {
          var ap = {};
          (sub.spells || []).forEach(function (x) {
            if (x.requires.indexOf(o.id) < 0) return;
            var lv = spellLevelFromPrereq(x.requires, 'druid');
            if (lv) (ap[lv] = ap[lv] || []).push(x.spell);
          });
          o.alwaysPrepared = ap;
        });
      }
      subChoices.push(ch);
    });
    if (cid === 'bard' && sub.id === 'lore') {
      subChoices.push({ id: 'additionalMagicalSecrets', level: 6, subclass: true, label: 'Additional Magical Secrets (College of Lore)', type: 'spells', count: 2, lists: ALL_LISTS.filter(function (x) { return x !== 'bard'; }).concat(['bard']), alwaysPrepared: true,
        note: 'Two spells from any class. They count as bard spells but not against your Spells Known.' });
    }
    var subAlways = {};
    var subExpanded = null;
    if (cid === 'cleric' || cid === 'paladin') {
      (sub.spells || []).forEach(function (x) {
        var lv = spellLevelFromPrereq(x.requires, cid);
        if (lv) (subAlways[lv] = subAlways[lv] || []).push(x.spell);
      });
      // Life Domain (PHB/SRD 5.1 table): Death Ward and Guardian of Faith at 7th level; the source data lists only Death Ward
      if (cid === 'cleric' && sub.id === 'life' && subAlways[7] && subAlways[7].indexOf('guardian-of-faith') < 0 && raw.spells['guardian-of-faith']) subAlways[7].push('guardian-of-faith');
    }
    if (cid === 'warlock' && (sub.spells || []).length) {
      // The Fiend's Expanded Spell List: extra spells to choose from when you learn warlock spells (keyed by spell level)
      subExpanded = {};
      sub.spells.forEach(function (x) {
        var sp = raw.spells[x.spell];
        if (sp) (subExpanded[sp.level] = subExpanded[sp.level] || []).push(x.spell);
      });
    }
    var hasProf = function (id) { return profs.indexOf(id) >= 0; };
    classes[cid] = {
      id: cid, name: rc.name,
      primaryAbilityText: rc.multiclassPrerequisites.map(function (p) { return raw.abilityNames[p.ability]; }).join(' or '),
      hitDie: rc.hitDie, fixedHpPerLevel: rc.fixedHpPerLevel, savingThrows: rc.savingThrows.slice(),
      skillChoices: { count: rc.skillChoices ? rc.skillChoices.choose : 0, from: rc.skillChoices ? rc.skillChoices.from.slice() : [] },
      casterType: rc.casterType === 'none' ? null : rc.casterType,
      weaponProficiencyText: rc.proficiencies.filter(function (p) { return /weapon|sword|bow|crossbow|dagger|dart|sling|staff|club|mace|sickle|spear|javelin|scimitar|rapier/.test(p.id); }).map(function (p) { return p.name; }).join(', '),
      armorTrainingText: rc.proficiencies.filter(function (p) { return /armor|shield/.test(p.id); }).map(function (p) { return p.name; }).join(', ') || 'None',
      toolProficiencyText: rc.proficiencies.filter(function (p) { return raw.tools.some(function (t) { return t.id === p.id; }); }).map(function (p) { return p.name; }).join(', ') || 'None',
      equipmentText: rc.equipmentChoices.join('; '),
      equipmentOptions: clone(rc.equipmentPackages),
      levels: levels,
      features: rc.features.map(function (f) { return { level: f.level, name: f.name, description: f.description }; }),
      subclassLevel: rc.subclassLevel,
      subclass: {
        id: sub.id, name: sub.name, tagline: sub.flavor, description: sub.description,
        features: sub.features.map(function (f) { return { level: f.level, name: f.name, description: f.description }; }),
        alwaysPrepared: subAlways,
        expandedSpells: subExpanded,
        grants: cid === 'cleric' ? { heavyArmor: true } : null, // Life Domain: Bonus Proficiency (heavy armor)
      },
      spellList: spellList,
      featLevels: rc.asiLevels.map(function (l) { return { level: l, kind: 'asi' }; }),
      proficiencies: {
        weapons: { simple: hasProf('simple-weapons'), martial: hasProf('martial-weapons'), ids: weaponIds },
        armor: { light: hasProf('light-armor') || hasProf('all-armor'), medium: hasProf('medium-armor') || hasProf('all-armor'), heavy: hasProf('heavy-armor') || hasProf('all-armor'), shield: hasProf('shields') },
        tools: rc.proficiencies.filter(function (p) { return raw.tools.some(function (t) { return t.id === p.id; }); }).map(function (p) { return p.name; }),
      },
      choices: choices.concat(subChoices),
      weaponMastery: null,
      alwaysPrepared: {},
      spellcasting: sc ? Object.assign({ ability: sc.ability, focus: null, ritual: cid === 'wizard' || cid === 'cleric' || cid === 'druid' || cid === 'bard', type: rc.casterType, preparation: sc.preparation },
        cid === 'wizard' ? { spellbook: { initial: 6, perLevel: 2 } } : {}) : null,
    };
    if (cid === 'warlock') classes[cid].mysticArcanum = { 11: 6, 13: 7, 15: 8, 17: 9 };
    if (cid === 'wizard') { classes[cid].spellMastery = { level: 18, spellLevels: [1, 2], castingTime: 'Action' }; classes[cid].signatureSpells = { level: 20, count: 2, spellLevel: 3 }; }
    if (cid === 'barbarian') classes[cid].capstoneIncrease = { level: 20, abilities: ['str', 'con'], amount: 4, max: 24, source: 'Primal Champion' };
  });

  // ---------------------------------------------------------------------------------------------------------------
  // Spells, invocations, the rest
  var spells = {};
  Object.keys(raw.spells || {}).forEach(function (id) {
    var sp = raw.spells[id];
    spells[id] = Object.assign({}, sp, { castingTime: CAST[sp.castingTime] || sp.castingTime });
  });
  var invocations = {};
  Object.keys(raw.invocations).forEach(function (id) {
    var v = raw.invocations[id];
    var pre = String(v.prerequisite || '');
    var pact = /pact of the (blade|chain|tome)/i.exec(pre);
    invocations[id] = {
      id: id, name: v.name, prerequisite: v.prerequisite, description: v.description, minLevel: v.minLevel || 0,
      requiresSpell: /eldritch blast/i.test(pre) ? 'eldritch-blast' : null,
      requiresPact: pact ? 'pact-of-the-' + pact[1].toLowerCase() : null,
      requiresInvocation: null, repeatable: false,
    };
  });
  var weapons = {};
  Object.keys(raw.weapons).forEach(function (id) { weapons[id] = Object.assign({}, raw.weapons[id], { mastery: null }); });
  var weaponRules = { properties: {} };
  raw.weaponProperties.forEach(function (p) { weaponRules.properties[p.name] = p.description; });
  var glossary = {};
  // Same shape as the 2024 glossary entries (combat lists the entries tagged "Condition" and shows their text)
  raw.conditions.forEach(function (c) { glossary[c.id] = { id: c.id, name: c.name, tag: 'Condition', text: c.description, levels: c.levels || null }; });

  var rules = {
    meta: Object.assign({}, raw.meta),
    abilities: raw.abilities, abilityNames: raw.abilityNames, abilityDescriptions: raw.abilityDescriptions,
    skills: raw.skills, languages: raw.languages, abilityMethods: raw.abilityMethods, alignments: raw.alignments, tools: raw.tools,
    weapons: weapons, armor: raw.armor, masteryProperties: {}, weaponRules: weaponRules,
    feats: feats, backgrounds: backgrounds, species: species, classes: classes,
    metamagic: raw.metamagic, invocations: invocations, gear: raw.gear, spells: spells, glossary: glossary, conditions: raw.conditions,
    srd: raw,
  };
  if (global.FogEditions) global.FogEditions.register('5e-2014', rules);
  global.FogRules2014Engine = rules;
})(typeof window !== 'undefined' ? window : globalThis);
