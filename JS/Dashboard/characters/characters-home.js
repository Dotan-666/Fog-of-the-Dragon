(function (global) {
  'use strict';

  /** Confirmation through the shared app dialog (JS/fod-ui.js); the browser's own box only if that script is missing. */
  function ask(o) { return global.FodUI ? global.FodUI.confirm(o) : Promise.resolve(global.confirm(o.title + (o.message ? '\n\n' + o.message : ''))); }
  function tell(text) { if (global.FodUI) global.FodUI.toast(text, { kind: 'error' }); else global.alert(text); }

  var UI = function () {
    return global.FogCharacterUI;
  };

  var Registry = function () { return global.FogCharacterRegistry; };

  /**
   * New character: ask the server for a slot first (Free plan: 3), then create the draft and open the creator.
   * opts.foggie: the creator opens in "Create with Foggie" (the same draft, slot and limit as any new character).
   */
  async function startCreate(container, opts) {
    var draft = global.FogCharacterStore.createDraft();
    if (opts && opts.foggie) draft.wizard.openFoggie = true;
    var btns = container.querySelectorAll('#btn-create-character, #btn-empty-create-character, [data-create-foggie]');
    btns.forEach(function (b) { b.setAttribute('aria-busy', 'true'); });
    var slot = Registry() ? await Registry().claim(draft.id) : { ok: true };
    btns.forEach(function (b) { b.removeAttribute('aria-busy'); });
    if (!slot.ok) {
      showLimit(container, slot.limitReached ? null : slot.message);
      return;
    }
    var res = global.FogCharacterStore.save(draft);
    if (!res.ok) {
      showLimit(container, res.code === 'character_limit' ? null : res.message);
      return;
    }
    global.FogDashboardRouter.navigateTo('#characters/new/' + draft.id);
  }

  function showLimit(container, message) {
    var box = container.querySelector('#characters-limit');
    var esc = UI().escapeHtml;
    box.innerHTML = message
      ? '<p>' + esc(message) + '</p>'
      : '<h3>' + esc(limitTitle()) + '</h3><p>You can still open, edit, level up and delete the characters you have. To create more, delete one you no longer need, or move to a plan with more characters (' + esc(Registry() && Registry().PLANS_TEXT || 'Free 6, Adventurer 30, Dungeon Master 100, Guildmaster 300') + ').</p>' +
        '<div class="characters-limit-actions"><button type="button" class="btn btn-primary btn-sm" data-open="#upgrade">See the plans</button></div>';
    box.hidden = false;
    box.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }

  function limitTitle() {
    var u = Registry() && Registry().usage();
    return 'You\'ve reached your plan\'s limit' + (u && u.limit != null ? ' of ' + u.limit + ' characters' : ' of characters');
  }
  function usageText(u, localCount) {
    if (!u) return '';
    // u.plan is the server's id: dungeon-master is the Adventurer plan, fogger-of-the-dragons the Dungeon Master plan.
    var plan = { warlord: 'Free', 'dungeon-master': 'Adventurer', 'fogger-of-the-dragons': 'Dungeon Master', guildmaster: 'Guildmaster' }[u.plan] || u.plan;
    return u.limit != null ? u.count + ' / ' + u.limit + ' Characters' : u.count + ' Character' + (u.count === 1 ? '' : 's') + ' · no limit on the ' + plan + ' plan';
  }

  /**
   * The summary's rules edition, with the class/species names read from that edition's rules
   * (the store's summary names come from the active rules, which are the 2024 rules on this page).
   */
  function withEdition(summary) {
    var E = global.FogEditions;
    if (!E) return summary;
    var doc = null;
    try { doc = global.FogCharacterStore.get(summary.id); } catch (e) { doc = null; }
    var ed = E.ofCharacter(doc);
    var out = Object.assign({}, summary, { edition: ed });
    var hb = !!(doc && doc.rules && doc.rules.homebrew && global.FogHomebrewRules); // a homebrew race / class: names from its own copy
    if (doc && (ed !== E.active() || hb) && E.rulesFor(ed)) {
      E.withEdition(ed, function () {
        if (hb) global.FogHomebrewRules.ensure(doc);
        var Api = global.FogRulesApi;
        var cls = Api.getClass(doc.choices.classId);
        var sp = Api.getSpecies(doc.choices.speciesId);
        var sub = cls && Api.getSubclass(cls.id, doc.choices.subclassId);
        out.className = cls ? cls.name : null;
        out.subclassName = sub ? sub.name : null;
        out.speciesName = sp ? sp.name : null;
      });
    }
    return out;
  }

  function renderCard(summary) {
    var esc = UI().escapeHtml;
    var E = global.FogEditions;
    var isDraft = summary.status === 'draft';
    var meta = ['Level ' + summary.level];
    if (summary.speciesName) meta.push(summary.speciesName);
    if (summary.className) meta.push(summary.className + (summary.subclassName ? ' (' + summary.subclassName + ')' : ''));
    if (!summary.className && !summary.speciesName) meta.push('Class and ' + (E ? E.term(summary.edition, 'species') : 'Species').toLowerCase() + ' not chosen yet');
    var edition = E && summary.edition ? '<span class="character-card-edition" title="' + esc(E.label(summary.edition)) + '">' + esc(E.short(summary.edition)) + '</span> ' : '';

    var actions = isDraft
      ? '<button type="button" class="btn btn-primary" data-open="#characters/new/' + esc(summary.id) + '">Continue</button>'
      : '<button type="button" class="btn btn-primary" data-open="#characters/' + esc(summary.id) + '">View</button>' +
        '<button type="button" class="btn btn-secondary" data-open="#characters/' + esc(summary.id) + '/edit">Edit</button>';

    return (
      '<article class="character-card" data-id="' + esc(summary.id) + '">' +
      '<div class="character-card-portrait">' + UI().portraitHtml(summary.portraitDataUrl, '', summary.className) + '</div>' +
      '<div class="character-card-body">' +
      (isDraft ? '<span class="character-card-badge">Draft</span>' : '') +
      '<h3 class="character-card-name">' + esc(summary.name) + '</h3>' +
      '<p class="character-card-meta">' + edition + esc(meta.join(' · ')) + '</p>' +
      (summary.migrationNotice ? '<p class="character-card-notice">' + esc(summary.migrationNotice) + '</p>' : '') +
      '<div class="character-card-actions">' + actions +
      '<button type="button" class="btn btn-outline-crimson btn-sm" data-delete="' + esc(summary.id) + '" data-name="' + esc(summary.name) + '">Delete</button>' +
      '</div></div></article>'
    );
  }

  // Elements characters.html must provide. A missing one means the fragment didn't arrive complete
  // (for example a dev server that truncates responses), so stop with a clear message instead of a TypeError.
  var REQUIRED = ['#characters-empty-state', '#characters-list-section', '#characters-grid', '#btn-create-character', '#btn-empty-create-character'];

  function init(container) {
    var missing = REQUIRED.filter(function (sel) { return !container.querySelector(sel); });
    if (missing.length) {
      console.error('Characters page: fragment is missing ' + missing.join(', ') + '. Pages/Dashboard/characters.html may have been served incomplete.');
      container.innerHTML =
        '<div class="dashboard-fragment page-error-panel"><h2>Characters page didn\'t load completely</h2>' +
        '<p>Reload the page. If this keeps happening, the development server may be cutting off the page file.</p></div>';
      return null;
    }

    // This page reads names with the 2024 rules by default; 2014 characters are read with their own rules (see withEdition).
    var Ed = global.FogEditions;
    if (Ed) Ed.use(Ed.DEFAULT);
    var note = container.querySelector('#characters-srd-note');
    var loading2014 = false;

    var empty = container.querySelector('#characters-empty-state');
    var section = container.querySelector('#characters-list-section');
    var grid = container.querySelector('#characters-grid');

    var usageEl = container.querySelector('#characters-usage');
    var elsewhereEl = container.querySelector('#characters-elsewhere');

    function drawUsage() {
      var u = Registry() && Registry().usage();
      var local = global.FogCharacterStore.listSummaries();
      usageEl.textContent = usageText(u, local.length);
      usageEl.hidden = !u;
      usageEl.classList.toggle('is-full', !!(u && u.limit != null && u.count >= u.limit));
      var full = !!(Registry() && Registry().atLimit());
      container.querySelectorAll('#btn-create-character, #btn-empty-create-character, [data-create-foggie]').forEach(function (b) {
        b.setAttribute('aria-disabled', String(full));
        b.classList.toggle('is-limit', full);
        b.title = full ? 'Free plan limit reached: 3 characters' : '';
      });
      // Slots used by characters that aren't in this browser (characters are stored per browser).
      var ids = (u && u.ids) || [];
      var away = ids.filter(function (id) { return !local.some(function (c) { return c.id === id; }); });
      elsewhereEl.hidden = !away.length || !u || u.limit == null;
      if (away.length && u && u.limit != null) {
        elsewhereEl.innerHTML = '<p>' + away.length + ' of your character slots ' + (away.length === 1 ? 'is' : 'are') + ' used by characters that aren\'t in this browser (made on another device, or removed when browser data was cleared).</p>' +
          '<button type="button" class="btn btn-secondary btn-sm" data-free-slots>Free ' + (away.length === 1 ? 'this slot' : 'these slots') + '</button>';
      }
    }

    var gone = false;
    function refresh() {
      var list = global.FogCharacterStore.listSummaries().map(withEdition);
      empty.hidden = list.length > 0;
      section.hidden = list.length === 0;
      grid.innerHTML = list.map(renderCard).join('');
      // Attribution for every edition shown (the 2024 rules always; the 2014 rules when a 2014 character is listed).
      var editions = Ed ? Ed.list().map(function (e) { return e.id; }).filter(function (id) {
        return id === Ed.DEFAULT || list.some(function (s) { return s.edition === id; });
      }) : null;
      if (note) note.innerHTML = UI().attributionHtml(editions && editions.length > 1 ? editions : undefined);
      // 2014 characters: load the 2014 rules once, then redraw with their names.
      if (Ed && !loading2014 && list.some(function (s) { return s.edition === '5e-2014'; }) && !Ed.rulesFor('5e-2014')) {
        loading2014 = true;
        Ed.load('5e-2014').then(function (ok) { if (ok && !gone) refresh(); });
      }
      drawUsage();
    }

    // One delegated listener survives every re-render of the grid.
    grid.addEventListener('click', function (e) {
      var open = e.target.closest('[data-open]');
      if (open) {
        global.FogDashboardRouter.navigateTo(open.getAttribute('data-open'));
        return;
      }
      var del = e.target.closest('[data-delete]');
      if (del) {
        ask({ title: 'Delete "' + del.getAttribute('data-name') + '"?', message: 'The character is removed from this browser. This can’t be undone.', confirmLabel: 'Delete character', danger: true }).then(function (sure) {
          if (!sure) return;
          var id = del.getAttribute('data-delete');
          var res = global.FogCharacterStore.remove(id);
          if (!res.ok) tell(res.message);
          else if (Registry()) Registry().release(id).then(function () { container.querySelector('#characters-limit').hidden = true; refresh(); });
          refresh();
        });
      }
    });

    container.querySelector('#btn-create-character').addEventListener('click', function () { startCreate(container); });
    var importBtn = container.querySelector('#btn-import-character');
    if (importBtn) importBtn.addEventListener('click', function () {
      if (global.FogCharacterImport) global.FogCharacterImport.open(function () { refresh(); });
    });
    container.querySelector('#btn-empty-create-character').addEventListener('click', function () { startCreate(container); });
    container.querySelectorAll('[data-create-foggie]').forEach(function (b) {
      b.addEventListener('click', function () { startCreate(container, { foggie: true }); });
    });
    container.addEventListener('click', function (e) {
      var go = e.target.closest('#characters-limit [data-open]');
      if (go) { global.FogDashboardRouter.navigateTo(go.getAttribute('data-open')); return; }
      if (e.target.closest('[data-free-slots]')) {
        var u = Registry().usage();
        var local = global.FogCharacterStore.listSummaries().map(function (c) { return c.id; });
        var away = ((u && u.ids) || []).filter(function (id) { return local.indexOf(id) < 0; });
        if (!away.length) return;
        ask({ title: 'Free ' + away.length + ' slot' + (away.length === 1 ? '' : 's') + '?', message: 'Only do this if those characters are gone. If they still exist in another browser, that browser keeps them, but they stop counting until it is used again.', confirmLabel: 'Free slots' }).then(function (sure) {
          if (sure) Promise.all(away.map(function (id) { return Registry().release(id); })).then(refresh);
        });
      }
    });
    var onUsage = function () { drawUsage(); };
    global.addEventListener('fog:characters-usage', onUsage);

    refresh();
    if (Registry()) Registry().ready().then(drawUsage);
    return function cleanup() { gone = true; global.removeEventListener('fog:characters-usage', onUsage); };
  }

  global.FogPageInits = global.FogPageInits || {};
  global.FogPageInits.characters = init;
})(window);
