/**
 * Encounter Builder — CR-balanced encounters for the campaign's rules edition, sent straight into Combat.
 *
 * The difficulty follows the campaign's edition (campaign.rulesEdition), never a mix of the two:
 *   2024 rules (SRD 5.2.1, "XP Budget per Character"): the monsters' XP added up, NO group multiplier, compared with the
 *     party's Low / Moderate / High budgets (budget per character × number of characters). Above the High budget the
 *     encounter is shown as "Above High".
 *   2014 rules (Dungeon Master's Guide 2014): Easy / Medium / Hard / Deadly thresholds per character, and the XP is
 *     multiplied by the number of monsters (×1, ×1.5, ×2, ×2.5, ×3, ×4; one step higher for fewer than 3 characters,
 *     one step lower for 6 or more). Below Easy it is "Trivial".
 * The page always says which rules it used. FogEncounterBudget.evaluate() is pure (unit tested).
 * Every monster (in the catalog and in the encounter) has "Stats": its full stat block in a dialog (FogCompendiumRender).
 */
(function (global) {
  'use strict';

  var Comp = function () { return global.FogCompendium; };
  var UI = function () { return global.FogCampaignUI; };
  function esc(s) { return UI().esc(s); }

  // 2024 (SRD 5.2.1): XP budget per character by level: [Low, Moderate, High]
  var BUDGET_2024 = {
    1: [50, 75, 100], 2: [100, 150, 200], 3: [150, 225, 400],
    4: [250, 375, 500], 5: [500, 750, 1100], 6: [600, 1000, 1400],
    7: [750, 1300, 1700], 8: [1000, 1700, 2100], 9: [1300, 2000, 2600],
    10: [1600, 2300, 3100], 11: [1900, 2900, 4100], 12: [2200, 3700, 4700],
    13: [2600, 4200, 5400], 14: [2900, 4900, 6200], 15: [3300, 5400, 7800],
    16: [3800, 6100, 9800], 17: [4500, 7200, 11700], 18: [5000, 8700, 14200],
    19: [5500, 10700, 17200], 20: [6400, 13200, 22000],
  };
  // 2014 (DMG 2014): XP thresholds per character by level: [Easy, Medium, Hard, Deadly]
  var THRESHOLDS_2014 = {
    1: [25, 50, 75, 100], 2: [50, 100, 150, 200], 3: [75, 150, 225, 400], 4: [125, 250, 375, 500],
    5: [250, 500, 750, 1100], 6: [300, 600, 900, 1400], 7: [350, 750, 1100, 1700], 8: [450, 900, 1400, 2100],
    9: [550, 1100, 1600, 2400], 10: [600, 1200, 1900, 2800], 11: [800, 1600, 2400, 3600], 12: [1000, 2000, 3000, 4500],
    13: [1100, 2200, 3400, 5100], 14: [1250, 2500, 3800, 5700], 15: [1400, 2800, 4300, 6400], 16: [1600, 3200, 4800, 7200],
    17: [2000, 3900, 5900, 8800], 18: [2100, 4200, 6300, 9500], 19: [2400, 4900, 7300, 10900], 20: [2800, 5700, 8500, 12700],
  };
  // 2014 encounter multipliers; the party size moves one step along this list.
  var MULTIPLIERS_2014 = [0.5, 1, 1.5, 2, 2.5, 3, 4, 5];

  function edition(e) {
    var n = global.FogEditions && global.FogEditions.normalize ? global.FogEditions.normalize(e) : (/2014/.test(String(e || '')) ? '5e-2014' : '5e-2024');
    return n === '5e-2014' ? '2014' : '2024';
  }
  function multiplier2014(count, size) {
    if (!count) return 1;
    var i = count === 1 ? 1 : count === 2 ? 2 : count <= 6 ? 3 : count <= 10 ? 4 : count <= 14 ? 5 : 6;
    if (size < 3) i += 1; else if (size >= 6) i -= 1;
    return MULTIPLIERS_2014[Math.max(0, Math.min(MULTIPLIERS_2014.length - 1, i))];
  }

  /**
   * o: { edition, level, size, monsters: [{ xp, count }] } →
   * { rules: '2024' | '2014', rulesLabel, raw, count, multiplier, adjusted, budgets: [{ key, label, xp }], tier: { label, cls } | null,
   *   adventureDifficulty: '' | 'Low' | 'Moderate' | 'High' }
   */
  function evaluate(o) {
    var rules = edition(o.edition);
    var level = Math.max(1, Math.min(20, parseInt(o.level, 10) || 1));
    var size = Math.max(1, Math.min(10, parseInt(o.size, 10) || 1));
    var raw = 0, count = 0;
    (o.monsters || []).forEach(function (m) { var n = Math.max(0, parseInt(m.count, 10) || 0); raw += (Number(m.xp) || 0) * n; count += n; });
    if (rules === '2024') {
      var b = BUDGET_2024[level];
      var budgets = [{ key: 'low', label: 'Low', xp: b[0] * size }, { key: 'moderate', label: 'Moderate', xp: b[1] * size }, { key: 'high', label: 'High', xp: b[2] * size }];
      var tier = !count ? null : raw <= budgets[0].xp ? { label: 'Low', cls: 'is-easy' } : raw <= budgets[1].xp ? { label: 'Moderate', cls: 'is-medium' } : raw <= budgets[2].xp ? { label: 'High', cls: 'is-hard' } : { label: 'Above High', cls: 'is-deadly' };
      return { rules: rules, rulesLabel: '2024 rules (SRD 5.2.1): XP budget per character, no group multiplier', raw: raw, count: count, multiplier: 1, adjusted: raw, budgets: budgets,
        tier: tier, adventureDifficulty: !tier ? '' : tier.label === 'Above High' ? 'High' : tier.label };
    }
    var t = THRESHOLDS_2014[level];
    var mult = multiplier2014(count, size);
    var adjusted = Math.round(raw * mult);
    var th = [{ key: 'easy', label: 'Easy', xp: t[0] * size }, { key: 'medium', label: 'Medium', xp: t[1] * size }, { key: 'hard', label: 'Hard', xp: t[2] * size }, { key: 'deadly', label: 'Deadly', xp: t[3] * size }];
    var tier14 = !count ? null : adjusted >= th[3].xp ? { label: 'Deadly', cls: 'is-deadly' } : adjusted >= th[2].xp ? { label: 'Hard', cls: 'is-hard' } : adjusted >= th[1].xp ? { label: 'Medium', cls: 'is-medium' } : adjusted >= th[0].xp ? { label: 'Easy', cls: 'is-easy' } : { label: 'Trivial', cls: 'is-easy' };
    return { rules: rules, rulesLabel: '2014 rules (DMG 2014): XP thresholds per character, × ' + mult + ' for ' + count + ' monster' + (count === 1 ? '' : 's') + (size < 3 ? ' (small party)' : size >= 6 ? ' (large party)' : ''), raw: raw, count: count, multiplier: mult, adjusted: adjusted, budgets: th,
      tier: tier14, adventureDifficulty: !tier14 ? '' : tier14.label === 'Medium' ? 'Moderate' : tier14.label === 'Hard' || tier14.label === 'Deadly' ? 'High' : 'Low' };
  }

  global.FogEncounterBudget = { evaluate: evaluate, edition: edition, multiplier2014: multiplier2014, BUDGET_2024: BUDGET_2024, THRESHOLDS_2014: THRESHOLDS_2014 };

  // CR string to numeric value
  function crNum(cr) {
    if (cr === '1/8') return 0.125;
    if (cr === '1/4') return 0.25;
    if (cr === '1/2') return 0.5;
    return parseFloat(cr) || 0;
  }

  var TYPES = ['Aberration', 'Beast', 'Celestial', 'Construct', 'Dragon', 'Elemental',
    'Fey', 'Fiend', 'Giant', 'Humanoid', 'Monstrosity', 'Ooze', 'Plant', 'Undead'];

  function render(host, ctx) {
    var alive = true;
    var monsters = [];
    var partyLevel = 5, partySize = 4;
    var filterType = '', filterCrMin = '', filterCrMax = '';
    var built = []; // { monster, count }
    var suggestions = [];
    var sending = false;
    var sent = null; // { count, started } after "Add to Combat"

    Comp().ready().then(function () {
      if (!alive) return;
      monsters = Comp().monsters().filter(function (m) { return m.complete; });
      draw();
    });

    var campaignEdition = ctx.campaign && ctx.campaign.rulesEdition;
    function evalFor(list, level, size) {
      return evaluate({ edition: campaignEdition, level: level, size: size, monsters: list.map(function (m) { return { xp: m.xp != null ? m.xp : (m.monster && m.monster.xp) || 0, count: m.count }; }) });
    }
    function builtXP() { return evalFor(built, partyLevel, partySize); }

    function suggest() {
      var budget = builtXP().budgets[1].xp; // aim at Moderate (2024) / Medium (2014)
      var maxCR = partyLevel + 3;
      suggestions = monsters.filter(function (m) {
        var cr = crNum(m.cr);
        if (cr > maxCR) return false;
        if (filterType && m.type.toLowerCase().indexOf(filterType.toLowerCase()) < 0) return false;
        if (filterCrMin !== '' && cr < parseFloat(filterCrMin)) return false;
        if (filterCrMax !== '' && cr > parseFloat(filterCrMax)) return false;
        return (m.xp || 0) <= budget;
      }).sort(function (a, b) { return (b.xp || 0) - (a.xp || 0); }).slice(0, 40);
    }

    // Encounter library (localStorage)
    var LIB_KEY = 'fog_encounter_library';
    function getLibrary() { try { return JSON.parse(localStorage.getItem(LIB_KEY) || '[]'); } catch (e) { return []; } }
    function saveLibrary(lib) { try { localStorage.setItem(LIB_KEY, JSON.stringify(lib)); } catch (e) { /* ignore */ } }

    function saveToLibrary(name) {
      if (!built.length) return;
      var xp = builtXP();
      var enc = {
        name: name || 'Encounter (' + new Date().toLocaleDateString() + ')',
        monsters: built.map(function (b) { return { id: b.monster.id, name: b.monster.name, cr: b.monster.cr, xp: b.monster.xp || 0, count: b.count }; }),
        adjustedXP: xp.adjusted,
        rawXP: xp.raw,
        rules: xp.rules,
        partyLevel: partyLevel,
        partySize: partySize,
        savedAt: new Date().toISOString()
      };
      var lib = getLibrary();
      lib.unshift(enc);
      if (lib.length > 50) lib = lib.slice(0, 50);
      saveLibrary(lib);
    }

    function loadFromLibrary(i) {
      var lib = getLibrary();
      var enc = lib[i];
      if (!enc) return;
      built = [];
      enc.monsters.forEach(function (m) {
        var found = monsters.find(function (x) { return x.id === m.id; });
        if (found) built.push({ monster: found, count: m.count });
        else built.push({ monster: { id: m.id, name: m.name, cr: m.cr, xp: m.xp, size: '', type: '' }, count: m.count });
      });
      draw();
    }

    async function saveToAdventure(ctx) {
      if (!built.length) return;
      if (!global.FogAdventureStore) {
        try { await global.FogCampaignRouter.loadScripts(['Dashboard/adventures/adventure-model.js', 'Dashboard/content-images.js', 'Dashboard/adventures/adventure-store.js']); } catch (e) { /* reported below */ }
      }
      var Store = global.FogAdventureStore;
      if (!Store) { UI().notice('Adventure module not loaded.', 'error'); return; }
      var r = await Store.list();
      if (!r.ok) { UI().notice(r.message, 'error'); return; }
      var advs = r.adventures;
      if (!advs.length) { UI().notice('You don\'t have any adventures yet. Create one from the Adventures page.', 'error'); return; }
      var options = advs.map(function (a) {
        return '<option value="' + esc(a.id) + '">' + esc(a.title) + '</option>';
      }).join('');
      var dlg = document.createElement('dialog');
      dlg.className = 'eb-save-dialog';
      dlg.innerHTML = '<form method="dialog"><h3>Save Encounter to Adventure</h3>' +
        '<label class="cw-field"><span>Adventure</span><select class="form-control" name="adv">' + options + '</select></label>' +
        '<label class="cw-field"><span>Encounter name</span><input class="form-control" name="name" value="Encounter" maxlength="120" required></label>' +
        '<p class="cw-muted">The encounter will be added to this adventure\'s encounter list.</p>' +
        '<div class="cw-actions"><button type="submit" class="btn btn-primary btn-sm" value="save">Save</button><button type="submit" class="btn btn-secondary btn-sm" value="cancel">Cancel</button></div></form>';
      host.appendChild(dlg);
      if (dlg.showModal) dlg.showModal(); else dlg.setAttribute('open', '');
      dlg.addEventListener('close', async function () {
        if (dlg.returnValue !== 'save') { dlg.remove(); return; }
        var form = dlg.querySelector('form');
        var advId = form.adv.value;
        var encName = form.name.value.trim() || 'Encounter';
        dlg.remove();
        var ag = await Store.get(advId);
        if (!ag.ok) { UI().notice(ag.message, 'error'); return; }
        var adv = ag.adventure;
        var Model = global.FogAdventureModel;
        if (!Model) { UI().notice('Adventure model not loaded.', 'error'); return; }
        var enc = Model.newEncounter(encName);
        enc.monsters = built.map(function (b) { return { ref: b.monster.id, name: b.monster.name, count: b.count }; });
        var xp = builtXP();
        enc.difficulty = xp.adventureDifficulty;
        enc.dmNotes = xp.rules === '2024' ? xp.raw + ' XP, ' + (xp.tier ? xp.tier.label : '') + ' for ' + partySize + ' level ' + partyLevel + ' characters (2024 rules).'
          : xp.adjusted + ' adjusted XP (' + xp.raw + ' raw × ' + xp.multiplier + '), ' + (xp.tier ? xp.tier.label : '') + ' for ' + partySize + ' level ' + partyLevel + ' characters (2014 rules).';
        adv.content.encounters = (adv.content.encounters || []).concat([enc]);
        var sr = await Store.save(adv);
        if (!sr.ok) { UI().notice(sr.message, 'error'); return; }
        UI().notice('Encounter "' + encName + '" saved to "' + adv.title + '".');
      });
    }

    // ---- a monster's full stat block, in a dialog (the renderer Monsters & Spells and Combat use) ----
    function entryOf(m) { return m ? monsters.find(function (x) { return x.id === m.id; }) || null : null; }
    function hasStats(m) { return !!entryOf(m); }
    function statsBtn(m, cls) {
      return '<button type="button" class="' + cls + '" data-eb-stats="' + esc(m.id) + '" aria-haspopup="dialog" aria-label="Stat block: ' + esc(m.name) + '" title="See ' + esc(m.name) + '\'s stat block">Stats</button>';
    }
    // The stat block's styles (Styles/Dashboard/compendium.css, scoped to .compendium-page) aren't part of this route:
    // added the first time a stat block opens, removed when the page closes.
    var addedStyle = null, styleReady = null;
    function ensureStatStyle() {
      if (styleReady) return styleReady;
      if (document.querySelector('link[href$="Dashboard/compendium.css"]')) return (styleReady = Promise.resolve());
      addedStyle = document.createElement('link');
      addedStyle.rel = 'stylesheet';
      addedStyle.href = '../Styles/Dashboard/compendium.css';
      addedStyle.setAttribute('data-eb-style', '');
      styleReady = new Promise(function (done) { addedStyle.onload = done; addedStyle.onerror = done; setTimeout(done, 1500); }); // never blocks for long
      document.head.appendChild(addedStyle);
      return styleReady;
    }
    async function showStats(id, opener) {
      var entry = entryOf({ id: id });
      if (!entry || !global.FogCompendiumRender) { UI().notice('This stat block couldn\'t be shown.', 'error'); return; }
      await ensureStatStyle();
      if (!alive || document.querySelector('dialog.cw-dialog[aria-label$=" stat block"]')) return;
      var d = UI().dialog('<div class="cw-dialog-body compendium-page cw-statblock">' + global.FogCompendiumRender.monster(entry) +
        '<div class="cw-dialog-actions"><a class="btn btn-secondary btn-sm" href="#bestiary/monster/' + encodeURIComponent(entry.key) + '">Open in the Bestiary</a><button type="button" class="btn btn-primary btn-sm" data-dialog-close>Close</button></div></div>',
        { label: entry.name + ' stat block', onClose: function () { if (opener && document.contains(opener)) opener.focus(); } });
      d.el.classList.add('cw-dialog-wide');
      d.el.addEventListener('click', function (e) { if (e.target.closest('a[href^="#"]')) d.close(); });
      var close = d.el.querySelector('[data-dialog-close]');
      if (close) close.focus();
    }

    function addMonster(m) {
      var existing = built.find(function (b) { return b.monster.id === m.id; });
      if (existing) { existing.count++; } else { built.push({ monster: m, count: 1 }); }
      draw();
    }

    function removeMonster(id) {
      var i = built.findIndex(function (b) { return b.monster.id === id; });
      if (i >= 0) {
        built[i].count--;
        if (built[i].count <= 0) built.splice(i, 1);
      }
      draw();
    }

    function draw() {
      suggest();
      var xp = builtXP();
      var diff = xp.tier;
      var top = xp.budgets[xp.budgets.length - 1].xp;
      var pct = top > 0 ? Math.min(100, Math.round(xp.adjusted / top * 100)) : 0;
      var tierCls = ['is-easy', 'is-medium', 'is-hard', 'is-deadly'];

      host.innerHTML = '<div class="cw-page cw-encounter">' +
        '<header class="cw-page-head"><div><h2 class="cw-page-title">Encounter Builder</h2>' +
        '<p class="cw-page-sub">Build CR-balanced encounters for your party and drop them into combat.</p></div></header>' +

        // Party config
        '<section class="eb-config cw-card">' +
        '<h3 class="eb-config-title">Party</h3>' +
        '<div class="eb-party-fields">' +
        '<label class="cw-field"><span>Party size</span><input type="number" class="form-control cw-num" id="eb-size" min="1" max="10" value="' + partySize + '"></label>' +
        '<label class="cw-field"><span>Average level</span><input type="number" class="form-control cw-num" id="eb-level" min="1" max="20" value="' + partyLevel + '"></label>' +
        '</div>' +
        '<div class="eb-budget">' +
        xp.budgets.map(function (bd, i) { return '<span class="eb-budget-tier ' + tierCls[i] + '">' + bd.label + (xp.rules === '2024' ? ' budget ' : ' from ') + bd.xp + ' XP</span>'; }).join('') +
        '</div><p class="eb-rules">' + esc(xp.rules === '2024'
          ? 'This campaign uses the 2024 rules (SRD 5.2.1): the monsters\' XP is added up and compared with the party\'s Low / Moderate / High budgets. There is no group multiplier.'
          : 'This campaign uses the 2014 rules (Dungeon Master\'s Guide 2014): the XP is multiplied by the number of monsters and compared with the Easy / Medium / Hard / Deadly thresholds.') + '</p>' +
        '</section>' +

        // Current encounter
        '<section class="eb-encounter cw-card">' +
        '<h3 class="eb-config-title">Current Encounter' +
        (xp.count > 0 ? ' <span class="eb-diff ' + diff.cls + '">' + diff.label + '</span>' : '') + '</h3>' +
        (built.length === 0
          ? '<p class="cw-muted">Add monsters from the list below to build your encounter.</p>'
          : '<div class="eb-built">' +
            built.map(function (b) {
              return '<div class="eb-built-row">' +
                (b.monster.imageUrl ? '<img class="eb-built-img" src="' + esc(b.monster.imageUrl) + '" alt="" loading="lazy">' : '<span class="eb-built-ph"></span>') +
                '<div class="eb-built-info"><strong>' + esc(b.monster.name) + '</strong><span class="cw-muted">CR ' + esc(b.monster.cr) + ' &middot; ' + (b.monster.xp || 0) + ' XP</span></div>' +
                '<span class="eb-built-count">&times;' + b.count + '</span>' +
                (hasStats(b.monster) ? statsBtn(b.monster, 'btn btn-secondary btn-sm eb-stats') : '') +
                '<button type="button" class="btn btn-secondary btn-sm" data-eb-add="' + esc(b.monster.id) + '">+</button>' +
                '<button type="button" class="btn btn-secondary btn-sm" data-eb-remove="' + esc(b.monster.id) + '">&minus;</button>' +
                '</div>';
            }).join('') +
            '</div>' +
            '<div class="eb-xp-bar"><div class="eb-xp-fill" style="width:' + pct + '%"></div></div>' +
            '<p class="eb-xp-label">' + (xp.rules === '2024' ? '<strong>' + xp.raw + ' XP</strong> for ' + xp.count + ' creature' + (xp.count !== 1 ? 's' : '') + ' (High budget ' + top + ' XP)' : '<strong>' + xp.adjusted + ' adjusted XP</strong> (' + xp.raw + ' raw, &times;' + xp.multiplier + ' for ' + xp.count + ' creature' + (xp.count !== 1 ? 's' : '') + ')') + '</p>'
        ) +
        (sent ? '<p class="eb-sent" role="status">' + sent.count + ' creature' + (sent.count === 1 ? ' is' : 's are') + ' in Combat' + (sent.started ? ' (joining the fight in progress)' : '') + '. <a class="btn btn-secondary btn-sm" href="#combat">Open Combat →</a></p>' : '') +
        (built.length > 0 && ctx.isDm ? '<div class="eb-actions"><button type="button" class="btn btn-primary btn-sm" data-eb="to-combat"' + (sending ? ' disabled' : '') + '>' + (sending ? 'Adding…' : 'Add to Combat') + '</button><button type="button" class="btn btn-secondary btn-sm" data-eb="save-adventure">Save to Adventure</button><button type="button" class="btn btn-secondary btn-sm" data-eb="save-library">Save to Library</button><button type="button" class="btn btn-secondary btn-sm" data-eb="clear">Clear encounter</button></div>' : '') +
        '</section>' +

        // Saved encounter library
        '<section class="eb-library cw-card">' +
        '<h3 class="cw-card-title">Encounter Library</h3>' +
        (function () {
          var lib = getLibrary();
          if (!lib.length) return '<p class="cw-muted">Save encounters here to reuse them later. They\'re stored on this device.</p>';
          return '<div class="eb-saved-list">' + lib.map(function (enc, i) {
            var ev = evalFor(enc.monsters, enc.partyLevel || partyLevel, enc.partySize || partySize);
            var diff = ev.tier || { label: '', cls: '' };
            return '<div class="eb-saved-row">' +
              '<div class="eb-saved-info"><strong>' + esc(enc.name) + '</strong>' +
              '<span class="cw-muted">' + enc.monsters.map(function (m) { return m.count + '× ' + esc(m.name); }).join(', ') +
              ' · ' + ev.adjusted + ' XP' + (ev.rules === '2014' ? ' adjusted' : '') + ' <span class="eb-diff ' + diff.cls + '">' + diff.label + '</span></span></div>' +
              '<div class="eb-saved-actions">' +
              '<button type="button" class="btn btn-secondary btn-sm" data-eb="load-lib" data-i="' + i + '">Load</button>' +
              '<button type="button" class="btn btn-secondary btn-sm" data-eb="del-lib" data-i="' + i + '">Delete</button></div></div>';
          }).join('') + '</div>';
        })() +
        '</section>' +

        // Monster catalog
        '<section class="eb-catalog">' +
        '<h3 class="eb-config-title">Monster Catalog <span class="cw-muted">(' + monsters.length + ' creatures)</span></h3>' +
        '<div class="eb-filters">' +
        '<select class="form-control" id="eb-type"><option value="">All types</option>' +
        TYPES.map(function (t) { return '<option value="' + t + '"' + (filterType === t ? ' selected' : '') + '>' + t + '</option>'; }).join('') +
        '</select>' +
        '<input type="number" class="form-control cw-num" id="eb-cr-min" placeholder="CR min" min="0" max="30" step="0.125" value="' + filterCrMin + '">' +
        '<input type="number" class="form-control cw-num" id="eb-cr-max" placeholder="CR max" min="0" max="30" step="0.125" value="' + filterCrMax + '">' +
        '</div>' +
        '<div class="eb-list">' +
        (suggestions.length === 0 ? '<p class="cw-muted">No monsters match your filters within budget.</p>' : suggestions.map(function (m) {
          // The row adds the monster; "Stats" beside it opens its stat block (two buttons, never one inside the other).
          return '<div class="eb-monster-item"><button type="button" class="eb-monster-row" data-eb-pick="' + esc(m.id) + '" aria-label="Add ' + esc(m.name) + ' (CR ' + esc(m.cr) + ', ' + (m.xp || 0) + ' XP)">' +
            (m.imageUrl ? '<img class="eb-row-img" src="' + esc(m.imageUrl) + '" alt="" loading="lazy">' : '<span class="eb-row-ph"></span>') +
            '<span class="eb-row-name">' + esc(m.name) + '</span>' +
            '<span class="eb-row-meta">' + esc(m.size + ' ' + m.type) + '</span>' +
            '<span class="eb-row-cr">CR ' + esc(m.cr) + '</span>' +
            '<span class="eb-row-xp">' + (m.xp || 0) + ' XP</span>' +
            '</button>' + statsBtn(m, 'eb-row-stats') + '</div>';
        }).join('')) +
        '</div></section></div>';

      // Event listeners
      var page = host.querySelector('.cw-encounter');
      if (!page) return;

      page.querySelector('#eb-size').addEventListener('change', function () {
        partySize = Math.max(1, Math.min(10, parseInt(this.value) || 4));
        draw();
      });
      page.querySelector('#eb-level').addEventListener('change', function () {
        partyLevel = Math.max(1, Math.min(20, parseInt(this.value) || 5));
        draw();
      });
      page.querySelector('#eb-type').addEventListener('change', function () {
        filterType = this.value;
        draw();
      });
      var crMinEl = page.querySelector('#eb-cr-min');
      var crMaxEl = page.querySelector('#eb-cr-max');
      if (crMinEl) crMinEl.addEventListener('change', function () { filterCrMin = this.value; draw(); });
      if (crMaxEl) crMaxEl.addEventListener('change', function () { filterCrMax = this.value; draw(); });

      page.addEventListener('click', function (e) {
        var st = e.target.closest('[data-eb-stats]');
        if (st) { showStats(st.dataset.ebStats, st); return; }
        var pick = e.target.closest('[data-eb-pick]');
        if (pick) {
          var m = monsters.find(function (x) { return x.id === pick.dataset.ebPick; });
          if (m) addMonster(m);
          return;
        }
        var add = e.target.closest('[data-eb-add]');
        if (add) {
          var ma = monsters.find(function (x) { return x.id === add.dataset.ebAdd; });
          if (ma) addMonster(ma);
          return;
        }
        var rm = e.target.closest('[data-eb-remove]');
        if (rm) { removeMonster(rm.dataset.ebRemove); return; }

        if (e.target.closest('[data-eb="clear"]')) { built = []; draw(); return; }

        if (e.target.closest('[data-eb="to-combat"]')) { addToCombat(ctx); return; }

        if (e.target.closest('[data-eb="save-library"]')) {
          UI().prompt({ title: 'Save to the library', label: 'Encounter name', confirmLabel: 'Save' }).then(function (name) {
            if (name !== null) { saveToLibrary(name || undefined); UI().notice('Encounter saved to library.'); draw(); }
          });
          return;
        }

        if (e.target.closest('[data-eb="save-adventure"]')) { saveToAdventure(ctx); return; }

        var loadLib = e.target.closest('[data-eb="load-lib"]');
        if (loadLib) { loadFromLibrary(parseInt(loadLib.dataset.i)); return; }

        var delLib = e.target.closest('[data-eb="del-lib"]');
        if (delLib) {
          var lib = getLibrary();
          lib.splice(parseInt(delLib.dataset.i), 1);
          saveLibrary(lib);
          draw();
          return;
        }
      });
    }

    /** The combat scripts this page needs only when the DM sends the encounter to Combat (loaded once, on demand). */
    async function ensureCombat() {
      if (global.FogCombatSession && global.FogCombatModel) return true;
      try { await global.FogCampaignRouter.loadScripts(['character-engine/data/srd-5.2.1-glossary.js', 'Campaign/combat-model.js', 'Campaign/combat-session.js']); }
      catch (e) { return false; }
      return !!global.FogCombatSession;
    }

    async function addToCombat(ctx) {
      if (!built.length || sending) return;
      sending = true;
      draw();
      var ok = await ensureCombat();
      if (!alive) return;
      if (!ok) { sending = false; UI().notice('Combat couldn\'t be loaded. Check your connection and try again.', 'error'); return; }
      var total = 0;
      for (var i = 0; i < built.length; i++) {
        var b = built[i];
        var res = await global.FogCombatSession.addMonsters(ctx, b.monster, b.count);
        if (!alive) return;
        if (!res.ok) { sending = false; UI().notice(res.message, 'error'); draw(); return; }
        total += res.count;
        sent = { count: total, started: res.started };
      }
      sending = false;
      UI().notice(total + ' creature' + (total === 1 ? '' : 's') + ' added to Combat.');
      draw();
    }

    draw();
    return function () { alive = false; if (addedStyle) { addedStyle.remove(); addedStyle = null; styleReady = null; } };
  }

  global.FogCampaignPages = global.FogCampaignPages || {};
  global.FogCampaignPages.encounterBuilder = { render: render };
})(window);
