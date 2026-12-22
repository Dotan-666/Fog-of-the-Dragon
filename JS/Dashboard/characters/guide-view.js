/**
 * Renders the Character Guide (FogCharacterGuide.build) for the creator's last step and the sheet tab.
 * Always rebuilt from the character's current data, so it never goes stale after an edit.
 */
(function (global) {
  'use strict';

  var esc = function (s) { return global.FogCharacterUI.escapeHtml(s); };
  var tip = function (k, l) { return global.FogTips ? global.FogTips.button(k, l) : ''; };

  var STATUS_LABEL = { now: 'Ready now', option: 'Available now with a different choice', future: 'Future levels', situational: 'Situational' };

  function list(items, cls) {
    if (!items || !items.length) return '<p class="guide-empty">Nothing to add here yet.</p>';
    return '<ul class="' + (cls || 'guide-list') + '">' + items.map(function (t) { return '<li>' + esc(t) + '</li>'; }).join('') + '</ul>';
  }

  var SECTIONS = [
    ['who', 'Who'], ['abilities', 'Abilities'], ['howToPlay', 'How to play'],
    ['combos', 'Combos'], ['strengths', 'Strengths'], ['progression', 'Progression'],
  ];
  var COLLAPSE_KEY = 'fog_guide_collapsed';

  function readCollapsed() {
    try {
      var v = JSON.parse(global.localStorage.getItem(COLLAPSE_KEY) || '[]');
      return Array.isArray(v) ? v : [];
    } catch (e) {
      return [];
    }
  }

  function writeCollapsed(list) {
    try { global.localStorage.setItem(COLLAPSE_KEY, JSON.stringify(list)); } catch (e) { /* preference only */ }
  }

  /** A collapsible section: the header is a real button (aria-expanded); the "?" sits beside it. */
  function section(id, n, title, body, tipKey) {
    var closed = readCollapsed().indexOf(id) >= 0;
    return '<section class="guide-section' + (closed ? ' is-collapsed' : '') + '" id="guide-' + id + '" aria-labelledby="guide-h-' + id + '">' +
      '<h3 class="guide-section-title" id="guide-h-' + id + '">' +
      '<button type="button" class="guide-toggle" data-guide-toggle="' + id + '" aria-expanded="' + (!closed) + '" aria-controls="guide-b-' + id + '">' +
      '<span class="guide-num">' + n + '</span> ' + esc(title) + '<span class="guide-chevron" aria-hidden="true"></span></button>' +
      (tipKey ? tip(tipKey, title) : '') + '</h3>' +
      '<div class="guide-section-body" id="guide-b-' + id + '"' + (closed ? ' hidden' : '') + '>' +
      '<div class="guide-ai-slot" data-ai-section="' + id + '"></div>' + body + '</div></section>';
  }

  function toolbar() {
    return '<nav class="guide-toolbar" aria-label="Character Guide sections">' +
      '<span class="guide-toolbar-label">Jump to:</span>' +
      SECTIONS.map(function (s, i) { return '<button type="button" class="guide-jump" data-guide-jump="' + s[0] + '">' + (i + 1) + '. ' + esc(s[1]) + '</button>'; }).join('') +
      '<span class="guide-toolbar-actions"><button type="button" class="guide-jump" data-guide-all="collapse">Collapse all</button>' +
      '<button type="button" class="guide-jump" data-guide-all="expand">Expand all</button></span></nav>';
  }

  function comboCard(c) {
    return '<article class="guide-combo is-' + c.status + '">' +
      '<h4>' + esc(c.title) + (c.status === 'future' ? ' <span class="guide-badge">Level ' + c.level + '</span>' : '') + '</h4>' +
      '<p>' + esc(c.why) + '</p><p class="guide-how"><strong>How:</strong> ' + esc(c.how) + '</p>' +
      (c.note ? '<p class="guide-note">' + esc(c.note) + '</p>' : '') +
      (c.missing && c.missing.length ? '<p class="guide-missing"><strong>' + (c.status === 'future' ? 'Needs' : 'Choose') + ':</strong> ' + esc(c.missing.join('; ')) + '</p>' : '') +
      '</article>';
  }

  function render(doc, derived) {
    var g = global.FogCharacterGuide.build(doc, derived);
    var id = g.identity;
    var html = '<div class="character-guide" data-guide-hash="' + esc(g.hash) + '">';
    html += '<p class="guide-intro">This guide is generated from your character\'s actual choices and the ' + esc(global.FogEditions ? global.FogEditions.short(global.FogEditions.ofCharacter(doc)) : '5e 2024') + ' rules. It updates whenever you edit the character. Click a section title to fold it away.</p>';
    html += toolbar();
    if (global.FogGuideAI && global.FogGuideAI.enabled()) {
      html += '<div class="guide-ai-panel"><button type="button" class="btn btn-secondary btn-sm" data-guide-ai>Explain in plain words (AI)</button>' +
        '<p class="guide-ai-status" role="status" aria-live="polite"></p></div>';
    }

    // 1. Who is this character?
    html += section('who', 1, 'Who Is This Character?',
      '<p class="guide-headline">' + esc(id.headline) + '</p>' +
      id.paragraphs.map(function (p) { return '<p>' + esc(p) + '</p>'; }).join('') +
      (id.roles.length ? '<p class="guide-roles">' + id.roles.map(function (r) { return '<span class="guide-chip">' + esc(r) + '</span>'; }).join('') + '</p>' : '') +
      '<dl class="guide-facts">' + id.facts.map(function (f) { return '<div><dt>' + esc(f.label) + ' ' + tip(f.tip, f.label) + '</dt><dd>' + esc(f.value) + '</dd></div>'; }).join('') + '</dl>' +
      (id.personal.length ? list(id.personal) : ''), 'class');

    // 2. Abilities
    html += section('abilities', 2, 'Understanding Your Abilities',
      '<div class="guide-abilities">' + g.abilities.map(function (a) {
        return '<article class="guide-ability"><h4>' + esc(a.name) + (a.tip ? ' ' + tip(a.tip, a.name) : '') + '</h4>' +
          '<p class="guide-meta"><span>' + esc(a.source) + '</span><span>' + esc(a.actionType) + '</span>' +
          (a.recharge ? '<span>' + esc(a.recharge) + '</span>' : '') + (a.resource ? '<span>Now: ' + esc(a.resource) + '</span>' : '') + '</p>' +
          '<p>' + esc(a.what) + '</p>' +
          (a.limits.length ? '<p class="guide-limits"><strong>Limits:</strong> ' + esc(a.limits.join(' ')) + '</p>' : '') + '</article>';
      }).join('') + '</div><p class="guide-note">"What it does" and "Limits" quote the official text of each feature.</p>', 'features');

    // 3. How to play
    var h = g.howToPlay;
    html += section('howToPlay', 3, 'How to Play',
      '<div class="guide-columns"><div><h4>In combat ' + tip('actions', 'Actions on your turn') + '</h4>' + list(h.combat) + '</div>' +
      '<div><h4>Outside combat ' + tip('skills', 'Skills') + '</h4>' + list(h.outside) + '</div></div>' +
      '<h4>Priorities</h4>' + list(h.priorities) +
      '<h4>Common beginner mistakes</h4>' + list(h.mistakes, 'guide-list guide-warn'), null);

    // 4. Combos
    var co = g.combos;
    var groups = ['now', 'situational', 'option', 'future'].filter(function (k) { return co[k].length; });
    html += section('combos', 4, 'Recommended Combos and Synergies',
      (groups.length ? groups.map(function (k) {
        return '<h4 class="guide-combo-group">' + esc(STATUS_LABEL[k]) + '</h4><div class="guide-combos">' + co[k].map(comboCard).join('') + '</div>';
      }).join('') : '<p class="guide-empty">No catalogued combinations apply to this character yet.</p>') +
      '<p class="guide-note">Only combinations that are legal for this character\'s class are shown; each lists what it needs.</p>', null);

    // 5. Strengths and weaknesses
    var s = g.strengths;
    html += section('strengths', 5, 'Strengths and Weaknesses',
      '<div class="guide-columns"><div><h4>Strengths</h4>' + list(s.strengths, 'guide-list guide-good') + '</div>' +
      '<div><h4>Weaknesses</h4>' + list(s.weaknesses, 'guide-list guide-warn') + '</div></div>' +
      '<h4>Party roles</h4><p class="guide-roles">' + s.roles.map(function (r) { return '<span class="guide-chip">' + esc(r) + '</span>'; }).join('') + '</p>', null);

    // 6. Level progression
    html += section('progression', 6, 'Level Progression',
      g.progression.length ? '<ol class="guide-progression">' + g.progression.map(function (p, i) {
        return '<li class="' + (i < 3 ? 'is-near' : '') + '"><strong>Level ' + p.level + '</strong> <span class="guide-hp">' + esc(p.hp) + '</span>' +
          (p.gains.length ? '<span class="guide-gains">' + esc(p.gains.join(' · ')) + '</span>' : '<span class="guide-gains guide-muted">More Hit Points</span>') + '</li>';
      }).join('') + '</ol>' : '<p class="guide-empty">Level 20 is the highest level.</p>', 'level');

    html += '<p class="guide-source">' + esc(g.sources) + '</p></div>';
    return { html: html, guide: g };
  }

  /** Section folding, "Jump to" and Collapse/Expand all. Returns a cleanup function. */
  function bindSections(container) {
    function setOpen(id, open) {
      var sec = container.querySelector('#guide-' + id);
      if (!sec) return;
      sec.classList.toggle('is-collapsed', !open);
      sec.querySelector('.guide-section-body').hidden = !open;
      sec.querySelector('[data-guide-toggle]').setAttribute('aria-expanded', String(open));
    }
    function save() {
      writeCollapsed(SECTIONS.map(function (s) { return s[0]; }).filter(function (id) {
        var sec = container.querySelector('#guide-' + id);
        return sec && sec.classList.contains('is-collapsed');
      }));
    }
    function onClick(e) {
      var t = e.target.closest('[data-guide-toggle], [data-guide-jump], [data-guide-all]');
      if (!t || !container.contains(t)) return;
      if (t.hasAttribute('data-guide-toggle')) {
        var id = t.getAttribute('data-guide-toggle');
        setOpen(id, t.getAttribute('aria-expanded') !== 'true');
        save();
      } else if (t.hasAttribute('data-guide-jump')) {
        var target = t.getAttribute('data-guide-jump');
        setOpen(target, true);
        save();
        var sec = container.querySelector('#guide-' + target);
        if (sec) {
          sec.scrollIntoView({ behavior: 'smooth', block: 'start' });
          sec.querySelector('[data-guide-toggle]').focus({ preventScroll: true });
        }
      } else {
        var open = t.getAttribute('data-guide-all') === 'expand';
        SECTIONS.forEach(function (s) { setOpen(s[0], open); });
        save();
      }
    }
    container.addEventListener('click', onClick);
    return function () { container.removeEventListener('click', onClick); };
  }

  /** Wire the guide's controls (folding, jump links, optional AI). Returns a cleanup function. */
  function bindAi(container, doc, derived, guide) {
    var offSections = container ? bindSections(container) : function () {};
    var off = bindAiButton(container, doc, derived, guide);
    return function () {
      offSections();
      off();
    };
  }

  function bindAiButton(container, doc, derived, guide) {
    var btn = container && container.querySelector('[data-guide-ai]');
    if (!btn || !global.FogGuideAI) return function () {};
    var status = container.querySelector('.guide-ai-status');
    var alive = true;
    function show(res) {
      container.querySelectorAll('.guide-ai-slot').forEach(function (slot) { slot.innerHTML = ''; });
      res.sections.forEach(function (s) {
        var slot = container.querySelector('[data-ai-section="' + s.id + '"]');
        if (slot) slot.innerHTML = '<div class="guide-ai-text"><span class="guide-ai-label">AI explanation (checked against the rules data)</span>' + s.paragraphs.map(function (p) { return '<p>' + esc(p) + '</p>'; }).join('') + '</div>';
      });
      status.textContent = (res.cached ? 'Showing saved AI explanation. ' : '') + (res.dropped ? res.dropped + ' AI sentence(s) were removed because they mentioned rules or numbers not in your character\'s data.' : 'AI text passed the rules check.');
    }
    var cached = global.FogGuideAI.readCache(doc.id, guide.hash);
    if (cached) show(Object.assign({ cached: true }, cached));
    function onClick() {
      btn.disabled = true;
      status.textContent = 'Asking the AI…';
      global.FogGuideAI.request(doc, guide, derived).then(function (res) {
        if (alive) show(res);
      }).catch(function (e) {
        if (alive) status.textContent = e.message;
      }).then(function () {
        if (alive) btn.disabled = false;
      });
    }
    btn.addEventListener('click', onClick);
    return function () {
      alive = false;
      btn.removeEventListener('click', onClick);
    };
  }

  // ---------------------------------------------------------------------------------------------------------------
  // "What can I do on my turn?": a compact, phone-friendly reference sorted by how each thing is used (Action, Bonus
  // Action, Reaction), with the numbers already worked out. Everything comes from the derived character
  // (FogDeriveCharacter), the rules data (FogRulesApi) and the guide's feature list (FogCharacterGuide.build, which
  // reads each feature's official text to tell how it is used). Each line opens to the full rules text.
  // ---------------------------------------------------------------------------------------------------------------
  var turnSeq = 0;
  var STANDARD_ACTIONS = ['dash', 'disengage', 'dodge', 'help', 'hide', 'influence', 'ready', 'search', 'study', 'utilize'];


  function sg(n) { return global.FogCharacterUI.signed(n); }
  function rules() { return global.FogRulesApi; }
  function rulesText(t) { return global.FogCharacterUI.rulesText(t); }

  function weaponRange(a) {
    var props = a.properties || [];
    var r = props.join(' ').match(/Range (\d+)\/(\d+)/);
    if (r) return (props.some(function (p) { return /^Thrown/.test(p); }) ? '5 ft. or ' : '') + r[1] + '/' + r[2] + ' ft.';
    return props.indexOf('Reach') >= 0 ? '10 ft.' : '5 ft.';
  }
  function isRanged(a) { return (a.properties || []).some(function (p) { return /^Ammunition/.test(p); }); }

  function castUse(sp) {
    var t = String(sp.castingTime || '');
    if (/^Bonus Action/.test(t)) return 'bonus';
    if (/^Reaction/.test(t)) return 'reaction';
    if (/^Action/.test(t)) return 'action';
    return 'other';
  }
  function castShort(sp) {
    var u = castUse(sp);
    if (u === 'action') return 'Action';
    if (u === 'bonus') return 'Bonus action';
    if (u === 'reaction') return 'Reaction';
    return String(sp.castingTime || '').replace(/ or Ritual$/, '');
  }
  function shortRange(r) { return String(r || '').replace(/(\d+)[ -]feet/g, '$1 ft.').replace(/(\d+)[ -]foot/g, '$1-ft.'); }

  /** Cantrip damage at the character's level, read from the spell's own "increases … at levels 5 (2d10) …" text. */
  function cantripDice(sp, level, dice) {
    var steps = [];
    String(sp.higherLevels || '').replace(/(\d+) \((\d+d\d+)\)/g, function (m, l, d) { steps.push([Number(l), d]); return m; });
    steps.forEach(function (s) { if (level >= s[0]) dice = s[1]; });
    return dice;
  }
  /** The spell's main numbers from its rules text: damage dice and type, or healing. */
  function spellEffect(sp, level, mod) {
    var text = String(sp.description || '');
    var dm = text.match(/(\d+d\d+(?:\s*\+\s*\d+)?) (Acid|Bludgeoning|Cold|Fire|Force|Lightning|Necrotic|Piercing|Poison|Psychic|Radiant|Slashing|Thunder) damage/);
    if (dm) return (sp.level === 0 ? cantripDice(sp, level, dm[1]) : dm[1]) + ' ' + dm[2];
    var hm = text.match(/regains? (?:a number of )?Hit Points equal to (\d+d\d+)( plus your spellcasting ability modifier)?/);
    if (hm) return 'Heals ' + hm[1] + (hm[2] && mod != null ? (mod < 0 ? ' - ' + Math.abs(mod) : ' + ' + mod) : '');
    return null;
  }

  function nums(list) {
    list = list.filter(Boolean);
    return list.length ? '<span class="tg-nums">' + list.map(function (n) { return '<span>' + esc(n) + '</span>'; }).join('<span class="tg-dot" aria-hidden="true">·</span>') + '</span>' : '';
  }
  function item(name, numbers, bodyHtml, tag) {
    return '<li><details class="tg-item"><summary><span class="tg-name">' + esc(name) + (tag ? ' <span class="tg-tag">' + esc(tag) + '</span>' : '') + '</span>' +
      nums(numbers) + '</summary><div class="tg-text">' + (bodyHtml || '<p class="tg-muted">No further rules text.</p>') + '</div></details></li>';
  }
  function group(title, items) { return items.length ? '<h4 class="tg-group-title">' + esc(title) + '</h4><ul class="tg-list">' + items.join('') + '</ul>' : ''; }

  function renderTurn(doc, d, opts) {
    opts = opts || {};
    var n = ++turnSeq;
    var level = (doc.choices && doc.choices.level) || 1;
    var sc = d.spellcasting;
    var buckets = { action: [], bonus: [], reaction: [], other: [] };

    // ---- Attacks
    var attacks = (d.attacks || []).map(function (a) {
      var body = (a.properties && a.properties.length ? '<p><strong>Properties:</strong> ' + esc(a.properties.join(', ')) + '</p>' : '') +
        (a.mastery ? '<p><strong>' + esc(a.mastery) + ' (mastery).</strong> ' + esc(rules().rules().masteryProperties[a.mastery] || '') + '</p>' : '') +
        (a.notes ? '<p>' + esc(a.notes) + '</p>' : '');
      return item(a.name, [sg(a.attackBonus) + ' to hit', a.damage, weaponRange(a)], body, a.proficient ? '' : 'not proficient');
    });
    if (d.breathWeapon) {
      var bw = d.breathWeapon;
      attacks.push(item(bw.name, ['DC ' + bw.dc + ' ' + bw.abilityName.slice(0, 3) + ' save', bw.dice + ' ' + bw.damageType, bw.uses],
        '<p><strong>Area:</strong> ' + esc(bw.area) + '.</p><p><strong>When:</strong> ' + esc(bw.timing) + '.</p><p>Half damage on a successful save.</p>'));
    }

    // ---- Features, sorted by how they are used (the guide reads that from each feature's official text)
    var full = {};
    (d.features || []).forEach(function (f) { if (f.description && !full[f.name]) full[f.name] = f.description; });
    (d.invocations || []).forEach(function (i) { full[i.name] = i.description; });
    (d.metamagic || []).forEach(function (m) { full[m.name] = m.description; });
    var feats = [];
    try { feats = global.FogCharacterGuide ? global.FogCharacterGuide.build(doc, d).abilities : []; } catch (e) { feats = []; }
    var featureItems = { action: [], bonus: [], reaction: [], other: [] };
    feats.forEach(function (a) {
      var use = a.actionType === 'Bonus Action' ? 'bonus' : a.actionType === 'Reaction' ? 'reaction'
        : (a.actionType === 'Action (Magic)' || a.actionType === 'Part of the Attack action') ? 'action' : 'other';
      var info = [use === 'other' ? (a.actionType === 'Always on' ? null : a.actionType) : (a.actionType === 'Part of the Attack action' ? 'With the Attack action' : null),
        a.resource ? 'Now: ' + a.resource : null, a.recharge ? a.recharge.replace(/^Recharges on a /, 'Back on a ') : null];
      featureItems[use].push(item(a.name, info, rulesText(full[a.name] || a.what) + '<p class="tg-muted">' + esc(a.source) + '</p>'));
    });

    // ---- Spells (every spell the character can cast now)
    var spellIds = [];
    var spellInfo = {};
    function addSpell(id, info) { if (!id || spellInfo[id] || !rules().getSpell(id)) return; spellIds.push(id); spellInfo[id] = info; }
    if (sc) {
      var mod = sc.abilityMod != null ? sc.abilityMod : (d.abilities[sc.ability] || {}).modifier;
      (sc.cantrips || []).forEach(function (id) { addSpell(id, { dc: sc.saveDC, atk: sc.attackBonus, mod: mod }); });
      (sc.prepared || []).concat(sc.alwaysPrepared || []).forEach(function (id) {
        addSpell(id, { dc: sc.saveDC, atk: sc.attackBonus, mod: mod, tag: (sc.alwaysPrepared || []).indexOf(id) >= 0 && (sc.prepared || []).indexOf(id) < 0 ? 'always prepared' : '' });
      });
      (sc.arcanum || []).forEach(function (a) { addSpell(a.spellId, { dc: sc.saveDC, atk: sc.attackBonus, mod: mod, tag: 'once per Long Rest, no slot' }); });
    }
    (d.otherSpells || []).forEach(function (o) {
      addSpell(o.spellId, { dc: o.saveDC != null ? o.saveDC : sc && sc.saveDC, atk: o.attackBonus != null ? o.attackBonus : sc && sc.attackBonus, mod: o.ability ? d.abilities[o.ability].modifier : null, tag: o.source });
    });
    function spellNums(sp, info, withTime) {
      return [withTime ? castShort(sp) : null, shortRange(sp.range),
        sp.attackRoll && info.atk != null ? sg(info.atk) + ' to hit' : null,
        sp.savingThrow && info.dc != null ? 'DC ' + info.dc + ' ' + String(sp.savingThrow).slice(0, 3) + ' save' : null,
        spellEffect(sp, level, info.mod), sp.concentration ? 'Concentration' : null, sp.ritual ? 'Ritual' : null];
    }
    function spellBody(sp, id) {
      var link = opts.spellHref ? opts.spellHref(id) : null;
      return global.FogCharacterUI.spellMeta(sp) + rulesText(sp.description) +
        (sp.higherLevels ? '<p><em>' + esc(sp.higherLevels) + '</em></p>' : '') +
        (link ? '<p><a class="tg-link" href="' + esc(link) + '">Open the spell page</a></p>' : '');
    }
    function spellTag(sp, info) { return [sp.level ? 'level ' + sp.level : 'cantrip', info.tag].filter(Boolean).join(', '); }
    var spellsByUse = { action: [], bonus: [], reaction: [], other: [] };
    spellIds.forEach(function (id) {
      var sp = rules().getSpell(id);
      spellsByUse[castUse(sp)].push({ sp: sp, id: id });
    });
    function spellItems(list, withTime) {
      return list.slice().sort(function (a, b) { return (a.sp.level - b.sp.level) || a.sp.name.localeCompare(b.sp.name); })
        .map(function (x) { return item(x.sp.name, spellNums(x.sp, spellInfo[x.id], withTime), spellBody(x.sp, x.id), spellTag(x.sp, spellInfo[x.id])); });
    }

    // ---- Things everyone can do
    var std = [];
    if (rules().getGlossary) {
      STANDARD_ACTIONS.forEach(function (id) { var gl = rules().getGlossary(id); if (gl && gl.tag === 'Action') std.push(item(gl.name, [], rulesText(gl.text))); });
    }
    var melee = (d.attacks || []).filter(function (a) { return !isRanged(a); }).sort(function (a, b) { return b.attackBonus - a.attackBonus; })[0];
    var oa = rules().getGlossary ? rules().getGlossary('opportunity-attacks') : null;
    var oppItem = item('Opportunity Attack', melee ? [melee.name, sg(melee.attackBonus) + ' to hit', melee.damage] : [],
      oa ? rulesText(oa.text) : '<p>When a creature you can see leaves your reach, you can use your Reaction to make one melee attack against it.</p>');
    var lightRule = rules().rules().weaponRules && rules().rules().weaponRules.properties ? rules().rules().weaponRules.properties.Light : null;
    var light = (d.attacks || []).filter(function (a) { var w = a.weaponId && rules().getWeapon(a.weaponId); return w && w.light; });
    // It needs two different Light weapons (or two of the same one), one in each hand.
    var pairs = light.length >= 2 || light.some(function (a) { return (d.inventory || []).some(function (i) { return i.weaponId === a.weaponId && i.count > 1; }); });
    var lightItem = lightRule && pairs ? item('Extra attack with a Light weapon', [light.map(function (a) { var w = rules().getWeapon(a.weaponId); return a.name + ' ' + sg(a.attackBonus) + ', ' + w.damage + ' ' + w.damageType; }).join('; ')],
      '<p>' + esc(lightRule) + '</p>', 'after the Attack action') : '';

    // ---- Panels
    var speed = d.combat && d.combat.speed;
    var panels = [];
    panels.push(['actions', 'Actions', attacks.length + featureItems.action.length + spellsByUse.action.length,
      '<p class="tg-hint">On your turn: move up to ' + esc(speed) + ' ft. and take <strong>one</strong> action.</p>' +
      group('Attacks (the Attack action)', attacks) + group('Features', featureItems.action) + group('Spells', spellItems(spellsByUse.action)) +
      (std.length ? '<details class="tg-more"><summary>Other actions anyone can take</summary><ul class="tg-list">' + std.join('') + '</ul></details>' : '')]);
    var bonusItems = featureItems.bonus.concat(spellItems(spellsByUse.bonus)).concat(lightItem ? [lightItem] : []);
    panels.push(['bonus', 'Bonus', bonusItems.length,
      '<p class="tg-hint">At most <strong>one</strong> Bonus Action per turn, and only if something below gives you one.</p>' +
      (bonusItems.length ? '<ul class="tg-list">' + bonusItems.join('') + '</ul>' : '<p class="tg-empty">Nothing gives this character a Bonus Action yet.</p>')]);
    var reactItems = [oppItem].concat(featureItems.reaction, spellItems(spellsByUse.reaction));
    panels.push(['reactions', 'Reactions', reactItems.length,
      '<p class="tg-hint"><strong>One</strong> Reaction per round, even on someone else\'s turn. It comes back at the start of your turn.</p><ul class="tg-list">' + reactItems.join('') + '</ul>']);

    if (spellIds.length) {
      var slots = sc && sc.slots ? sc.slots.map(function (c, i) { return c ? '<span class="tg-slot"><strong>' + c + '</strong> × level ' + (i + 1) + '</span>' : ''; }).join('') : '';
      var head = sc ? '<div class="tg-spellhead"><span>Save DC <strong>' + sc.saveDC + '</strong></span><span>Spell attack <strong>' + esc(sg(sc.attackBonus)) + '</strong></span>' +
        '<span>Ability <strong>' + esc(global.FogCharacterUI.abilityName ? global.FogCharacterUI.abilityName(sc.ability) : sc.ability) + '</strong></span></div>' +
        (slots ? '<p class="tg-slots-label">' + (sc.pact ? 'Pact Magic slots (all level ' + sc.pact.level + ', back on a Short or Long Rest)' : 'Spell slots (back on a Long Rest)') + '</p><div class="tg-slots">' + slots + '</div>' : '') : '';
      var byLevel = {};
      spellIds.forEach(function (id) { var sp = rules().getSpell(id); (byLevel[sp.level] = byLevel[sp.level] || []).push({ sp: sp, id: id }); });
      var lists = Object.keys(byLevel).sort(function (a, b) { return a - b; }).map(function (l) {
        return group(Number(l) === 0 ? 'Cantrips (no slot needed)' : 'Level ' + l + (sc && sc.pact ? '' : ' (uses a level ' + l + '+ slot)'), spellItems(byLevel[l], true));
      }).join('');
      var book = sc && sc.spellbook ? sc.spellbook.filter(function (id) { return !spellInfo[id] && rules().getSpell(id); }) : [];
      if (book.length) {
        lists += '<details class="tg-more"><summary>In your spellbook, not prepared today (' + book.length + ')</summary><ul class="tg-list">' + book.map(function (id) {
          var sp = rules().getSpell(id);
          return item(sp.name, [castShort(sp), shortRange(sp.range), sp.ritual ? 'Ritual' : null], spellBody(sp, id), 'level ' + sp.level);
        }).join('') + '</ul></details>';
      }
      panels.push(['spells', 'Spells', spellIds.length, head + lists]);
    }

    var resources = (d.classResources || []).map(function (r) { return '<span class="tg-res">' + esc(r.label) + ' <strong>' + esc(r.value) + '</strong></span>'; }).join('');
    panels.push(['features', 'Features', featureItems.other.length,
      (resources ? '<div class="tg-resources">' + resources + '</div>' : '') +
      '<p class="tg-hint">Always working, or used when its text says. Features you use with an Action, Bonus Action or Reaction are on those tabs.</p>' +
      (featureItems.other.length ? '<ul class="tg-list">' + featureItems.other.join('') + '</ul>' : '<p class="tg-empty">No other features.</p>')]);

    var abil = rules().rules().abilities || Object.keys(d.abilities || {});
    var aname = function (ab) { return global.FogCharacterUI.abilityName ? global.FogCharacterUI.abilityName(ab) : ab.toUpperCase(); };
    panels.push(['rolls', 'Rolls', null,
      '<p class="tg-hint">When the DM asks for a check or a saving throw, roll a d20 and add the number.</p>' +
      '<div class="tg-abilities">' + abil.map(function (ab) { var a = d.abilities[ab]; return '<div><span>' + esc(ab.toUpperCase()) + '</span><strong>' + esc(sg(a.modifier)) + '</strong><em>' + esc(a.score) + '</em></div>'; }).join('') + '</div>' +
      '<h4 class="tg-group-title">Saving throws</h4><ul class="tg-rolls">' + abil.map(function (ab) { var s = d.savingThrows[ab]; return '<li class="' + (s.proficient ? 'is-prof' : '') + '"><span>' + esc(aname(ab)) + (s.proficient ? ' <small>proficient</small>' : '') + '</span><strong>' + esc(sg(s.modifier)) + '</strong></li>'; }).join('') + '</ul>' +
      '<h4 class="tg-group-title">Skills</h4><ul class="tg-rolls">' + Object.keys(d.skills || {}).map(function (id) { var s = d.skills[id]; return '<li class="' + (s.proficient || s.expertise ? 'is-prof' : '') + '"><span>' + esc(s.name) + (s.expertise ? ' <small>expertise</small>' : s.proficient ? ' <small>proficient</small>' : '') + '</span><strong>' + esc(sg(s.modifier)) + '</strong></li>'; }).join('') + '</ul>' +
      '<p class="tg-muted">Passive Perception ' + esc(d.passivePerception) + (d.combat && d.combat.darkvision ? ' · Darkvision ' + esc(d.combat.darkvision) + ' ft.' : '') + '</p>']);

    var active = 'actions'; // always opens on what you can do with your action
    var html = '<div class="turn-guide" data-turn-guide>' +
      '<dl class="tg-stats"><div><dt>HP</dt><dd>' + esc(d.combat.hpMax != null ? d.combat.hpMax : '—') + '</dd></div><div><dt>AC</dt><dd>' + esc(d.combat.ac) + '</dd></div>' +
      '<div><dt>Speed</dt><dd>' + esc(speed) + ' ft.</dd></div><div><dt>Initiative</dt><dd>' + esc(sg(d.combat.initiative)) + '</dd></div>' +
      '<div><dt>Proficiency</dt><dd>' + esc(sg(d.proficiencyBonus)) + '</dd></div>' +
      (sc ? '<div><dt>Spell DC</dt><dd>' + esc(sc.saveDC) + '</dd></div>' : '<div><dt>Passive Perc.</dt><dd>' + esc(d.passivePerception) + '</dd></div>') + '</dl>' +
      '<div class="tg-tabs" role="tablist" aria-label="What this character can do">' + panels.map(function (p) {
        var on = p[0] === active;
        return '<button type="button" role="tab" class="tg-tab' + (on ? ' is-active' : '') + '" id="tg' + n + '-t-' + p[0] + '" aria-controls="tg' + n + '-p-' + p[0] + '" aria-selected="' + on + '" tabindex="' + (on ? 0 : -1) + '" data-tg-tab="' + p[0] + '">' +
          esc(p[1]) + (p[2] != null ? ' <span class="tg-count">' + p[2] + '</span>' : '') + '</button>';
      }).join('') + '</div>' +
      panels.map(function (p) {
        return '<section class="tg-panel" role="tabpanel" id="tg' + n + '-p-' + p[0] + '" aria-labelledby="tg' + n + '-t-' + p[0] + '"' + (p[0] === active ? '' : ' hidden') + '>' + p[3] + '</section>';
      }).join('') +
      (d.limitations && d.limitations.length ? '<details class="tg-more tg-limits"><summary>About these numbers</summary><ul>' + d.limitations.map(function (l) { return '<li>' + esc(l) + '</li>'; }).join('') + '</ul></details>' : '') +
      (opts.footnote ? '<p class="tg-muted tg-foot">' + esc(opts.footnote) + '</p>' : '') + '</div>';
    return html;
  }

  /** Tab switching (click and arrow keys) for a rendered turn guide. Returns a cleanup function. */
  function bindTurn(container) {
    if (!container) return function () {};
    function select(id, focus) {
      container.querySelectorAll('[data-tg-tab]').forEach(function (b) {
        var on = b.getAttribute('data-tg-tab') === id;
        b.classList.toggle('is-active', on);
        b.setAttribute('aria-selected', String(on));
        b.tabIndex = on ? 0 : -1;
        var panel = container.querySelector('#' + b.getAttribute('aria-controls'));
        if (panel) panel.hidden = !on;
        if (on && focus) b.focus();
      });
    }
    function onClick(e) {
      var t = e.target.closest('[data-tg-tab]');
      if (t && container.contains(t)) select(t.getAttribute('data-tg-tab'));
    }
    function onKey(e) {
      var t = e.target.closest && e.target.closest('[data-tg-tab]');
      if (!t || (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft')) return;
      var tabs = Array.from(container.querySelectorAll('[data-tg-tab]'));
      var i = tabs.indexOf(t) + (e.key === 'ArrowRight' ? 1 : -1);
      i = (i + tabs.length) % tabs.length;
      e.preventDefault();
      select(tabs[i].getAttribute('data-tg-tab'), true);
    }
    container.addEventListener('click', onClick);
    container.addEventListener('keydown', onKey);
    return function () { container.removeEventListener('click', onClick); container.removeEventListener('keydown', onKey); };
  }

  global.FogGuideView = { render: render, bindAi: bindAi, renderTurn: renderTurn, bindTurn: bindTurn };
})(window);
