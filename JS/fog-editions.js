/**
 * D&D 5e rules editions (shared by the Dashboard and the Campaign workspace).
 *
 *   '5e-2024' — the 2024 rules, SRD 5.2.1 (all rules data today).
 *   '5e-2014' — the 2014 rules, SRD 5.1 (available: its data and character
 *               builder are ready, so people can choose it).
 *
 * A campaign plays one edition (campaigns.rules_edition); a character is built in one edition (rules.edition in the
 * character document) and can only join a campaign of the same edition (enforced by the database).
 *
 * Rules data registry: each edition's rules object has the FogRules shape. The 2024 data files set window.FogRules and
 * are registered as '5e-2024' the first time they are asked for; 2014 data files call FogEditions.register('5e-2014', …).
 * FogEditions.use(edition) makes that edition's data the active window.FogRules, so existing code keeps working.
 */
(function (global) {
  'use strict';

  var EDITIONS = {
    '5e-2024': {
      id: '5e-2024', year: '2024', label: 'D&D 5e 2024 rules', short: '5e 2024', srd: 'SRD 5.2.1', available: true,
      species: 'Species', speciesPlural: 'Species', subspecies: 'Lineage',
      attribution: 'This work includes material from the System Reference Document 5.2.1 ("SRD 5.2.1") by Wizards of the Coast LLC, available at https://www.dndbeyond.com/srd. The SRD 5.2.1 is licensed under the Creative Commons Attribution 4.0 International License, available at https://creativecommons.org/licenses/by/4.0/legalcode.', // copy-ok: legal SRD attribution, wording required by CC BY 4.0
    },
    '5e-2014': {
      id: '5e-2014', year: '2014', label: 'D&D 5e 2014 rules', short: '5e 2014', srd: 'SRD 5.1', available: true,
      species: 'Race', speciesPlural: 'Races', subspecies: 'Subrace',
      attribution: 'This work includes material taken from the System Reference Document 5.1 ("SRD 5.1") by Wizards of the Coast LLC and available at https://dnd.wizards.com/resources/systems-reference-document. The SRD 5.1 is licensed under the Creative Commons Attribution 4.0 International License available at https://creativecommons.org/licenses/by/4.0/legalcode.', // copy-ok: legal SRD attribution, wording required by CC BY 4.0
    },
  };
  var DEFAULT = '5e-2024';
  var ORDER = ['5e-2024', '5e-2014'];

  /** Any edition spelling ('5e-2014', '2014', 'D&D 5E (2014 rules)', 'srd-5.1', …) → '5e-2024' | '5e-2014'. Unknown → 2024. */
  function normalize(e) {
    var s = String(e == null ? '' : e).toLowerCase();
    if (EDITIONS[s]) return s;
    if (/2014|srd[ -]?5\.1\b/.test(s)) return '5e-2014';
    return DEFAULT;
  }
  function get(e) { return EDITIONS[normalize(e)]; }

  var registry = {};
  var active = null;

  // Rules files per edition, loaded on demand (the 2024 files are part of the normal page scripts).
  var FILES = { '5e-2014': ['character-engine/data/srd-5.1-core.js', 'character-engine/data/srd-5.1-spells.js', 'character-engine/data/srd-5.1-engine.js', 'character-engine/data/srd-5.1-beyond.js'] };
  var me = typeof document !== 'undefined' && document.currentScript ? document.currentScript.src : '';
  var JS_BASE = me ? me.replace(/fog-editions\.js(\?.*)?$/, '') : '../JS/';
  var loading = {};
  function loadScript(src) {
    return new Promise(function (resolve, reject) {
      var s = document.createElement('script');
      s.src = src;
      s.onload = resolve;
      s.onerror = function () { reject(new Error('Could not load ' + src)); };
      document.head.appendChild(s);
    });
  }
  /** Loads an edition's rules data if it isn't loaded yet. Resolves true when the edition can be used. */
  function load(e) {
    var k = normalize(e);
    if (rulesFor(k)) return Promise.resolve(true);
    if (!FILES[k] || typeof document === 'undefined') return Promise.resolve(false);
    if (!loading[k]) {
      loading[k] = FILES[k].reduce(function (p, f) { return p.then(function () { return loadScript(JS_BASE + f); }); }, Promise.resolve())
        .then(function () { return !!rulesFor(k); }, function () { delete loading[k]; return false; });
    }
    return loading[k];
  }
  /** Runs fn with an edition's rules active, then restores the previous ones (no-op when that edition isn't loaded). */
  function withEdition(e, fn) {
    var k = normalize(e);
    var prev = activeEdition();
    if (k === prev || !rulesFor(k)) return fn();
    use(k);
    try { return fn(); } finally { use(prev); }
  }
  // The 2024 data files assign window.FogRules directly: remember that object under its edition before anything else
  // replaces window.FogRules, so it can always be switched back to.
  function captureCurrent() {
    var cur = global.FogRules;
    if (cur && cur.meta) { var k = normalize(cur.meta.edition); if (!registry[k]) registry[k] = cur; }
  }
  function register(e, rules) { captureCurrent(); if (rules && typeof rules === 'object') registry[normalize(e)] = rules; }
  function rulesFor(e) { captureCurrent(); return registry[normalize(e)] || null; }
  /** Makes an edition's rules the active window.FogRules. False when that edition's data isn't loaded. */
  function use(e) {
    var r = rulesFor(e);
    if (!r) return false;
    global.FogRules = r;
    active = normalize(e);
    return true;
  }
  function activeEdition() {
    if (active) return active;
    return global.FogRules && global.FogRules.meta ? normalize(global.FogRules.meta.edition) : DEFAULT;
  }
  // The 2024 data files add themselves to whatever window.FogRules is (var rules = global.FogRules = global.FogRules || {}).
  // Loaded for the first time while the 2014 rules are active (a 2014 campaign, a 2014 character sheet), they used to
  // write the 2024 classes, species and meta INTO the 2014 rules (bug found 2026-12-28). asDefault(run) puts the 2024
  // object (or a fresh one) in window.FogRules while run() loads the file, keeps what the file built, then switches back.
  var pendingDefault = null; // a 2024 object being built that has no meta yet (the glossary file loaded before the core)
  function asDefault(run) {
    var prev = activeEdition();
    if (prev === DEFAULT) return run();
    captureCurrent();
    global.FogRules = registry[DEFAULT] || pendingDefault || undefined;
    var done = function () {
      var built = global.FogRules;
      if (built && built.meta && normalize(built.meta.edition) === DEFAULT) { if (!registry[DEFAULT]) registry[DEFAULT] = built; pendingDefault = null; }
      else if (built && !built.meta) pendingDefault = built;
      use(prev);
    };
    return Promise.resolve().then(run).then(function (v) { done(); return v; }, function (e) { done(); throw e; });
  }
  /** True for a file of the 2024 rules data (character-engine/data/srd-5.2.1-*.js), which needs asDefault. */
  function isDefaultData(src) { return /character-engine\/data\/srd-5\.2\.1-[\w-]+\.js/.test(String(src || '')); }

  global.FogEditions = {
    EDITIONS: EDITIONS, DEFAULT: DEFAULT,
    list: function () { return ORDER.map(function (k) { return EDITIONS[k]; }); },
    asDefault: asDefault, isDefaultData: isDefaultData,
    normalize: normalize, get: get,
    label: function (e) { return get(e).label; },
    short: function (e) { return get(e).short; },
    /** Wording that differs: term(e, 'species') → 'Species' (2024) or 'Race' (2014); also 'speciesPlural', 'subspecies'. */
    term: function (e, key) { return get(e)[key] || ''; },
    attribution: function (e) { return get(e).attribution; },
    isAvailable: function (e) { return !!get(e).available; },
    /** Edition of a character document (missing → 2024, like every character made before editions existed). */
    ofCharacter: function (doc) { return normalize(doc && doc.rules && doc.rules.edition); },
    register: register, rulesFor: rulesFor, use: use, active: activeEdition, load: load, withEdition: withEdition,
  };
})(typeof window !== 'undefined' ? window : globalThis);
