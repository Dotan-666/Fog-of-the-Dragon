/**
 * Adventures library (#adventures): the DM's written adventures with search, filters, sorting and actions.
 * Data comes from FogAdventureStore; the editor is #adventures/<id>.
 * Import (2026-12-27): an adventure file (FogAdventureModel.toFile, from "Download adventure file" here or in the editor)
 * becomes a new draft in your adventures; the model checks the file and the store saves it like any new adventure.
 */
(function (global) {
  'use strict';

  var M = function () { return global.FogAdventureModel; };
  var Store = function () { return global.FogAdventureStore; };
  var PREF_KEY = 'fog_adv_library';
  var SPARK = '<svg class="icon" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M12 3l1.8 4.6L18 9l-4.2 1.4L12 15l-1.8-4.6L6 9l4.2-1.4z"/><path d="M19 15l.9 2.1L22 18l-2.1.9L19 21l-.9-2.1L16 18l2.1-.9z"/></svg>';

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; });
  }
  function fmtDate(iso) {
    if (!iso) return '';
    if (global.FogAccount && global.FogAccount.relativeTime) return global.FogAccount.relativeTime(iso);
    return new Date(iso).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
  }
  function readPrefs() {
    try { return JSON.parse(global.sessionStorage.getItem(PREF_KEY) || '{}'); } catch (e) { return {}; }
  }
  function writePrefs(p) {
    try { global.sessionStorage.setItem(PREF_KEY, JSON.stringify(p)); } catch (e) { /* preference only */ }
  }
  /** Saves the adventure as a .fod-adventure.json file on this device. */
  function downloadFile(a) {
    var blob = new Blob([JSON.stringify(M().toFile(a), null, 2)], { type: 'application/json' });
    var link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = M().fileName(a);
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(function () { URL.revokeObjectURL(link.href); }, 4000);
    // Pictures stay in your account (see FogAdventureModel.toFile), so say so when there were some.
    if (M().imagePaths(a).length && global.FodUI && global.FodUI.toast) global.FodUI.toast('The file holds the whole adventure except its pictures.', { kind: 'info' });
  }

  function init(container) {
    var root = container.querySelector('#adventures-root');
    var $ = function (s) { return root.querySelector(s); };
    var router = global.FogDashboardRouter;
    var adventures = [];
    var loaded = false;
    var alive = true;
    var busy = false;
    var pendingDelete = null;
    var lastFocus = null;
    var prefs = Object.assign({ q: '', status: 'active', genre: '', sort: 'updated' }, readPrefs());
    // "Edit with Foggie" on each card (JS/Dashboard/foggy/foggie-adventures.js); one drawer at a time, for one adventure.
    var foggieOn = !!(global.FogFoggie && global.FogFoggie.adventureEdit);
    var foggieProgress = {};
    var foggieEdit = null;
    function openFoggieEdit(id, opener, resume) {
      if (foggieEdit && (foggieEdit.forId !== id || resume)) { foggieEdit.destroy(); foggieEdit = null; }
      if (!foggieEdit) {
        foggieEdit = global.FogFoggie.adventureEdit(root, { adventureId: id, resume: resume, navigate: function (h) { router.navigateTo(h); }, onChanged: function () { if (alive) load(); } });
        foggieEdit.forId = id;
      }
      foggieEdit.open(opener);
    }

    $('#adv-search').value = prefs.q;
    $('#adv-filter-status').value = prefs.status;
    $('#adv-sort').value = prefs.sort;

    // Create form options
    $('#adv-new-genre').innerHTML = '<option value="">Choose later</option>' + M().GENRES.map(function (g) { return '<option>' + esc(g) + '</option>'; }).join('');
    var levels = '<option value="">—</option>' + Array.from({ length: 20 }, function (_, i) { return '<option value="' + (i + 1) + '">' + (i + 1) + '</option>'; }).join('');
    $('#adv-new-min').innerHTML = levels;
    $('#adv-new-max').innerHTML = levels;

    function showStatus(msg) {
      $('#adv-status').textContent = msg || '';
      $('#adv-status').hidden = !msg;
    }

    function filtered() {
      var words = prefs.q.toLowerCase().split(/\s+/).filter(Boolean);
      return adventures.filter(function (a) {
        if (prefs.status === 'active' && a.status === 'archived') return false;
        if (prefs.status !== 'active' && prefs.status !== 'all' && a.status !== prefs.status) return false;
        if (prefs.genre && a.genre !== prefs.genre) return false;
        if (!words.length) return true;
        var hay = (a.title + ' ' + a.description + ' ' + a.genre + ' ' + a.theme).toLowerCase();
        return words.every(function (w) { return hay.indexOf(w) >= 0; });
      }).sort(function (x, y) {
        if (prefs.sort === 'title') return x.title.localeCompare(y.title);
        if (prefs.sort === 'level') {
          var lx = x.levelMin != null ? x.levelMin : x.levelMax != null ? x.levelMax : 99;
          var ly = y.levelMin != null ? y.levelMin : y.levelMax != null ? y.levelMax : 99;
          return lx - ly || x.title.localeCompare(y.title);
        }
        return String(y.updatedAt).localeCompare(String(x.updatedAt));
      });
    }

    // Each card: Edit (primary) and Read; the rarer actions (Foggie, Duplicate, Archive/Restore, Delete) sit in its "More"
    // menu. The menu items keep their data-adv-act, so the one click handler below runs them as before (2026-12-24).
    function menuItem(act, id, label, extra) {
      return '<button type="button" class="adv-menu-item' + (extra && extra.cls ? ' ' + extra.cls : '') + '" role="menuitem" tabindex="-1" data-adv-act="' + act + '" data-id="' + esc(id) + '"' +
        (extra && extra.dialog ? ' aria-haspopup="dialog"' : '') + '>' + (extra && extra.icon ? extra.icon : '') + '<span>' + label + '</span></button>';
    }
    function card(a) {
      var lvl = M().levelLabel(a);
      var fp = foggieProgress[a.id];
      var initial = (a.title || '?').trim().charAt(0).toUpperCase();
      var menuId = 'adv-menu-' + esc(a.id);
      // One line of facts instead of a row of small chips and a separate meta strip.
      var facts = [a.genre, a.theme, lvl, a.playtime, a.chapterCount + ' chapter' + (a.chapterCount === 1 ? '' : 's')].filter(Boolean).map(function (f) { return '<span class="adv-fact">' + esc(f) + '</span>'; });
      return '<article class="adv-card adv-status-' + esc(a.status) + '" data-id="' + esc(a.id) + '">' +
        '<a class="adv-card-cover" href="#adventures/' + esc(a.id) + '" data-adv-open="' + esc(a.id) + '" aria-label="Open ' + esc(a.title) + '">' +
        // No cover of its own: the adventure's painted plate (always the same one for this adventure), else its initial.
        (a.coverImage ? '<img src="' + esc(a.coverImage) + '" alt="">'
          : global.FodPlates && global.FodPlates.adventureCover ? '<img class="adv-cover-plate" src="' + esc(global.FodPlates.adventureCover(a.id)) + '" alt="" loading="lazy">'
          : '<span class="adv-cover-placeholder" aria-hidden="true">' + esc(initial) + '</span>') +
        // Draft is the usual state, so only Ready and Archived get a badge.
        (a.status !== 'draft' && M().STATUS_LABEL[a.status] ? '<span class="adv-badge adv-badge-' + esc(a.status) + '">' + esc(M().STATUS_LABEL[a.status]) + '</span>' : '') + '</a>' +
        '<div class="adv-card-body">' +
        '<h2 class="adv-card-title"><a href="#adventures/' + esc(a.id) + '" data-adv-open="' + esc(a.id) + '">' + esc(a.title) + '</a></h2>' +
        (a.description ? '<p class="adv-card-desc">' + esc(a.description) + '</p>' : '') +
        '<p class="adv-card-facts">' + facts.join('<span class="adv-sep" aria-hidden="true"> · </span>') + '</p>' +
        '<p class="adv-card-edited" title="' + esc(a.updatedAt ? new Date(a.updatedAt).toLocaleString() : '') + '">Edited ' + esc(fmtDate(a.updatedAt)) +
          (fp ? '<span class="adv-sep" aria-hidden="true"> · </span>Foggie wrote ' + fp.done + ' of ' + fp.total + ' chapters' : '') + '</p>' +
        '<div class="adv-card-actions">' +
        '<button type="button" class="btn btn-primary btn-sm" data-adv-act="edit" data-id="' + esc(a.id) + '">Edit</button>' +
        '<a class="btn btn-secondary btn-sm" href="#adventures/' + esc(a.id) + '/read" data-adv-read="' + esc(a.id) + '">Read</a>' +
        '<div class="adv-more">' +
        '<button type="button" class="adv-more-btn" data-adv-menu="' + menuId + '" aria-haspopup="menu" aria-expanded="false" aria-controls="' + menuId + '" aria-label="More actions for ' + esc(a.title) + '">' +
        '<svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="5" cy="12" r="1.8"/><circle cx="12" cy="12" r="1.8"/><circle cx="19" cy="12" r="1.8"/></svg></button>' +
        '<div class="adv-menu" id="' + menuId + '" role="menu" aria-label="More actions for ' + esc(a.title) + '" hidden>' +
        (foggieOn && fp ? menuItem('foggie-resume', a.id, 'Continue Foggie’s plan', { icon: SPARK, dialog: true }) : '') +
        (foggieOn ? menuItem('foggie', a.id, 'Edit with Foggie', { icon: SPARK, dialog: true }) : '') +
        menuItem('duplicate', a.id, 'Duplicate') +
        menuItem('download', a.id, 'Download adventure file') +
        menuItem(a.status === 'archived' ? 'restore' : 'archive', a.id, a.status === 'archived' ? 'Restore' : 'Archive') +
        '<div class="adv-menu-divider" role="separator"></div>' +
        menuItem('delete', a.id, 'Delete…', { cls: 'is-danger', dialog: true }) +
        '</div></div>' +
        '</div></div></article>';
    }

    // ---- The card "More" menu: one open at a time; Escape or a click outside closes it; arrow keys move inside it ----
    var openMenu = null;
    var menuFiredAt = 0; // a menu item just ran: the second click of a double-click must not reach the card below
    function closeMenu(focusTrigger) {
      if (!openMenu) return;
      var m = openMenu;
      openMenu = null;
      m.menu.hidden = true;
      m.btn.setAttribute('aria-expanded', 'false');
      m.btn.closest('.adv-card').classList.remove('has-open-menu');
      if (focusTrigger && document.contains(m.btn)) m.btn.focus();
    }
    function showMenu(btn, focusLast) {
      closeMenu(false);
      var menu = document.getElementById(btn.getAttribute('aria-controls'));
      if (!menu || !root.contains(menu)) return;
      menu.hidden = false;
      btn.setAttribute('aria-expanded', 'true');
      btn.closest('.adv-card').classList.add('has-open-menu');
      // Opens upward when there is no room below it.
      menu.classList.toggle('is-up', btn.getBoundingClientRect().bottom + menu.offsetHeight + 12 > global.innerHeight);
      openMenu = { btn: btn, menu: menu };
      var items = menu.querySelectorAll('[role="menuitem"]');
      if (items.length) items[focusLast ? items.length - 1 : 0].focus();
    }
    function onMenuKey(e) {
      if (!openMenu) {
        var trig = e.target.closest && e.target.closest('[data-adv-menu]');
        if (trig && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) { e.preventDefault(); showMenu(trig, e.key === 'ArrowUp'); }
        return;
      }
      var items = Array.prototype.slice.call(openMenu.menu.querySelectorAll('[role="menuitem"]'));
      var i = items.indexOf(document.activeElement);
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeMenu(true); }
      else if (e.key === 'ArrowDown') { e.preventDefault(); items[(i + 1) % items.length].focus(); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); items[(i - 1 + items.length) % items.length].focus(); }
      else if (e.key === 'Home') { e.preventDefault(); items[0].focus(); }
      else if (e.key === 'End') { e.preventDefault(); items[items.length - 1].focus(); }
      else if (e.key === 'Tab') closeMenu(false);
    }
    function onDocClick(e) {
      if (openMenu && !openMenu.menu.contains(e.target) && !openMenu.btn.contains(e.target)) closeMenu(false);
    }

    function render() {
      closeMenu(false);
      var hasAny = adventures.length > 0;
      foggieProgress = foggieOn && global.FogFoggie.adventureProgress ? global.FogFoggie.adventureProgress() : {};
      $('#adv-toolbar').hidden = !hasAny;
      $('#adv-empty').hidden = !loaded || hasAny;
      var genres = {};
      adventures.forEach(function (a) { if (a.genre) genres[a.genre] = 1; });
      var gsel = $('#adv-filter-genre');
      gsel.innerHTML = '<option value="">All genres</option>' + Object.keys(genres).sort().map(function (g) { return '<option' + (g === prefs.genre ? ' selected' : '') + '>' + esc(g) + '</option>'; }).join('');
      if (prefs.genre && !genres[prefs.genre]) prefs.genre = '';
      var list = filtered();
      // The count only says something when the search or filters hide some adventures.
      $('#adv-count').textContent = hasAny && list.length !== adventures.length ? list.length + ' of ' + adventures.length + ' adventure' + (adventures.length === 1 ? '' : 's') : '';
      $('#adv-count').hidden = !$('#adv-count').textContent;
      $('#adv-grid').innerHTML = hasAny
        ? (list.length ? list.map(card).join('') : '<div class="adv-no-results">' + (global.FodPlates ? global.FodPlates.emptyArt('lantern') : '') + 'No adventures match. <button type="button" class="link-btn" data-adv-act="clear-filters">Clear the search and filters</button></div>')
        : '';
      // One primary at a time: the first adventure's Edit (or the empty page's Create); the header's Create and the other
      // cards' Edit stay secondary.
      $('#adv-grid').querySelectorAll('.btn-primary').forEach(function (b, i) { if (i > 0) { b.classList.remove('btn-primary'); b.classList.add('btn-secondary'); } });
      // Once loaded, the header's Create is secondary too: the first card's Edit, or the empty page's Create, is the primary.
      var head = root.querySelector('.btn-primary[data-adv-act="new"]');
      if (head && loaded) { head.classList.remove('btn-primary'); head.classList.add('btn-secondary'); }
    }

    async function load() {
      var res = await Store().list();
      if (!alive) return;
      loaded = true;
      if (!res.ok) {
        showStatus(res.message);
        adventures = [];
      } else {
        showStatus('');
        adventures = res.adventures;
      }
      render();
    }

    function openModal(id) {
      lastFocus = document.activeElement;
      var m = $(id);
      m.classList.remove('hidden');
      m.setAttribute('aria-hidden', 'false');
      var f = m.querySelector('input, button.btn-outline-crimson, button');
      setTimeout(function () { if (f) f.focus(); }, 50);
    }
    function closeModals() {
      root.querySelectorAll('.adv-modal').forEach(function (m) { m.classList.add('hidden'); m.setAttribute('aria-hidden', 'true'); });
      pendingDelete = null;
      if (lastFocus && document.contains(lastFocus)) lastFocus.focus();
    }

    async function run(fn, okMsg) {
      if (busy) return null;
      busy = true;
      try {
        var r = await fn();
        if (!alive) return r;
        if (r && !r.ok) showStatus(r.message);
        else if (okMsg) showStatus('');
        return r;
      } finally {
        busy = false;
      }
    }

    async function onClick(e) {
      if (Date.now() - menuFiredAt < 400 && !e.target.closest('.adv-modal')) { e.preventDefault(); return; }
      var open = e.target.closest('[data-adv-open]');
      if (open && root.contains(open)) {
        e.preventDefault();
        router.navigateTo('#adventures/' + open.getAttribute('data-adv-open'));
        return;
      }
      var rd = e.target.closest('[data-adv-read]');
      if (rd && root.contains(rd)) {
        e.preventDefault();
        router.navigateTo('#adventures/' + rd.getAttribute('data-adv-read') + '/read');
        return;
      }
      var trig = e.target.closest('[data-adv-menu]');
      if (trig && root.contains(trig)) {
        if (openMenu && openMenu.btn === trig) closeMenu(false);
        else showMenu(trig, false);
        return;
      }
      var t = e.target.closest('[data-adv-act]');
      // A menu item: close the menu and hand focus back to its "More" button first, so a dialog the action opens
      // (Delete, Foggie) returns focus there when it closes.
      var fromMenu = t && openMenu && openMenu.menu.contains(t) ? openMenu.btn : null;
      if (fromMenu) { closeMenu(true); menuFiredAt = Date.now(); }
      if (!t || !root.contains(t)) {
        if (e.target.classList && e.target.classList.contains('adv-modal')) closeModals();
        return;
      }
      var act = t.getAttribute('data-adv-act');
      var id = t.getAttribute('data-id');
      var a = adventures.filter(function (x) { return x.id === id; })[0];
      if (act === 'new') {
        $('#adv-create-form').reset();
        $('#adv-create-error').hidden = true;
        openModal('#adv-create-modal');
      } else if (act === 'close-modal') {
        closeModals();
      } else if (act === 'edit') {
        router.navigateTo('#adventures/' + id);
      } else if ((act === 'foggie' || act === 'foggie-resume') && foggieOn) {
        openFoggieEdit(id, fromMenu || t, act === 'foggie-resume');
      } else if (act === 'import') {
        $('#adv-import-file').value = '';
        $('#adv-import-file').click();
      } else if (act === 'download') {
        var got = await run(function () { return Store().get(id); });
        if (got && got.ok) downloadFile(got.adventure);
      } else if (act === 'duplicate') {
        var d = await run(function () { return Store().duplicate(id); });
        if (d && d.ok) { adventures.unshift(d.adventure); render(); }
      } else if (act === 'archive' || act === 'restore') {
        var s = await run(function () { return Store().setStatus(id, act === 'archive' ? 'archived' : 'draft'); });
        if (s && s.ok) await load();
      } else if (act === 'delete' && a) {
        pendingDelete = a;
        $('#adv-delete-text').textContent = 'This permanently deletes "' + a.title + '" with its ' + a.chapterCount + ' chapter' + (a.chapterCount === 1 ? '' : 's') + ' and ' + a.sectionCount + ' section' + (a.sectionCount === 1 ? '' : 's') + ', and campaigns that use it keep running but lose the link.';
        $('#adv-delete-error').hidden = true;
        openModal('#adv-delete-modal');
      } else if (act === 'confirm-delete' && pendingDelete) {
        var target = pendingDelete;
        var r = await run(function () { return Store().remove(target.id); });
        if (r && r.ok) {
          var cards = Array.prototype.slice.call(root.querySelectorAll('[data-adv-act="edit"]'));
          var at = cards.findIndex(function (b) { return b.getAttribute('data-id') === target.id; });
          adventures = adventures.filter(function (x) { return x.id !== target.id; });
          closeModals();
          render();
          // focus where the card was (the next card's Edit, else the last one, else the heading), not <body>
          var left = root.querySelectorAll('[data-adv-act="edit"]');
          var next = left[Math.min(Math.max(at, 0), left.length - 1)] || root.querySelector('.page-title');
          if (next) { if (next.classList.contains('page-title')) next.setAttribute('tabindex', '-1'); next.focus(); }
        } else if (r) {
          $('#adv-delete-error').textContent = r.message;
          $('#adv-delete-error').hidden = false;
        }
      } else if (act === 'clear-filters') {
        prefs = { q: '', status: 'all', genre: '', sort: prefs.sort };
        $('#adv-search').value = '';
        $('#adv-filter-status').value = 'all';
        writePrefs(prefs);
        render();
      }
    }

    function onInput(e) {
      var t = e.target;
      if (t.id === 'adv-search') prefs.q = t.value.trim();
      else if (t.id === 'adv-filter-status') prefs.status = t.value;
      else if (t.id === 'adv-filter-genre') prefs.genre = t.value;
      else if (t.id === 'adv-sort') prefs.sort = t.value;
      else return;
      writePrefs(prefs);
      render();
    }

    async function onCreate(e) {
      e.preventDefault();
      var title = $('#adv-new-title').value.trim();
      var err = $('#adv-create-error');
      if (!title) {
        err.textContent = 'Give the adventure a title.';
        err.hidden = false;
        $('#adv-new-title').focus();
        return;
      }
      var lmin = $('#adv-new-min').value;
      var lmax = $('#adv-new-max').value;
      if (lmin && lmax && Number(lmin) > Number(lmax)) {
        err.textContent = 'The lowest level must not be higher than the highest level.';
        err.hidden = false;
        return;
      }
      var submit = $('#adv-create-form [type=submit]');
      submit.disabled = true;
      submit.textContent = 'Creating…';
      var r = await Store().create({ title: title, genre: $('#adv-new-genre').value, levelMin: lmin, levelMax: lmax });
      if (!alive) return;
      submit.disabled = false;
      submit.textContent = 'Create and open';
      if (!r.ok) {
        err.textContent = r.message;
        err.hidden = false;
        return;
      }
      closeModals();
      router.navigateTo('#adventures/' + r.adventure.id);
    }

    function onKey(e) {
      if (e.key === 'Escape' && root.querySelector('.adv-modal:not(.hidden)')) closeModals();
    }

    /** Import: the chosen file → a checked draft → saved as a new adventure, then listed first. */
    async function onImportFile(e) {
      var file = e.target.files && e.target.files[0];
      if (!file || busy) return;
      var toast = function (msg, kind) { if (global.FodUI && global.FodUI.toast) global.FodUI.toast(msg, { kind: kind || 'info' }); };
      var text;
      var isPdf = /\.pdf$/i.test(file.name || '') || file.type === 'application/pdf';
      if (isPdf) {
        // A PDF (2026-12-28): its text is read here in the browser (adventure-pdf.js) and imported like Markdown.
        if (!global.FogAdventurePdfImport) { showStatus('PDF import couldn\'t load: reload the page and try again.'); return; }
        showStatus('Reading the PDF…');
        var pdf;
        try { pdf = await global.FogAdventurePdfImport.toOutline(await file.arrayBuffer()); } catch (err) { pdf = { ok: false, message: 'This PDF couldn\'t be read.' }; }
        if (!alive) return;
        if (!pdf.ok) { showStatus(pdf.message); return; }
        text = pdf.text;
      } else {
        try { text = await file.text(); } catch (err) { showStatus('This file couldn\'t be read.'); return; }
      }
      // An adventure file (.json) or an adventure written elsewhere in Markdown, plain text or a PDF (FogAdventureModel.fromText).
      var parsed = isPdf || /\.(md|markdown|txt)$/i.test(file.name || '') ? M().fromText(text, file.name) : M().fromFile(text);
      if (!parsed.ok) { showStatus(parsed.message); return; }
      var r = await run(function () { return Store().create(parsed.adventure); });
      if (!alive || !r || !r.ok) return;
      showStatus('');
      prefs.status = prefs.status === 'ready' || prefs.status === 'archived' ? 'active' : prefs.status;
      $('#adv-filter-status').value = prefs.status;
      writePrefs(prefs);
      await load();
      toast(parsed.droppedImages ? 'Imported “' + r.adventure.title + '” as a draft without its pictures.' : 'Imported “' + r.adventure.title + '” as a draft.', 'success');
      var card = root.querySelector('.adv-card[data-id="' + (global.CSS && CSS.escape ? CSS.escape(r.adventure.id) : r.adventure.id) + '"] [data-adv-act="edit"]');
      if (card) card.focus();
    }

    root.addEventListener('keydown', onMenuKey);
    document.addEventListener('click', onDocClick);
    root.addEventListener('click', onClick);
    root.addEventListener('input', onInput);
    root.addEventListener('change', onInput);
    $('#adv-create-form').addEventListener('submit', onCreate);
    $('#adv-import-file').addEventListener('change', onImportFile);
    document.addEventListener('keydown', onKey);
    $('#adv-grid').innerHTML = '<p class="adv-loading">Loading your adventures…</p>';
    load();

    // "Write with Foggie" opens this page's own Foggie (JS/Dashboard/foggy/foggie-adventures.js) beside the library.
    var foggieBtn = $('[data-foggie-open]');
    var unbindFoggie = global.FogFoggie && global.FogFoggie.adventures
      ? global.FogFoggie.bind(foggieBtn, function () { return global.FogFoggie.adventures(root, { navigate: function (h) { router.navigateTo(h); }, onCreated: function () { if (alive) load(); }, onChanged: function () { if (alive) load(); } }); })
      : function () {};
    if (foggieBtn && !(global.FogFoggie && global.FogFoggie.adventures)) foggieBtn.hidden = true;

    return function cleanup() {
      alive = false;
      unbindFoggie();
      if (foggieEdit) foggieEdit.destroy();
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('click', onDocClick);
    };
  }

  global.FogPageInits = global.FogPageInits || {};
  global.FogPageInits.adventures = init;
})(window);
