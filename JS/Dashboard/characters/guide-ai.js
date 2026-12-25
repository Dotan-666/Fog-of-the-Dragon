/**
 * Optional AI wording for the Character Guide (Gemini through the Supabase Edge Function
 * "character-guide-ai"). Off unless FOG_SUPABASE_CONFIG.aiGuide is true and the user is signed in.
 *
 * - Sends only facts already produced by the rules engine (never the API key: it lives on the server).
 * - Every returned paragraph is checked against the SRD dataset: a paragraph that names a spell, feature,
 *   feat, invocation or Metamagic option the character doesn't have, or a number/dice expression that is
 *   not in the facts, is dropped and counted. The deterministic guide is always shown regardless.
 * - Results are cached per character by the guide's content hash, so edits never show stale text.
 */
(function (global) {
  'use strict';

  var Api = function () { return global.FogRulesApi; };
  var CACHE_PREFIX = 'fog_guide_ai_';

  function enabled() {
    var cfg = global.FOG_SUPABASE_CONFIG;
    return !!(cfg && cfg.aiGuide === true && global.FogSupabase && global.FogSupabase.functions);
  }

  /** The verified facts sent to the server (a subset of the deterministic guide). */
  function factsFrom(guide, derived) {
    var g = guide;
    return {
      rulesVersion: g.rulesVersion,
      hash: g.hash,
      headline: g.identity.headline,
      identity: g.identity.paragraphs.slice(0, 8),
      roles: g.strengths.roles.slice(0, 8),
      numbers: g.identity.facts.reduce(function (o, f) { o[f.label] = f.value; return o; }, { 'Proficiency Bonus': (derived.proficiencyBonus >= 0 ? '+' : '') + derived.proficiencyBonus }),
      abilities: g.abilities.slice(0, 60).map(function (a) { return { name: a.name, actionType: a.actionType, what: a.what.slice(0, 700) }; }),
      combat: g.howToPlay.combat.slice(0, 20),
      outside: g.howToPlay.outside.slice(0, 20),
      mistakes: g.howToPlay.mistakes.slice(0, 20),
      combos: [].concat(g.combos.now, g.combos.situational, g.combos.option, g.combos.future).slice(0, 40).map(function (c) {
        return { title: c.title, why: c.why, status: c.status === 'future' ? 'level ' + c.level : c.status };
      }),
      strengths: g.strengths.strengths.slice(0, 20),
      weaknesses: g.strengths.weaknesses.slice(0, 20),
    };
  }

  var namesCache = null;
  /** Every rules name in the dataset that an AI paragraph could mention. */
  function allRuleNames() {
    if (namesCache) return namesCache;
    var R = Api().rules();
    var names = [];
    Object.values(R.spells).forEach(function (s) { names.push(s.name); });
    Object.values(R.feats).forEach(function (f) { names.push(f.name); });
    Object.values(R.invocations || {}).forEach(function (i) { names.push(i.name); });
    Object.values(R.metamagic || {}).forEach(function (m) { names.push(m.name); });
    Object.values(R.classes).forEach(function (c) {
      c.features.concat(c.subclass.features).forEach(function (f) { if (f.name.length > 4 && !/Subclass$|Ability Score Improvement|Epic Boon|Spellcasting|Expertise/.test(f.name)) names.push(f.name); });
    });
    namesCache = names.filter(function (n, i) { return names.indexOf(n) === i; }).sort(function (a, b) { return b.length - a.length; });
    return namesCache;
  }

  /**
   * Keep only paragraphs whose rules names and numbers all appear in the verified facts.
   * Returns { sections, dropped }.
   */
  function validate(sections, facts, guide) {
    var factText = JSON.stringify(facts);
    var allowed = {};
    guide.abilities.forEach(function (a) { allowed[a.name] = true; });
    [].concat(guide.combos.now, guide.combos.option, guide.combos.future, guide.combos.situational).forEach(function (c) { allowed[c.title] = true; });
    var names = allRuleNames();
    var dropped = 0;
    var out = [];
    (sections || []).forEach(function (s) {
      if (!s || ['who', 'howToPlay', 'combos', 'strengths'].indexOf(s.id) < 0 || !Array.isArray(s.paragraphs)) return;
      var kept = s.paragraphs.filter(function (p) {
        if (typeof p !== 'string' || !p.trim() || p.length > 900) {
          dropped++;
          return false;
        }
        var bad = names.some(function (n) {
          return new RegExp('\\b' + n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\b').test(p) && !allowed[n] && factText.indexOf(n) < 0;
        });
        var nums = p.match(/\b\d+d\d+\b|[+−-]\d+\b|\bDC \d+\b|\b\d+ (?:feet|ft\.?|Hit Points|HP)\b/g) || [];
        var badNum = nums.some(function (n) { return factText.indexOf(n.replace('−', '-')) < 0 && factText.indexOf(n) < 0; });
        if (bad || badNum) {
          dropped++;
          return false;
        }
        return true;
      });
      if (kept.length) out.push({ id: s.id, paragraphs: kept });
    });
    return { sections: out, dropped: dropped };
  }

  function readCache(charId, hash) {
    try {
      var c = JSON.parse(global.localStorage.getItem(CACHE_PREFIX + charId) || 'null');
      return c && c.hash === hash ? c : null;
    } catch (e) {
      return null;
    }
  }

  function writeCache(charId, entry) {
    try {
      global.localStorage.setItem(CACHE_PREFIX + charId, JSON.stringify(entry));
    } catch (e) { /* cache only */ }
  }

  /** Ask the server. Resolves { sections, dropped, model, cached } or rejects with a readable message. */
  function request(doc, guide, derived) {
    if (!enabled()) return Promise.reject(new Error('AI explanations are turned off.'));
    var cached = readCache(doc.id, guide.hash);
    if (cached) return Promise.resolve(Object.assign({ cached: true }, cached));
    var facts = factsFrom(guide, derived);
    return global.FogSupabase.functions.invoke('character-guide-ai', { body: { facts: facts } }).then(async function (res) {
      if (global.FogAccount && global.FogAccount.refreshCoins) global.FogAccount.refreshCoins(); // the true balance after the charge
      if (res.error) {
        var status = res.error.context && res.error.context.status;
        // Out of Gold Coins or over a limit: the server's own sentence says which (_shared/usage.ts refusal()).
        var body = null;
        try { if (res.error.context && res.error.context.json) body = await res.error.context.json(); } catch (e) { /* no body */ }
        if (body && /^(plan|daily_limit)$/.test(body.code || '') && body.error) throw new Error(body.error);
        throw new Error(status === 429 ? 'The AI service is busy, so try again in a minute.'
          : status === 401 ? 'Sign in to use AI explanations.'
            : status === 503 ? 'AI explanations aren\'t set up on the server yet.'
              : 'The AI explanation couldn\'t be loaded, but the guide above is complete without it.');
      }
      var data = res.data || {};
      if (data.hash !== guide.hash) throw new Error('The AI answer was for an older version of this character, so it was discarded.');
      var v = validate(data.sections, facts, guide);
      if (!v.sections.length) throw new Error('The AI answer didn\'t pass the rules check, so it isn\'t shown.');
      var entry = { hash: guide.hash, model: data.model || null, sections: v.sections, dropped: v.dropped, at: new Date().toISOString() };
      writeCache(doc.id, entry);
      return Object.assign({ cached: false }, entry);
    }, function (err) {
      // the connection dropped: the call may still have reached the server and charged, so re-read the balance
      if (global.FogAccount && global.FogAccount.refreshCoins) global.FogAccount.refreshCoins();
      throw err;
    });
  }

  function clear(charId) {
    try { global.localStorage.removeItem(CACHE_PREFIX + charId); } catch (e) { /* ignore */ }
  }

  global.FogGuideAI = { enabled: enabled, request: request, validate: validate, factsFrom: factsFrom, readCache: readCache, clear: clear };
})(window);

/**
 * Create with Foggie: the player describes a character in plain words; Foggie (the existing foggy-assistant Edge
 * Function, action "chat", standalone scope) may ask one or two questions, then proposes a build. The proposal is only
 * words until resolve() maps every pick onto the rules engine's own options for this draft's edition and level:
 * anything the engine doesn't offer is left out and explained, and the creator still validates every step before saving.
 *
 * Plan, switch and daily limit are decided by the server (public.foggy_access + foggy_usage); access() only asks first so
 * nobody types a description that can't be sent. Tests stand in for the server with window.FogFoggyBackend(fn, body),
 * the same hook as JS/Dashboard/foggy/foggy-service.js. Nothing here calls an AI provider directly.
 */
(function (global) {
  'use strict';

  var Api = function () { return global.FogRulesApi; };
  var Opt = function () { return global.FogCharacterOptions; };
  var Val = function () { return global.FogValidateCharacter; };
  var MAX_DESCRIPTION = 1000;
  var FIELD_KEYS = ['species', 'speciesOption', 'class', 'subclass', 'features', 'background', 'abilityMethod', 'abilities', 'backgroundIncrease', 'skills', 'cantrips', 'spells', 'languages', 'alignment', 'appearance', 'personality', 'backstory'];
  var ABBR = { str: 'str', strength: 'str', dex: 'dex', dexterity: 'dex', con: 'con', constitution: 'con', int: 'int', intelligence: 'int', wis: 'wis', wisdom: 'wis', cha: 'cha', charisma: 'cha' };

  function norm(s) { return String(s == null ? '' : s).toLowerCase().replace(/[’']/g, '').replace(/[^a-z0-9]+/g, ' ').trim(); }
  function list(s) { return String(s || '').split(/[,;\n]|\band\b/).map(function (x) { return x.replace(/^\s*[-*•]\s*/, '').trim(); }).filter(Boolean); }

  /** Finds an entry by id or name (exact first, then a unique partial match such as "Berserker" → "Path of the Berserker"). */
  function match(items, text, nameOf) {
    var q = norm(text);
    if (!q) return null;
    nameOf = nameOf || function (x) { return x.name; };
    var exact = items.filter(function (x) { return norm(x.id) === q || norm(nameOf(x)) === q; });
    if (exact.length) return exact[0];
    var part = items.filter(function (x) {
      var n = norm(nameOf(x));
      return (n && (n.indexOf(q) >= 0 || q.indexOf(n) >= 0)) || norm(x.id).indexOf(q) >= 0;
    });
    return part.length === 1 ? part[0] : null;
  }

  function editionOf(doc) {
    var E = global.FogEditions;
    return E ? E.ofCharacter(doc) : '5e-2024';
  }

  function contextOf(doc) {
    var E = global.FogEditions;
    var ed = editionOf(doc);
    var link = doc.meta && doc.meta.campaignLink;
    return {
      edition: ed,
      editionLabel: E ? E.label(ed) : 'D&D 5e 2024 rules',
      editionShort: E ? E.short(ed) : '5e 2024',
      level: doc.choices.level || 1,
      campaignName: link ? link.campaignName : null,
      speciesTerm: E ? E.term(ed, 'species') : 'Species',
    };
  }

  /** The options the engine offers for this draft, in the words Foggie is asked to use. Keeps the message small. */
  function optionsText(doc) {
    var A = Api();
    var lvl = doc.choices.level || 1;
    var r14 = A.is2014 && A.is2014();
    var species = A.listSpecies().map(function (sp) {
      var sub = sp.choices.filter(function (ch) { return ch.options || ch.sizes; }).map(function (ch) {
        return (ch.options ? ch.options.map(function (o) { return o.name.replace(/ \(.*\)$/, ''); }) : ch.sizes).join('/');
      });
      return sp.name + (sub.length ? ' (' + sub.join('; ') + ')' : '');
    });
    var classes = A.listClasses().map(function (cls) {
      var subs = A.listSubclasses(cls.id).map(function (s) { return s.name; });
      return cls.name + ' (' + cls.skillChoices.count + ' skills' + (lvl >= cls.subclassLevel && subs.length ? '; subclass ' + subs.join('/') : '') + ')'; // copy-ok: AI prompt (class list sent to the model)
    });
    var bgs = A.listBackgrounds().map(function (bg) {
      return bg.name + (r14 ? '' : ' (' + bg.abilities.map(function (a) { return a.toUpperCase(); }).join('/') + ')');
    });
    return [
      (r14 ? 'race' : 'species') + ': ' + species.join(' | '),
      'class: ' + classes.join(' | '),
      'background: ' + bgs.join(' | '),
    ].join('\n');
  }

  /**
   * The first message. viaChat: the older "chat" action (before the "character" action is deployed), which answers with
   * an "artifact" of kind "character"; the "character" action has its own fixed answer shape.
   */
  function firstMessage(doc, description, viaChat) {
    var cx = contextOf(doc);
    var r14 = editionOf(doc) === '5e-2014';
    var methods = Api().rules().abilityMethods;
    var sa = methods['standard-array'];
    var pb = methods['point-buy'];
    return [
      'Create with Foggie: build a player character for the ' + cx.editionLabel + ', level ' + cx.level + (cx.campaignName ? ', campaign "' + cx.campaignName + '"' : '') + '. The app fixes the edition and level; don\'t change them.', // copy-ok: AI prompt
      'My character: "' + description + '"',
      viaChat
        ? 'If something important is missing, ask at most 2 short questions (intent "question"). Otherwise use intent "artifact" with one artifact of kind "character": title = name, summary = 1-2 sentences, fields labelled:' // copy-ok: AI prompt
        : 'If something important is missing, ask at most 2 short questions (intent "question"). Otherwise use intent "character": name, summary (1-2 sentences) and these fields:', // copy-ok: AI prompt
      'species, speciesOption (' + (r14 ? 'subrace' : 'lineage/ancestry/size') + ' if any), class, subclass (only if listed), features (class options and feats with a choice at this level, e.g. "Divine Order: Protector", "Fighting Style: Defense", "Origin feat: Alert"), background, abilityMethod ("standard-array" ' + sa.scores.join('/') + ' each once, or "point-buy" ' + pb.min + '-' + pb.max + ', ' + pb.budget + ' points), abilities (base, e.g. "STR 15, DEX 10, CON 14, INT 8, WIS 13, CHA 12")' + // copy-ok: AI prompt
        (r14 ? '' : ', backgroundIncrease (e.g. "+2 WIS, +1 CON", from the background\'s abilities)') + // copy-ok: AI prompt
        ', skills (the class\'s number, from its list, none the background gives), cantrips, spells (SRD names castable at this level, or "none"), languages, alignment, appearance, personality (1-2 sentences each), backstory (max 120 words).', // copy-ok: AI prompt
      'Options:',
      optionsText(doc),
    ].join('\n');
  }

  function followMessage(text, kind, viaChat) {
    return (kind === 'change' ? 'Change the proposed character: ' : 'My answer: ') + text +
      (viaChat
        ? '\nThen propose the full character again in the same format (intent "artifact", one artifact of kind "character" with the same field labels).' // copy-ok: AI prompt
        : '\nThen propose the full character again (intent "character", every field).'); // copy-ok: AI prompt
  }

  // Whether the server has the "character" action (foggy-assistant); set to false the first time it answers "Unknown action".
  var characterAction = true;

  function sb() { return global.FogSupabase && global.FogSupabase.client; }

  /** The server's own access decision for standalone Foggie. Resolves { ok, reason?, message?, access? }. */
  async function access() {
    if (global.FogFoggyBackend && typeof global.FogFoggyBackend.access === 'function') {
      var t = await global.FogFoggyBackend.access(null, {});
      return judge(t && t.ok !== false ? (t.access || t) : null, t && t.message);
    }
    var client = sb();
    if (!client || typeof client.rpc !== 'function' || !client.functions) {
      return { ok: false, reason: 'unavailable', message: 'Foggie isn\'t connected on this page, but you can still build your character step by step.' };
    }
    try {
      var res = await client.rpc('foggy_access', { p_campaign: null });
      if (res.error) return { ok: false, reason: 'unavailable', message: 'Foggie\'s access couldn\'t be checked right now, but you can still build your character step by step.' };
      return judge(res.data);
    } catch (e) {
      return { ok: false, reason: 'unavailable', message: 'Foggie couldn\'t be reached: check your connection, or build your character step by step.' };
    }
  }

  function judge(acc, message) {
    if (!acc) return { ok: false, reason: 'unavailable', message: message || 'Foggie isn\'t set up yet, but you can still build your character step by step.' };
    if (!acc.dashboard) return { ok: false, reason: 'plan', message: 'Your plan doesn\'t include Create with Foggie, but you can build your character step by step.', access: acc };
    if (!acc.enabled) return { ok: false, reason: 'unavailable', message: 'Foggie isn\'t switched on yet, but you can still build your character step by step.', access: acc };
    return { ok: true, access: acc };
  }

  async function invoke(body) {
    if (typeof global.FogFoggyBackend === 'function') return global.FogFoggyBackend('foggy-assistant', body);
    var client = sb();
    if (!client || !client.functions) return { ok: false, code: 'unavailable', message: 'Foggie can\'t reach the server.' };
    try {
      var res = await client.functions.invoke('foggy-assistant', { body: body });
      if (global.FogAccount && global.FogAccount.refreshCoins) global.FogAccount.refreshCoins(); // the true balance after the charge
      if (res.error) {
        var msg = 'Foggie couldn\'t answer.';
        var code = 'error';
        try { if (res.error.context && res.error.context.json) { var j = await res.error.context.json(); msg = j.error || msg; code = j.code || code; } } catch (e) { /* keep generic */ }
        if (code === 'error' && /Failed to send|fetch|network/i.test(String(res.error.message || ''))) { code = 'unavailable'; msg = 'Foggie can\'t reach the server right now.'; }
        return { ok: false, code: code, message: msg };
      }
      return Object.assign({ ok: true }, res.data || {});
    } catch (e) {
      return { ok: false, code: 'unavailable', message: 'Foggie can\'t reach the server right now.' };
    }
  }

  /** Readable state for a failed call: 'limit' (daily limit), 'plan', 'unavailable' or 'error'. */
  function failure(r) {
    var code = r.code || 'error';
    var state = code === 'daily_limit' ? 'limit' : code === 'plan' ? 'plan' : /not_set_up|not_enabled|not_configured|unavailable/.test(code) ? 'unavailable' : 'error';
    var msg = r.message || 'Foggie couldn\'t answer.';
    if (code === 'busy' || code === 'rate_limited') msg = 'Foggie is busy, so try again in a minute.';
    if (code === 'auth') msg = 'Sign in to create a character with Foggie.';
    return { ok: false, state: state, code: code, message: msg };
  }

  /**
   * One turn with Foggie. kind: 'start' (the description), 'answer' (to Foggie's questions) or 'change' (to a proposal).
   * Resolves { ok, type: 'question' | 'proposal' | 'reply', reply, raw?, threadId, remainingToday } or { ok:false, state, message }.
   */
  async function send(doc, o) {
    var text = String(o.text || '').replace(/\s+/g, ' ').trim();
    if (text.length < 3) return { ok: false, state: 'input', message: 'Describe your character in a few words first.' };
    if (text.length > MAX_DESCRIPTION) return { ok: false, state: 'input', message: 'Keep it under ' + MAX_DESCRIPTION + ' characters.' };
    var first = o.kind === 'start' || !o.threadId;
    var ask = function (viaChat) {
      return invoke({ action: viaChat ? 'chat' : 'character', scope: 'dashboard', campaignId: null, threadId: o.threadId || null, adventureId: null,
        message: first ? firstMessage(doc, text, viaChat) : followMessage(text, o.kind, viaChat) });
    };
    var r = await ask(!characterAction);
    // Before foggy-assistant with the "character" action is deployed, the server answers "Unknown action.": use "chat".
    if (characterAction && r && !r.ok && r.code === 'bad_request' && /unknown action/i.test(r.message || '')) {
      characterAction = false;
      r = await ask(true);
    }
    if (!r || !r.ok) return failure(r || {});
    var res = r.result || {};
    var base = { ok: true, reply: String(res.reply || '').trim(), threadId: r.threadId || o.threadId || null, remainingToday: r.remainingToday };
    if (res.character && res.intent === 'proposal') return Object.assign(base, { type: 'proposal', raw: fromCharacter(res.character) });
    var art = (res.artifacts || []).filter(function (a) { return a && (a.kind === 'character' || a.kind === 'npc'); })[0];
    if (art) return Object.assign(base, { type: 'proposal', raw: parseArtifact(art) });
    return Object.assign(base, { type: res.intent === 'question' ? 'question' : 'reply' });
  }

  /** The "character" action's answer: the same keys as FIELD_KEYS plus name and summary. */
  function fromCharacter(c) {
    var out = { name: String(c.name || '').trim(), summary: String(c.summary || '').trim() };
    FIELD_KEYS.forEach(function (k) { if (c[k] && String(c[k]).trim()) out[k] = String(c[k]).trim(); });
    return out;
  }

  /** The artifact's fields under the agreed labels (labels are matched loosely: "Background Increase" → backgroundIncrease). */
  function parseArtifact(a) {
    var out = { name: String(a.title || '').trim(), summary: String(a.summary || '').trim() };
    var f = a.fields || {};
    Object.keys(f).forEach(function (label) {
      var k = norm(label).replace(/ /g, '');
      var key = FIELD_KEYS.filter(function (x) { return x.toLowerCase() === k; })[0] ||
        ({ race: 'species', subrace: 'speciesOption', lineage: 'speciesOption', ancestry: 'speciesOption', abilityscores: 'abilities', personalitytraits: 'personality', name: 'name' })[k];
      if (key && f[label]) out[key] = String(f[label]).trim();
    });
    return out;
  }

  function scoresFrom(text) {
    var out = {};
    String(text || '').replace(/\b(str|dex|con|int|wis|cha|strength|dexterity|constitution|intelligence|wisdom|charisma)\b\s*[:=]?\s*(\d{1,2})/gi, function (m, ab, v) {
      out[ABBR[ab.toLowerCase()]] = Number(v);
      return m;
    });
    return out;
  }

  /**
   * Maps a proposal onto the engine for this draft (its edition and level stay as they are). Works on a copy and runs
   * the engine's own sanitizer after each step, so only picks the engine keeps survive.
   * Returns { choices, narrative, rows: [{ label, value, step, issue? }], issues: [{ step, message }] }.
   */
  function resolve(doc, raw) {
    var A = Api();
    var O = Opt();
    var V = Val();
    var cx = contextOf(doc);
    var r14 = cx.edition === '5e-2014';
    var d = JSON.parse(JSON.stringify(doc));
    var lvl = d.choices.level || 1;
    d.choices = O.defaultChoices();
    d.choices.level = lvl;
    var c = d.choices;
    var issues = [];
    var rows = [];
    var sp = cx.speciesTerm;
    function issue(step, message) { issues.push({ step: step, message: message }); return message; }
    function row(label, value, step, problem) { rows.push({ label: label, value: value || '—', step: step, issue: problem || null }); }
    function settle() { V.sanitizeChoices(d); }
    function notIn(what, text, step) { return issue(step, 'Foggie suggested ' + what + ' "' + text + '", which isn\'t available in the ' + cx.editionLabel + ' included here, so choose one on the ' + stepName(step) + ' step.'); }

    // Class and subclass
    var cls = raw.class ? match(A.listClasses(), raw.class) : null;
    if (cls) c.classId = cls.id;
    row('Class', cls ? cls.name : raw.class, 'class', cls ? null : raw.class ? notIn('the class', raw.class, 'class') : issue('class', 'Foggie didn\'t choose a class, so choose one on the Class step.'));
    if (cls && raw.subclass && !/^(none|n\/?a|-)$/i.test(raw.subclass)) {
      if (lvl < cls.subclassLevel) {
        row('Subclass', raw.subclass, 'class', issue('class', cls.name + 's choose a subclass at level ' + cls.subclassLevel + '; this character is level ' + lvl + ', so Foggie\'s "' + raw.subclass + '" is left for later.'));
      } else {
        var sub = match(A.listSubclasses(cls.id), raw.subclass);
        if (sub) c.subclassId = sub.id;
        row('Subclass', sub ? sub.name : raw.subclass, 'class', sub ? null : notIn('the subclass', raw.subclass, 'class'));
      }
    }
    settle();
    // Class options chosen on the Class step (Divine Order, Primal Order…); feats with a choice come after the species.
    var feats = cls && raw.features ? list(raw.features).filter(function (t) { return !/^none$/i.test(t); }) : [];
    var usedFeat = {};
    var featNames = [];
    var featIssues = [];
    var labelFits = function (t, label) {
      var lbl = /:/.test(t) ? norm(t.split(':')[0]) : '';
      var want = norm(label);
      return !lbl || want.indexOf(lbl) >= 0 || lbl.indexOf(want) >= 0;
    };
    if (feats.length) {
      O.choicesForStep(d, 'class').filter(function (ch) { return ch.type === 'option' && ch.options; }).forEach(function (ch) {
        var hit = null;
        feats.forEach(function (t, i) {
          if (hit || usedFeat[i] || !labelFits(t, ch.label)) return;
          hit = match(ch.options, t.replace(/^[^:]*:\s*/, ''));
          if (hit) usedFeat[i] = true;
        });
        if (hit) {
          c.classOptions[ch.id] = hit.id;
          featNames.push(ch.label + ': ' + hit.name);
        } else featIssues.push(issue('class', 'Choose your ' + ch.label + ' on the Class step, because Foggie didn\'t pick one of its options.'));
      });
      settle();
    }

    // Background
    var bg = raw.background ? match(A.listBackgrounds(), raw.background) : null;
    if (bg) c.backgroundId = bg.id;
    row('Background', bg ? bg.name : raw.background, 'background', bg ? null : raw.background ? notIn('the background', raw.background, 'background') : issue('background', 'Foggie didn\'t choose a background, so choose one on the Background step.'));
    settle();

    // Species and its option (lineage, ancestry, size…)
    var spc = raw.species ? match(A.listSpecies(), raw.species) : null;
    if (spc) c.speciesId = spc.id;
    var spOpt = [];
    if (spc) {
      var parts = list(raw.speciesOption).concat(raw.species && norm(raw.species) !== norm(spc.name) ? [raw.species] : []);
      spc.choices.forEach(function (ch) {
        parts.forEach(function (p) {
          if (c.speciesOptions[ch.id]) return;
          var v = String(p).replace(/^[^:]*:\s*/, '');
          if (ch.options) { var o = match(ch.options, v); if (o) { c.speciesOptions[ch.id] = o.id; spOpt.push(o.name); } }
          else if (ch.sizes) { var s = ch.sizes.filter(function (x) { return norm(x) === norm(v); })[0]; if (s) { c.speciesOptions[ch.id] = s; spOpt.push(s); } }
        });
      });
    }
    row(sp, spc ? spc.name + (spOpt.length ? ' (' + spOpt.join(', ') + ')' : '') : raw.species, 'species',
      spc ? null : raw.species ? notIn('the ' + sp.toLowerCase(), raw.species, 'species') : issue('species', 'Foggie didn\'t choose a ' + sp.toLowerCase() + ', so choose one on the ' + sp + ' step.'));
    settle();

    // Feats with a free choice (a Fighting Style, a species Origin feat). Ability Score Improvements stay with the player.
    if (feats.length) {
      O.featSlots(d).filter(function (slot) { return !slot.fixedFeatId && slot.kind !== 'asi' && slot.categories; }).forEach(function (slot) {
        var allowed = O.allowedFeats(d, slot);
        var label = slot.label.replace(/\s*\(.*$/, '');
        feats.forEach(function (t, i) {
          if (usedFeat[i] || (c.feats[slot.key] && c.feats[slot.key].featId)) return;
          var f = match(allowed, t.replace(/^[^:]*:\s*/, ''));
          if (f && (labelFits(t, label) || /feat/i.test(t.split(':')[0]))) {
            c.feats[slot.key] = { featId: f.id };
            usedFeat[i] = true;
            featNames.push(label + ': ' + f.name);
          }
        });
      });
      settle();
      var unused = feats.filter(function (t, i) { return !usedFeat[i]; });
      if (unused.length) featIssues.push(issue('feats', 'Not an option for this character here: ' + unused.join(', ') + ', so check the Class and Feats steps.'));
      row('Features and feats', featNames.join('; ') || raw.features, featNames.length ? 'feats' : 'class', featIssues.length ? featIssues.join(' ') : null);
    }

    // Ability scores: Standard Array or Point Buy only (Foggie can't roll dice for you)
    var methods = A.rules().abilityMethods;
    var mText = norm(raw.abilityMethod);
    var method = /point/.test(mText) ? methods['point-buy'] : /standard|array/.test(mText) ? methods['standard-array'] : null;
    var scores = scoresFrom(raw.abilities);
    var abs = A.rules().abilities;
    var complete = abs.every(function (a) { return typeof scores[a] === 'number'; });
    if (!method && complete) {
      var sorted = abs.map(function (a) { return scores[a]; }).sort(function (x, y) { return x - y; }).join();
      if (sorted === methods['standard-array'].scores.slice().sort(function (x, y) { return x - y; }).join()) method = methods['standard-array'];
    }
    var absProblem = null;
    if (!method) absProblem = issue('abilities', raw.abilityMethod ? 'Foggie used "' + raw.abilityMethod + '" for ability scores; only Standard Array or Point Buy can be filled in, so choose your scores on the Ability Scores step.' : 'Foggie didn\'t give ability scores, so choose them on the Ability Scores step.');
    else if (!complete) absProblem = issue('abilities', 'Foggie\'s ability scores were incomplete, so choose them on the Ability Scores step.');
    else {
      var trial = JSON.parse(JSON.stringify(d));
      trial.choices.abilityMethod = method.id;
      abs.forEach(function (a) { trial.choices.abilityScoresBase[a] = scores[a]; });
      var bad = V.validateStep(trial, 'abilities').filter(function (e) { return /^abilityScoresBase|^abilityMethod/.test(e.field); });
      if (bad.length) absProblem = issue('abilities', 'Foggie\'s scores don\'t follow ' + method.label + ' (' + bad[0].message + ') Choose your scores on the Ability Scores step.');
      else {
        c.abilityMethod = method.id;
        abs.forEach(function (a) { c.abilityScoresBase[a] = scores[a]; });
      }
    }
    row('Ability scores', (method ? method.label + ': ' : '') + abs.map(function (a) { return a.toUpperCase() + ' ' + (scores[a] != null ? scores[a] : '?'); }).join(', '), 'abilities', absProblem);

    if (!r14 && raw.backgroundIncrease) {
      var bgNow = O.backgroundOf(d);
      var inc = {};
      String(raw.backgroundIncrease).replace(/\+\s*([12])\s*(?:to\s+)?([a-z]+)/gi, function (m, n, ab) { var k = ABBR[ab.toLowerCase()]; if (k) inc[n] = inc[n] || k; return m; });
      var incProblem = null;
      if (/1\s*[-/]\s*1\s*[-/]\s*1|\+1 to (all|each)/i.test(raw.backgroundIncrease)) c.backgroundIncrease = { mode: '1-1-1', plus2: null, plus1: null };
      else if (bgNow && inc['2'] && inc['1'] && inc['2'] !== inc['1'] && bgNow.abilities.indexOf(inc['2']) >= 0 && bgNow.abilities.indexOf(inc['1']) >= 0) c.backgroundIncrease = { mode: '2-1', plus2: inc['2'], plus1: inc['1'] };
      else incProblem = issue('abilities', 'Foggie\'s background increase ("' + raw.backgroundIncrease + '") doesn\'t fit ' + (bgNow ? 'the ' + bgNow.name + ' background (' + bgNow.abilities.map(function (a) { return a.toUpperCase(); }).join(', ') + ')' : 'a background') + ', so choose it on the Ability Scores step.');
      settle();
      row('Background increase', raw.backgroundIncrease, 'abilities', incProblem);
    }

    // Class skills
    var cso = O.classSkillOptions(d);
    if (cso && raw.skills) {
      var picked = [];
      var skipped = [];
      var extra = [];
      list(raw.skills).forEach(function (t) {
        var s = match(A.rules().skills, t);
        if (s && cso.selectable.indexOf(s.id) >= 0 && picked.indexOf(s.id) < 0 && picked.length < cso.count) picked.push(s.id);
        else if (s && cso.selectable.indexOf(s.id) >= 0 && picked.indexOf(s.id) < 0) extra.push(s.name);
        else if (!s || !cso.granted[s.id]) skipped.push(t);
      });
      c.skillProficiencies = picked;
      settle();
      var skillProblem = skipped.length ? issue('proficiencies', 'Not a ' + cls.name + ' skill choice here: ' + skipped.join(', ') + '.') : null;
      if (extra.length) skillProblem = issue('proficiencies', cls.name + 's choose ' + cso.count + ' skills, so ' + extra.join(', ') + ' was left out.');
      if (picked.length < cso.count) skillProblem = issue('proficiencies', 'Choose ' + (cso.count - picked.length) + ' more class skill' + (cso.count - picked.length === 1 ? '' : 's') + ' on the Skills & Languages step.');
      row('Class skills', picked.map(function (id) { return A.getSkill(id).name; }).join(', '), 'proficiencies', skillProblem);
    }

    // Languages
    var lo = O.languageOptions(d);
    if (raw.languages && lo && lo.count) {
      var all = A.rules().languages.standard.concat(A.rules().languages.rare);
      var langs = [];
      list(raw.languages).forEach(function (t) {
        var l = match(all, t);
        if (l && lo.from.indexOf(l.id) >= 0 && langs.indexOf(l.id) < 0 && langs.length < lo.count) langs.push(l.id);
      });
      c.languages = langs;
      settle();
      row('Languages', lo.known.concat(langs).map(function (id) { return A.getLanguage(id).name; }).join(', '), 'proficiencies', langs.length < lo.count ? issue('proficiencies', 'Choose ' + (lo.count - langs.length) + ' more language' + (lo.count - langs.length === 1 ? '' : 's') + ' on the Skills & Languages step.') : null);
    }

    // Spells (by SRD name, only from the lists the engine offers at this level)
    var so = O.spellOptions(d);
    if (so) {
      var spellList = Object.values(A.rules().spells);
      var pick = function (text, from, max) {
        var out = [];
        var rest = [];
        var extra = [];
        list(text).forEach(function (t) {
          if (/^none$/i.test(t)) return;
          var s = match(spellList, t);
          if (s && so.alwaysPrepared.indexOf(s.id) >= 0) return; // already prepared by a feature: nothing to choose
          if (s && from.indexOf(s.id) >= 0 && out.indexOf(s.id) < 0) (out.length < max ? out : extra).push(s.id);
          else if (!s || out.indexOf(s.id) < 0) rest.push(t);
        });
        return { ids: out, rest: rest, extra: extra };
      };
      if (so.cantrips.count) {
        var cp = pick(raw.cantrips, so.cantrips.from, so.cantrips.count);
        c.spells.cantrips = cp.ids;
        row('Cantrips', cp.ids.map(function (id) { return A.getSpell(id).name; }).join(', '), 'spells',
          cp.rest.length ? issue('spells', 'Not a cantrip this character can learn: ' + cp.rest.join(', ') + '.') :
            cp.extra.length ? issue('spells', 'This character learns ' + so.cantrips.count + ' cantrips, so ' + cp.extra.map(function (id) { return A.getSpell(id).name; }).join(', ') + ' was left out.') : cp.ids.length < so.cantrips.count ? issue('spells', 'Choose ' + (so.cantrips.count - cp.ids.length) + ' more cantrip(s) on the Spells step.') : null);
      }
      var lev = so.spellbook || so.prepared;
      if (lev && lev.count) {
        var sp1 = pick(raw.spells, so.spellbook ? so.spellbook.from : so.prepared.from, lev.count);
        if (so.spellbook) {
          c.spells.spellbook = sp1.ids;
          settle();
          var prepCount = (O.spellOptions(d).prepared || {}).count || 0;
          c.spells.prepared = sp1.ids.slice(0, prepCount);
        } else c.spells.prepared = sp1.ids;
        settle();
        row(so.spellbook ? 'Spellbook' : 'Spells', sp1.ids.map(function (id) { return A.getSpell(id).name; }).join(', '), 'spells',
          sp1.rest.length ? issue('spells', 'Not a spell this character can have at level ' + lvl + ': ' + sp1.rest.join(', ') + '.' + (sp1.extra.length ? ' Over the limit of ' + lev.count + ', so left out: ' + sp1.extra.map(function (id) { return A.getSpell(id).name; }).join(', ') + '.' : '')) :
            sp1.extra.length ? issue('spells', 'This character has ' + lev.count + ' spells at level ' + lvl + ', so ' + sp1.extra.map(function (id) { return A.getSpell(id).name; }).join(', ') + ' was left out.') : sp1.ids.length < lev.count ? issue('spells', 'Choose ' + (lev.count - sp1.ids.length) + ' more spell(s) on the Spells step.') : null);
      }
    }

    // Story (never rules): name, alignment, appearance, personality, backstory
    var narrative = {};
    if (raw.name) narrative.name = raw.name.slice(0, 80);
    var al = raw.alignment ? A.rules().alignments.filter(function (x) { return norm(x) === norm(raw.alignment); })[0] : null;
    if (al) narrative.alignment = al;
    if (raw.appearance) narrative.appearance = raw.appearance.slice(0, 2000);
    if (raw.personality) narrative.personalityTraits = raw.personality.slice(0, 2000);
    if (raw.backstory) narrative.backstory = raw.backstory.slice(0, 4000);

    settle();
    // Anything the sanitizer removed after all (a pick that clashed with another) is reported too.
    if (cls && d.choices.classId !== cls.id) issue('class', 'The class "' + cls.name + '" couldn\'t be kept.');
    return { choices: d.choices, narrative: narrative, rows: rows, issues: issues, alignment: raw.alignment && !al ? raw.alignment : null };
  }

  function stepName(id) {
    var r14 = Api().is2014 && Api().is2014();
    return ({ class: 'Class', background: 'Background', species: r14 ? 'Race' : 'Species', abilities: 'Ability Scores', feats: 'Feats', proficiencies: 'Skills & Languages', spells: 'Spells' })[id] || id;
  }

  global.FogCharacterFoggie = {
    MAX_DESCRIPTION: MAX_DESCRIPTION,
    access: access,
    send: send,
    resolve: resolve,
    parseArtifact: parseArtifact,
    fromCharacter: fromCharacter,
    contextOf: contextOf,
    firstMessage: firstMessage,
  };
})(window);
