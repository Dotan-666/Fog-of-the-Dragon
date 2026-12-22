/**
 * Guided character creator (and editor) — D&D 5E 2024 rules, SRD 5.2.1
 *
 * Create mode: #characters/new/<draftId>  — every change is saved to the draft.
 * Edit mode:   #characters/<id>/edit      — changes are kept in doc.editDraft until "Save changes",
 *                                            so the saved character stays valid while you edit.
 */
(function (global) {
  'use strict';

  /** Confirmation through the shared app dialog (JS/fod-ui.js); the browser's own box only if that script is missing. */
  function ask(o) { return global.FodUI ? global.FodUI.confirm(o) : Promise.resolve(global.confirm(o.title + (o.message ? '\n\n' + o.message : ''))); }

  var Api = function () { return global.FogRulesApi; };
  var Opt = function () { return global.FogCharacterOptions; };
  var Val = function () { return global.FogValidateCharacter; };
  var Store = function () { return global.FogCharacterStore; };
  var UI = function () { return global.FogCharacterUI; };
  var esc = function (s) { return global.FogCharacterUI.escapeHtml(s); };

  var TIPS_KEY = 'fog_wizard_tips';

  var STEP_INFO = {
    level: { title: 'Level', key: 'level', intro: 'Choose the level your character starts at. Level sets your Proficiency Bonus, Hit Points, class features, feats and spell slots.', tip: 'New players usually start at level 1. Your Dungeon Master may ask you to start higher.' },
    class: { title: 'Class', key: 'class', intro: 'Your class is your character\'s main training. It sets Hit Points, proficiencies, and the features you gain at each level.', tip: 'Barbarians, Fighters, Monks and Rogues don\'t cast spells, so they have fewer choices to learn. Every class is fully supported here.' },
    background: { title: 'Background', key: 'background', intro: 'Your background is where you came from. It gives two skills, a tool, an Origin feat, starting equipment, and decides which three abilities you can increase.', tip: 'Pick a background whose abilities include your class\'s main ability.' },
    species: { title: 'Species', key: 'species', intro: 'Your species gives your size, speed and special traits.', tip: 'Species no longer change ability scores in the 2024 rules; that comes from your background.' },
    abilities: { title: 'Ability Scores', key: 'abilityScores', intro: 'Generate your six ability scores, then apply your background\'s increases.', tip: 'Put your highest score in your class\'s primary ability.' },
    proficiencies: { title: 'Skills & Languages', key: 'skills', intro: 'Choose your class skills, any extra skills, tools and Expertise your class gives, and your languages. Skills you already have from your background or species are shown as granted.', tip: 'Every character knows Common plus two standard languages.' },
    feats: { title: 'Feats', key: 'feats', intro: 'Feats from your background, species, class, and the Ability Score Improvement levels you have reached.', tip: 'Most players take the Ability Score Improvement feat at level 4.' },
    equipment: { title: 'Equipment', key: 'startingEquipment', intro: 'Choose your class and background starting equipment, and your Weapon Mastery if your class has it.', tip: 'Gold-only options let you buy equipment yourself; the sheet only lists what you choose here.' },
    spells: { title: 'Spells', key: 'spellSlots', intro: 'Choose your cantrips and prepared spells. Only spells of a level you can cast are offered.', tip: 'Some classes change prepared spells after a Long Rest, others one at a time when they gain a level — the "?" next to Prepared spells explains yours.' },
    features: { title: 'Class Features', key: 'classResources', intro: 'Choose the options your class features give you, such as Metamagic or Eldritch Invocations.', tip: 'Options you can\'t take yet are listed with the reason, so you can plan ahead.' },
    details: { title: 'Details', key: 'alignment', intro: 'Name your character and describe who they are.', tip: 'Only the name is required. You can fill in the rest later.' },
    levelup: { title: 'Level Up', key: 'levelUp', intro: 'Gaining a level (5e 2024 Rules): you gain one more Hit Die and its Hit Points, the class features of your new level, and any new choices such as a subclass, a feat or more spells.', tip: 'Only the steps with something new to choose are listed. Spellcasters can also swap spells here.' },
    review: { title: 'Review', intro: 'Check your character. Every step must be complete before you can save.', tip: '' },
    guide: { title: 'Character Guide', intro: 'A guide to playing this character, built from your choices and the rules. It updates whenever you change anything.', tip: '' },
  };

  // 2014 rules (SRD 5.1): only the wording and steps that differ. 2024 keeps STEP_INFO exactly as above.
  var STEP_INFO_2014 = {
    background: { intro: 'Your background is where you came from. It gives two skills, languages or tools, starting equipment and a background feature.', tip: 'In the 2014 rules your background doesn\'t change ability scores; your race does that.' },
    species: { title: 'Race', intro: 'Your race gives ability score increases, your size, speed and racial traits. A subrace adds more increases and traits.', tip: 'Pick a race whose increases include your class\'s main ability.' },
    abilities: { intro: 'Generate your six ability scores. Your race (and subrace) then increases some of them.', tip: 'Put your highest score in your class\'s primary ability.' },
    proficiencies: { intro: 'Choose your class skills, any tools and Expertise your class gives, and your languages. Skills you already have from your background or race are shown as granted.', tip: 'Your race and background decide how many extra languages you learn.' },
    feats: { intro: 'Your Fighting Style, if your class has one, and the Ability Score Improvements you have reached. At each Ability Score Improvement you can take a feat instead, if your GM allows feats.', tip: 'Most players take the Ability Score Improvement at level 4.' },
    levelup: { intro: 'Gaining a level (5e 2014 rules): you gain one more Hit Die and its Hit Points, the class features of your new level, and any new choices such as a subclass, an Ability Score Improvement or more spells.' },
  };

  function is2014() {
    return !!(Api() && Api().is2014 && Api().is2014());
  }

  /** Edition wording: term('species') → 'Species' or 'Race'. */
  function term(key) {
    var E = global.FogEditions;
    return E ? E.term(Api().edition ? Api().edition() : E.DEFAULT, key) : ({ species: 'Species', speciesPlural: 'Species', subspecies: 'Lineage' })[key];
  }

  /** Engine messages say "species"; a 2014 character says "race". */
  function words(s) {
    if (!is2014() || !s) return s;
    return String(s).replace(/\bSpecies\b/g, 'Race').replace(/\bspecies\b/g, 'race');
  }

  /** Is the class a 2014 "spells known" caster (Bard, Ranger, Sorcerer, Warlock)? */
  function knownCaster(cls) {
    return !!(is2014() && cls && cls.spellcasting && cls.spellcasting.preparation !== 'prepared');
  }

  function stepInfo(id, doc) {
    var info = STEP_INFO[id];
    if (!is2014()) return info;
    var out = Object.assign({}, info, STEP_INFO_2014[id] || {});
    if (id === 'spells') {
      var cls = Api().getClass(doc.choices.classId);
      out.intro = knownCaster(cls) ? 'Choose your cantrips and the spells you know. Only spells of a level you can cast are offered.' : 'Choose your cantrips and prepared spells. Only spells of a level you can cast are offered.';
      out.tip = knownCaster(cls) ? 'You can replace one spell you know with another each time you gain a level in this class.' : 'You can change your prepared spells after each Long Rest.';
    }
    return out;
  }

  /** 2014 only: the Player's Handbook options that aren't in the free SRD 5.1 (names only, not selectable). */
  function beyondPanel(names) {
    var b = is2014() && Api().rules().beyondSrd;
    if (!b || !names || !names.length) return '';
    return '<details class="wizard-beyond"><summary>More 2014 options (not in the free rules)</summary>' +
      '<ul class="wizard-beyond-list">' + names.map(function (n) { return '<li>' + esc(n) + '</li>'; }).join('') + '</ul>' +
      (b.note ? '<p class="wizard-note">' + esc(b.note) + '</p>' : '') +
      ((b.sources || []).length ? '<ul class="wizard-beyond-sources">' + b.sources.map(function (s) {
        return /^https:\/\//.test(s.url || '') ? '<li><a href="' + esc(s.url) + '" target="_blank" rel="noopener">' + esc(s.name) + '</a></li>' : '';
      }).join('') + '</ul>' : '') + '</details>';
  }

  function beyond(kind, id) {
    var b = is2014() && Api().rules().beyondSrd;
    if (!b) return [];
    var v = b[kind];
    return (id ? v && v[id] : v) || [];
  }

  function abilityBonusText(bonuses) {
    var all = Api().rules().abilities;
    var first = (bonuses || {})[all[0]];
    if (first && all.every(function (a) { return bonuses[a] === first; })) return 'Every ability +' + first;
    return Object.keys(bonuses || {}).filter(function (a) { return bonuses[a]; }).map(function (a) { return UI().abilityShort(a) + ' +' + bonuses[a]; }).join(', ');
  }

  // Set by start(): which page the wizard runs in, for the step renderers.
  var ctx = { mode: 'create', doc: null };

  function clone(x) {
    return JSON.parse(JSON.stringify(x));
  }

  function cap(s) {
    return s ? s.charAt(0).toUpperCase() + s.slice(1) : '';
  }

  function getPath(obj, path) {
    return path.split('.').reduce(function (o, k) { return o == null ? undefined : o[k]; }, obj);
  }

  function setPath(obj, path, value) {
    var keys = path.split('.');
    var last = keys.pop();
    var target = keys.reduce(function (o, k) {
      if (o[k] == null || typeof o[k] !== 'object') o[k] = {};
      return o[k];
    }, obj);
    target[last] = value;
  }

  function readTips() {
    try {
      return global.localStorage.getItem(TIPS_KEY) !== 'off';
    } catch (e) {
      return true;
    }
  }

  function writeTips(on) {
    try {
      global.localStorage.setItem(TIPS_KEY, on ? 'on' : 'off');
    } catch (e) { /* preference only */ }
  }

  // ---------------------------------------------------------------------------
  // Small HTML builders
  // ---------------------------------------------------------------------------
  var HOMEBREW_NOTE = 'Your own homebrew races, classes and backgrounds (Homebrew page) are listed with the others, marked "Homebrew".';

  function tipBtn(key, label) {
    return global.FogTips ? global.FogTips.button(key, label) : '';
  }

  function card(opts) {
    var homebrew = /^(speciesId|classId|backgroundId)$/.test(opts.key || '') && global.FogHomebrewRules && global.FogHomebrewRules.isHomebrewId(opts.val);
    if (homebrew) opts = Object.assign({}, opts, { tip: null, title: opts.title, badge: 'Homebrew' });
    var btn = (
      '<button type="button" class="option-card' + (opts.selected ? ' is-selected' : '') + '"' +
      ' data-act="' + opts.act + '" data-key="' + esc(opts.key || '') + '" data-val="' + esc(opts.val) + '"' +
      (opts.slot ? ' data-slot="' + esc(opts.slot) + '"' : '') +
      ' aria-pressed="' + (opts.selected ? 'true' : 'false') + '">' +
      '<h3>' + esc(opts.title) + (opts.badge ? ' <span class="option-badge">' + esc(opts.badge) + '</span>' : '') + '</h3>' +
      (opts.sub ? '<p class="option-sub">' + esc(opts.sub) + '</p>' : '') +
      (opts.body ? '<p>' + esc(opts.body) + '</p>' : '') +
      '</button>'
    );
    // The "?" is a sibling of the card button (buttons can't be nested).
    return opts.tip ? '<div class="option-card-wrap">' + btn + tipBtn(opts.tip, opts.title) + '</div>' : btn;
  }

  function pickItem(opts) {
    // opts: list (path), val, label, meta, checked, disabled, note, detailKind, max, slot, act
    var id = 'pk-' + (opts.list + '-' + opts.val).replace(/[^a-z0-9-]/gi, '-');
    return (
      '<div class="spell-pick-item' + (opts.disabled ? ' is-disabled' : '') + (opts.checked ? ' is-checked' : '') + '" data-filter-text="' + esc((opts.label + ' ' + (opts.meta || '')).toLowerCase()) + '">' +
      '<input type="' + (opts.radio ? 'radio' : 'checkbox') + '" id="' + id + '"' + (opts.checked ? ' checked' : '') + (opts.disabled ? ' disabled' : '') +
      ' data-act="' + (opts.act || 'toggle') + '" data-list="' + esc(opts.list) + '" data-val="' + esc(opts.val) + '"' +
      (opts.max != null ? ' data-max="' + opts.max + '"' : '') + (opts.slot ? ' data-slot="' + esc(opts.slot) + '"' : '') +
      (opts.type ? ' data-type="' + esc(opts.type) + '"' : '') + (opts.radio ? ' name="' + esc(opts.list + (opts.slot || '')) + '"' : '') + '>' +
      '<label for="' + id + '"><span class="pick-name">' + esc(opts.label) + '</span>' +
      (opts.meta ? ' <span class="pick-meta">' + esc(opts.meta) + '</span>' : '') +
      (opts.note ? ' <span class="pick-note">' + esc(opts.note) + '</span>' : '') + '</label>' +
      (opts.tip ? tipBtn(opts.tip, opts.label) : '') +
      (opts.detailKind ? '<button type="button" class="pick-detail-btn" data-act="detail" data-kind="' + opts.detailKind + '" data-id="' + esc(opts.val) + '" aria-expanded="false">Details</button><div class="inline-detail" hidden></div>' : '') +
      '</div>'
    );
  }

  function countBadge(n, of) {
    return '<span class="count-badge' + (n === of ? ' is-complete' : '') + '">' + n + ' / ' + of + '</span>';
  }

  function section(title, inner, extra, tipKey) {
    return '<section class="wizard-section"><h3 class="wizard-section-title">' + esc(title) + (tipKey ? tipBtn(tipKey, title) : '') + (extra || '') + '</h3>' + inner + '</section>';
  }

  /** <dt> with a "?" tip. */
  function dt(label, tipKey) {
    return '<dt>' + esc(label) + (tipKey ? tipBtn(tipKey, label) : '') + '</dt>';
  }

  /** `blocked` (optional): ability → reason; those options are shown but can't be chosen. */
  function abilitySelect(act, attrs, value, options, placeholder, blocked) {
    blocked = blocked || {};
    return '<select class="form-select-dark" data-act="' + act + '" ' + attrs + '>' +
      '<option value="">' + esc(placeholder || 'Choose…') + '</option>' +
      options.map(function (ab) {
        var no = blocked[ab] && value !== ab;
        return '<option value="' + ab + '"' + (value === ab ? ' selected' : '') + (no ? ' disabled' : '') + '>' + esc(UI().abilityName(ab)) + (no ? ' (' + esc(blocked[ab]) + ')' : '') + '</option>';
      }).join('') + '</select>';
  }

  function featureList(features) {
    return '<ul class="feature-list">' + features.map(function (f) {
      return '<li><details><summary><span class="feature-level">' + (f.level ? 'Level ' + f.level : '') + '</span> ' + esc(f.name) + '</summary>' + UI().rulesText(f.description) + '</details></li>';
    }).join('') + '</ul>';
  }

  // ---------------------------------------------------------------------------
  // Step renderers
  // ---------------------------------------------------------------------------
  function renderLevel(doc) {
    var c = doc.choices;
    var buttons = '';
    for (var l = 1; l <= 20; l++) {
      buttons += '<button type="button" class="level-btn' + (c.level === l ? ' is-selected' : '') + '" data-act="pick" data-key="level" data-val="' + l + '" aria-pressed="' + (c.level === l) + '">' + l + '</button>';
    }
    var cls = Api().getClass(c.classId);
    var detail = '<h4>Level ' + c.level + tipBtn('level', 'Character level') + '</h4><dl class="rules-meta">' +
      '<div>' + dt('Proficiency Bonus', 'proficiencyBonus') + '<dd>' + UI().signed(Api().proficiencyBonus(c.level)) + '</dd></div>';
    if (cls) {
      var e = cls.levels[c.level];
      detail += '<div>' + dt(cls.name + ' features at this level', 'features') + '<dd>' + esc(e.features.join(', ') || '—') + '</dd></div>';
      detail += '<div>' + dt('Hit Dice', 'hitDice') + '<dd>' + c.level + 'd' + cls.hitDie + '</dd></div>';
    }
    detail += '</dl><p>Raising or lowering the level keeps every choice that is still allowed and tells you about anything it had to remove.</p>';
    return renderEditionChoice(doc) + '<div class="level-grid" role="group" aria-label="Character level">' + buttons + '</div><div class="option-detail">' + detail + '</div>';
  }

  /**
   * Rules edition (first step of a new character). Offered only while 2014 can be chosen, or the draft already is 2014.
   * A draft built for a campaign plays that campaign's edition, so it is shown read-only.
   */
  function renderEditionChoice(doc) {
    var E = global.FogEditions;
    if (!E || ctx.mode !== 'create') return '';
    var cur = E.ofCharacter(doc);
    if (!E.isAvailable('5e-2014') && cur !== '5e-2014') return '';
    var link = doc.meta && doc.meta.campaignLink;
    if (link) {
      return '<div class="wizard-edition is-locked"><span class="wizard-edition-label">Rules edition</span>' +
        '<p><strong>' + esc(E.label(cur)) + '</strong> · This campaign uses the ' + esc(E.get(cur).year) + ' rules, so this character does too.</p></div>';
    }
    var BLURB = {
      '5e-2024': 'The current rules. Your background raises your ability scores and gives an Origin feat.',
      '5e-2014': 'The original 5th edition rules. Your race raises your ability scores; feats are optional.',
    };
    return '<section class="wizard-section wizard-edition"><h3 class="wizard-section-title">Rules edition</h3>' +
      '<div class="option-grid wizard-edition-grid" role="group" aria-label="Rules edition">' + E.list().map(function (e) {
        if (e.id !== cur && !E.isAvailable(e.id)) return '';
        return card({ act: 'edition', val: e.id, selected: e.id === cur, title: e.label, sub: e.srd, body: BLURB[e.id] });
      }).join('') + '</div>' +
      '<p class="wizard-note">Switching the edition clears the rules choices you have made (class, background, ' + esc(E.term(cur, 'species').toLowerCase()) + ', abilities and so on). The level, name and story are kept.</p></section>';
  }

  var CASTER_LABEL = { full:'Full spellcaster', half: 'Half caster', pact: 'Pact Magic' };

  function classCard(cls, c) {
    return card({
      act: 'pick', key: 'classId', val: cls.id, selected: c.classId === cls.id, title: cls.name,
      sub: 'd' + cls.hitDie + ' Hit Die · ' + cls.primaryAbilityText,
      body: 'Saves: ' + cls.savingThrows.map(UI().abilityName).join(', ') + ' · ' + (cls.spellcasting ? CASTER_LABEL[cls.spellcasting.type] : 'No spells'),
      tip: 'class:' + cls.id,
    });
  }

  function renderClass(doc) {
    var c = doc.choices;
    var html = '<div class="option-grid">' + Api().listClasses().map(function (cls) { return classCard(cls, c); }).join('') + '</div>';
    var cls = Api().getClass(c.classId);
    if (!cls) return html;

    html += '<div class="option-detail"><h4>' + esc(cls.name) + '</h4><dl class="rules-meta">' +
      '<div>' + dt('Hit Point Die', 'hitPoints') + '<dd>d' + cls.hitDie + ' (level 1: ' + cls.hitDie + ' + Con; later levels: ' + cls.fixedHpPerLevel + ' + Con)</dd></div>' +
      '<div>' + dt('Saving Throws', 'savingThrows') + '<dd>' + cls.savingThrows.map(UI().abilityName).join(', ') + '</dd></div>' +
      '<div>' + dt('Skills', 'skills') + '<dd>Choose ' + cls.skillChoices.count + ': ' + cls.skillChoices.from.map(function (s) { return Api().getSkill(s).name; }).join(', ') + '</dd></div>' +
      '<div>' + dt('Weapons', 'weaponProficiency') + '<dd>' + esc(cls.weaponProficiencyText) + '</dd></div>' +
      '<div>' + dt('Armor Training', 'armorTraining') + '<dd>' + esc(cls.armorTrainingText) + '</dd></div>' +
      (cls.toolProficiencyText ? '<div>' + dt('Tools', 'tools') + '<dd>' + esc(cls.toolProficiencyText) + '</dd></div>' : '') +
      (cls.spellcasting ? '<div>' + dt('Spellcasting', cls.spellcasting.type === 'pact' ? 'pactMagic' : 'spellcastingAbility') + '<dd>' + esc(CASTER_LABEL[cls.spellcasting.type] + ', ' + UI().abilityName(cls.spellcasting.ability)) + '</dd></div>' : '') +
      '</dl><h4>Features up to level ' + c.level + tipBtn('features', 'Features') + '</h4>' +
      featureList(cls.features.filter(function (f) { return f.level <= c.level; })) + '</div>';

    if (Opt().subclassAvailable(doc)) {
      var subs = Api().listSubclasses(cls.id);
      var sub = Opt().currentSubclass(doc);
      html += section(cls.name + ' Subclass (level ' + cls.subclassLevel + ')',
        '<div class="option-grid">' + subs.map(function (s) {
          return card({ act: 'pick', key: 'subclassId', val: s.id, selected: c.subclassId === s.id, title: s.name, sub: s.tagline || (s.pack ? 'Content pack' : ''), tip: 'subclass:' + cls.id + ':' + s.id });
        }).join('') + '</div>' +
        (subs.length === 1 ? '<p class="wizard-note">' + (is2014() ? 'The free 2014 rules (SRD 5.1) include one subclass per class.' : 'The 2024 rules include one subclass per class.') + '</p>' : '') +
        (sub ? '<div class="option-detail">' + UI().rulesText(sub.description) + featureList(sub.features.filter(function (f) { return f.level <= c.level; })) + '</div>' : '') +
        beyondPanel(beyond('subclasses', cls.id)), null, 'subclass');
    } else {
      html += '<p class="wizard-note">You choose a ' + esc(cls.name) + ' subclass at level ' + cls.subclassLevel + '.' + tipBtn('subclass', 'Subclass') + '</p>' +
        beyondPanel(beyond('subclasses', cls.id));
    }

    Opt().choicesForStep(doc, 'class').forEach(function (ch) {
      var picked = c.classOptions[ch.id];
      html += section(ch.label + ' (level ' + ch.level + ')',
        '<div class="option-grid">' + ch.options.map(function (o) {
          return card({ act: 'classOpt', key: ch.id, val: o.id, selected: picked === o.id, title: o.name, body: o.description });
        }).join('') + '</div>' + (ch.note ? '<p class="wizard-note">' + esc(ch.note) + '</p>' : ''), null, featureTipFor(cls, ch));
    });
    return html;
  }

  /** Tip key of the class/subclass feature a choice comes from (its label starts with the feature name). */
  function featureTipFor(cls, ch) {
    var all = cls.features.concat(Api().listSubclasses(cls.id).reduce(function (a, s) { return a.concat(s.features); }, []));
    var f = all.filter(function (x) { return ch.label.indexOf(x.name) === 0; }).sort(function (a, b) { return b.name.length - a.name.length; })[0];
    return f ? 'feature:' + cls.id + ':' + f.name : null;
  }

  /** 2014 backgrounds: skills, languages, equipment and a feature (no ability increase, no feat, no custom builder). */
  function renderBackground2014(doc) {
    var c = doc.choices;
    var skillNames = function (bg) { return bg.skills.map(function (s) { return Api().getSkill(s).name; }).join(', '); };
    var html = '<div class="option-grid">' + Api().listBackgrounds().map(function (bg) {
      return card({
        act: 'pick', key: 'backgroundId', val: bg.id, selected: c.backgroundId === bg.id, title: bg.name,
        sub: 'Skills: ' + skillNames(bg),
        body: (bg.languageChoices ? bg.languageChoices + ' language' + (bg.languageChoices > 1 ? 's' : '') + ' of your choice · ' : '') + (bg.feature ? 'Feature: ' + bg.feature.name : ''),
        tip: 'background:' + bg.id,
      });
    }).join('') + '</div>' +
      '<p class="wizard-note">The free 2014 rules (SRD 5.1) include one background, the Acolyte. ' + HOMEBREW_NOTE + '</p>' +
      beyondPanel(beyond('backgrounds'));
    var bg = Opt().backgroundOf(doc);
    if (!bg) return html;
    html += '<div class="option-detail"><h4>' + esc(bg.name) + '</h4><dl class="rules-meta">' +
      '<div>' + dt('Skill Proficiencies', 'skills') + '<dd>' + esc(skillNames(bg)) + '</dd></div>' +
      (bg.languageChoices ? '<div>' + dt('Languages', 'languages') + '<dd>' + bg.languageChoices + ' of your choice (chosen on the Skills &amp; Languages step)</dd></div>' : '') +
      '<div>' + dt('Equipment', 'startingEquipment') + '<dd>' + esc(bg.equipmentText) + '</dd></div>' +
      (bg.feature ? '<div><dt>Feature</dt><dd>' + esc(bg.feature.name) + '</dd></div>' : '') +
      '</dl>' +
      (bg.feature ? '<h4>' + esc(bg.feature.name) + '</h4>' + UI().rulesText(bg.feature.description) : '') + '</div>';
    return html;
  }

  function renderBackground(doc) {
    if (is2014()) return renderBackground2014(doc);
    var c = doc.choices;
    var html = '<div class="option-grid">' + Api().listBackgrounds().map(function (bg) {
      return card({
        act: 'pick', key: 'backgroundId', val: bg.id, selected: c.backgroundId === bg.id, title: bg.name,
        sub: 'Abilities: ' + bg.abilities.map(UI().abilityShort).join(', '),
        body: 'Feat: ' + (bg.feat.id ? Api().getFeat(bg.feat.id).name : 'none') + (bg.feat.spellList ? ' (' + bg.feat.spellList.charAt(0).toUpperCase() + bg.feat.spellList.slice(1) + ')' : '') +
          ' · Skills: ' + bg.skills.map(function (s) { return Api().getSkill(s).name; }).join(', '),
        tip: 'background:' + bg.id,
      });
    }).join('') + card({
      act: 'pick', key: 'backgroundId', val: Opt().CUSTOM_BACKGROUND, selected: c.backgroundId === Opt().CUSTOM_BACKGROUND, title: 'Custom background',
      sub: 'Build your own', body: 'Choose 3 abilities, an Origin feat, 2 skills and a tool; 50 GP of equipment.', tip: 'background:custom',
    }) + '</div>' +
      '<p class="wizard-note">The free 2024 rules include four backgrounds. The other published backgrounds aren\'t included — but you can recreate any background you own (with your GM\'s approval) as a custom background. ' + HOMEBREW_NOTE + '</p>';
    var bg = Opt().backgroundOf(doc);
    if (!bg) return html;
    if (bg.custom) return html + renderCustomBackground(doc);
    html += '<div class="option-detail"><h4>' + esc(bg.name) + '</h4><dl class="rules-meta">' +
      '<div>' + dt('Ability Scores', 'backgroundIncrease') + '<dd>' + bg.abilities.map(UI().abilityName).join(', ') + ' (+2/+1 or +1/+1/+1, chosen on the Ability Scores step)</dd></div>' +
      '<div>' + dt('Skill Proficiencies', 'skills') + '<dd>' + bg.skills.map(function (s) { return Api().getSkill(s).name; }).join(', ') + '</dd></div>' +
      '<div>' + dt('Tool Proficiency', 'tools') + '<dd>' + esc(bg.tool.name || bg.tool.text) + '</dd></div>' +
      '<div>' + dt('Equipment', 'startingEquipment') + '<dd>' + esc(bg.equipmentText) + '</dd></div>' +
      '<div>' + dt('Origin feat', 'originFeat') + '<dd>' + esc(bg.feat.id ? Api().getFeat(bg.feat.id).name : 'None') + '</dd></div>' +
      '</dl>' + (bg.feat.id ? UI().featDetail(bg.feat.id) : '') + (bg.description ? UI().rulesText(bg.description) : '') + '</div>';
    if (bg.tool.choose) {
      var tools = Api().rules().tools.filter(function (t) { return t.family === bg.tool.choose; });
      html += section('Gaming Set proficiency', '<select class="form-select-dark" data-act="set" data-path="choices.backgroundTool">' +
        '<option value="">Choose a Gaming Set…</option>' + tools.map(function (t) {
          return '<option value="' + t.id + '"' + (c.backgroundTool === t.id ? ' selected' : '') + '>' + esc(t.name) + '</option>';
        }).join('') + '</select>');
    }
    return html;
  }

  /** Builder for a custom background (the SRD "Parts of a Background"). */
  function renderCustomBackground(doc) {
    var cb = doc.choices.customBackground || {};
    var abilities = cb.abilities || [];
    var skills = cb.skills || [];
    var origin = Api().listFeats('origin');
    var html = '<div class="option-detail"><p class="wizard-note">Homebrew: check with your GM before using a custom background. It follows the same structure as the official backgrounds.</p>' +
      '<label class="form-label" for="cb-name">Background name</label>' +
      '<input id="cb-name" type="text" class="form-control-dark" maxlength="40" data-act="cbName" value="' + esc(cb.name || '') + '" placeholder="For example: Ship\'s Hand"></div>';
    html += section('Abilities it can increase', '<p class="wizard-note">Choose 3. On the Ability Scores step you raise one by 2 and another by 1, or all three by 1.</p><div class="spell-pick-list two-col">' +
      Api().rules().abilities.map(function (ab) {
        return pickItem({ list: 'customBackground.abilities', val: ab, label: UI().abilityName(ab), checked: abilities.indexOf(ab) >= 0, max: 3, tip: 'ability:' + ab });
      }).join('') + '</div>', countBadge(abilities.length, 3), 'backgroundIncrease');
    html += section('Origin feat', '<select class="form-select-dark" data-act="set" data-path="choices.customBackground.featId" aria-label="Origin feat"><option value="">Choose an Origin feat…</option>' +
      origin.map(function (f) { return '<option value="' + f.id + '"' + (cb.featId === f.id ? ' selected' : '') + '>' + esc(f.name) + '</option>'; }).join('') + '</select>' +
      (cb.featId ? '<div class="option-detail">' + UI().featDetail(cb.featId) + '</div>' : '') +
      (cb.featId === 'magic-initiate' ? '<p class="wizard-note">You choose the Magic Initiate spell list on the Feats step.</p>' : ''), countBadge(cb.featId ? 1 : 0, 1), 'originFeat');
    html += section('Skill proficiencies', '<div class="spell-pick-list two-col">' + Api().rules().skills.map(function (s) {
      return pickItem({ list: 'customBackground.skills', val: s.id, label: s.name, meta: UI().abilityShort(s.ability), checked: skills.indexOf(s.id) >= 0, max: 2, tip: 'skill:' + s.id });
    }).join('') + '</div>', countBadge(skills.length, 2), 'skills');
    var families = { artisan: 'Artisan\'s Tools', 'gaming-set': 'Gaming Sets', 'musical-instrument': 'Musical Instruments' };
    var groups = {};
    Api().rules().tools.forEach(function (t) { (groups[t.family || 'other'] = groups[t.family || 'other'] || []).push(t); });
    html += section('Tool proficiency', '<select class="form-select-dark" data-act="set" data-path="choices.customBackground.toolId" aria-label="Tool proficiency"><option value="">Choose a tool…</option>' +
      Object.keys(groups).map(function (fam) {
        return '<optgroup label="' + esc(families[fam] || 'Other tools') + '">' + groups[fam].map(function (t) {
          return '<option value="' + t.id + '"' + (cb.toolId === t.id ? ' selected' : '') + '>' + esc(t.name) + '</option>';
        }).join('') + '</optgroup>';
      }).join('') + '</select>', countBadge(cb.toolId ? 1 : 0, 1), 'tools');
    html += section('Equipment', '<p>50 GP to spend on equipment (the same as the gold option of the official backgrounds).</p>', null, 'startingEquipment');
    return html;
  }

  function renderSpecies(doc) {
    var c = doc.choices;
    var r14 = is2014();
    var html = '<div class="option-grid">' + Api().listSpecies().map(function (sp) {
      var asi = r14 ? abilityBonusText(sp.abilityBonuses) : '';
      if (r14 && sp.choices.some(function (ch) { return ch.id === 'asi1'; })) asi += (asi ? ', ' : '') + 'two others +1';
      return card({
        act: 'pick', key: 'speciesId', val: sp.id, selected: c.speciesId === sp.id, title: sp.name,
        sub: (asi ? asi + ' · ' : '') + sp.sizeOptions.join(' or ') + ' · Speed ' + sp.speed + ' ft.',
        body: sp.traits.map(function (t) { return t.name; }).join(', '),
        tip: 'species:' + sp.id,
      });
    }).join('') + '</div>';
    var sp = Api().getSpecies(c.speciesId);
    if (!sp) return html;
    var asiRow = '';
    if (r14) {
      var asiText = abilityBonusText(sp.abilityBonuses);
      if (sp.choices.some(function (ch) { return ch.id === 'asi1'; })) asiText += (asiText ? '; ' : '') + '+1 to two other abilities of your choice';
      if (sp.choices.some(function (ch) { return ch.id === 'lineage'; })) asiText += '; your subrace adds more';
      asiRow = '<div><dt>Ability Score Increase</dt><dd>' + esc(asiText || '—') + '</dd></div>';
    }
    html += '<div class="option-detail"><h4>' + esc(sp.name) + tipBtn('traits', term('species') + ' traits') + '</h4><dl class="rules-meta">' + asiRow + '<div>' + dt('Size', 'size') + '<dd>' + esc(sp.sizeText) + '</dd></div><div>' + dt('Speed', 'speed') + '<dd>' + sp.speed + ' feet</dd></div>' +
      (sp.darkvision ? '<div>' + dt('Darkvision', 'darkvision') + '<dd>' + sp.darkvision + ' feet</dd></div>' : '') + '</dl>' +
      sp.traits.map(function (t) { return '<p><strong>' + esc(t.name) + '.</strong></p>' + UI().rulesText(t.description); }).join('') + '</div>';

    var so = c.speciesOptions || {};
    sp.choices.forEach(function (ch) {
      if (ch.id === 'feat') {
        html += section(ch.label, '<p class="wizard-note">You choose this Origin feat on the Feats step.</p>');
      } else if (ch.options && r14 && ch.id === 'lineage') {
        // 2014 subrace: increases and trait names on the card, the full text below once chosen
        var picked = ch.options.find(function (x) { return x.id === so[ch.id]; });
        html += section(ch.label, '<div class="option-grid">' + ch.options.map(function (o) {
          return card({
            act: 'speciesOpt', key: ch.id, val: o.id, selected: so[ch.id] === o.id, title: o.name,
            sub: abilityBonusText(o.abilityBonuses), body: (o.traits || []).map(function (t) { return t.name; }).join(', '),
          });
        }).join('') + '</div>' + (picked ? '<div class="option-detail"><h4>' + esc(picked.name) + '</h4>' + UI().rulesText(picked.description) + '</div>' : ''));
      } else if (ch.options) {
        html += section(ch.label, '<div class="option-grid">' + ch.options.map(function (o) {
          return card({ act: 'speciesOpt', key: ch.id, val: o.id, selected: so[ch.id] === o.id, title: o.name, body: o.description });
        }).join('') + '</div>' + (function () {
          var o = ch.options.find(function (x) { return x.id === so[ch.id]; });
          if (!o || !o.spells) return '';
          return '<p class="wizard-note">Spells: ' + [3, 5].map(function (l) { return 'level ' + l + ': ' + esc((Api().getSpell(o.spells[l]) || {}).name); }).join('; ') + ' (character level).</p>';
        })());
      } else if (ch.abilities) {
        // Half-Elf: the two +1 increases go to different abilities
        var otherAsi = { asi1: so.asi2, asi2: so.asi1 }[ch.id];
        var taken = {};
        if (otherAsi) taken[otherAsi] = 'already chosen';
        html += section(ch.label, abilitySelect('speciesOpt', 'data-key="' + ch.id + '"', so[ch.id], ch.abilities, null, taken));
      } else if (ch.skills) {
        // Half-Elf Skill Versatility: the two skills must differ
        var otherSkill = { skill: so.skill2, skill2: so.skill }[ch.id];
        html += section(ch.label, '<select class="form-select-dark" data-act="speciesOpt" data-key="' + ch.id + '"><option value="">Choose a skill…</option>' +
          ch.skills.map(function (s) {
            var no = otherSkill === s && so[ch.id] !== s;
            return '<option value="' + s + '"' + (so[ch.id] === s ? ' selected' : '') + (no ? ' disabled' : '') + '>' + esc(Api().getSkill(s).name) + (no ? ' (already chosen)' : '') + '</option>';
          }).join('') + '</select>');
      } else if (ch.sizes) {
        html += section(ch.label, '<div class="option-grid">' + ch.sizes.map(function (s) {
          return card({ act: 'speciesOpt', key: ch.id, val: s, selected: so[ch.id] === s, title: s });
        }).join('') + '</div>');
      }
    });
    if (r14) html += beyondPanel(beyond('subraces', sp.id));
    return html;
  }

  function renderAbilities(doc) {
    var c = doc.choices;
    var methods = Api().rules().abilityMethods;
    var abilities = Api().rules().abilities;
    var base = c.abilityScoresBase;
    var METHOD_TIP = { 'standard-array': 'standardArray', 'point-buy': 'pointBuy', random: 'randomScores' };
    var html = '<div class="option-grid">' + Object.values(methods).map(function (m) {
      return card({ act: 'pick', key: 'abilityMethod', val: m.id, selected: c.abilityMethod === m.id, title: m.label, body: m.description, tip: METHOD_TIP[m.id] });
    }).join('') + '</div>';
    var m = methods[c.abilityMethod];
    if (m) {
      var rows = abilities.map(function (ab) {
        var control;
        if (m.id === 'standard-array') {
          var used = abilities.filter(function (x) { return x !== ab; }).map(function (x) { return base[x]; });
          control = '<select class="form-select-dark" data-act="score" data-ab="' + ab + '"><option value="">—</option>' +
            m.scores.map(function (s) {
              var taken = used.indexOf(s) >= 0 && m.scores.filter(function (v) { return v === s; }).length <= used.filter(function (v) { return v === s; }).length;
              return '<option value="' + s + '"' + (base[ab] === s ? ' selected' : '') + (taken ? ' disabled' : '') + '>' + s + (taken ? ' (used)' : '') + '</option>';
            }).join('') + '</select>';
        } else if (m.id === 'point-buy') {
          var v = typeof base[ab] === 'number' ? base[ab] : 8;
          control = '<div class="stepper"><button type="button" class="btn-icon-sm" data-act="pb" data-ab="' + ab + '" data-delta="-1" aria-label="Decrease ' + ab + '"' + (v <= m.min ? ' disabled' : '') + '>−</button>' +
            '<span class="stepper-value">' + v + '</span>' +
            '<button type="button" class="btn-icon-sm" data-act="pb" data-ab="' + ab + '" data-delta="1" aria-label="Increase ' + ab + '"' + (v >= m.max ? ' disabled' : '') + '>+</button>' +
            '<span class="stepper-cost">cost ' + m.costs[v] + '</span></div>';
        } else {
          control = '<input type="number" class="form-control-dark score-input" min="' + m.min + '" max="' + m.max + '" data-act="score" data-ab="' + ab + '" value="' + (typeof base[ab] === 'number' ? base[ab] : '') + '" aria-label="' + esc(UI().abilityName(ab)) + ' score">';
        }
        return '<div class="ability-assign"><span class="ability-assign-name"><label>' + esc(UI().abilityName(ab)) + '</label>' + tipBtn('ability:' + ab, UI().abilityName(ab)) + '</span>' + control + '</div>';
      }).join('');
      var extra = '';
      if (m.id === 'point-buy') {
        var spent = abilities.reduce(function (sum, ab) { return sum + (m.costs[typeof base[ab] === 'number' ? base[ab] : 8] || 0); }, 0);
        extra = '<p class="wizard-note">Points spent: <strong>' + spent + ' / ' + m.budget + '</strong></p>';
      }
      if (m.id === 'random') {
        extra = '<p><button type="button" class="btn btn-secondary btn-sm" data-act="roll">Roll 4d6 (drop lowest) for all six</button> <span class="wizard-note">Rolls fill Strength to Charisma in order; you can edit any value.</span></p>';
      }
      html += section('Base scores', extra + '<div class="ability-assign-grid">' + rows + '</div>');
    }

    var bg = Opt().backgroundOf(doc);
    if (is2014()) {
      html += renderRacialIncreases(doc);
    } else if (bg) {
      var bi = c.backgroundIncrease || {};
      var inc = '<div class="option-grid">' +
        card({ act: 'bgMode', val: '2-1', selected: bi.mode === '2-1', title: '+2 and +1', body: 'Increase one of ' + bg.abilities.map(UI().abilityName).join(', ') + ' by 2 and another by 1.' }) +
        card({ act: 'bgMode', val: '1-1-1', selected: bi.mode === '1-1-1', title: '+1 to all three', body: 'Increase ' + bg.abilities.map(UI().abilityName).join(', ') + ' by 1 each.' }) +
        '</div>';
      if (bi.mode === '2-1') {
        inc += '<div class="inline-fields"><label>+2 ' + abilitySelect('bgInc', 'data-which="plus2"', bi.plus2, bg.abilities) + '</label>' +
          '<label>+1 ' + abilitySelect('bgInc', 'data-which="plus1"', bi.plus1, bg.abilities.filter(function (a) { return a !== bi.plus2; })) + '</label></div>';
      }
      html += section(bg.name + ' background increases', inc + '<p class="wizard-note">None of these increases can raise a score above 20.</p>', null, 'backgroundIncrease');
    } else {
      html += '<p class="wizard-note">Choose a background to apply its ability score increases.</p>';
    }

    var sc = Opt().abilityScores(doc);
    html += section('Result', '<table class="ability-table"><thead><tr><th>Ability</th><th>Base</th><th>Increases</th><th>Score</th><th>Modifier' + tipBtn('abilityModifier', 'Ability modifier') + '</th></tr></thead><tbody>' +
      abilities.map(function (ab) {
        var bd = sc.breakdown[ab];
        var incs = bd.slice(1).map(function (b) { return '+' + b.value + ' ' + b.source; }).join(', ');
        return '<tr><th scope="row">' + esc(UI().abilityName(ab)) + '</th><td>' + (typeof base[ab] === 'number' ? base[ab] : '—') + '</td><td>' + esc(incs || '—') + '</td><td>' + sc.scores[ab] + '</td><td>' + UI().signed(Api().abilityModifier(sc.scores[ab])) + '</td></tr>';
      }).join('') + '</tbody></table><p class="wizard-note">' + (is2014() ? 'Ability Score Improvements are chosen on the Feats step and show up here.' : 'Increases from feats are chosen on the Feats step and show up here.') + '</p>');
    return html;
  }

  /** 2014: the race, subrace and Half-Elf increases, read-only (they are chosen on the Race step). */
  function renderRacialIncreases(doc) {
    var c = doc.choices;
    var race = Api().getSpecies(c.speciesId);
    if (!race) return '<p class="wizard-note">Choose a race to apply its ability score increases.</p>';
    var sub = Opt().speciesPick ? Opt().speciesPick(doc, 'lineage') : null;
    var sources = [race.name, race.name + ' (your choice)'].concat(sub ? [sub.name] : []);
    var bd = Opt().abilityScores(doc).breakdown;
    var lines = [];
    Api().rules().abilities.forEach(function (ab) {
      (bd[ab] || []).slice(1).forEach(function (b) {
        if (sources.indexOf(b.source) >= 0 && b.value) lines.push({ ab: ab, value: b.value, source: b.source });
      });
    });
    var missing = race.choices.filter(function (ch) { return (ch.id === 'asi1' || ch.id === 'asi2' || ch.id === 'lineage') && !(c.speciesOptions || {})[ch.id]; });
    var inner = lines.length
      ? '<ul class="racial-increase-list">' + lines.map(function (l) {
        return '<li><strong>' + esc(UI().abilityName(l.ab)) + ' +' + l.value + '</strong> <span class="pick-meta">' + esc(l.source) + '</span></li>';
      }).join('') + '</ul>'
      : '<p class="wizard-note">No increases yet.</p>';
    if (missing.length) {
      inner += '<p class="wizard-note">Still to choose on the <button type="button" class="link-btn" data-act="goto" data-step="species">Race step</button>: ' + esc(missing.map(function (ch) { return ch.label; }).join(', ')) + '.</p>';
    }
    return section('Racial increases', '<p class="wizard-note">These come from your race' + (sub ? ' and subrace' : '') + ', chosen on the Race step. None of them can raise a score above 20.</p>' + inner);
  }

  function renderProficiencies(doc) {
    var c = doc.choices;
    var o = Opt();
    var html = '';
    var cso = o.classSkillOptions(doc);
    if (cso) {
      var picked = c.skillProficiencies;
      html += section('Class skills', '<div class="spell-pick-list two-col">' + cso.from.map(function (s) {
        var granted = cso.granted[s];
        return pickItem({
          list: 'skillProficiencies', val: s, label: Api().getSkill(s).name, meta: UI().abilityShort(Api().getSkill(s).ability),
          checked: granted || picked.indexOf(s) >= 0, disabled: !!granted, note: granted ? 'from ' + granted.join(', ') : '', max: cso.count, tip: 'skill:' + s,
        });
      }).join('') + '</div>', countBadge(picked.length, cso.count), 'skills');
    } else {
      html += '<p class="wizard-note">Choose a class first.</p>';
    }

    var cls = Api().getClass(c.classId);
    var itemLabel = function (ch, id) {
      if (ch.type === 'tools') return Api().getTool(id).name;
      if (ch.type === 'languages') return Api().getLanguage(id).name;
      return Api().getSkill(id).name;
    };
    var itemTip = function (ch, id) { return (ch.type === 'tools' ? 'tool:' : ch.type === 'languages' ? 'language:' : 'skill:') + id; };
    o.choicesForStep(doc, 'proficiencies').forEach(function (ch) {
      var co = o.choiceOptions(doc, ch);
      var cur = c.classOptions[ch.id] || [];
      var intro = ch.type === 'expertise' ? 'Expertise doubles your Proficiency Bonus for that skill.'
        : ch.type === 'tools' ? 'Choose ' + ch.count + ' tool proficienc' + (ch.count > 1 ? 'ies' : 'y') + '.'
          : ch.type === 'languages' ? 'Choose ' + ch.count + ' languages from the standard or rare language tables.'
            : 'Choose ' + ch.count + ' more skill proficienc' + (ch.count > 1 ? 'ies' : 'y') + '.';
      var tipKey = ch.type === 'expertise' ? 'expertise' : ch.type === 'tools' ? 'tools' : ch.type === 'languages' ? 'languages' : (cls ? featureTipFor(cls, ch) : 'skills');
      html += section(ch.label, '<p class="wizard-note">' + esc(intro) + '</p>' +
        (co.from.length ? '<div class="spell-pick-list two-col">' + co.from.map(function (id) {
          return pickItem({ list: 'classOptions.' + ch.id, val: id, label: itemLabel(ch, id), checked: cur.indexOf(id) >= 0, max: ch.count, tip: itemTip(ch, id) });
        }).join('') + '</div>' : '<p class="wizard-note">Choose skill proficiencies first.</p>'), countBadge(cur.length, co.count), tipKey);
    });

    var lo = o.languageOptions(doc);
    html += section('Languages', '<p class="wizard-note">Known: ' + lo.known.map(function (id) { return esc(Api().getLanguage(id).name); }).join(', ') + '</p>' +
      '<div class="spell-pick-list two-col">' + lo.from.map(function (id) {
        return pickItem({ list: 'languages', val: id, label: Api().getLanguage(id).name, checked: c.languages.indexOf(id) >= 0, max: lo.count });
      }).join('') + '</div>', countBadge(c.languages.length, lo.count), 'languages');
    if (lo.extra) {
      html += section('Extra language (' + lo.extra.source + ': Thieves\' Cant)',
        '<select class="form-select-dark" data-act="classOpt" data-key="extraLanguage" aria-label="Extra language"><option value="">Choose a language…</option>' +
        lo.extra.from.map(function (id) {
          return '<option value="' + id + '"' + (c.classOptions.extraLanguage === id ? ' selected' : '') + '>' + esc(Api().getLanguage(id).name) + '</option>';
        }).join('') + '</select>', null, 'languages');
    }

    var tools = Object.keys(o.toolSources(doc, null)).map(function (id) { return Api().getTool(id).name; });
    if (tools.length) html += section('Tool proficiencies', '<p>' + esc(tools.join(', ')) + '</p>', null, 'tools');
    var d = global.FogDeriveCharacter(doc);
    if (cls) {
      html += section('Armor and weapons', '<dl class="rules-meta"><div>' + dt('Armor training', 'armorTraining') + '<dd>' + esc(d.proficiencies.armor.join(', ') || 'None') + '</dd></div>' +
        '<div>' + dt('Weapons', 'weaponProficiency') + '<dd>' + esc(d.proficiencies.weapons.join('; ')) + '</dd></div>' +
        '<div>' + dt('Saving throws', 'savingThrows') + '<dd>' + esc(Object.keys(d.savingThrows).filter(function (a) { return d.savingThrows[a].proficient; }).map(UI().abilityName).join(', ')) + '</dd></div></dl>');
    }
    return html;
  }

  function renderFeatOptions(doc, slot, inst) {
    var o = Opt();
    var html = '';
    var rule = o.featIncreaseRule(inst.featId);
    var key = esc(slot.key);
    // Scores this slot sees, so abilities that would go above the feat's maximum can't be picked.
    var before = o.abilityScores(doc, slot.key).scores;
    var atMax = function (amount) {
      var out = {};
      if (rule) rule.from.forEach(function (a) { if (before[a] + amount > rule.max) out[a] = 'max ' + rule.max; });
      return out;
    };
    if (rule && inst.featId === 'ability-score-improvement') {
      var mode = inst.asiMode || (inst.abilityIncrease && Object.keys(inst.abilityIncrease).filter(function (a) { return inst.abilityIncrease[a]; }).length === 2 ? 'split' : 'single');
      var inc = inst.abilityIncrease || {};
      var chosen = Object.keys(inc).filter(function (a) { return inc[a]; });
      html += '<div class="inline-fields"><label>Increase <select class="form-select-dark" data-act="asiMode" data-slot="' + key + '">' +
        '<option value="single"' + (mode === 'single' ? ' selected' : '') + '>One ability by 2</option>' +
        '<option value="split"' + (mode === 'split' ? ' selected' : '') + '>Two abilities by 1</option></select></label>';
      if (mode === 'single') {
        html += '<label>+2 ' + abilitySelect('asiAb', 'data-slot="' + key + '" data-idx="0"', chosen[0], rule.from, null, atMax(2)) + '</label>';
      } else {
        html += '<label>+1 ' + abilitySelect('asiAb', 'data-slot="' + key + '" data-idx="0"', chosen[0], rule.from, null, atMax(1)) + '</label>' +
          '<label>+1 ' + abilitySelect('asiAb', 'data-slot="' + key + '" data-idx="1"', chosen[1], rule.from.filter(function (a) { return a !== chosen[0]; }), null, atMax(1)) + '</label>';
      }
      html += '</div><p class="wizard-note">This feat can\'t raise a score above 20.</p>';
    } else if (rule) {
      var cur = Object.keys(inst.abilityIncrease || {})[0];
      html += '<div class="inline-fields"><label>+1 ' + abilitySelect('asiAb', 'data-slot="' + key + '" data-idx="0" data-single="1"', cur, rule.from, null, atMax(1)) + '</label></div>' +
        '<p class="wizard-note">Maximum ' + rule.max + '.</p>';
    }
    if (inst.featId === 'magic-initiate') {
      var lists = o.magicInitiateLists(doc, slot);
      if (!slot.fixedSpellList) {
        html += '<div class="inline-fields"><label>Spell list <select class="form-select-dark" data-act="featOpt" data-slot="' + key + '" data-key="spellList"><option value="">Choose…</option>' +
          lists.map(function (l) { return '<option value="' + l + '"' + (inst.spellList === l ? ' selected' : '') + '>' + l.charAt(0).toUpperCase() + l.slice(1) + '</option>'; }).join('') + '</select></label></div>';
      }
      html += '<div class="inline-fields"><label>Spellcasting ability ' + abilitySelect('featOpt', 'data-slot="' + key + '" data-key="spellAbility"', inst.spellAbility, ['int', 'wis', 'cha']) + '</label></div>';
      if (inst.spellList) {
        var mo = o.magicInitiateSpellOptions(inst.spellList);
        var cs = inst.cantrips || [];
        html += '<h4 class="wizard-subtitle">Cantrips ' + countBadge(cs.length, 2) + '</h4><div class="spell-pick-list two-col">' + mo.cantrips.from.map(function (id) {
          return pickItem({ act: 'featToggle', list: 'cantrips', slot: slot.key, val: id, label: Api().getSpell(id).name, meta: Api().getSpell(id).school, checked: cs.indexOf(id) >= 0, max: 2, detailKind: 'spell', tip: 'spell:' + id });
        }).join('') + '</div><h4 class="wizard-subtitle">Level 1 spell ' + countBadge(inst.spell1 ? 1 : 0, 1) + '</h4><div class="spell-pick-list two-col">' + mo.spell1.from.map(function (id) {
          return pickItem({ act: 'featOpt', list: 'spell1', slot: slot.key, val: id, label: Api().getSpell(id).name, meta: Api().getSpell(id).school, checked: inst.spell1 === id, radio: true, detailKind: 'spell' });
        }).join('') + '</div>';
      }
    }
    var alt = o.alternativeCantripOptions(inst.featId);
    if (alt) {
      var ac = inst.cantrips || [];
      html += '<h4 class="wizard-subtitle">' + esc(cap(alt.list)) + ' cantrips (' + esc(UI().abilityName(alt.ability)) + ' is their spellcasting ability) ' + countBadge(ac.length, alt.count) + '</h4><div class="spell-pick-list two-col">' +
        alt.from.map(function (id) {
          return pickItem({ act: 'featToggle', list: 'cantrips', slot: slot.key, val: id, label: Api().getSpell(id).name, meta: Api().getSpell(id).school, checked: ac.indexOf(id) >= 0, max: alt.count, detailKind: 'spell', tip: 'spell:' + id });
        }).join('') + '</div>';
    }
    if (inst.featId === 'skilled') {
      var po = o.skilledPickOptions(doc, slot.key);
      var picks = inst.picks || [];
      var has = function (type, id) { return picks.some(function (p) { return p.type === type && p.id === id; }); };
      html += '<h4 class="wizard-subtitle">Skills or tools ' + countBadge(picks.length, 3) + '</h4><div class="spell-pick-list two-col">' +
        po.skills.map(function (id) { return pickItem({ act: 'featPick', type: 'skill', list: 'picks', slot: slot.key, val: id, label: Api().getSkill(id).name, meta: 'Skill', checked: has('skill', id), max: 3 }); }).join('') +
        po.tools.map(function (id) { return pickItem({ act: 'featPick', type: 'tool', list: 'picks', slot: slot.key, val: id, label: Api().getTool(id).name, meta: 'Tool', checked: has('tool', id), max: 3 }); }).join('') +
        '</div>';
    }
    return html;
  }

  var SLOT_TIP = { 'epic-boon': 'epicBoon', asi: 'asi' };

  function renderFeatSlot(doc, slot) {
    var c = doc.choices;
    var o = Opt();
    var inst = c.feats[slot.key] || {};
    var inner = '';
    if (slot.fixedFeatId) {
      inner += '<p class="wizard-note">Granted by your background.</p>';
    } else {
      var allowed = o.allowedFeats(doc, slot);
      var blocked = o.blockedFeats(doc, slot);
      inner += '<select class="form-select-dark feat-select" data-act="feat" data-slot="' + esc(slot.key) + '" aria-label="' + esc(slot.label) + '"><option value="">Choose a feat…</option>' +
        ['general', 'origin', 'fighting-style', 'epic-boon'].map(function (cat) {
          var group = allowed.filter(function (f) { return f.category === cat; });
          var no = blocked.filter(function (b) { return b.feat.category === cat; });
          if (!group.length && !no.length) return '';
          var label = { general: 'General feats', origin: 'Origin feats', 'fighting-style': 'Fighting Style feats', 'epic-boon': 'Epic Boons' }[cat];
          return '<optgroup label="' + label + '">' + group.map(function (f) {
            return '<option value="' + f.id + '"' + (inst.featId === f.id ? ' selected' : '') + '>' + esc(f.name) + (f.alternative ? ' (instead of a Fighting Style feat)' : '') + '</option>';
          }).join('') + no.map(function (b) {
            return '<option disabled>' + esc(b.feat.name) + ' — ' + esc(b.reason) + '</option>';
          }).join('') + '</optgroup>';
        }).join('') + '</select>';
    }
    if (inst.featId) {
      inner += '<div class="option-detail">' + UI().featDetail(inst.featId) + tipBtn('feat:' + inst.featId, Api().getFeat(inst.featId).name) + '</div>' + renderFeatOptions(doc, slot, inst);
    }
    var tipKey = slot.fixedFeatId || slot.key === 'species' || slot.key.indexOf('lessons-') === 0 ? 'originFeat' : SLOT_TIP[slot.kind] || (slot.categories && slot.categories[0] === 'fighting-style' ? 'fightingStyle' : 'feats');
    return section(slotLabel(slot), inner, null, tipKey);
  }

  /** 2014: an ASI level offers an Ability Score Improvement or a feat; the Fighting Style slot is just "Fighting Style". */
  function slotLabel(slot) {
    if (!is2014()) return slot.label;
    var where = slot.source && slot.level ? ' (' + slot.source + ' ' + slot.level + ')' : '';
    if (slot.kind === 'asi') return 'Ability Score Improvement (or a feat)' + where;
    if (slot.categories && slot.categories[0] === 'fighting-style') return 'Fighting Style' + where;
    return slot.label;
  }

  function renderFeats(doc) {
    var slots = Opt().featSlots(doc).filter(function (s) { return s.step === 'feats'; });
    var more = beyondPanel(beyond('feats'));
    if (!slots.length) {
      var cls = Api().getClass(doc.choices.classId);
      if (is2014() && cls) {
        var next = cls.featLevels.filter(function (fl) { return fl.level > doc.choices.level; })[0];
        return '<p class="wizard-note">Nothing to choose here at level ' + doc.choices.level + '.' + (next ? ' Your first Ability Score Improvement (or a feat) comes at ' + esc(cls.name) + ' level ' + next.level + '.' : '') + '</p>' + more;
      }
      return '<p class="wizard-note">Choose a class and background first.</p>' + more;
    }
    return slots.map(function (slot) { return renderFeatSlot(doc, slot); }).join('') + more;
  }

  function equipmentCards(options, selected, act, key) {
    return '<div class="option-grid">' + options.map(function (opt) {
      var items = opt.items.map(function (it) { return (it.count > 1 ? it.count + ' ' : '') + it.name; });
      if (opt.gp) items.push(opt.gp + ' GP');
      return card({ act: act, key: key, val: opt.id, selected: selected === opt.id, title: opt.label, body: items.join(', ') });
    }).join('') + '</div>';
  }

  function renderEquipment(doc) {
    var c = doc.choices;
    var cls = Api().getClass(c.classId);
    var bg = Opt().backgroundOf(doc);
    var html = '';
    if (cls) html += section(cls.name + ' starting equipment', equipmentCards(cls.equipmentOptions, c.classEquipment, 'pick', 'classEquipment'), null, 'startingEquipment');
    if (bg) html += section(bg.name + ' background equipment', equipmentCards(bg.equipmentOptions, c.backgroundEquipment, 'pick', 'backgroundEquipment'), null, 'startingEquipment');
    var wm = Opt().weaponMasteryOptions(doc);
    if (wm) {
      html += section('Weapon Mastery', '<p class="wizard-note">You can use the mastery property of these kinds of weapons. After a Long Rest you can change your choices (see your class feature for how many).</p><div class="spell-pick-list two-col">' +
        wm.from.map(function (id) {
          var w = Api().getWeapon(id);
          return pickItem({ list: 'weaponMasteries', val: id, label: w.name, meta: w.mastery + ' · ' + w.damage + ' ' + w.damageType, checked: c.weaponMasteries.indexOf(id) >= 0, max: wm.count, detailKind: 'weapon', tip: 'weapon:' + id });
        }).join('') + '</div>', countBadge(c.weaponMasteries.length, wm.count), 'weaponMastery');
    }
    if (cls || bg) {
      var d = global.FogDeriveCharacter(doc);
      if (d.inventory.length) {
        html += section('What you will carry', '<ul class="sheet-list">' + d.inventory.map(function (it) {
          var key = it.weaponId ? 'weapon:' + it.weaponId : it.armorId ? 'armor:' + it.armorId : null;
          return '<li>' + (it.count > 1 ? it.count + ' × ' : '') + esc(it.name) + (key ? tipBtn(key, it.name) : '') +
            (it.contents ? '<br><span class="wizard-note">Contains: ' + esc(it.contents.join(', ')) + '</span>' : '') + '</li>';
        }).join('') + '</ul><p class="wizard-note">Armor Class with this equipment: <strong>' + d.combat.ac + '</strong>' + tipBtn('armorClass', 'Armor Class') + ' (' + esc(d.combat.acBreakdown.join(', ')) + ')</p>', null, 'weapons');
      }
    }
    if (!cls && !bg) html = '<p class="wizard-note">Choose a class and background first.</p>';
    return html;
  }

  function spellListByLevel(ids, render) {
    var byLevel = {};
    ids.forEach(function (id) {
      var sp = Api().getSpell(id);
      if (sp) (byLevel[sp.level] = byLevel[sp.level] || []).push(sp);
    });
    return Object.keys(byLevel).sort(function (a, b) { return a - b; }).map(function (l) {
      return '<h4 class="wizard-subtitle">' + UI().ordinalLevel(Number(l)) + '</h4><div class="spell-pick-list two-col">' +
        byLevel[l].sort(function (a, b) { return a.name.localeCompare(b.name); }).map(render).join('') + '</div>';
    }).join('');
  }

  function spellMetaShort(sp) {
    return sp.school + (sp.concentration ? ' · C' : '') + (sp.ritual ? ' · R' : '');
  }

  function renderSpells(doc) {
    var c = doc.choices;
    var so = Opt().spellOptions(doc);
    if (!so) return '<p class="wizard-note">Your class doesn\'t cast spells.</p>';
    var d = global.FogDeriveCharacter(doc);
    var s = c.spells;
    var cls = Api().getClass(c.classId);
    var slotText = so.pact
      ? so.pact.count + ' × level ' + so.pact.level + ' (Pact Magic)'
      : so.slots.map(function (n, i) { return n ? 'L' + (i + 1) + ': ' + n : null; }).filter(Boolean).join(' · ');
    var html = '<div class="option-detail"><dl class="rules-meta">' +
      '<div>' + dt('Spellcasting ability', 'spellcastingAbility') + '<dd>' + esc(UI().abilityName(so.ability)) + '</dd></div>' +
      '<div>' + dt('Spell save DC', 'saveDC') + '<dd>' + d.spellcasting.saveDC + '</dd></div>' +
      '<div>' + dt('Spell attack', 'spellAttack') + '<dd>' + UI().signed(d.spellcasting.attackBonus) + '</dd></div>' +
      '<div>' + dt('Spell slots', so.pact ? 'pactMagic' : 'spellSlots') + '<dd>' + esc(slotText) + '</dd></div>' +
      '<div>' + dt('Highest spell level', 'upcasting') + '<dd>' + so.maxSpellLevel + '</dd></div></dl>' +
      '<p class="wizard-note">Spell tags: C = Concentration' + tipBtn('concentration', 'Concentration') + ', R = Ritual' + tipBtn('ritual', 'Ritual') +
      '. Each spell lists its components' + tipBtn('components', 'Components') + ', range' + tipBtn('range', 'Range') + ' and duration' + tipBtn('duration', 'Duration') + ' in Details.</p></div>' +
      '<input type="search" class="form-control-dark spell-filter" placeholder="Filter spells by name or school…" aria-label="Filter spells">';

    if (so.lists.length > 1) {
      html += '<p class="wizard-note">Magical Secrets' + tipBtn('magicalSecrets', 'Magical Secrets') + ': your prepared spells can come from the ' + esc(so.lists.map(cap).join(', ')) + ' lists.</p>';
    }

    if (so.cantrips.count > 0) {
      html += section('Cantrips', '<div class="spell-pick-list two-col">' + so.cantrips.from.map(function (id) {
        var sp = Api().getSpell(id);
        return pickItem({ list: 'spells.cantrips', val: id, label: sp.name, meta: spellMetaShort(sp), checked: s.cantrips.indexOf(id) >= 0, max: so.cantrips.count, detailKind: 'spell', tip: 'spell:' + id });
      }).join('') + '</div>', countBadge(s.cantrips.length, so.cantrips.count), 'cantrips');
    } else if (cls) {
      html += '<p class="wizard-note">' + esc(cls.name) + 's don\'t learn cantrips from their class at this level.' + tipBtn('cantrips', 'Cantrips') + '</p>';
    }

    if (so.spellbook) {
      var limits = so.spellbook.limits.map(function (l) { return 'at most ' + l.max + ' of level ' + l.spellLevel + '+'; }).join(', ');
      html += section('Spellbook', '<p class="wizard-note">Your spellbook starts with six level 1 spells and gains two spells per Wizard level, each of a level you had slots for. ' +
        (limits ? 'At level ' + c.level + ' that means ' + esc(limits) + '.' : '') + '</p>' +
        spellListByLevel(so.spellbook.from, function (sp) {
          return pickItem({ list: 'spells.spellbook', val: sp.id, label: sp.name, meta: spellMetaShort(sp), checked: s.spellbook.indexOf(sp.id) >= 0, max: so.spellbook.count, detailKind: 'spell', tip: 'spell:' + sp.id });
        }), countBadge(s.spellbook.length, so.spellbook.count), 'spellbook');
      if (so.spellMastery) {
        html += section('Spell Mastery (level 18)', '<p class="wizard-note">One level 1 and one level 2 spell from your spellbook with a casting time of an action. Always prepared; cast at their lowest level without a slot.</p>' +
          (so.spellMastery.from.length ? spellListByLevel(so.spellMastery.from, function (sp) {
            return pickItem({ list: 'spells.spellMastery', val: sp.id, label: sp.name, meta: spellMetaShort(sp), checked: s.spellMastery.indexOf(sp.id) >= 0, max: 2, detailKind: 'spell' });
          }) : '<p class="wizard-note">Add level 1 and 2 spells with a casting time of an action to your spellbook first.</p>'), countBadge(s.spellMastery.length, 2));
      }
      if (so.signature) {
        html += section('Signature Spells (level 20)', '<p class="wizard-note">Two level 3 spells from your spellbook. Always prepared; each can be cast once at level 3 without a slot per Short or Long Rest.</p>' +
          (so.signature.from.length ? spellListByLevel(so.signature.from, function (sp) {
            return pickItem({ list: 'spells.signature', val: sp.id, label: sp.name, meta: spellMetaShort(sp), checked: s.signature.indexOf(sp.id) >= 0, max: so.signature.count, detailKind: 'spell' });
          }) : '<p class="wizard-note">Add level 3 spells to your spellbook first.</p>'), countBadge(s.signature.length, so.signature.count));
      }
    }

    // Spells chosen through class features (College of Lore: Magical Discoveries)
    Opt().choicesForStep(doc, 'spells').forEach(function (ch) {
      var co = Opt().choiceOptions(doc, ch);
      var cur = c.classOptions[ch.id] || [];
      html += section(ch.label, '<p class="wizard-note">Choose ' + ch.count + ' spells from the ' + esc(ch.lists.map(cap).join(', ')) + ' lists: cantrips or spells of a level you have slots for. They are always prepared.</p>' +
        spellListByLevel(co.from, function (sp) {
          return pickItem({ list: 'classOptions.' + ch.id, val: sp.id, label: sp.name, meta: spellMetaShort(sp), checked: cur.indexOf(sp.id) >= 0, max: ch.count, detailKind: 'spell', tip: 'spell:' + sp.id });
        }), countBadge(cur.length, ch.count), featureTipFor(cls, ch));
    });

    if (so.alwaysPrepared.length) {
      html += section('Always prepared', '<p class="wizard-note">Granted by your class, subclass or class options; they don\'t count against your prepared spells.</p><p>' +
        so.alwaysPrepared.map(function (id) { return esc(Api().getSpell(id).name) + tipBtn('spell:' + id, Api().getSpell(id).name); }).join(', ') + '</p>', null, 'alwaysPrepared');
    }

    if (so.prepared.count > 0) {
      var known = knownCaster(cls);
      var knownTip = is2014() ? (known ? 'knownSpells' : 'preparedSpells') : cls && ['bard', 'sorcerer', 'warlock'].indexOf(cls.id) >= 0 ? 'knownSpells' : 'preparedSpells';
      html += section(known ? 'Spells known' : 'Prepared spells', so.prepared.from.length
        ? spellListByLevel(so.prepared.from, function (sp) {
          return pickItem({ list: 'spells.prepared', val: sp.id, label: sp.name, meta: spellMetaShort(sp), checked: s.prepared.indexOf(sp.id) >= 0, max: so.prepared.count, detailKind: 'spell', tip: 'spell:' + sp.id });
        })
        : '<p class="wizard-note">Add spells to your spellbook first.</p>', countBadge(s.prepared.length, so.prepared.count), knownTip);
    }

    // Warlock Mystic Arcanum: one spell of each unlocked level
    so.arcanum.forEach(function (arc) {
      var cur = (s.arcanum || {})[arc.spellLevel] || '';
      html += section('Mystic Arcanum (level ' + arc.spellLevel + ' spell, from Warlock level ' + arc.gainedAt + ')',
        '<select class="form-select-dark" data-act="set" data-path="choices.spells.arcanum.' + arc.spellLevel + '" aria-label="Mystic Arcanum level ' + arc.spellLevel + ' spell"><option value="">Choose a level ' + arc.spellLevel + ' Warlock spell…</option>' +
        arc.from.map(function (id) { return '<option value="' + id + '"' + (cur === id ? ' selected' : '') + '>' + esc(Api().getSpell(id).name) + '</option>'; }).join('') + '</select>' +
        (cur ? '<div class="option-detail">' + UI().spellDetail(cur) + '</div>' : ''), null, 'mysticArcanum');
    });
    return html;
  }

  function renderFeatures(doc) {
    var c = doc.choices;
    var o = Opt();
    var cls = Api().getClass(c.classId);
    var html = '';
    o.choicesForStep(doc, 'features').forEach(function (ch) {
      if (ch.type === 'multi-option') {
        var co = o.choiceOptions(doc, ch);
        var cur = c.classOptions[ch.id] || [];
        html += section(ch.label, '<p class="wizard-note">Choose ' + co.count + '. Each use costs Sorcery Points.</p><div class="spell-pick-list two-col">' +
          co.from.map(function (id) {
            var m = Api().getMetamagic(id);
            return pickItem({ list: 'classOptions.' + ch.id, val: id, label: m.name, meta: m.cost, checked: cur.indexOf(id) >= 0, max: co.count, tip: 'metamagic:' + id });
          }).join('') + '</div>', countBadge(cur.length, co.count), 'metamagic');
      }
    });

    var io = o.invocationOptions(doc);
    if (io) {
      var list = o.invocationList(doc);
      var picked = list.map(function (inst, i) {
        var inv = Api().getInvocation(inst.id);
        if (!inv) return '';
        var why = o.invocationBlockReason(doc, inv, i);
        var pick = '';
        if (inv.pick && inv.pick.type === 'cantrip') {
          var opts = o.invocationCantripOptions(doc, inv, i);
          pick = '<label class="inline-fields">Cantrip <select class="form-select-dark" data-act="invCantrip" data-idx="' + i + '"><option value="">Choose…</option>' +
            opts.map(function (id) { return '<option value="' + id + '"' + (inst.cantrip === id ? ' selected' : '') + '>' + esc(Api().getSpell(id).name) + '</option>'; }).join('') + '</select></label>';
        }
        return '<li class="invocation-picked"><strong>' + esc(inv.name) + '</strong>' + tipBtn('invocation:' + inv.id, inv.name) +
          (why ? ' <span class="pick-note">' + esc(why) + '</span>' : '') + pick +
          ' <button type="button" class="link-btn" data-act="invRemove" data-idx="' + i + '">Remove</button></li>';
      }).join('');
      var available = io.all.filter(function (x) { return !x.reason; });
      var blocked = io.all.filter(function (x) { return x.reason; });
      html += section('Eldritch Invocations', '<p class="wizard-note">Choose ' + io.count + '. Invocations with a prerequisite you don\'t meet yet are listed with the reason.</p>' +
        (picked ? '<ul class="invocation-list">' + picked + '</ul>' : '') +
        (list.length < io.count
          ? '<div class="inline-fields"><label>Add an invocation <select class="form-select-dark" data-act="invAdd" aria-label="Add an invocation"><option value="">Choose…</option>' +
            available.map(function (x) { return '<option value="' + x.invocation.id + '">' + esc(x.invocation.name) + (x.invocation.prerequisite ? ' (' + esc(x.invocation.prerequisite) + ')' : '') + '</option>'; }).join('') +
            (blocked.length ? '<optgroup label="Not available yet">' + blocked.map(function (x) { return '<option disabled>' + esc(x.invocation.name) + ' — ' + esc(x.reason) + '</option>'; }).join('') + '</optgroup>' : '') +
            '</select></label></div>'
          : ''), countBadge(list.length, io.count), 'invocations');

      var to = o.tomeOptions(doc);
      if (to) {
        var tome = c.spells.tome || { cantrips: [], rituals: [] };
        html += section('Book of Shadows (Pact of the Tome)', '<p class="wizard-note">Three cantrips and two level 1 Ritual spells from any class\'s list. They are prepared while the book is on you and count as Warlock spells.</p>' +
          '<h4 class="wizard-subtitle">Cantrips ' + countBadge(tome.cantrips.length, 3) + '</h4>' +
          spellListByLevel(to.cantrips.from, function (sp) {
            return pickItem({ list: 'spells.tome.cantrips', val: sp.id, label: sp.name, meta: spellMetaShort(sp), checked: tome.cantrips.indexOf(sp.id) >= 0, max: 3, detailKind: 'spell', tip: 'spell:' + sp.id });
          }) +
          '<h4 class="wizard-subtitle">Level 1 Rituals ' + countBadge(tome.rituals.length, 2) + '</h4>' +
          spellListByLevel(to.rituals.from, function (sp) {
            return pickItem({ list: 'spells.tome.rituals', val: sp.id, label: sp.name, meta: spellMetaShort(sp), checked: tome.rituals.indexOf(sp.id) >= 0, max: 2, detailKind: 'spell', tip: 'spell:' + sp.id });
          }), null, 'invocation:pact-of-the-tome');
      }
      o.featSlots(doc).filter(function (s) { return s.step === 'features'; }).forEach(function (slot) {
        html += renderFeatSlot(doc, slot);
      });
    }
    if (!html) html = '<p class="wizard-note">' + (cls ? esc(cls.name) + ' has no feature choices at this level.' : 'Choose a class first.') + '</p>';
    return html;
  }

  function renderGuide(doc) {
    var saved = doc.status === 'complete';
    var errors = Val().validateComplete(doc);
    var view = global.FogGuideView.render(doc, global.FogDeriveCharacter(doc));
    return view.html + '<div class="review-actions">' +
      (errors.length ? '<p class="wizard-note">Finish the steps marked on the Review page to save this character.</p>' : '') +
      '<button type="button" class="btn btn-primary" data-act="save"' + (errors.length ? ' disabled' : '') + '>' + (saved ? 'Save changes' : 'Save character') + '</button></div>';
  }

  function renderDetails(doc) {
    var n = doc.narrative;
    var field = function (key, label, rows, hint) {
      return '<label class="form-label" for="nar-' + key + '">' + esc(label) + '</label>' +
        (rows ? '<textarea id="nar-' + key + '" class="form-control-dark" rows="' + rows + '" data-narr="' + key + '">' + esc(n[key]) + '</textarea>'
          : '<input id="nar-' + key + '" type="text" class="form-control-dark" maxlength="80" data-narr="' + key + '" value="' + esc(n[key]) + '">') +
        (hint ? '<p class="wizard-note">' + esc(hint) + '</p>' : '');
    };
    return (
      '<div class="details-grid"><div class="details-portrait">' +
      '<div class="portrait-frame">' + UI().portraitHtml(n.portraitDataUrl) + '</div>' +
      '<label class="btn btn-secondary btn-sm portrait-upload">Upload portrait<input type="file" accept="image/png,image/jpeg,image/webp" data-act="portrait" hidden></label>' +
      (n.portraitDataUrl ? '<button type="button" class="btn-back" data-act="portrait-remove">Remove portrait</button>' : '') +
      '<p class="wizard-note">Resized to 256px and stored in this browser.</p><p class="wizard-note portrait-error" role="alert" hidden></p></div>' +
      '<div class="details-fields">' +
      field('name', 'Character name (required)') +
      '<label class="form-label" for="nar-alignment">Alignment</label>' + tipBtn('alignment', 'Alignment') + '<select id="nar-alignment" class="form-select-dark" data-narr="alignment"><option value="">Not chosen</option>' +
      Api().rules().alignments.map(function (a) { return '<option' + (n.alignment === a ? ' selected' : '') + '>' + esc(a) + '</option>'; }).join('') + '</select>' +
      field('appearance', 'Appearance', 3) +
      field('personalityTraits', 'Personality traits', 2) +
      field('ideals', 'Ideals', 2) +
      field('bonds', 'Bonds', 2) +
      field('flaws', 'Flaws', 2) +
      field('backstory', 'Backstory', 6) +
      '</div></div>'
    );
  }

  function renderReview(doc, steps) {
    var c = doc.choices;
    var d = global.FogDeriveCharacter(doc);
    var errors = Val().validateComplete(doc);
    var cls = Api().getClass(c.classId);
    var sp = Api().getSpecies(c.speciesId);
    var bg = Opt().backgroundOf(doc);
    var html = '';
    if (errors.length) {
      html += '<div class="wizard-errors"><strong>Before you can save:</strong><ul>' + errors.map(function (e) {
        return '<li><button type="button" class="link-btn" data-act="goto" data-step="' + e.step + '">' + esc(stepInfo(e.step, doc).title) + '</button>: ' + esc(words(e.message)) + '</li>';
      }).join('') + '</ul></div>';
    } else {
      html += '<div class="wizard-success">Everything is complete. Save to add this character to your roster.</div>';
    }
    var row = function (label, value, step) {
      return '<div><dt>' + esc(label) + '</dt><dd>' + esc(value || '—') + (step ? ' <button type="button" class="link-btn" data-act="goto" data-step="' + step + '">Change</button>' : '') + '</dd></div>';
    };
    html += '<dl class="rules-meta review-list">' +
      row('Name', doc.narrative.name, 'details') +
      row('Level', String(c.level), 'level') +
      row('Class', cls ? cls.name + (Opt().currentSubclass(doc) ? ' (' + Opt().currentSubclass(doc).name + ')' : '') : null, 'class') +
      row('Background', bg && bg.name, 'background') +
      row(term('species'), sp && (sp.name + (is2014() && Opt().speciesPick && Opt().speciesPick(doc, 'lineage') ? ' (' + Opt().speciesPick(doc, 'lineage').name + ')' : '')), 'species') +
      row('Abilities', Api().rules().abilities.map(function (a) { return UI().abilityShort(a) + ' ' + d.abilities[a].score; }).join(' · '), 'abilities') +
      row('Hit Points', d.combat.hpMax != null ? String(d.combat.hpMax) : null) +
      row('Armor Class', String(d.combat.ac)) +
      row('Skills', Object.values(d.skills).filter(function (s) { return s.proficient; }).map(function (s) { return s.name + (s.expertise ? ' (Expertise)' : ''); }).join(', '), 'proficiencies') +
      row('Languages', d.proficiencies.languages.join(', '), 'proficiencies') +
      row('Feats', Opt().featSlots(doc).map(function (s) { var f = c.feats[s.key]; return f && Api().getFeat(f.featId) ? Api().getFeat(f.featId).name : null; }).filter(Boolean).join(', '), 'feats') +
      row('Equipment', d.inventory.map(function (i) { return (i.count > 1 ? i.count + ' ' : '') + i.name; }).concat(d.gold ? [d.gold + ' GP'] : []).join(', '), 'equipment') +
      (d.spellcasting ? row('Spells', d.spellcasting.cantrips.length + ' cantrips, ' + d.spellcasting.prepared.length + (knownCaster(cls) ? ' known' : ' prepared'), 'spells') : '') +
      (d.invocations.length ? row('Eldritch Invocations', d.invocations.map(function (i) { return i.name; }).join(', '), 'features') : '') +
      (d.metamagic.length ? row('Metamagic', d.metamagic.map(function (m) { return m.name; }).join(', '), 'features') : '') +
      '</dl><p class="wizard-note">After saving, the Character Guide step and the sheet\'s Character Guide tab explain how to play this character.</p>';
    if (d.limitations.length) {
      html += '<div class="wizard-note-box"><strong>Notes</strong><ul>' + d.limitations.map(function (l) { return '<li>' + esc(l) + '</li>'; }).join('') + '</ul></div>';
    }
    html += '<div class="review-actions"><button type="button" class="btn btn-primary" data-act="save"' + (errors.length ? ' disabled' : '') + '>Save character</button></div>';
    void steps;
    return html;
  }

  function renderPreview(doc) {
    var d = global.FogDeriveCharacter(doc);
    var c = doc.choices;
    var cls = Api().getClass(c.classId);
    var sp = Api().getSpecies(c.speciesId);
    var bg = Opt().backgroundOf(doc);
    return (
      '<div class="preview-portrait">' + UI().portraitHtml(doc.narrative.portraitDataUrl) + '</div>' +
      '<h3>' + esc(doc.narrative.name || 'Unnamed character') + '</h3>' +
      '<p class="preview-sub">Level ' + c.level + (cls ? ' ' + esc(cls.name) : '') + (sp ? ' · ' + esc(sp.name) : '') + (bg ? ' · ' + esc(bg.name) : '') + '</p>' +
      (doc.meta && doc.meta.campaignLink ? '<p class="preview-sub">For campaign: <strong>' + esc(doc.meta.campaignLink.campaignName) + '</strong>' + (doc.meta.campaignLink.forName ? ' (player: ' + esc(doc.meta.campaignLink.forName) + ')' : '') + '</p>' : '') +
      '<dl class="preview-stats">' +
      '<div>' + dt('HP', 'hitPoints') + '<dd>' + (d.combat.hpMax != null ? d.combat.hpMax : '—') + '</dd></div>' +
      '<div>' + dt('AC', 'armorClass') + '<dd>' + d.combat.ac + '</dd></div>' +
      '<div>' + dt('Speed', 'speed') + '<dd>' + d.combat.speed + ' ft.</dd></div>' +
      '<div>' + dt('Prof.', 'proficiencyBonus') + '<dd>' + UI().signed(d.proficiencyBonus) + '</dd></div>' +
      '<div>' + dt('Init.', 'initiative') + '<dd>' + UI().signed(d.combat.initiative) + '</dd></div>' +
      (d.spellcasting ? '<div>' + dt('Spell DC', 'saveDC') + '<dd>' + d.spellcasting.saveDC + '</dd></div>' : '') +
      '</dl><div class="preview-abilities">' + Api().rules().abilities.map(function (a) {
        return '<div><span>' + UI().abilityShort(a) + '</span><strong>' + d.abilities[a].score + '</strong><em>' + UI().signed(d.abilities[a].modifier) + '</em></div>';
      }).join('') + '</div>'
    );
  }

  // ---------------------------------------------------------------------------
  // Level up (summary of what the new level gives, Hit Points roll or fixed value)
  // ---------------------------------------------------------------------------
  var levelUpBase = null; // the saved character before levelling up

  function slotText(sc) {
    if (!sc) return '';
    if (sc.pact && sc.pact.slots) return sc.pact.slots + ' Pact slot' + (sc.pact.slots > 1 ? 's' : '') + ' of level ' + sc.pact.level;
    var list = Array.isArray(sc.slots) ? sc.slots : sc.slots && typeof sc.slots === 'object' ? Object.keys(sc.slots).sort().map(function (k) { return sc.slots[k]; }) : [];
    var parts = list.map(function (n, i) { return n ? 'level ' + (i + 1) + ': ' + n : null; }).filter(Boolean);
    return parts.length ? parts.join(', ') : 'none';
  }

  function renderLevelUp(doc) {
    var c = doc.choices;
    var cls = Api().getClass(c.classId);
    var dOld = global.FogDeriveCharacter(levelUpBase);
    var dNew = global.FogDeriveCharacter(doc);
    var oldLvl = levelUpBase.choices.level;
    var conMod = dNew.abilities.con.modifier;
    var roll = c.hpRolls && c.hpRolls[c.level];
    var fixedGain = Math.max(1, cls.fixedHpPerLevel + conMod);
    var html = '<div class="levelup-banner"><span class="levelup-from">Level ' + oldLvl + '</span><span class="levelup-arrow" aria-hidden="true">→</span>' +
      '<span class="levelup-to">Level ' + c.level + ' ' + esc(cls.name) + '</span></div>';

    // Hit Points
    var hp = '<p class="wizard-note">You gain one Hit Die (d' + cls.hitDie + '). Roll it and add your Constitution modifier (' + UI().signed(conMod) + '), minimum 1, or take the fixed value.' + tipBtn('hitPoints', 'Hit Points') + '</p>';
    if (roll) {
      hp += '<div class="levelup-hp-result">You rolled <strong>' + roll.value + '</strong> on the d' + roll.die + ': <strong>+' + Math.max(1, roll.value + conMod) + '</strong> Hit Points.</div>';
    } else {
      hp += '<div class="levelup-hp-choice">' +
        '<div class="option-card is-selected levelup-hp-card" aria-current="true"><h3>Fixed value</h3><p class="option-sub">' + cls.fixedHpPerLevel + ' ' + UI().signed(conMod) + ' Con = <strong>+' + fixedGain + ' HP</strong></p><p>Used unless you roll.</p></div>' +
        '<button type="button" class="option-card levelup-hp-card" data-act="hpRoll"><h3>Roll 1d' + cls.hitDie + '</h3><p class="option-sub">' + UI().signed(conMod) + ' Con, minimum 1</p><p>The roll is final once made.</p></button></div>';
    }
    hp += '<p class="levelup-delta">Hit Point maximum: ' + dOld.combat.hpMax + ' → <strong>' + dNew.combat.hpMax + '</strong> · Hit Dice: ' + esc(dNew.combat.hitDice) + '</p>';
    html += section('Hit Points', hp, null, 'hitPoints');

    // Numbers that change
    var rows = [];
    if (dNew.proficiencyBonus !== dOld.proficiencyBonus) rows.push(['Proficiency Bonus', UI().signed(dOld.proficiencyBonus) + ' → ' + UI().signed(dNew.proficiencyBonus)]);
    if (dNew.spellcasting && dOld.spellcasting) {
      var a = dOld.spellcasting;
      var b = dNew.spellcasting;
      if (slotText(a) !== slotText(b)) rows.push(['Spell slots', slotText(b)]);
      if (a.cantripsKnown !== b.cantripsKnown) rows.push(['Cantrips', a.cantripsKnown + ' → ' + b.cantripsKnown]);
      if (a.spellsPrepared !== b.spellsPrepared) rows.push([knownCaster(cls) ? 'Spells known' : 'Prepared spells', a.spellsPrepared + ' → ' + b.spellsPrepared]);
      if (a.maxSpellLevel !== b.maxSpellLevel) rows.push(['Highest spell level', a.maxSpellLevel + ' → ' + b.maxSpellLevel]);
    } else if (dNew.spellcasting && !dOld.spellcasting) {
      rows.push(['Spellcasting', 'You can now cast spells (' + slotText(dNew.spellcasting) + ')']);
    }
    var oldRes = {};
    (dOld.classResources || []).forEach(function (r) { oldRes[r.key || r.label] = r.value; });
    (dNew.classResources || []).forEach(function (r) {
      var before = oldRes[r.key || r.label];
      if (String(before) !== String(r.value)) rows.push([r.label, (before != null ? before + ' → ' : '') + r.value]);
    });
    if (rows.length) {
      html += section('What improves', '<dl class="rules-meta">' + rows.map(function (r) { return '<div><dt>' + esc(r[0]) + '</dt><dd>' + esc(String(r[1])) + '</dd></div>'; }).join('') + '</dl>');
    }

    // New features
    var had = {};
    dOld.features.forEach(function (f) { had[f.name + '|' + f.source] = true; });
    var gained = dNew.features.filter(function (f) { return !had[f.name + '|' + f.source]; });
    html += section('New features', gained.length ? gained.map(function (f) {
      return '<details class="levelup-feature"><summary><strong>' + esc(f.name) + '</strong> <span class="option-sub">' + esc(f.source) + '</span></summary><div class="rules-text">' + UI().rulesText(f.description || '') + '</div></details>';
    }).join('') : '<p class="wizard-note">No new class features at this level; you still gain Hit Points' + (rows.length ? ' and the improvements above' : '') + '.</p>', null, 'features');

    // Choices still to make
    var todo = Opt().stepsFor(doc).filter(function (s) { return s !== 'review' && s !== 'guide' && Val().validateStep(doc, s).length; });
    html += section('Choices for this level', todo.length
      ? '<ul class="levelup-todo">' + todo.map(function (s) { return '<li><button type="button" class="link-btn" data-act="goto" data-step="' + s + '">' + esc(stepInfo(s, doc).title) + '</button>: ' + esc(words(Val().validateStep(doc, s)[0].message)) + '</li>'; }).join('') + '</ul>'
      : '<p class="wizard-note">Nothing is required. ' + (dNew.spellcasting ? 'You can still swap spells in the Spells step, then review and save.' : 'Continue to review and save.') + '</p>');
    return html;
  }

  var RENDERERS = {
    level: renderLevel, class: renderClass, background: renderBackground, species: renderSpecies,
    abilities: renderAbilities, proficiencies: renderProficiencies, feats: renderFeats,
    equipment: renderEquipment, spells: renderSpells, features: renderFeatures, details: renderDetails, review: renderReview,
    guide: renderGuide, levelup: renderLevelUp,
  };

  // ---------------------------------------------------------------------------
  // Create with Foggie (JS/Dashboard/characters/guide-ai.js → FogCharacterFoggie): the player describes the character,
  // Foggie proposes a build, and "Use this" fills these same steps. The engine still checks every step before saving.
  // ---------------------------------------------------------------------------
  var FOGGIE_ICON = '<svg class="icon" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M12 3l1.8 4.6L18 9l-4.2 1.4L12 15l-1.8-4.6L6 9l4.2-1.4z"/><path d="M19 15l.9 2.1L22 18l-2.1.9L19 21l-.9-2.1L16 18l2.1-.9z"/></svg>';

  function foggieAvailable() {
    return !!global.FogCharacterFoggie && ctx.mode === 'create';
  }

  /** The invitation at the top of the first step. */
  function renderFoggieEntry() {
    return '<div class="wizard-foggie-entry">' +
      '<div class="wizard-foggie-entry-text"><strong>Rather just describe your character?</strong>' +
      '<span>Tell Foggie who you have in mind. Foggie proposes a full build, and you check and change every step before saving.</span></div>' +
      '<button type="button" class="btn btn-secondary btn-with-icon" data-act="foggie-open">' + FOGGIE_ICON + '<span>Create with Foggie</span></button></div>';
  }

  function foggieContext(doc) {
    var cx = global.FogCharacterFoggie.contextOf(doc);
    var link = doc.meta && doc.meta.campaignLink;
    return '<p class="wizard-foggie-context"><span>' + esc(cx.editionLabel) + '</span><span>Level ' + cx.level + '</span>' +
      (link ? '<span>For ' + esc(link.campaignName) + '</span>' : '') + '</p>' +
      '<p class="wizard-foggie-context-note">' + (link
        ? 'The campaign sets the rules and the starting level, so Foggie builds within them.'
        : 'Foggie builds within these rules and this level. To change them, go back to the step-by-step creator first.') + '</p>';
  }

  function foggieProposal(f) {
    var p = f.proposal;
    var res = p.resolved;
    var raw = p.raw;
    var rows = res.rows.map(function (r) {
      return '<div' + (r.issue ? ' class="has-issue"' : '') + '><dt>' + esc(r.label) + '</dt><dd>' + esc(r.value) +
        (r.issue ? '<span class="wizard-foggie-issue">' + esc(words(r.issue)) + '</span>' : '') + '</dd></div>';
    }).join('');
    var story = [['Alignment', raw.alignment], ['Appearance', raw.appearance], ['Personality', raw.personality], ['Backstory', raw.backstory]]
      .filter(function (s) { return s[1]; })
      .map(function (s) { return '<div><dt>' + s[0] + '</dt><dd>' + esc(s[1]) + '</dd></div>'; }).join('');
    var unrowed = res.issues.filter(function (i) { return !res.rows.some(function (r) { return r.issue === i.message; }); });
    return '<article class="wizard-foggie-proposal" aria-labelledby="foggie-proposal-name">' +
      '<p class="wizard-foggie-kicker">Foggie\'s proposal</p>' +
      '<h3 id="foggie-proposal-name">' + esc(raw.name || 'Unnamed character') + '</h3>' +
      (raw.summary ? '<p class="wizard-foggie-summary">' + esc(raw.summary) + '</p>' : '') +
      '<h4 class="wizard-subtitle">Build</h4><dl class="wizard-foggie-build">' + rows + '</dl>' +
      (unrowed.length ? '<ul class="wizard-foggie-issues">' + unrowed.map(function (i) { return '<li>' + esc(words(i.message)) + '</li>'; }).join('') + '</ul>' : '') +
      (story ? '<h4 class="wizard-subtitle">Story</h4><dl class="wizard-foggie-build wizard-foggie-story">' + story + '</dl>' : '') +
      '<p class="wizard-note">' + (res.issues.length
        ? 'Marked picks aren\'t allowed for this character, so they are left for you to choose. '
        : '') + 'Equipment and anything else Foggie didn\'t pick are chosen in the creator as usual. Every step is checked by the rules before you can save.</p>' +
      '<div class="wizard-foggie-actions">' +
      '<button type="button" class="btn btn-primary" data-act="foggie-use">Use this</button>' +
      '<button type="button" class="btn btn-secondary" data-act="foggie-change">Change something…</button>' +
      '<button type="button" class="link-btn" data-act="foggie-restart">Start over</button></div></article>';
  }

  /** The Foggie panel that takes the place of the step while it is open. */
  function renderFoggie(doc, f) {
    var html = '<section class="wizard-foggie" aria-labelledby="foggie-title"><header class="wizard-foggie-head">' +
      '<div><p class="wizard-foggie-kicker">' + FOGGIE_ICON + ' Create with Foggie</p><h2 id="foggie-title" tabindex="-1">Describe your character</h2></div>' +
      '<button type="button" class="btn btn-secondary btn-sm" data-act="foggie-close">Back to step by step</button></header>' +
      foggieContext(doc);
    if (f.log.length) {
      html += '<ol class="wizard-foggie-log" aria-label="Conversation with Foggie">' + f.log.map(function (m) {
        return '<li class="is-' + m.role + '"><span class="wizard-foggie-who">' + (m.role === 'you' ? 'You' : 'Foggie') + '</span><p>' + esc(m.text) + '</p></li>';
      }).join('') + '</ol>';
    }
    if (f.status === 'checking') {
      html += '<p class="wizard-foggie-status" role="status">Checking whether Foggie is available…</p>';
    } else if (f.status === 'blocked') {
      html += '<div class="wizard-foggie-state is-blocked" role="status"><p>' + esc(f.error.message) + '</p>' +
        '<div class="wizard-foggie-actions">' + (f.error.reason === 'plan' ? '<button type="button" class="btn btn-primary btn-sm" data-act="foggie-plans">Foggie credits</button>' : '') +
        '<button type="button" class="btn btn-secondary btn-sm" data-act="foggie-close">Build step by step</button></div></div>';
    } else if (f.status === 'loading') {
      html += '<p class="wizard-foggie-status is-loading" role="status"><span class="wizard-foggie-dots" aria-hidden="true"><i></i><i></i><i></i></span>' +
        (f.lastKind === 'start' ? 'Foggie is building your character…' : 'Foggie is thinking…') + '</p>';
    } else if (f.status === 'error') {
      var limit = f.error.state === 'limit';
      html += '<div class="wizard-foggie-state ' + (limit ? 'is-limit' : 'is-error') + '" role="alert"><p><strong>' + (limit ? 'Today\'s Foggie limit is reached.' : f.error.state === 'plan' ? 'Foggie isn\'t available on this account.' : f.error.state === 'unavailable' ? 'Foggie isn\'t available right now.' : 'Foggie couldn\'t answer.') + '</strong> ' + esc(f.error.message) + '</p>' +
        '<div class="wizard-foggie-actions">' +
        (limit || f.error.state === 'plan' || f.error.state === 'unavailable' ? '' : '<button type="button" class="btn btn-primary btn-sm" data-act="foggie-retry">Try again</button>') +
        (f.error.state === 'plan' ? '<button type="button" class="btn btn-primary btn-sm" data-act="foggie-plans">Foggie credits</button>' : '') +
        '<button type="button" class="btn btn-secondary btn-sm" data-act="foggie-close">Build step by step</button></div></div>';
    }
    if (f.status === 'proposal') html += foggieProposal(f);
    if (f.status === 'idle' || f.status === 'question' || f.status === 'changing' || (f.status === 'error' && f.error.state === 'error')) {
      var first = !f.threadId;
      var label = f.status === 'changing' ? 'What should Foggie change?' : f.status === 'question' ? 'Your answer' : 'Who is your character?';
      var hint = f.status === 'changing' ? 'For example: make her an elf instead, or swap Persuasion for Religion.'
        : f.status === 'question' ? 'Answer Foggie in a few words.' : 'For example: a grumpy dwarf cleric who used to be a smith.';
      html += '<div class="wizard-foggie-compose"><label class="form-label" for="foggie-input">' + label + '</label>' +
        '<textarea id="foggie-input" class="form-control-dark" rows="' + (first ? 4 : 2) + '" maxlength="' + global.FogCharacterFoggie.MAX_DESCRIPTION + '" placeholder="' + esc(hint) + '">' + esc(f.text || '') + '</textarea>' +
        '<div class="wizard-foggie-compose-row"><span class="wizard-foggie-count" aria-live="polite">' + (f.text || '').length + ' / ' + global.FogCharacterFoggie.MAX_DESCRIPTION + '</span>' +
        (f.status === 'changing' ? '<button type="button" class="btn btn-secondary btn-sm" data-act="foggie-back-proposal">Keep the proposal</button>' : '') +
        '<button type="button" class="btn btn-primary" data-act="foggie-send">' + (first ? 'Ask Foggie' : 'Send') + '</button></div>' +
        (f.inputError ? '<p class="wizard-foggie-input-error" role="alert">' + esc(f.inputError) + '</p>' : '') + '</div>';
    }
    html += '<p class="wizard-foggie-foot">Foggie only proposes. Each pick is checked against the rules data, and nothing is saved until you finish the creator.' +
      (typeof f.remaining === 'number' ? ' About ' + f.remaining + ' more Foggie request' + (f.remaining === 1 ? '' : 's') + ' this size left today.' : ' Each message uses Foggie credits from your plan\'s daily allowance.') + '</p></section>';
    return html;
  }

  // ---------------------------------------------------------------------------
  // Controller
  // ---------------------------------------------------------------------------
  function start(container, params, mode) {
    var root = container.querySelector('#character-wizard-root');
    var stored = mode === 'create' ? Store().get(params.draftId) : Store().get(params.id);

    if (!stored) {
      root.innerHTML = '<div class="page-error-panel"><h2>Character not found</h2><p>This character doesn\'t exist in this browser. It may have been deleted.</p>' +
        '<button type="button" class="btn btn-primary" data-act="exit">Back to Characters</button></div>';
      root.querySelector('[data-act="exit"]').addEventListener('click', function () { global.FogDashboardRouter.navigateTo('#characters'); });
      return null;
    }
    if (mode === 'create' && stored.status === 'complete') {
      global.FogDashboardRouter.navigateTo('#characters/' + stored.id + '/edit', true);
      return null;
    }
    if (mode === 'levelup') {
      var blocked = stored.status !== 'complete' ? 'Finish creating this character before levelling it up.'
        : stored.editDraft ? 'This character has unsaved edits. Save or discard them before levelling up.'
        : (stored.choices.level || 1) >= 20 ? 'This character is already level 20, the highest level.' : null;
      if (blocked) {
        root.innerHTML = '<div class="page-error-panel"><h2>Can\'t level up</h2><p>' + esc(blocked) + '</p>' +
          '<button type="button" class="btn btn-primary" data-act="exit">Back to the character</button></div>';
        root.querySelector('[data-act="exit"]').addEventListener('click', function () { global.FogDashboardRouter.navigateTo('#characters/' + stored.id); });
        return null;
      }
    }
    if (mode === 'edit' && stored.status !== 'complete') {
      global.FogDashboardRouter.navigateTo('#characters/new/' + stored.id, true);
      return null;
    }

    // Working document: drafts are edited directly; saved characters through an edit copy.
    var doc = clone(stored);
    ctx = { mode: mode, doc: doc };
    if (is2014() && mode !== 'levelup') {
      root.querySelector('.page-subtitle').textContent = global.FogEditions.label('5e-2014') + ' — guided creation';
    }
    var notices = [];
    if (mode === 'edit') {
      if (stored.editDraft) {
        doc.choices = clone(stored.editDraft.choices);
        doc.narrative = clone(stored.editDraft.narrative);
        notices.push('Resumed your unsaved edits. Save changes to apply them, or Discard edits to go back to the saved character.');
      }
      root.querySelector('.page-title').textContent = 'Edit Character';
      root.querySelector('#wizard-exit').textContent = 'Back to sheet';
      root.querySelector('#wizard-exit').setAttribute('data-fog-nav', '#characters/' + stored.id);
    }
    var levelUpSteps = null;
    if (mode === 'levelup') {
      levelUpBase = clone(stored);
      doc.choices.level = (stored.choices.level || 1) + 1;
      root.querySelector('.page-title').textContent = 'Level Up: ' + (stored.narrative.name || 'Character');
      root.querySelector('.page-subtitle').textContent = 'Level ' + stored.choices.level + ' → ' + doc.choices.level + ' — ' + (global.FogEditions ? global.FogEditions.short(global.FogEditions.ofCharacter(stored)) : '5e 2024') + ' rules';
      root.querySelector('#wizard-exit').textContent = 'Cancel level up';
      root.querySelector('#wizard-exit').setAttribute('data-fog-nav', '#characters/' + stored.id);
    }
    if (doc.migrationNotice) notices.push(doc.migrationNotice);
    var campaignLink = doc.meta && doc.meta.campaignLink;
    if (campaignLink && mode === 'create') {
      notices.push('Building ' + (campaignLink.forName ? 'a character for ' + campaignLink.forName : 'your character') + ' for the campaign "' + campaignLink.campaignName + '". Saving sends it to the campaign.');
      // Leaving the creator goes back where it started: the campaign's Characters page (the draft is kept).
      // (a fresh copy of the button drops the router's own "go to #characters" click handler)
      var oldExit = root.querySelector('#wizard-exit');
      var exitBtn = oldExit.cloneNode(false);
      exitBtn.removeAttribute('data-fog-nav');
      exitBtn.textContent = 'Back to ' + campaignLink.campaignName;
      oldExit.replaceWith(exitBtn);
      exitBtn.addEventListener('click', function () {
        global.location.href = 'campaign.html?c=' + encodeURIComponent(campaignLink.campaignId) + '#characters';
      });
    }
    notices = notices.concat(Val().sanitizeChoices(doc));
    if (mode === 'levelup') {
      notices = notices.filter(function (n) { return !/^Removed/.test(n); }).concat(notices.filter(function (n) { return /^Removed/.test(n); }));
      // Steps with something to choose at the new level (spellcasters may also swap spells; invocations etc. can be swapped too).
      var stepOrder = Opt().stepsFor(doc);
      levelUpSteps = stepOrder.filter(function (s) {
        return ['level', 'background', 'species', 'details', 'review', 'guide'].indexOf(s) < 0 &&
          (Val().validateStep(doc, s).length || s === 'spells' || s === 'features');
      });
    }

    var stepList = root.querySelector('#wizard-step-list');
    var body = root.querySelector('#wizard-step-body');
    var errorsEl = root.querySelector('#wizard-errors');
    var preview = root.querySelector('#wizard-preview');
    var btnBack = root.querySelector('#wizard-back');
    var btnNext = root.querySelector('#wizard-next');
    var tipsToggle = root.querySelector('#wizard-guided-mode');
    var tips = readTips();
    tipsToggle.checked = tips;
    root.classList.toggle('tips-off', !tips);

    function computeSteps() {
      if (mode !== 'levelup') return Opt().stepsFor(doc);
      var order = Opt().stepsFor(doc);
      var list = order.filter(function (s) {
        return levelUpSteps.indexOf(s) >= 0 || (s !== 'review' && s !== 'guide' && Val().validateStep(doc, s).length > 0);
      });
      return ['levelup'].concat(list, ['review']);
    }
    var steps = computeSteps();
    var current = mode === 'levelup' ? 0 : Math.max(0, steps.indexOf(doc.wizard && doc.wizard.currentStepId));
    var saveTimer = null;
    var saveError = null;
    var aiCleanup = null;
    var tipsOff = global.FogTips ? global.FogTips.attach(root) : function () {};
    var alive = true;
    var foggie = null; // Create with Foggie: the conversation and proposal, kept while the creator is open
    var footer = root.querySelector('.wizard-footer');

    function persist() {
      if (mode === 'levelup') { saveError = null; return; } // nothing is stored until "Save level up"
      doc.wizard = doc.wizard || {};
      doc.wizard.currentStepId = steps[current];
      var res;
      if (mode === 'edit') {
        var latest = Store().get(stored.id);
        if (!latest) return;
        latest.editDraft = { choices: doc.choices, narrative: doc.narrative, updatedAt: new Date().toISOString() };
        res = Store().save(latest);
      } else {
        if (global.FogHomebrewRules) global.FogHomebrewRules.capture(doc);
        res = Store().save(doc);
      }
      saveError = res.ok ? null : res.message;
    }

    function persistSoon() {
      clearTimeout(saveTimer);
      saveTimer = setTimeout(function () {
        persist();
        renderPreviewOnly();
      }, 400);
    }

    function reachable(i) {
      for (var k = 0; k < i; k++) {
        if (steps[k] !== 'review' && Val().validateStep(doc, steps[k]).length) return false;
      }
      return true;
    }

    function renderSteps() {
      stepList.innerHTML = steps.map(function (id, i) {
        var done = Val().validateStep(doc, id).length === 0 && id !== 'review' && id !== 'guide';
        var can = i <= current || reachable(i);
        return '<button type="button" class="wizard-step-item' + (i === current ? ' is-current' : '') + (done ? ' is-done' : '') + '"' +
          ' data-act="goto" data-step="' + id + '"' + (can ? '' : ' disabled') + (i === current ? ' aria-current="step"' : '') + '>' +
          '<span class="step-num">' + (i + 1) + '</span> ' + esc(stepInfo(id, doc).title) + (done ? ' <span class="step-check" aria-label="complete">✓</span>' : '') + '</button>';
      }).join('');
    }

    function renderPreviewOnly() {
      preview.innerHTML = renderPreview(doc) + (saveError ? '<p class="wizard-save-error" role="alert">' + esc(saveError) + '</p>' : '');
    }

    function render(keepScroll) {
      steps = computeSteps();
      if (current >= steps.length) current = steps.length - 1;
      var id = steps[current];
      var info = stepInfo(id, doc);
      var scrollY = global.scrollY;
      if (aiCleanup) {
        aiCleanup();
        aiCleanup = null;
      }
      if (foggie && foggie.open) {
        body.innerHTML = renderFoggie(doc, foggie);
        errorsEl.hidden = true;
        if (footer) footer.style.display = 'none'; // the footer's display: flex would override [hidden]
        renderSteps();
        renderPreviewOnly();
        if (keepScroll) global.scrollTo(0, scrollY);
        return;
      }
      if (footer) footer.style.display = '';
      body.innerHTML =
        '<h2>' + esc(info.title) + (info.key ? tipBtn(info.key, info.title) : '') + '</h2><p class="wizard-step-intro">' + esc(info.intro) + '</p>' +
        (id === 'level' && foggieAvailable() ? renderFoggieEntry() : '') +
        (tips && info.tip ? '<div class="wizard-guided-tip">' + esc(info.tip) + '</div>' : '') +
        (notices.length ? '<div class="wizard-notices" role="status"><ul>' + notices.map(function (n) { return '<li>' + esc(words(n)) + '</li>'; }).join('') + '</ul><button type="button" class="link-btn" data-act="dismiss">Dismiss</button></div>' : '') +
        RENDERERS[id](doc, steps);
      errorsEl.hidden = true;
      btnBack.disabled = current === 0;
      var nextId = steps[current + 1];
      btnNext.hidden = !nextId;
      btnNext.textContent = nextId === 'review' ? 'Review' : nextId === 'guide' ? 'Character Guide' : 'Continue';
      btnBack.textContent = 'Back';
      if (id === 'guide' && global.FogGuideView) {
        var g = global.FogCharacterGuide.build(doc);
        aiCleanup = global.FogGuideView.bindAi(body, doc, global.FogDeriveCharacter(doc), g);
      }
      if (mode === 'levelup') {
        // Only steps that are part of this level up can be opened from here.
        body.querySelectorAll('[data-act="goto"]').forEach(function (b) { if (steps.indexOf(b.getAttribute('data-step')) < 0) b.remove(); });
        if (id === 'review') {
          var lvSave = body.querySelector('[data-act="save"]');
          if (lvSave) {
            lvSave.textContent = 'Save level ' + doc.choices.level;
            lvSave.insertAdjacentHTML('afterend', ' <button type="button" class="btn btn-secondary" data-act="cancelLevelUp">Cancel</button>');
          }
          var ok = body.querySelector('.wizard-success');
          if (ok) ok.textContent = 'Everything for level ' + doc.choices.level + ' is chosen. Save to level up your character.';
        }
      }
      if (mode === 'edit' && id === 'review') {
        var save = body.querySelector('[data-act="save"]');
        if (save) {
          save.textContent = 'Save changes';
          save.insertAdjacentHTML('afterend', ' <button type="button" class="btn btn-secondary" data-act="discard">Discard edits</button>');
        }
      }
      renderSteps();
      renderPreviewOnly();
      if (keepScroll) global.scrollTo(0, scrollY);
    }

    function showErrors(list) {
      if (!list.length) {
        errorsEl.hidden = true;
        return;
      }
      errorsEl.innerHTML = '<ul>' + list.map(function (e) { return '<li>' + esc(words(e.message)) + '</li>'; }).join('') + '</ul>';
      errorsEl.hidden = false;
    }

    /** Apply a change, re-validate dependent choices, save, re-render the current step. */
    function change(fn) {
      fn(doc.choices);
      var removed = Val().sanitizeChoices(doc);
      notices = removed;
      persist();
      render(true);
    }

    function goTo(i) {
      if (foggie) foggie.open = false;
      current = Math.max(0, Math.min(steps.length - 1, i));
      notices = [];
      persist();
      render(false);
      global.scrollTo(0, 0);
      var h = body.querySelector('h2');
      if (h) {
        h.setAttribute('tabindex', '-1');
        h.focus({ preventScroll: true });
      }
    }

    function toggleIn(listPath, val, max, radio) {
      change(function (c) {
        var list = (getPath(c, listPath) || []).slice();
        var i = list.indexOf(val);
        if (i >= 0) list.splice(i, 1);
        else if (radio || max === 1) list = [val];
        else if (max == null || list.length < max) list.push(val);
        else {
          notices = ['You can choose ' + max + '. Remove one first.'];
          return;
        }
        setPath(c, listPath, list);
      });
    }

    function featInst(c, slot) {
      c.feats[slot] = c.feats[slot] || {};
      return c.feats[slot];
    }

    // --- Create with Foggie -------------------------------------------------------------------------------------------
    function focusFoggie(sel) {
      var el = body.querySelector(sel || '#foggie-input') || body.querySelector('#foggie-title');
      if (el) el.focus({ preventScroll: sel === '#foggie-input' ? false : true });
    }

    function openFoggie() {
      if (!foggieAvailable()) return;
      if (!foggie) foggie = { open: false, status: 'checking', log: [], threadId: null, proposal: null, error: null, text: '', remaining: null, lastKind: null, lastText: null, access: null };
      var f = foggie;
      f.open = true;
      notices = [];
      render(false);
      global.scrollTo(0, 0);
      focusFoggie('#foggie-title');
      if (f.access) return;
      global.FogCharacterFoggie.access().then(function (a) {
        if (!alive) return;
        f.access = a;
        if (!a.ok) {
          f.status = 'blocked';
          f.error = a;
        } else if (f.status === 'checking') f.status = 'idle';
        if (f.open) {
          render(true);
          if (a.ok) focusFoggie('#foggie-input');
        }
      });
    }

    function foggieSend(retry) {
      var f = foggie;
      if (!f || f.status === 'loading') return;
      var input = body.querySelector('#foggie-input');
      var text = String(retry ? f.lastText || '' : input ? input.value : '').trim();
      var kind = retry ? f.lastKind : !f.threadId ? 'start' : f.status === 'changing' ? 'change' : 'answer';
      if (text.length < 3) {
        f.inputError = 'Write a few words first.';
        f.text = text;
        render(true);
        focusFoggie('#foggie-input');
        return;
      }
      f.inputError = null;
      f.text = '';
      f.lastText = text;
      f.lastKind = kind;
      if (!retry) f.log.push({ role: 'you', text: text });
      f.status = 'loading';
      render(true);
      global.FogCharacterFoggie.send(doc, { text: text, kind: kind, threadId: f.threadId }).then(function (r) {
        if (!alive) return;
        if (!r.ok && r.state === 'input') {
          f.log.pop();
          f.text = text;
          f.inputError = r.message;
          f.status = f.threadId ? 'question' : 'idle';
        } else if (!r.ok) {
          f.status = 'error';
          f.error = r;
        } else {
          f.threadId = r.threadId || f.threadId;
          if (typeof r.remainingToday === 'number') f.remaining = r.remainingToday;
          if (r.reply) f.log.push({ role: 'foggie', text: r.reply });
          if (r.type === 'proposal') {
            f.proposal = { raw: r.raw, resolved: global.FogCharacterFoggie.resolve(doc, r.raw) };
            f.status = 'proposal';
          } else f.status = 'question';
        }
        if (!f.open) return;
        render(true);
        if (f.status === 'proposal') focusFoggie('#foggie-proposal-name');
        else if (f.status === 'question' || f.status === 'idle') focusFoggie('#foggie-input');
      });
    }

    /** "Use this": the proposal, mapped again onto this draft, replaces the rules choices; then the creator takes over. */
    function foggieUse() {
      var f = foggie;
      if (!f || !f.proposal) return;
      var c = doc.choices;
      var had = c.classId || c.speciesId || c.backgroundId || c.abilityMethod;
      var link = doc.meta && doc.meta.campaignLink;
      (had ? ask({ title: 'Replace your current choices?', message: 'Foggie\'s proposal replaces the rules choices you have made so far. The level' + (link ? ' and the campaign\'s rules' : ' and rules edition') + ' stay as they are.', confirmLabel: 'Use this' }) : Promise.resolve(true)).then(function (sure) {
        if (!sure || !alive) return;
        var res = global.FogCharacterFoggie.resolve(doc, f.proposal.raw);
        doc.choices = clone(res.choices);
        Object.keys(res.narrative).forEach(function (k) { doc.narrative[k] = res.narrative[k]; });
        var removed = Val().sanitizeChoices(doc);
        notices = ['Foggie\'s proposal is filled in. Check each step and change anything you like. Steps without a ✓ still need a choice.']
          .concat(res.issues.map(function (i) { return i.message; }), removed);
        f.open = false;
        steps = computeSteps();
        var open = -1;
        for (var k = 0; k < steps.length && open < 0; k++) {
          if (steps[k] !== 'review' && steps[k] !== 'guide' && Val().validateStep(doc, steps[k]).length) open = k;
        }
        current = open >= 0 ? open : Math.max(0, steps.indexOf('review'));
        persist();
        render(false);
        global.scrollTo(0, 0);
        var h = body.querySelector('h2');
        if (h) {
          h.setAttribute('tabindex', '-1');
          h.focus({ preventScroll: true });
        }
      });
    }

    function foggieAction(act) {
      var f = foggie;
      if (act === 'foggie-open') return openFoggie();
      if (!f) return;
      if (act === 'foggie-close') {
        f.open = false;
        render(false);
        var h = body.querySelector('h2');
        if (h) {
          h.setAttribute('tabindex', '-1');
          h.focus({ preventScroll: true });
        }
      } else if (act === 'foggie-send') foggieSend(false);
      else if (act === 'foggie-retry') foggieSend(true);
      else if (act === 'foggie-use') foggieUse();
      else if (act === 'foggie-change') {
        f.status = 'changing';
        render(true);
        focusFoggie('#foggie-input');
      } else if (act === 'foggie-back-proposal') {
        f.status = 'proposal';
        f.inputError = null;
        render(true);
      } else if (act === 'foggie-restart') {
        Object.assign(f, { status: f.access && f.access.ok ? 'idle' : f.status, log: [], threadId: null, proposal: null, error: null, text: '', inputError: null, lastKind: null, lastText: null });
        render(true);
        focusFoggie('#foggie-input');
      } else if (act === 'foggie-plans') {
        global.FogDashboardRouter.navigateTo('#upgrade');
      }
    }

    function onClick(e) {
      var t = e.target.closest('[data-act]');
      if (!t || !root.contains(t) || t.tagName === 'SELECT' || (t.tagName === 'INPUT' && t.type !== 'button')) return;
      var act = t.getAttribute('data-act');
      var key = t.getAttribute('data-key');
      var val = t.getAttribute('data-val');
      var slot = t.getAttribute('data-slot');
      if (/^foggie-/.test(act)) {
        foggieAction(act);
        return;
      }
      switch (act) {
        case 'pick':
          change(function (c) {
            var v = key === 'level' ? Number(val) : val;
            c[key] = c[key] === v && key !== 'level' && key !== 'abilityMethod' ? (key === 'subclassId' ? null : v) : v;
            if (key === 'abilityMethod' && val === 'point-buy') {
              Api().rules().abilities.forEach(function (ab) {
                if (typeof c.abilityScoresBase[ab] !== 'number' || c.abilityScoresBase[ab] < 8 || c.abilityScoresBase[ab] > 15) c.abilityScoresBase[ab] = 8;
              });
            }
          });
          break;
        case 'classOpt':
          change(function (c) { c.classOptions[key] = val; });
          break;
        case 'speciesOpt':
          change(function (c) { c.speciesOptions[key] = val; });
          break;
        case 'bgMode':
          change(function (c) { c.backgroundIncrease = { mode: val, plus2: c.backgroundIncrease.plus2 || null, plus1: c.backgroundIncrease.plus1 || null }; });
          break;
        case 'pb':
          change(function (c) {
            var m = Api().rules().abilityMethods['point-buy'];
            var ab = t.getAttribute('data-ab');
            var v = (typeof c.abilityScoresBase[ab] === 'number' ? c.abilityScoresBase[ab] : 8) + Number(t.getAttribute('data-delta'));
            c.abilityScoresBase[ab] = Math.max(m.min, Math.min(m.max, v));
          });
          break;
        case 'roll':
          change(function (c) {
            Api().rules().abilities.forEach(function (ab) {
              var dice = [0, 0, 0, 0].map(function () { return 1 + Math.floor(Math.random() * 6); }).sort(function (a, b) { return a - b; });
              c.abilityScoresBase[ab] = dice[1] + dice[2] + dice[3];
            });
          });
          break;
        case 'goto':
          var idx = steps.indexOf(t.getAttribute('data-step'));
          if (idx >= 0) goTo(idx);
          break;
        case 'detail':
          var holder = t.nextElementSibling;
          var open = holder.hidden;
          if (open && !holder.innerHTML) {
            var kind = t.getAttribute('data-kind');
            var id = t.getAttribute('data-id');
            holder.innerHTML = kind === 'spell' ? UI().spellDetail(id) : kind === 'weapon' ? UI().masteryDetail(Api().getWeapon(id)) : '';
          }
          holder.hidden = !open;
          t.setAttribute('aria-expanded', String(open));
          t.textContent = open ? 'Hide' : 'Details';
          break;
        case 'dismiss':
          notices = [];
          render(true);
          break;
        case 'invRemove':
          change(function (c) {
            var list = (c.classOptions.invocations || []).slice();
            list.splice(Number(t.getAttribute('data-idx')), 1);
            c.classOptions.invocations = list;
          });
          break;
        case 'portrait-remove':
          Store().setPortrait(doc, null);
          persist();
          render(true);
          break;
        case 'save':
          saveCharacter();
          break;
        case 'edition':
          switchEdition(val, t);
          break;
        case 'hpRoll':
          change(function (c) {
            var die = Api().getClass(c.classId).hitDie;
            var rnd = global.crypto && global.crypto.getRandomValues ? global.crypto.getRandomValues(new Uint32Array(1))[0] / 4294967296 : Math.random();
            c.hpRolls = c.hpRolls || {};
            c.hpRolls[c.level] = { die: die, value: 1 + Math.floor(rnd * die) };
          });
          break;
        case 'cancelLevelUp':
          global.FogDashboardRouter.navigateTo('#characters/' + stored.id);
          break;
        case 'discard':
          ask({ title: 'Discard your unsaved edits?', message: 'The character goes back to how it was when you last saved it.', confirmLabel: 'Discard edits', danger: true }).then(function (sure) {
            if (!sure) return;
            var latest = Store().get(stored.id);
            delete latest.editDraft;
            Store().save(latest);
            global.FogDashboardRouter.navigateTo('#characters/' + stored.id);
          });
          break;
        default:
          void key;
          void slot;
      }
    }

    function onChange(e) {
      var t = e.target;
      var act = t.getAttribute('data-act');
      if (!act && !t.hasAttribute('data-narr')) return;
      var slot = t.getAttribute('data-slot');
      var v = t.value;
      if (t.hasAttribute('data-narr')) {
        doc.narrative[t.getAttribute('data-narr')] = v;
        persist();
        renderSteps();
        renderPreviewOnly();
        return;
      }
      switch (act) {
        case 'toggle':
          toggleIn(t.getAttribute('data-list'), t.getAttribute('data-val'), t.hasAttribute('data-max') ? Number(t.getAttribute('data-max')) : null);
          break;
        case 'set':
          change(function () { setPath(doc, t.getAttribute('data-path'), v || null); });
          break;
        case 'classOpt':
          change(function (c) { if (v) c.classOptions[t.getAttribute('data-key')] = v; else delete c.classOptions[t.getAttribute('data-key')]; });
          break;
        case 'speciesOpt':
          change(function (c) { if (v) c.speciesOptions[t.getAttribute('data-key')] = v; else delete c.speciesOptions[t.getAttribute('data-key')]; });
          break;
        case 'score':
          change(function (c) {
            var n = parseInt(v, 10);
            c.abilityScoresBase[t.getAttribute('data-ab')] = isNaN(n) ? null : n;
          });
          break;
        case 'bgInc':
          change(function (c) {
            c.backgroundIncrease[t.getAttribute('data-which')] = v || null;
            if (c.backgroundIncrease.plus1 === c.backgroundIncrease.plus2) c.backgroundIncrease.plus1 = null;
          });
          break;
        case 'feat':
          change(function (c) {
            if (!v) delete c.feats[slot];
            else c.feats[slot] = { featId: v };
          });
          break;
        case 'asiMode':
          change(function (c) {
            var inst = featInst(c, slot);
            inst.asiMode = v;
            inst.abilityIncrease = {};
          });
          break;
        case 'asiAb':
          change(function (c) {
            var inst = featInst(c, slot);
            var single = t.hasAttribute('data-single');
            var mode = single ? 'boon' : inst.asiMode || 'single';
            var chosen = Object.keys(inst.abilityIncrease || {}).filter(function (a) { return inst.abilityIncrease[a]; });
            chosen[Number(t.getAttribute('data-idx'))] = v;
            chosen = chosen.filter(Boolean);
            inst.abilityIncrease = {};
            if (mode === 'single' || single) {
              if (v) inst.abilityIncrease[v] = single ? 1 : 2;
            } else {
              chosen.filter(function (a, i) { return chosen.indexOf(a) === i; }).slice(0, 2).forEach(function (a) { inst.abilityIncrease[a] = 1; });
            }
          });
          break;
        case 'featOpt':
          change(function (c) {
            var inst = featInst(c, slot);
            var k = t.getAttribute('data-key') || t.getAttribute('data-list');
            inst[k] = t.type === 'radio' ? t.getAttribute('data-val') : v || null;
            if (k === 'spellList') {
              inst.cantrips = [];
              inst.spell1 = null;
            }
          });
          break;
        case 'featToggle':
          change(function (c) {
            var inst = featInst(c, slot);
            var list = (inst.cantrips || []).slice();
            var id = t.getAttribute('data-val');
            var max = Number(t.getAttribute('data-max')) || 2;
            var i = list.indexOf(id);
            if (i >= 0) list.splice(i, 1);
            else if (list.length < max) list.push(id);
            else notices = ['You can choose ' + max + ' cantrips here. Remove one first.'];
            inst.cantrips = list;
          });
          break;
        case 'invAdd':
          if (!v) return;
          change(function (c) {
            var list = Array.isArray(c.classOptions.invocations) ? c.classOptions.invocations.slice() : [];
            var inst = { id: v };
            var inv = Api().getInvocation(v);
            if (inv && inv.pick && inv.pick.type === 'cantrip') {
              var opts = Opt().invocationCantripOptions(doc, inv, list.length);
              if (opts.length === 1) inst.cantrip = opts[0];
            }
            list.push(inst);
            c.classOptions.invocations = list;
          });
          break;
        case 'cbName':
          change(function (c) {
            c.customBackground = c.customBackground || {};
            c.customBackground.name = v;
          });
          break;
        case 'invCantrip':
          change(function (c) {
            var list = c.classOptions.invocations || [];
            var inst = list[Number(t.getAttribute('data-idx'))];
            if (inst) inst.cantrip = v || null;
          });
          break;
        case 'featPick':
          change(function (c) {
            var inst = featInst(c, slot);
            var picks = (inst.picks || []).slice();
            var type = t.getAttribute('data-type');
            var id = t.getAttribute('data-val');
            var i = picks.findIndex(function (p) { return p.type === type && p.id === id; });
            if (i >= 0) picks.splice(i, 1);
            else if (picks.length < 3) picks.push({ type: type, id: id });
            else notices = ['Skilled gives three proficiencies. Remove one first.'];
            inst.picks = picks;
          });
          break;
        case 'portrait':
          var file = t.files && t.files[0];
          if (!file) return;
          var errEl = body.querySelector('.portrait-error');
          Store().compressPortrait(file).then(function (url) {
            var res = Store().setPortrait(doc, url);
            if (!res.ok) throw new Error(res.message);
            persist();
            render(true);
          }).catch(function (err) {
            if (errEl) {
              errEl.textContent = err.message;
              errEl.hidden = false;
            }
          });
          break;
        default:
      }
    }

    function onInput(e) {
      var t = e.target;
      if (t.id === 'foggie-input' && foggie) {
        foggie.text = t.value;
        var count = body.querySelector('.wizard-foggie-count');
        if (count) count.textContent = t.value.length + ' / ' + global.FogCharacterFoggie.MAX_DESCRIPTION;
        return;
      }
      if (t.classList.contains('spell-filter')) {
        var q = t.value.trim().toLowerCase();
        body.querySelectorAll('.spell-pick-item').forEach(function (item) {
          item.hidden = q && item.getAttribute('data-filter-text').indexOf(q) < 0;
        });
        return;
      }
      if (t.hasAttribute('data-narr') && t.tagName !== 'SELECT') {
        doc.narrative[t.getAttribute('data-narr')] = t.value;
        persistSoon();
      }
    }

    /** New draft only: switch to another rules edition. Rules choices start over; the level and the story stay. */
    function switchEdition(next, btn) {
      var E = global.FogEditions;
      if (!E || mode !== 'create' || (doc.meta && doc.meta.campaignLink)) return;
      next = E.normalize(next);
      if (next === E.ofCharacter(doc) || (!E.isAvailable(next) && next !== E.ofCharacter(stored))) return;
      ask({ title: 'Switch to the ' + E.label(next) + '?', message: 'Your rules choices (class, background, abilities and so on) are cleared. The level, name and story are kept.', confirmLabel: 'Switch rules' }).then(function (sure) {
        if (sure) applyEdition(next, btn);
      });
    }

    function applyEdition(next, btn) {
      var E = global.FogEditions;
      if (btn) btn.setAttribute('aria-busy', 'true');
      E.load(next).then(function (ok) {
        if (btn) btn.removeAttribute('aria-busy');
        if (!ok) {
          showErrors([{ message: 'The ' + E.label(next) + ' could not be loaded. Check your connection and try again.' }]);
          return;
        }
        clearTimeout(saveTimer);
        saveTimer = null;
        var level = doc.choices.level || 1;
        E.use(next);
        doc.rules = Object.assign({}, doc.rules, { edition: next, sourceId: next === '5e-2014' ? 'srd-5.1' : 'srd-5.2.1' });
        doc.choices = Opt().defaultChoices();
        doc.choices.level = level;
        doc.wizard = { currentStepId: steps[current], completedStepIds: [] };
        persist();
        // Start the creator again so every step uses the new edition's rules.
        global.FogDashboardRouter.navigateTo('#characters/new/' + doc.id, true);
      });
    }

    function saveCharacter() {
      clearTimeout(saveTimer);
      var errors = Val().validateComplete(doc);
      if (errors.length) {
        render(true);
        return;
      }
      var res;
      if (mode === 'levelup') {
        var cur = Store().get(stored.id);
        if (!cur || cur.editDraft || (cur.choices.level || 1) !== levelUpBase.choices.level) {
          showErrors([{ message: 'This character changed in another tab. Reopen Level Up from the character sheet.' }]);
          return;
        }
        cur.choices = doc.choices;
        if (global.FogHomebrewRules) global.FogHomebrewRules.capture(cur);
        res = Store().save(cur);
      } else if (mode === 'edit') {
        var latest = Store().get(stored.id);
        latest.choices = doc.choices;
        latest.narrative = doc.narrative;
        if (global.FogHomebrewRules) global.FogHomebrewRules.capture(latest);
        delete latest.editDraft;
        delete latest.migrationNotice;
        latest.status = 'complete';
        res = Store().save(latest);
      } else {
        doc.status = 'complete';
        delete doc.migrationNotice;
        doc.wizard.completedStepIds = steps.slice();
        if (global.FogHomebrewRules) global.FogHomebrewRules.capture(doc);
        res = Store().save(doc);
      }
      if (!res.ok) {
        if (mode !== 'edit') doc.status = 'draft';
        showErrors([{ message: res.message }]);
        return;
      }
      if (global.FogNotifications) {
        global.FogNotifications.add({
          kind: 'character',
          title: mode === 'levelup' ? (doc.narrative.name || 'Your character') + ' reached level ' + doc.choices.level
            : (mode === 'edit' ? 'Character updated: ' : 'Character created: ') + (doc.narrative.name || 'Unnamed character'),
          link: '#characters/' + stored.id,
        });
      }
      // Built for a campaign seat (by the player or by the DM): send it to the campaign, then go back there.
      var link = res.doc.meta && res.doc.meta.campaignLink;
      if (link && mode !== 'edit' && global.FogCampaignStore) {
        showErrors([{ message: 'Saved. Sending the character to "' + link.campaignName + '"…' }]);
        global.FogCampaignStore.setCharacter(link.campaignId, link.userId, res.doc).then(function (r) {
          if (!r.ok) {
            showErrors([{ message: 'The character was saved in your Characters, but couldn\'t be added to the campaign: ' + r.message + ' You can choose it in the campaign\'s Characters section.' }]);
            return;
          }
          delete res.doc.meta.campaignLink;
          Store().save(res.doc);
          global.location.href = 'campaign.html?c=' + encodeURIComponent(link.campaignId) + '#characters';
        });
        return;
      }
      global.FogDashboardRouter.navigateTo('#characters/' + stored.id);
    }

    btnBack.addEventListener('click', function () { goTo(current - 1); });
    btnNext.addEventListener('click', function () {
      var errs = Val().validateStep(doc, steps[current]);
      if (errs.length) {
        showErrors(errs);
        errorsEl.scrollIntoView({ block: 'nearest' });
        return;
      }
      goTo(current + 1);
    });
    tipsToggle.addEventListener('change', function () {
      tips = tipsToggle.checked;
      writeTips(tips);
      root.classList.toggle('tips-off', !tips);
      render(true);
    });
    root.addEventListener('click', onClick);
    root.addEventListener('change', onChange);
    root.addEventListener('input', onInput);
    root.addEventListener('keydown', function (e) {
      // Ctrl/Cmd + Enter sends the message to Foggie
      if (e.target.id === 'foggie-input' && e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
        e.preventDefault();
        foggieSend(false);
      }
    });

    // Opened from "Create with Foggie" on the Characters page: start in the Foggie panel (once).
    var startWithFoggie = mode === 'create' && doc.wizard && doc.wizard.openFoggie;
    if (startWithFoggie) delete doc.wizard.openFoggie;
    persist();
    render(false);
    if (startWithFoggie) openFoggie();

    return function cleanup() {
      alive = false;
      if (saveTimer) {
        clearTimeout(saveTimer);
        persist();
      }
      if (aiCleanup) aiCleanup();
      tipsOff();
    };
  }

  /**
   * Makes the character's own rules edition the active one before the creator renders (the 2014 rules load on demand).
   * Each character page sets the edition it needs; nothing is restored on leaving.
   */
  /** Runs the creator once the signed-in user's homebrew races, classes and backgrounds are in the active rules. */
  function withHomebrew(stored, ed, run) {
    var HB = global.FogHomebrewRules;
    var E = global.FogEditions;
    if (!HB) return run();
    var gone = false;
    var inner = null;
    HB.loadLibrary().then(function () {
      if (gone) return;
      if (E && ed) E.use(ed);
      HB.ensure(stored);
      inner = run();
    });
    return function cleanup() {
      gone = true;
      if (typeof inner === 'function') inner();
    };
  }

  function startInEdition(container, params, mode) {
    var E = global.FogEditions;
    var stored = null;
    try { stored = Store().get(mode === 'create' ? params.draftId : params.id); } catch (e) { stored = null; }
    if (!E || !stored) return withHomebrew(stored, null, function () { return start(container, params, mode); });
    var ed = E.ofCharacter(stored);
    if (E.rulesFor(ed)) {
      E.use(ed);
      return withHomebrew(stored, ed, function () { return start(container, params, mode); });
    }
    var root = container.querySelector('#character-wizard-root');
    var body = root && root.querySelector('#wizard-step-body');
    if (body) body.innerHTML = '<p class="wizard-loading" role="status">Loading the ' + esc(E.label(ed)) + '…</p>';
    var gone = false;
    var inner = null;
    E.load(ed).then(function (ok) {
      if (gone) return;
      if (!ok || !E.use(ed)) {
        root.innerHTML = '<div class="page-error-panel"><h2>Could not load the rules</h2><p>The ' + esc(E.label(ed)) + ' this character uses could not be loaded. Check your connection and try again.</p>' +
          '<button type="button" class="btn btn-primary" data-act="retry">Try again</button> <button type="button" class="btn btn-secondary" data-act="exit">Back to Characters</button></div>';
        root.querySelector('[data-act="retry"]').addEventListener('click', function () { global.FogDashboardRouter.navigateTo(global.location.hash, true); });
        root.querySelector('[data-act="exit"]').addEventListener('click', function () { global.FogDashboardRouter.navigateTo('#characters'); });
        return;
      }
      inner = withHomebrew(stored, ed, function () { return start(container, params, mode); });
    });
    return function cleanup() {
      gone = true;
      if (typeof inner === 'function') inner();
    };
  }

  global.FogPageInits = global.FogPageInits || {};
  global.FogPageInits.characterCreate = function (container, params) { return startInEdition(container, params, 'create'); };
  global.FogPageInits.characterEdit = function (container, params) { return startInEdition(container, params, 'edit'); };
  global.FogPageInits.characterLevelUp = function (container, params) { return startInEdition(container, params, 'levelup'); };
})(window);
