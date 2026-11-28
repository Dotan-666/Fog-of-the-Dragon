/**
 * Homebrew races, classes and backgrounds in the character engine, in both rules editions.
 *
 * A Homebrew entry (JS/Dashboard/homebrew/homebrew-model.js, kinds 'race', 'class' and 'background') is turned into the
 * shape the engine uses for the active edition (FogRules.species / classes / backgrounds) under the id 'hb-<entry id>',
 * so the character creator, validation and the sheet treat it like any other option:
 *
 *   2024: a race has no ability increases or languages (the background gives those); a background has 3 abilities and
 *         an Origin feat.
 *   2014: a race gives its ability increases ("+2 Dexterity, +1 Wisdom"; "+1 to all"; "+1 to two of your choice") and
 *         languages; a background gives skills, a tool, extra languages, equipment and a feature (no ability increase).
 *
 * A class uses its own hit die, saving throws, skills, proficiencies, features and subclass name; its spellcasting
 * follows a published class of the same kind (its "Based on" class when that one casts spells, otherwise Wizard for
 * Intelligence, Cleric for Wisdom, Sorcerer for Charisma, Warlock for Pact Magic): slots, cantrips and spell list.
 *
 * A character keeps a copy of the homebrew it uses in doc.rules.homebrew ({ species, class, background }: the entry's
 * id, version, name and data), so its sheet works anywhere: in a campaign, for the DM, after the entry changes.
 *
 *   FogHomebrewRules.setLibrary(entries)  the signed-in user's Homebrew entries (any kinds; others are ignored)
 *   FogHomebrewRules.loadLibrary()        fetches them through FogHomebrewStore (resolves the count; 0 when offline)
 *   FogHomebrewRules.ensure(doc)          adds the library and doc's own copies to the active rules (idempotent)
 *   FogHomebrewRules.capture(doc)         stores copies of the homebrew doc uses in doc.rules.homebrew
 *   FogHomebrewRules.convert(entry, rules) the engine-shaped option (or null when the entry can't be used)
 */
(function (global) {
  'use strict';

  var PREFIX = 'hb-';
  var KIND_TO = { race: 'species', 'class': 'classes', background: 'backgrounds' };
  var CHOICE_OF = { race: 'speciesId', 'class': 'classId', background: 'backgroundId' };
  var DOC_KEY = { race: 'species', 'class': 'class', background: 'background' };
  var ABILS = ['str', 'dex', 'con', 'int', 'wis', 'cha'];
  var ABIL_WORDS = { str: 'str(?:ength)?', dex: 'dex(?:terity)?', con: 'con(?:stitution)?', int: 'int(?:elligence)?', wis: 'wis(?:dom)?', cha: 'cha(?:risma)?' };
  var ABIL_NAME = { str: 'Strength', dex: 'Dexterity', con: 'Constitution', int: 'Intelligence', wis: 'Wisdom', cha: 'Charisma' };
  var library = [];

  function is2014(rules) {
    var m = rules && rules.meta;
    return !!m && /2014|5\.1\b/.test(String(m.edition) + ' ' + String(m.id));
  }
  function clone(x) { return x == null ? x : JSON.parse(JSON.stringify(x)); }
  function str(x) { return typeof x === 'string' ? x.trim() : ''; }
  function idOf(entry) { return PREFIX + entry.id; }
  function isHomebrewId(id) { return typeof id === 'string' && id.indexOf(PREFIX) === 0; }
  function usable(entry) { return !!(entry && entry.id && KIND_TO[entry.kind] && entry.data && str(entry.name)); }
  function words(text) { return String(text || '').toLowerCase(); }

  /** Names in `list` (objects with id + name) that appear in the text, as ids. Plural forms count ("longswords"). */
  function namedIn(text, list) {
    var t = words(text);
    return list.filter(function (x) {
      var n = x.name.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      return new RegExp('(^|[^a-z])' + n + '(e?s)?([^a-z]|$)').test(t);
    }).map(function (x) { return x.id; });
  }

  /** "+2 Dexterity, +1 Wisdom" / "Strength +2" / "+1 to all" → { dex: 2, wis: 1 }; flexible: number of +1 choices. */
  function parseIncreases(text) {
    var t = words(text);
    var out = {};
    var fixed = 0;
    if (/\+\s*1\s+(to\s+)?(all|each|every)\b|all (ability )?scores?\s*\+\s*1/.test(t)) {
      ABILS.forEach(function (a) { out[a] = 1; });
      return { bonuses: out, flexible: 0 };
    }
    ABILS.forEach(function (a) {
      var w = ABIL_WORDS[a];
      var m = new RegExp('\\+\\s*(\\d)\\s*(?:to\\s+)?(?:your\\s+)?' + w + '\\b').exec(t) || new RegExp('\\b' + w + '\\s*(?:score\\s*)?(?:increases?\\s*by\\s*|\\+\\s*)(\\d)').exec(t);
      if (m) { out[a] = Number(m[1]); fixed += Number(m[1]); }
    });
    var flexible = 0;
    if (/choice|choose|any (one|two|other)|of your choosing/.test(t)) flexible = Math.max(0, Math.min(2, 3 - fixed));
    else if (!t.trim()) flexible = 2; // no increases written: two +1 increases of your choice
    return { bonuses: out, flexible: flexible };
  }

  function languageIds(names, rules) {
    var all = (rules.languages.standard || []).concat(rules.languages.rare || []);
    return (names || []).map(function (n) {
      var l = all.find(function (x) { return x.name.toLowerCase() === String(n).toLowerCase(); });
      return l ? l.id : null;
    }).filter(function (id, i, list) { return id && list.indexOf(id) === i; });
  }

  // ---------------------------------------------------------------------------------------------------------- Races
  function species(entry, rules) {
    var d = entry.data;
    var sizes = d.size === 'Small or Medium' ? ['Medium', 'Small'] : [d.size || 'Medium'];
    var traits = (d.traits || []).filter(function (t) { return str(t.name) || str(t.text); })
      .map(function (t) { return { name: str(t.name) || 'Trait', description: String(t.text || '') }; });
    var choices = sizes.length > 1 ? [{ id: 'size', label: 'Size', required: true, sizes: sizes }] : [];
    var sp = {
      id: idOf(entry), name: str(entry.name), homebrew: { entryId: entry.id, version: entry.version || null, kind: 'race' },
      creatureType: 'Humanoid', sizeText: sizes.join(' or '), sizeOptions: sizes, speed: Number(d.speed) || 30,
      darkvision: Number(d.darkvision) > 0 ? Number(d.darkvision) : null,
      traits: traits, choices: choices, description: String(d.description || ''),
    };
    if (is2014(rules)) {
      var inc = parseIncreases(d.abilityIncreases);
      sp.abilityBonuses = inc.bonuses;
      for (var n = 1; n <= inc.flexible; n++) choices.push({ id: 'asi' + n, label: 'Ability Score Increase (+1) #' + n, required: true, abilities: ABILS.filter(function (a) { return !inc.bonuses[a]; }) });
      sp.skills = [];
      sp.weaponProficiencies = [];
      sp.languages = languageIds(d.languages && d.languages.length ? d.languages : ['Common'], rules);
      sp.languageChoices = 0;
    } else if (str(d.abilityIncreases)) {
      // 2024: ability increases come from the background; the race's own increases don't apply
      sp.editionNote = 'With the 2024 rules your background gives your ability increases, so this race\'s increases (' + str(d.abilityIncreases) + ') are not used.';
    }
    return sp;
  }

  // -------------------------------------------------------------------------------------------------------- Classes
  function proficiencies(text, rules) {
    var t = words(text);
    var all = /all armou?r/.test(t);
    var armor = { light: all || /light armou?r/.test(t), medium: all || /medium armou?r/.test(t), heavy: all || /heavy armou?r/.test(t), shield: /shields?\b/.test(t) };
    var weapons = { simple: /simple weapons?/.test(t), martial: /martial weapons?/.test(t), ids: [] };
    weapons.ids = namedIn(t, Object.keys(rules.weapons).map(function (id) { return rules.weapons[id]; }))
      .filter(function (id) { var w = rules.weapons[id]; return !(w.category === 'simple' && weapons.simple) && !(w.category === 'martial' && weapons.martial); });
    var tools = namedIn(t, rules.tools).map(function (id) { return rules.tools.find(function (x) { return x.id === id; }).name; });
    var armorText = ['light', 'medium', 'heavy'].filter(function (k) { return armor[k]; }).map(function (k) { return k.charAt(0).toUpperCase() + k.slice(1); });
    var weaponText = (weapons.simple ? ['Simple weapons'] : []).concat(weapons.martial ? ['Martial weapons'] : [], weapons.ids.map(function (id) { return rules.weapons[id].name; }));
    return {
      armor: armor, weapons: weapons, tools: tools,
      armorText: armorText.length ? armorText.join(', ') + ' armor' + (armor.shield ? ' and Shields' : '') : armor.shield ? 'Shields' : 'None',
      weaponText: weaponText.length ? weaponText.join(', ') : 'None',
      toolText: tools.length ? tools.join(', ') : 'None',
    };
  }

  /** The published class whose spellcasting a homebrew class follows (null for a class without spellcasting). */
  function castingTemplate(d, rules, base) {
    if (!d.castingType && !d.castingAbility) return null;
    if (d.castingType === 'pact') return rules.classes.warlock || null;
    if (base && base.spellcasting && base.spellcasting.type !== 'pact') return base;
    return rules.classes[{ int: 'wizard', wis: 'cleric', cha: 'sorcerer' }[d.castingAbility] || 'wizard'] || null;
  }

  function cls(entry, rules) {
    var d = entry.data;
    var std = rules.classes.cleric; // the standard proficiency bonus and Ability Score Improvement levels
    if (!std) return null;
    var base = rules.classes[String(d.baseClass || '').toLowerCase()] || null;
    var tpl = castingTemplate(d, rules, base);
    var old = is2014(rules);
    var p = proficiencies(d.proficiencies, rules);
    var features = (d.features || []).filter(function (f) { return str(f.name); })
      .map(function (f) { return { level: Number(f.level) || 1, name: str(f.name), description: String(f.text || '') }; });
    var subclassLevel = Math.min(20, Math.max(1, Number(d.subclassLevel) || 3));
    var subclassName = str(d.subclassName) || 'Subclass';
    var preparation = null;
    if (tpl) {
      var tplPrep = tpl.spellcasting.preparation || 'prepared';
      // 2014: a "known" homebrew caster uses its template's Spells Known table when it has one
      preparation = old ? (d.castingType === 'known' && tplPrep !== 'prepared' ? tplPrep : d.castingType === 'pact' ? tplPrep : 'prepared') : tplPrep;
    }
    var levels = {};
    for (var l = 1; l <= 20; l++) {
      var names = features.filter(function (f) { return f.level === l; }).map(function (f) { return f.name; });
      if (l === subclassLevel) names.push(subclassName);
      (std.levels[l].features || []).forEach(function (n) { if (/Ability Score Improvement|Epic Boon/.test(n)) names.push(n); });
      var e = { proficiencyBonus: std.levels[l].proficiencyBonus, features: names };
      if (tpl) {
        var tl = tpl.levels[l];
        ['cantrips', 'preparedSpells', 'pactSlots', 'pactSlotLevel'].forEach(function (k) { if (tl[k] != null) e[k] = tl[k]; });
        if (tl.slots) e.slots = tl.slots.slice();
        if (old && preparation === 'prepared') delete e.preparedSpells; // 2014 prepared casters: modifier + level
      }
      levels[l] = e;
    }
    var spellcasting = null;
    if (tpl) {
      spellcasting = clone(tpl.spellcasting);
      spellcasting.ability = d.castingAbility || spellcasting.ability;
      if (preparation) spellcasting.preparation = preparation;
      if (!(base && base.id === 'wizard')) delete spellcasting.spellbook; // only a Wizard-based class keeps a spellbook
    }
    var equipment = str(d.equipment);
    var gold = base && (base.equipmentOptions || []).filter(function (o) { return !(o.items || []).length && o.gp; })[0];
    var equipmentOptions = equipment
      ? [{ id: 'A', label: old ? 'Starting equipment' : 'Option A', items: [{ name: equipment, count: 1 }], gp: 0 }].concat(!old && gold ? [Object.assign(clone(gold), { id: 'B', label: 'Option B' })] : [])
      : base ? clone(base.equipmentOptions) : [{ id: 'A', label: old ? 'Starting equipment' : 'Option A', items: [], gp: 0 }];
    var subId = idOf(entry) + '-sub';
    var c = {
      id: idOf(entry), name: str(entry.name), homebrew: { entryId: entry.id, version: entry.version || null, kind: 'class' },
      primaryAbilityText: d.castingAbility ? ABIL_NAME[d.castingAbility] : (d.savingThrows || []).map(function (a) { return ABIL_NAME[a]; })[0] || '',
      hitDie: Number(d.hitDie) || 8, fixedHpPerLevel: (Number(d.hitDie) || 8) / 2 + 1,
      savingThrows: ABILS.filter(function (a) { return (d.savingThrows || []).indexOf(a) >= 0; }),
      skillChoices: { count: Number(d.skillChoices) || 0, from: (d.skillList && d.skillList.length ? d.skillList : rules.skills.map(function (s) { return s.id; })).slice() },
      casterType: tpl ? tpl.casterType : null,
      weaponProficiencyText: p.weaponText, armorTrainingText: p.armorText, toolProficiencyText: p.toolText,
      equipmentText: equipment || (base ? base.equipmentText : 'None'), equipmentOptions: equipmentOptions,
      levels: levels, features: features, subclassLevel: subclassLevel,
      subclass: {
        id: subId, name: subclassName, tagline: 'Homebrew', homebrew: true,
        description: 'The ' + subclassName + ' of your homebrew class ' + str(entry.name) + '. Its features are written in your Homebrew entry.',
        features: [], alwaysPrepared: {},
      },
      spellList: tpl ? clone(tpl.spellList) : (function () { var o = {}; for (var s = 0; s <= 9; s++) o[s] = []; return o; })(),
      featLevels: clone(std.featLevels),
      proficiencies: { weapons: p.weapons, armor: p.armor, tools: p.tools },
      choices: [], weaponMastery: null, alwaysPrepared: {},
      spellcasting: spellcasting, description: String(d.description || ''),
    };
    if (tpl && d.castingType === 'pact' && tpl.mysticArcanum) c.mysticArcanum = clone(tpl.mysticArcanum);
    return c;
  }

  // ---------------------------------------------------------------------------------------------------- Backgrounds
  function background(entry, rules) {
    var d = entry.data;
    var skills = (d.skills || []).filter(function (s) { return rules.skills.some(function (x) { return x.id === s; }); }).slice(0, 2);
    var toolName = str(d.tool);
    var tool = toolName ? rules.tools.find(function (t) { return t.name.toLowerCase() === toolName.toLowerCase(); }) : null;
    var equipment = str(d.equipment);
    var items = equipment ? [{ name: equipment, count: 1 }] : [];
    var gold = Math.max(0, Number(d.gold) || 0);
    var bg = {
      id: idOf(entry), name: str(entry.name), homebrew: { entryId: entry.id, version: entry.version || null, kind: 'background' },
      skills: skills, tool: tool ? { name: tool.name } : toolName ? { text: toolName } : { text: 'None' },
      equipmentText: [equipment].concat(gold ? [gold + ' GP'] : []).filter(Boolean).join(', ') || 'None',
      description: String(d.description || ''),
    };
    if (is2014(rules)) {
      return Object.assign(bg, {
        abilities: [], feat: { id: null }, languageChoices: Math.max(0, Math.min(2, Number(d.languages) || 0)),
        equipmentOptions: [{ id: 'A', label: 'Starting equipment', items: items, gp: gold }],
        feature: str(d.featureName) ? { name: str(d.featureName), description: String(d.featureText || '') } : null,
      });
    }
    var abilities = ABILS.filter(function (a) { return (d.abilities || []).indexOf(a) >= 0; });
    if (abilities.length !== 3) return null; // a 2024 background raises three abilities
    var featParts = String(d.feat || '').split(':');
    var feat = rules.feats[featParts[0]] ? { id: featParts[0] } : { id: null };
    if (feat.id && featParts[1]) feat.spellList = featParts[1];
    return Object.assign(bg, {
      abilities: abilities, feat: feat,
      equipmentOptions: [{ id: 'A', label: 'Option A', items: items, gp: gold }, { id: 'B', label: 'Option B', items: [], gp: 50 }],
    });
  }

  function convert(entry, rules) {
    rules = rules || global.FogRules;
    if (!usable(entry) || !rules || !rules.classes) return null;
    if (entry.kind === 'race') return species(entry, rules);
    if (entry.kind === 'class') return cls(entry, rules);
    return background(entry, rules);
  }

  /** A copy of an entry with only what the engine needs (kept on the character). */
  function snapshot(entry) {
    return { id: entry.id, kind: entry.kind, name: entry.name, version: entry.version || null, data: clone(entry.data) };
  }

  /** Adds entries to the rules (replacing an older version of the same entry). */
  function merge(rules, entries) {
    if (!rules || !rules.classes) return;
    if (!rules.__homebrew) Object.defineProperty(rules, '__homebrew', { value: {}, enumerable: false });
    entries.forEach(function (entry) {
      if (!usable(entry)) return;
      var key = idOf(entry);
      var stamp = String(entry.version || '') + ':' + JSON.stringify(entry.data).length + ':' + entry.name;
      if (rules.__homebrew[key] === stamp) return;
      var made = convert(entry, rules);
      var table = rules[KIND_TO[entry.kind]];
      if (made) table[key] = made;
      else delete table[key];
      rules.__homebrew[key] = stamp;
    });
  }

  function docEntries(doc) {
    var h = doc && doc.rules && doc.rules.homebrew;
    return h ? ['species', 'class', 'background'].map(function (k) { return h[k]; }).filter(Boolean) : [];
  }

  /** The active rules get the user's library and the homebrew the character itself uses (its copy wins for that id). */
  function ensure(doc) {
    var rules = global.FogRules;
    if (!rules) return;
    var own = docEntries(doc);
    merge(rules, library.filter(function (e) { return !own.some(function (o) { return o.id === e.id; }); }));
    merge(rules, own);
  }

  /** Keeps copies of the homebrew the character uses (from the library when it has a newer one) in doc.rules.homebrew. */
  function capture(doc) {
    if (!doc || !doc.choices) return doc;
    var prev = (doc.rules && doc.rules.homebrew) || {};
    var next = {};
    Object.keys(CHOICE_OF).forEach(function (kind) {
      var id = doc.choices[CHOICE_OF[kind]];
      if (!isHomebrewId(id)) return;
      var entryId = id.slice(PREFIX.length);
      var fromLib = library.find(function (e) { return e.id === entryId && e.kind === kind; });
      var keep = prev[DOC_KEY[kind]];
      if (fromLib) next[DOC_KEY[kind]] = snapshot(fromLib);
      else if (keep && keep.id === entryId) next[DOC_KEY[kind]] = keep;
    });
    doc.rules = Object.assign({}, doc.rules);
    if (Object.keys(next).length) doc.rules.homebrew = next;
    else delete doc.rules.homebrew;
    return doc;
  }

  function setLibrary(entries) {
    library = (entries || []).filter(usable).map(snapshot);
    ensure(null);
    return library.length;
  }

  var loading = null;
  /** Loads the signed-in user's homebrew races, classes and backgrounds (once per page; `force` reloads). */
  function loadLibrary(force) {
    var S = global.FogHomebrewStore;
    if (!S || typeof S.list !== 'function') return Promise.resolve(0);
    if (!loading || force) {
      loading = Promise.resolve().then(function () { return S.list(); }).then(function (r) {
        var list = r && r.ok ? (r.entries || r.items || r.list || []) : Array.isArray(r) ? r : [];
        return setLibrary(list.filter(function (e) { return KIND_TO[e.kind]; }));
      }, function () { return 0; });
    }
    return loading.then(function (n) { ensure(null); return n; });
  }

  global.FogHomebrewRules = {
    PREFIX: PREFIX, isHomebrewId: isHomebrewId, convert: convert, parseIncreases: parseIncreases,
    setLibrary: setLibrary, loadLibrary: loadLibrary, library: function () { return library.slice(); },
    ensure: ensure, capture: capture, snapshot: snapshot,
  };
})(typeof window !== 'undefined' ? window : globalThis);
