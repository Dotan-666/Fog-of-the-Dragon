/**
 * Adventure editor (#adventures/<id>): details, chapters and sections with player-facing text kept apart from
 * private DM notes.
 *
 * Saving: changes autosave about a second after you stop typing (and immediately with Ctrl/Cmd+S or "Save now").
 * The status only says "Saved" after the database confirmed the write. Until then every change is also kept as a
 * local backup in this browser, so leaving the page, a failed save or a closed tab doesn't lose work: the next time the
 * adventure opens, the editor offers to restore it.
 *
 * Undo (2026-12-24): every change is kept as a snapshot (typing in one field within ~1.5 s counts as one step), up to
 * 80 steps. Undo / Redo in the header, and Ctrl/Cmd+Z, Ctrl/Cmd+Shift+Z or Ctrl+Y when the focus is not in a text field
 * (inside a field the browser's own undo works on the text). Deleting a chapter or a section happens at once and the
 * toast offers Undo, instead of asking first. Pictures whose files were already deleted from storage are left out of
 * an undone version (they can't come back).
 *
 * Header (simplified 2026-12-27): the save state, Undo / Redo, Read, a "More" menu (Status, Edit with Foggie, Export PDF,
 * Download adventure file) and Save, the page's one primary button ("Saved" and disabled while nothing is waiting). The
 * panels' own next steps are secondary buttons, so there is never a second primary on screen.
 *
 * Chapter rail (2026-12-27, owner): the chapter actions live in the outline, not in an Options menu: a trash icon on
 * hover (always shown on touch screens), drag a chapter to reorder it, or Alt+Up / Alt+Down on a focused chapter.
 * Chapter flow: "New scene" (the next moment of the story; Read and Run go through scenes in order) and "Add event" (a
 * fight, map, NPC, location, clue, treasure… inside the chapter), with a two-line guide, instead of an "Add section" picker.
 */
(function (global) {
  'use strict';

  var M = function () { return global.FogAdventureModel; };
  var Store = function () { return global.FogAdventureStore; };
  var AUTOSAVE_MS = 1200;

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; });
  }
  function clock(d) {
    return d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
  }
  function uidOfUser() {
    var acc = global.FogAccount && global.FogAccount.getAccount && global.FogAccount.getAccount();
    return acc ? acc.id : 'local';
  }
  /** "Download adventure file": the adventure as a .fod-adventure.json file (FogAdventureModel.toFile), which Import on
   *  the Adventures page reads back as a new draft. */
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

  /**
   * Way back to a campaign (2026-12-25): the Campaign adventure page opens the editor as
   * #adventures/<id>?return=<campaign.html?c=<uuid>#…>&label=<campaign name>. Only a relative campaign address in
   * the same folder is accepted (never a URL, protocol or //). Returns { href, label, qs } or null; qs carries the
   * pair on to the Read view and back so the way back isn't lost.
   */
  var RETURN_RE = /^campaign\.html\?c=[0-9a-f-]{36}(#[A-Za-z0-9\/_?=&%.-]*)?$/;
  function campaignReturn(query) {
    var q = query;
    if (!q) {
      q = {};
      var raw = String(global.location.hash || ''), i = raw.indexOf('?');
      if (i >= 0) raw.slice(i + 1).split('&').forEach(function (kv) {
        var j = kv.indexOf('=');
        if (j < 0) return;
        try { q[decodeURIComponent(kv.slice(0, j))] = decodeURIComponent(kv.slice(j + 1).replace(/\+/g, ' ')); } catch (e) { /* malformed: ignored */ }
      });
    }
    var href = typeof q['return'] === 'string' ? q['return'] : '';
    if (!RETURN_RE.test(href)) return null;
    var label = String(q.label || '').replace(/[\u202A-\u202E\u2066-\u2069]/g, '').replace(/\s+/g, ' ').trim(); // no text-direction tricks
    if (label.length > 40) label = label.slice(0, 39).trim() + '…';
    label = label || 'the campaign';
    return { href: href, label: label, qs: '?return=' + encodeURIComponent(href) + '&label=' + encodeURIComponent(label) };
  }

  function init(container, params) {
    var root = container.querySelector('#adventure-editor-root');
    var $ = function (s) { return root.querySelector(s); };
    var router = global.FogDashboardRouter;
    var id = params && params.id;
    var BACKUP_KEY = 'fog_adv_backup_' + uidOfUser() + '_' + id;
    var SEL_KEY = 'fog_adv_sel_' + id;
    var wayBack = campaignReturn(params && params.query);
    var readHash = function () { return '#adventures/' + encodeURIComponent(doc.id) + '/read' + (wayBack ? wayBack.qs : ''); };
    if (wayBack) {
      // A fresh link replaces "← Adventures" (the router bound an in-app click handler to that one): a normal page load to the campaign.
      var oldBack = root.querySelector('.adv-back');
      var toCampaign = document.createElement('a');
      toCampaign.className = 'btn-back adv-back adv-back-campaign';
      toCampaign.setAttribute('href', wayBack.href);
      toCampaign.textContent = '← Back to ' + wayBack.label;
      if (oldBack) oldBack.replaceWith(toCampaign);
    }

    var doc = null;
    var campaigns = [];
    var sel = { type: 'details' };
    var alive = true;
    var dirty = false;
    var saving = false;
    var againAfterSave = false;
    var saveTimer = null;
    var backupTimer = null;
    var outlineTimer = null;
    var extrasOpen = false; // "Pictures and assets" opened by the DM
    var lastSaved = null;
    var saveError = null;
    var conflict = false;
    var uploads = []; // images being uploaded: { hostId, name }
    var pendingDeletes = []; // removed image files, deleted from storage after the next confirmed save
    var undoStack = [];      // earlier versions of the adventure (JSON, without version/updatedAt)
    var redoStack = [];
    var lastSnap = null;     // the version after the last recorded change
    var lastSnapAt = 0;
    var lastSnapField = null;
    var goneForGood = {};    // image paths already deleted from storage
    var UNDO_MAX = 80;

    // -------------------------------------------------------------------------
    // Lookup helpers
    // -------------------------------------------------------------------------
    function chapterById(cid) { return doc.content.chapters.filter(function (c) { return c.id === cid; })[0] || null; }
    function sectionRef(cid, sid) {
      var c = chapterById(cid);
      var s = c && c.sections.filter(function (x) { return x.id === sid; })[0];
      return s ? { chapter: c, section: s, index: c.sections.indexOf(s) } : null;
    }
    function assetById(aid) { return (doc.content.assets || []).filter(function (x) { return x.id === aid; })[0] || null; }
    function validSel(s) {
      if (!s || s.type === 'details') return { type: 'details' };
      if (s.type === 'assets' || s.type === 'encounters') return s;
      if (s.type === 'asset' && assetById(s.id)) return s;
      if (s.type === 'chapter' && chapterById(s.id)) return s;
      if (s.type === 'section' && sectionRef(s.chapterId, s.id)) return s;
      return { type: 'details' };
    }

    // -------------------------------------------------------------------------
    // Save status, autosave and backup
    // -------------------------------------------------------------------------
    function renderSave() {
      var el = $('#adv-save');
      var state = conflict ? 'error' : saving ? 'saving' : saveError ? 'error' : dirty ? 'unsaved' : 'saved';
      el.className = 'adv-save adv-save-' + state;
      if (state === 'saving') el.innerHTML = '<span class="adv-dot"></span>Saving…';
      else if (state === 'unsaved') el.innerHTML = '<span class="adv-dot"></span>Unsaved changes';
      else if (state === 'saved') el.innerHTML = '<span class="adv-dot"></span>' + (lastSaved ? 'All changes saved · ' + esc(clock(lastSaved)) : 'Saved');
      else el.innerHTML = '<span class="adv-dot"></span>Not saved: ' + esc(saveError || 'unknown error') +
        (conflict ? ' <button type="button" class="link-btn" data-ed-act="reload">Reload</button>' : ' <button type="button" class="link-btn" data-ed-act="retry">Retry</button>');
      // Save: the one primary. Waiting changes (or a failed save) can be saved now; otherwise it says they are saved.
      var btn = $('#adv-save-now');
      if (btn && doc) {
        btn.textContent = state === 'saving' ? 'Saving…' : state === 'saved' ? 'Saved' : 'Save';
        btn.disabled = state === 'saving' || state === 'saved' || conflict;
      }
      renderUndo();
    }

    function writeBackup() {
      clearTimeout(backupTimer);
      backupTimer = setTimeout(function () {
        try {
          global.localStorage.setItem(BACKUP_KEY, JSON.stringify({ doc: doc, baseVersion: doc.version, at: new Date().toISOString() }));
        } catch (e) { /* storage full or blocked: the save still goes to the server */ }
      }, 300);
    }
    function clearBackup() {
      clearTimeout(backupTimer);
      try { global.localStorage.removeItem(BACKUP_KEY); } catch (e) { /* ignore */ }
    }
    function readBackup() {
      try { return JSON.parse(global.localStorage.getItem(BACKUP_KEY) || 'null'); } catch (e) { return null; }
    }

    function changed(field) {
      record(typeof field === 'string' ? field : null);
      dirty = true;
      saveError = null;
      writeBackup();
      clearTimeout(saveTimer);
      if (!conflict) saveTimer = setTimeout(saveNow, AUTOSAVE_MS);
      renderSave();
    }

    async function saveNow() {
      clearTimeout(saveTimer);
      if (!doc || conflict) return;
      if (saving) { againAfterSave = true; return; }
      var errs = M().validate(doc);
      if (errs.length) {
        saveError = errs[0];
        renderSave();
        return;
      }
      saving = true;
      renderSave();
      var sent = JSON.stringify(doc);
      var res = await Store().save(doc);
      saving = false;
      if (res.ok) {
        flushDeletes();
        doc.version = res.version;
        doc.updatedAt = res.updatedAt;
        lastSaved = new Date();
        saveError = null;
        if (JSON.stringify(Object.assign({}, doc, { version: JSON.parse(sent).version, updatedAt: JSON.parse(sent).updatedAt })) === sent) {
          dirty = false;
          clearBackup();
        } else {
          writeBackup();
          saveTimer = setTimeout(saveNow, AUTOSAVE_MS);
        }
      } else {
        saveError = res.message;
        conflict = !!res.conflict;
        writeBackup();
      }
      if (alive) renderSave();
      if (againAfterSave && alive) {
        againAfterSave = false;
        if (dirty) saveNow();
      }
    }

    function flushDeletes() {
      if (!pendingDeletes.length || !global.FogContentImages) return;
      var used = M().imagePaths(doc);
      var gone = pendingDeletes.filter(function (p) { return used.indexOf(p) < 0; });
      pendingDeletes = [];
      if (gone.length) { gone.forEach(function (p) { goneForGood[p] = true; }); global.FogContentImages.remove(gone); }
    }

    // -------------------------------------------------------------------------
    // Undo / redo (snapshots of the whole adventure, see the header comment)
    // -------------------------------------------------------------------------
    function snapshot() { return JSON.stringify(Object.assign({}, doc, { version: null, updatedAt: null })); }
    function resetHistory() { undoStack = []; redoStack = []; lastSnap = doc ? snapshot() : null; lastSnapAt = 0; lastSnapField = null; renderUndo(); }
    /** Called by changed(): keeps the version before this change, merging quick typing in one field into one step. */
    function record(field) {
      if (!doc || lastSnap === null) return;
      var now = snapshot();
      if (now === lastSnap) return;
      var merge = field && field === lastSnapField && Date.now() - lastSnapAt < 1500 && undoStack.length;
      if (!merge) {
        undoStack.push(lastSnap);
        if (undoStack.length > UNDO_MAX) undoStack.shift();
      }
      redoStack = [];
      lastSnap = now;
      lastSnapAt = Date.now();
      lastSnapField = field || null;
      renderUndo();
    }
    function stripGone(d) {
      var keep = function (im) { return !goneForGood[im.path]; };
      (d.content.chapters || []).forEach(function (c) {
        if (c.images) c.images = c.images.filter(keep);
        (c.sections || []).forEach(function (s) { if (s.images) s.images = s.images.filter(keep); });
      });
      (d.content.assets || []).forEach(function (x) { if (x.images) x.images = x.images.filter(keep); });
      return d;
    }
    function restoreSnap(json) {
      var keep = { id: doc.id, version: doc.version, updatedAt: doc.updatedAt };
      doc = stripGone(Object.assign(JSON.parse(json), keep));
      lastSnap = snapshot();
      lastSnapField = null;
      sel = validSel(sel);
      dirty = true;
      saveError = null;
      writeBackup();
      clearTimeout(saveTimer);
      if (!conflict) saveTimer = setTimeout(saveNow, AUTOSAVE_MS);
      renderAll(false);
    }
    function undo() {
      if (!undoStack.length || !doc) return false;
      redoStack.push(snapshot());
      restoreSnap(undoStack.pop());
      return true;
    }
    function redo() {
      if (!redoStack.length || !doc) return false;
      undoStack.push(snapshot());
      restoreSnap(redoStack.pop());
      return true;
    }
    function renderUndo() {
      var u = $('#adv-undo'), r = $('#adv-redo');
      if (u) u.disabled = !undoStack.length;
      if (r) r.disabled = !redoStack.length;
    }
    /** "Section deleted" with Undo, instead of a confirmation first. */
    function undoToast(text) {
      if (global.FodUI && global.FodUI.toast) global.FodUI.toast(text, { actionLabel: 'Undo', onAction: function () { undo(); }, duration: 8000 });
    }

    // -------------------------------------------------------------------------
    // Outline
    // -------------------------------------------------------------------------
    function renderOutline() {
      var st = M().stats(doc);
      var cur = sel;
      var html = '<button type="button" class="adv-ol-item adv-ol-details' + (cur.type === 'details' ? ' is-current' : '') + '" data-ed-sel="details"' + (cur.type === 'details' ? ' aria-current="true"' : '') + '>' +
        '<span class="adv-ol-icon" aria-hidden="true">❖</span><span class="adv-ol-text">Adventure details</span></button>' +
        '<div class="adv-ol-head"><span>Chapters</span><span class="adv-ol-count">' + st.chapters + '</span></div>';
      if (!doc.content.chapters.length) html += '<p class="adv-ol-empty">No chapters yet.</p>';
      html += '<ol class="adv-ol-chapters">' + doc.content.chapters.map(function (c, ci) {
        var open = (cur.type === 'chapter' && cur.id === c.id) || (cur.type === 'section' && cur.chapterId === c.id);
        return '<li class="adv-ol-chapter' + (open ? ' is-open' : '') + '" draggable="true" data-ol-cid="' + esc(c.id) + '">' +
          '<div class="adv-ol-row"><button type="button" class="adv-ol-item' + (cur.type === 'chapter' && cur.id === c.id ? ' is-current' : '') + '" data-ed-sel="chapter" data-cid="' + esc(c.id) + '" title="Drag to reorder, or Alt+Up / Alt+Down"' + (cur.type === 'chapter' && cur.id === c.id ? ' aria-current="true"' : '') + '>' +
          '<span class="adv-ol-grip" aria-hidden="true">⋮⋮</span><span class="adv-ol-num">' + (ci + 1) + '</span><span class="adv-ol-text">' + esc(c.title) + '</span><span class="adv-ol-count">' + c.sections.length + '</span></button>' +
          '<button type="button" class="adv-ol-trash" data-ed-act="chapter-delete" data-cid="' + esc(c.id) + '" aria-label="Delete chapter ' + (ci + 1) + ': ' + esc(c.title) + '" title="Delete chapter">' +
          '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 7h16"/><path d="M10 11v6M14 11v6"/><path d="M6 7l1 13h10l1-13"/><path d="M9 7V4h6v3"/></svg></button></div>' +
          // The open chapter ends with "+ Scene": a new scene at its end in one click (2026-12-28)
          (c.sections.length || open ? '<ol class="adv-ol-sections">' + c.sections.map(function (s) {
            var on = cur.type === 'section' && cur.id === s.id;
            return '<li><button type="button" class="adv-ol-item adv-ol-section' + (on ? ' is-current' : '') + '" data-ed-sel="section" data-cid="' + esc(c.id) + '" data-sid="' + esc(s.id) + '"' + (on ? ' aria-current="true"' : '') + '>' +
              '<span class="adv-ol-icon" aria-hidden="true" title="' + esc(M().KINDS[s.kind].label) + '">' + esc(M().KINDS[s.kind].icon) + '</span><span class="adv-ol-text">' + esc(s.title) + '</span></button></li>';
          }).join('') + (open && c.sections.length < M().LIMITS.sections ? '<li><button type="button" class="adv-ol-item adv-ol-addscene" data-ed-act="ol-add-scene" data-cid="' + esc(c.id) + '"><span class="adv-ol-icon" aria-hidden="true">+</span><span class="adv-ol-text">Scene</span></button></li>' : '') + '</ol>' : '') + '</li>';
      }).join('') + '</ol>' +
        '<button type="button" class="btn btn-secondary btn-sm adv-ol-add" data-ed-act="add-chapter"' + (doc.content.chapters.length >= M().LIMITS.chapters ? ' disabled' : '') + '>+ Add chapter</button>' +
        '<div class="adv-ol-head"><span>Encounters</span><span class="adv-ol-count">' + (doc.content.encounters || []).length + '</span></div>' +
        '<button type="button" class="adv-ol-item adv-ol-assets' + (cur.type === 'encounters' ? ' is-current' : '') + '" data-ed-sel="encounters"' + (cur.type === 'encounters' ? ' aria-current="true"' : '') + '><span class="adv-ol-icon" aria-hidden="true">⚔</span><span class="adv-ol-text">Encounters</span></button>' +
        '<div class="adv-ol-head"><span>Assets</span><span class="adv-ol-count">' + doc.content.assets.length + '</span></div>' +
        '<button type="button" class="adv-ol-item adv-ol-assets' + (cur.type === 'assets' ? ' is-current' : '') + '" data-ed-sel="assets"' + (cur.type === 'assets' ? ' aria-current="true"' : '') + '><span class="adv-ol-icon" aria-hidden="true">▤</span><span class="adv-ol-text">Assets &amp; book</span></button>' +
        (doc.content.assets.length ? '<ol class="adv-ol-sections adv-ol-assetlist">' + doc.content.assets.map(function (x) {
          var on = cur.type === 'asset' && cur.id === x.id;
          return '<li><button type="button" class="adv-ol-item adv-ol-section' + (on ? ' is-current' : '') + '" data-ed-sel="asset" data-aid="' + esc(x.id) + '"' + (on ? ' aria-current="true"' : '') + '>' +
            '<span class="adv-ol-icon" aria-hidden="true" title="' + esc(M().ASSET_TYPES[x.type].label) + '">' + esc(M().ASSET_TYPES[x.type].icon) + '</span><span class="adv-ol-text">' + esc(x.title) + '</span></button></li>';
        }).join('') + '</ol>' : '') +
        '<p class="adv-ol-stats">' + st.chapters + ' chapter' + (st.chapters === 1 ? '' : 's') + ' · ' + st.sections + ' section' + (st.sections === 1 ? '' : 's') + ' · ' + st.words.toLocaleString() + ' words</p>';
      $('#adv-outline').innerHTML = html;
    }
    function outlineSoon() {
      clearTimeout(outlineTimer);
      outlineTimer = setTimeout(function () { if (alive) renderOutline(); }, 250);
    }

    // -------------------------------------------------------------------------
    // Main panel
    // -------------------------------------------------------------------------
    function input(bind, value, label, opts) {
      opts = opts || {};
      return '<label class="adv-field' + (opts.wide ? ' adv-field-wide' : '') + '"><span class="adv-label">' + esc(label) + '</span>' +
        '<input type="text" class="form-control-dark" data-bind="' + bind + '" value="' + esc(value) + '" maxlength="' + (opts.max || 200) + '"' + (opts.placeholder ? ' placeholder="' + esc(opts.placeholder) + '"' : '') + (opts.required ? ' required' : '') + '></label>';
    }
    function area(bind, value, label, opts) {
      opts = opts || {};
      return '<label class="adv-field adv-field-wide ' + (opts.cls || '') + '"><span class="adv-label">' + (opts.icon ? '<span aria-hidden="true">' + opts.icon + '</span> ' : '') + esc(label) + (opts.hint ? ' <em>' + esc(opts.hint) + '</em>' : '') + '</span>' +
        '<textarea class="form-control-dark adv-text" data-bind="' + bind + '" rows="' + (opts.rows || 4) + '" maxlength="' + (opts.max || M().LIMITS.text) + '"' + (opts.placeholder ? ' placeholder="' + esc(opts.placeholder) + '"' : '') + '>' + esc(value) + '</textarea></label>';
    }
    function select(bind, value, label, options) {
      return '<label class="adv-field"><span class="adv-label">' + esc(label) + '</span><select class="form-control-dark" data-bind="' + bind + '">' +
        options.map(function (o) { var v = Array.isArray(o) ? o[0] : o; var t = Array.isArray(o) ? o[1] : (o || '—'); return '<option value="' + esc(v) + '"' + (String(v) === String(value == null ? '' : value) ? ' selected' : '') + '>' + esc(t) + '</option>'; }).join('') + '</select></label>';
    }
    function levelOptions() {
      return [['', '—']].concat(Array.from({ length: 20 }, function (_, i) { return [String(i + 1), String(i + 1)]; }));
    }

    /** Pictures and assets of a chapter or section, folded away until there are some (or the DM opens them). */
    function extras(host, chapterId, sectionId) {
      var nImg = (host.images || []).length;
      var nAs = M().assetsFor(doc, chapterId, sectionId).length;
      var count = function (n, w) { return n + ' ' + w + (n === 1 ? '' : 's'); };
      return '<details class="adv-extras"' + (nImg || nAs || extrasOpen ? ' open' : '') + '><summary><span class="adv-extras-title">Pictures and assets</span> <span class="adv-muted">' + count(nImg, 'picture') + ' · ' + count(nAs, 'asset') + '</span></summary>' +
        imagesBlock(host) + linkedAssetsBlock(chapterId, sectionId) + '</details>';
    }
    /** New scene + Add event (2026-12-27) and a two-line guide: what each one adds to the chapter. From a scene or event
     *  they add right after it; from the chapter, at its end. A map is an asset placed in this chapter. */
    function flowTools(c) {
      var full = c.sections.length >= M().LIMITS.sections;
      var assetsFull = doc.content.assets.length >= M().LIMITS.assets;
      var kinds = M().KIND_ORDER.filter(function (k) { return k !== 'scene'; });
      return '<div class="adv-flow"><div class="adv-flow-row" role="group" aria-label="Add to this chapter">' +
        '<button type="button" class="btn btn-secondary btn-sm" data-ed-act="add-section" data-kind="scene"' + (full ? ' disabled' : '') + '>+ New scene</button>' +
        '<details class="adv-event-menu"><summary class="btn btn-secondary btn-sm"' + (full ? ' aria-disabled="true"' : '') + '>+ Add event</summary><div class="adv-event-list" role="group" aria-label="Kinds of event">' +
        kinds.map(function (k) {
          var K = M().KINDS[k];
          return '<button type="button" class="adv-event-item" data-ed-act="add-section" data-kind="' + k + '"' + (full ? ' disabled' : '') + '><span class="adv-event-icon" aria-hidden="true">' + esc(K.icon) + '</span><span><strong>' + esc(K.label) + '</strong><span class="adv-muted">' + esc(K.hint) + '</span></span></button>';
        }).join('') +
        '<button type="button" class="adv-event-item" data-ed-act="add-asset" data-type="map" data-link-cid="' + esc(c.id) + '"' + (assetsFull ? ' disabled' : '') + '><span class="adv-event-icon" aria-hidden="true">' + esc(M().ASSET_TYPES.map.icon) + '</span><span><strong>Map</strong><span class="adv-muted">Upload, draw or make one with Foggie.</span></span></button>' +
        '</div></details></div>' +
        '<ul class="adv-flow-guide"><li><strong>New scene</strong> is the next moment of the story: Read and Run go through the scenes in order.</li>' +
        '<li><strong>Add event</strong> puts a fight, map, NPC, clue or treasure into this chapter.</li></ul></div>';
    }
    function chapterLabel(c) { return 'Chapter ' + (doc.content.chapters.indexOf(c) + 1) + ': ' + c.title; }
    /** Move earlier / Move later / Delete of the open chapter, section or asset, folded behind one small "Options" control. */
    function orderTools(label, buttons) {
      return '<details class="adv-panel-tools adv-order-tools"><summary aria-label="' + esc(label) + '">Options</summary>' +
        '<div class="adv-order-menu" role="group" aria-label="' + esc(label) + '">' + buttons + '</div></details>';
    }

    function detailsPanel() {
      var genres = M().GENRES.slice();
      if (doc.genre && genres.indexOf(doc.genre) < 0) genres.unshift(doc.genre);
      return '<section class="adv-panel"><header class="adv-panel-head"><div><p class="adv-crumb">Adventure details</p><h2>' + esc(doc.title) + '</h2></div></header>' +
        '<div class="adv-cover-edit">' +
        '<div class="adv-cover-preview">' + (doc.coverImage ? '<img src="' + esc(doc.coverImage) + '" alt="Cover">' : '<span class="adv-cover-placeholder" aria-hidden="true">' + esc((doc.title || '?').charAt(0).toUpperCase()) + '</span>') + '</div>' +
        '<div class="adv-cover-actions"><span class="adv-label">Cover image</span>' +
        '<label class="btn btn-secondary btn-sm adv-file-btn">Choose image<input type="file" accept="image/png,image/jpeg,image/webp,image/gif" data-ed-file="cover" hidden></label>' +
        (doc.coverImage ? ' <button type="button" class="link-btn" data-ed-act="remove-cover">Remove</button>' : '') +
        '<p class="adv-help">Resized to 640 px.</p><p class="adv-form-error" id="adv-cover-error" role="alert" hidden></p></div></div>' +
        '<div class="adv-fields">' +
        input('adv.title', doc.title, 'Title', { max: 100, wide: true, required: true }) +
        area('adv.description', doc.description, 'Short description', { rows: 3, max: 1000, placeholder: 'A one-paragraph pitch: what the adventure is about.' }) +
        '<details class="adv-more adv-field-wide"' + (doc.genre || doc.theme || doc.levelMin || doc.levelMax || doc.playtime ? ' open' : '') + '><summary>More details <span class="adv-muted">genre, theme, level, playtime</span></summary><div class="adv-fields">' +
        select('adv.genre', doc.genre, 'Genre', [''].concat(genres)) +
        input('adv.theme', doc.theme, 'Theme', { max: 80, placeholder: 'e.g. betrayal, a cursed bell, survival' }) +
        '<div class="adv-field"><span class="adv-label">Recommended party level</span><div class="adv-level-pair">' +
        '<select class="form-control-dark" data-bind="adv.levelMin" aria-label="Lowest level">' + levelOptions().map(function (o) { return '<option value="' + o[0] + '"' + (String(doc.levelMin == null ? '' : doc.levelMin) === o[0] ? ' selected' : '') + '>' + o[1] + '</option>'; }).join('') + '</select><span>to</span>' +
        '<select class="form-control-dark" data-bind="adv.levelMax" aria-label="Highest level">' + levelOptions().map(function (o) { return '<option value="' + o[0] + '"' + (String(doc.levelMax == null ? '' : doc.levelMax) === o[0] ? ' selected' : '') + '>' + o[1] + '</option>'; }).join('') + '</select></div></div>' +
        input('adv.playtime', doc.playtime, 'Estimated playtime', { max: 40, placeholder: 'e.g. 2–3 sessions, about 8 hours' }) +
        '</div></details>' +
        area('adv.notes', doc.notes, 'General notes', { rows: 6, max: M().LIMITS.notes, cls: 'adv-dm', icon: '🔒', hint: 'only you see these', placeholder: 'Themes to hit, the big secret, how it can end, prep reminders…' }) +
        '</div>' +
        '<section class="adv-linked"><h3>Campaigns using this adventure</h3>' + (campaigns.length
          ? '<ul>' + campaigns.map(function (c) { return '<li><a href="#campaigns/' + esc(c.id) + '" data-fog-go="#campaigns/' + esc(c.id) + '">' + esc(c.name) + '</a>' + (c.status === 'archived' ? ' <span class="adv-muted">· archived</span>' : '') + '</li>'; }).join('') + '</ul>'
          : '<p class="adv-help">None yet: choose it in a campaign\'s Settings to run it.</p>') + '</section>' +
        '<nav class="adv-pager" aria-label="Chapters"><span></span>' + (doc.content.chapters.length
          ? '<button type="button" class="btn btn-secondary btn-sm" data-ed-sel="chapter" data-cid="' + esc(doc.content.chapters[0].id) + '">' + esc(chapterLabel(doc.content.chapters[0])) + ' →</button>'
          : '<button type="button" class="btn btn-secondary btn-sm" data-ed-act="add-chapter">+ Add the first chapter</button>') + '</nav></section>';
    }

    function chapterPanel(c) {
      var ci = doc.content.chapters.indexOf(c);
      var n = doc.content.chapters.length;
      var prev = doc.content.chapters[ci - 1], next = doc.content.chapters[ci + 1];
      var navBtn = function (ch, dir) {
        return ch ? '<button type="button" class="adv-crumb-nav" data-ed-sel="chapter" data-cid="' + esc(ch.id) + '" aria-label="' + (dir < 0 ? 'Previous' : 'Next') + ' chapter: ' + esc(ch.title) + '" title="' + esc(chapterLabel(ch)) + '">' + (dir < 0 ? '‹' : '›') + '</button>'
          : '<span class="adv-crumb-nav is-off" aria-hidden="true">' + (dir < 0 ? '‹' : '›') + '</span>';
      };
      return '<section class="adv-panel"><header class="adv-panel-head"><div><p class="adv-crumb adv-crumb-chapters">' + navBtn(prev, -1) + '<span>Chapter ' + (ci + 1) + ' of ' + n + '</span>' + navBtn(next, 1) + '</p><h2>' + esc(c.title) + '</h2></div></header>' +
        '<div class="adv-fields">' +
        input('chapter.title', c.title, 'Chapter title', { max: 100, wide: true }) +
        area('chapter.summary', c.summary, 'Overview', { rows: 4, hint: 'what happens in this chapter', placeholder: 'The situation, the goal, how it starts and how it can end.' }) +
        area('chapter.dmNotes', c.dmNotes, 'DM notes', { rows: 4, cls: 'adv-dm', icon: '🔒', hint: 'only you see these', placeholder: 'Pacing, branches, what to prepare…' }) +
        '</div>' +
        '<section class="adv-sections"><div class="adv-sections-head"><h3>Scenes and events <span class="adv-muted">(' + c.sections.length + ')</span></h3></div>' +
        (c.sections.length ? '<ol class="adv-section-list">' + c.sections.map(function (s, si) {
          var fieldText = Object.keys(s.fields).map(function (k) { return s.fields[k]; }).join(' · ');
          var preview = (s.playerText || s.dmNotes || fieldText || '').replace(/\s+/g, ' ').slice(0, 160);
          return '<li class="adv-section-card"><button type="button" class="adv-section-open" data-ed-sel="section" data-cid="' + esc(c.id) + '" data-sid="' + esc(s.id) + '">' +
            '<span class="adv-kind adv-kind-' + esc(s.kind) + '"><span aria-hidden="true">' + esc(M().KINDS[s.kind].icon) + '</span> ' + esc(M().KINDS[s.kind].label) + '</span>' +
            '<strong>' + esc(s.title) + '</strong>' + (preview ? '<span class="adv-section-preview">' + esc(preview) + (preview.length >= 160 ? '…' : '') + '</span>' : '<span class="adv-section-preview adv-muted">Empty</span>') + '</button>' +
            '<span class="adv-section-tools">' +
            '<button type="button" class="adv-icon-btn" data-ed-act="section-up" data-sid="' + esc(s.id) + '"' + (si === 0 ? ' disabled' : '') + ' aria-label="Move ' + esc(s.title) + ' up">▲</button>' +
            '<button type="button" class="adv-icon-btn" data-ed-act="section-down" data-sid="' + esc(s.id) + '"' + (si === c.sections.length - 1 ? ' disabled' : '') + ' aria-label="Move ' + esc(s.title) + ' down">▼</button>' +
            '<button type="button" class="adv-icon-btn" data-ed-act="section-delete" data-sid="' + esc(s.id) + '" aria-label="Delete ' + esc(s.title) + '">✕</button></span></li>';
        }).join('') + '</ol>' : '<p class="adv-help">No scenes or events yet.</p>') +
        flowTools(c) + '</section>' +
        extras(c, c.id) +
        '<nav class="adv-pager" aria-label="Chapters">' +
        (prev ? '<button type="button" class="btn btn-secondary btn-sm" data-ed-sel="chapter" data-cid="' + esc(prev.id) + '">← ' + esc(chapterLabel(prev)) + '</button>' : '<button type="button" class="btn btn-secondary btn-sm" data-ed-sel="details">← Adventure details</button>') +
        (next ? '<button type="button" class="btn btn-secondary btn-sm" data-ed-sel="chapter" data-cid="' + esc(next.id) + '">' + esc(chapterLabel(next)) + ' →</button>'
          : '<button type="button" class="btn btn-secondary btn-sm" data-ed-act="add-chapter"' + (n >= M().LIMITS.chapters ? ' disabled' : '') + '>+ Add chapter</button>') +
        '</nav></section>';
    }

    // -------------------------------------------------------------------------
    // Assets (content.assets) and book layout settings (content.book)
    // -------------------------------------------------------------------------
    function linkLabel(x) {
      if (!x.link) return 'Not placed in a chapter';
      var c = chapterById(x.link.chapterId);
      var sec = x.link.sectionId && c ? c.sections.filter(function (y) { return y.id === x.link.sectionId; })[0] : null;
      return c ? c.title + (sec ? ' › ' + sec.title : '') : 'Not placed in a chapter';
    }
    function assetChips(list) {
      if (!list.length) return '';
      return '<ul class="adv-asset-chips">' + list.map(function (x) {
        return '<li><button type="button" class="adv-asset-chip" data-ed-sel="asset" data-aid="' + esc(x.id) + '"><span aria-hidden="true">' + esc(M().ASSET_TYPES[x.type].icon) + '</span> ' + esc(x.title) + ' <span class="adv-muted">' + esc(M().ASSET_TYPES[x.type].label) + '</span></button></li>';
      }).join('') + '</ul>';
    }
    /** Linked assets shown on a chapter or section, with a quick way to attach a new one there. */
    function linkedAssetsBlock(chapterId, sectionId) {
      var list = M().assetsFor(doc, chapterId, sectionId === undefined ? undefined : sectionId);
      var full = doc.content.assets.length >= M().LIMITS.assets;
      return '<section class="adv-linked-assets" aria-label="Assets used here"><div class="adv-images-head"><span class="adv-label">Assets used here <em>(' + list.length + ')</em></span>' +
        '</div>' +
        assetChips(list) +
        '<div class="adv-add-kinds" role="group" aria-label="Attach a new asset here">' + M().ASSET_ORDER.map(function (k) {
          return '<button type="button" class="adv-add-kind" data-ed-act="add-asset" data-type="' + k + '" data-link-cid="' + esc(chapterId) + '"' + (sectionId ? ' data-link-sid="' + esc(sectionId) + '"' : '') + ' title="' + esc(M().ASSET_TYPES[k].hint) + '"' + (full ? ' disabled' : '') + '><span aria-hidden="true">' + esc(M().ASSET_TYPES[k].icon) + '</span> ' + esc(M().ASSET_TYPES[k].label) + '</button>';
        }).join('') + '</div></section>';
    }

    function assetsPanel() {
      var list = doc.content.assets;
      var book = doc.content.book;
      var full = list.length >= M().LIMITS.assets;
      var groups = M().ASSET_ORDER.map(function (t) {
        var items = list.filter(function (x) { return x.type === t; });
        if (!items.length) return '';
        return '<section class="adv-asset-group"><h3><span aria-hidden="true">' + esc(M().ASSET_TYPES[t].icon) + '</span> ' + esc(M().ASSET_TYPES[t].plural) + ' <span class="adv-muted">(' + items.length + ')</span></h3><ul class="adv-asset-list">' + items.map(function (x) {
          return '<li class="adv-asset-card"><button type="button" class="adv-section-open" data-ed-sel="asset" data-aid="' + esc(x.id) + '"><strong>' + esc(x.title) + '</strong>' +
            '<span class="adv-section-preview">' + esc((x.summary || x.dmNotes || '').replace(/\s+/g, ' ').slice(0, 140) || 'Empty') + '</span>' +
            '<span class="adv-asset-meta">' + esc(linkLabel(x)) + (x.images.length ? ' · ' + x.images.length + ' image' + (x.images.length === 1 ? '' : 's') : '') + (x.printable ? ' · in the book' : '') + (x.playerVisible ? ' · players may see it' : '') + (x.origin === 'foggy' ? ' · <span class="adv-from-foggy">from Foggy</span>' : '') + '</span></button></li>';
        }).join('') + '</ul></section>';
      }).join('');
      return '<section class="adv-panel"><header class="adv-panel-head"><div><p class="adv-crumb">Adventure</p><h2>Assets &amp; book</h2></div></header>' +
        '<p class="adv-help">Place each NPC, map, monster, item or handout in a chapter or section, and choose what goes into the book.</p>' +
        '<div class="adv-add-kinds" role="group" aria-label="Add an asset">' + M().ASSET_ORDER.map(function (k) {
          return '<button type="button" class="adv-add-kind" data-ed-act="add-asset" data-type="' + k + '" title="' + esc(M().ASSET_TYPES[k].hint) + '"' + (full ? ' disabled' : '') + '><span aria-hidden="true">' + esc(M().ASSET_TYPES[k].icon) + '</span> ' + esc(M().ASSET_TYPES[k].label) + '</button>';
        }).join('') + '</div>' +
        (groups || '<p class="adv-empty-assets">No assets yet: add an NPC, a map or a handout above, or from any chapter or section.</p>') +
        (full ? '<p class="adv-help">This adventure has the maximum of ' + M().LIMITS.assets + ' assets.</p>' : '') +
        '<section class="adv-book" aria-labelledby="adv-book-h"><h3 id="adv-book-h">PDF book</h3>' +
        '<p class="adv-help"><strong>Export PDF</strong> uses these settings and leaves out assets not marked "In the book".</p>' +
        '<div class="adv-fields">' +
        select('book.pageSize', book.pageSize, 'Page size', [['letter', 'US Letter'], ['a4', 'A4']]) +
        '<label class="adv-check"><input type="checkbox" data-bind="book.appendix"' + (book.appendix ? ' checked' : '') + '> Add an appendix with the assets marked "In the book"</label>' +
        '<label class="adv-check"><input type="checkbox" data-bind="book.includeHandouts"' + (book.includeHandouts ? ' checked' : '') + '> Add handouts as separate pages to cut out</label>' +
        '</div><p class="adv-help">In the book: ' + list.filter(function (x) { return x.printable; }).length + ' of ' + list.length + ' assets.</p></section></section>';
    }

    function assetPanel(x) {
      var T = M().ASSET_TYPES[x.type];
      var idx = doc.content.assets.indexOf(x);
      var linkOptions = [['', 'Not placed in a chapter']];
      doc.content.chapters.forEach(function (c) {
        linkOptions.push([c.id + '|', c.title]);
        c.sections.forEach(function (sec) { linkOptions.push([c.id + '|' + sec.id, '\u00a0\u00a0\u00a0' + c.title + ' › ' + sec.title]); });
      });
      var linkVal = x.link ? x.link.chapterId + '|' + (x.link.sectionId || '') : '';
      var fields = T.fields.map(function (f) {
        var v = x.fields[f.key] || '';
        if (f.options) return select('afield.' + f.key, v, f.label, f.options.map(function (o) { return [o, o || '—']; }));
        return f.multiline ? area('afield.' + f.key, v, f.label, { rows: 3, max: M().LIMITS.field, placeholder: f.placeholder }) : input('afield.' + f.key, v, f.label, { max: M().LIMITS.field, placeholder: f.placeholder });
      }).join('');
      var refBlock = x.type === 'monster' || x.type === 'spell' || x.type === 'item'
        ? '<div class="adv-field adv-field-wide"><span class="adv-label">Rules reference <em>a stat block or spell in Monsters &amp; Spells, instead of copying it</em></span><div class="adv-ref-row">' +
          '<select class="form-control-dark" data-bind="asset.refSource" aria-label="Where the rules are"><option value="">—</option>' + Object.keys(M().REF_SOURCES).map(function (k) { return '<option value="' + k + '"' + (x.ref && x.ref.source === k ? ' selected' : '') + '>' + esc(M().REF_SOURCES[k]) + '</option>'; }).join('') + '</select>' +
          '<input type="text" class="form-control-dark" data-bind="asset.refName" value="' + esc(x.ref ? x.ref.name : '') + '" maxlength="120" placeholder="Name, e.g. Goblin Boss" aria-label="Name in that book"></div></div>'
        : '';
      return '<section class="adv-panel"><header class="adv-panel-head"><div>' +
        '<p class="adv-crumb"><button type="button" class="link-btn" data-ed-sel="assets">Assets</button> › ' + esc(T.label) + (x.origin === 'foggy' ? ' · <span class="adv-from-foggy">saved from Foggy</span>' : '') + '</p>' +
        '<h2><span aria-hidden="true">' + esc(T.icon) + '</span> ' + esc(x.title) + '</h2></div>' +
        orderTools('Asset options',
          '<button type="button" class="link-btn" data-ed-act="asset-up"' + (idx === 0 ? ' disabled' : '') + '>Move earlier</button>' +
          '<button type="button" class="link-btn" data-ed-act="asset-down"' + (idx === doc.content.assets.length - 1 ? ' disabled' : '') + '>Move later</button>' +
          '<button type="button" class="link-btn adv-danger-link" data-ed-act="asset-delete">Delete asset</button>') + '</header>' +
        '<div class="adv-fields">' +
        select('asset.type', x.type, 'Type', M().ASSET_ORDER.map(function (k) { return [k, M().ASSET_TYPES[k].label]; })) +
        input('asset.title', x.title, 'Name', { max: 120 }) +
        select('asset.link', linkVal, 'Used in', linkOptions) +
        fields + refBlock +
        area('asset.summary', x.summary, 'Description', { rows: 5, max: M().LIMITS.summary, cls: 'adv-player', icon: '📜', hint: 'what players may see or hear', placeholder: 'How it looks, what is written on it, what the players learn…' }) +
        area('asset.dmNotes', x.dmNotes, 'DM only', { rows: 5, cls: 'adv-dm', icon: '🔒', hint: 'never shown to players', placeholder: 'Secrets, stats, how to use it at the table…' }) +
        '<label class="adv-check"><input type="checkbox" data-bind="asset.printable"' + (x.printable ? ' checked' : '') + '> In the appendix of the printable book</label>' +
        '<label class="adv-check"><input type="checkbox" data-bind="asset.playerVisible"' + (x.playerVisible ? ' checked' : '') + '> Players may see the description and pictures</label>' +
        '</div>' + mapTools(x) + imagesBlock(x) + '</section>';
    }
    /** A Map asset: draw one or let Foggie make it (JS/Dashboard/adventures/adventure-maps.js); uploading is the picture
     *  drop zone under it. Both add a picture to this asset. */
    function mapTools(x) {
      if (x.type !== 'map' || !global.FogAdventureMaps) return '';
      var full = (x.images || []).length >= M().LIMITS.assetImages;
      return '<section class="adv-map-tools" aria-label="Make the map"><span class="adv-label">Make the map</span>' +
        '<div class="adv-flow-row"><button type="button" class="btn btn-secondary btn-sm" data-ed-act="map-draw"' + (full ? ' disabled' : '') + '>Draw a map</button>' +
        '<button type="button" class="btn btn-secondary btn-sm" data-ed-act="map-foggie"' + (full ? ' disabled' : '') + '>' + ((x.images || []).length ? 'Remake with Foggie' : 'Make with Foggie') + '</button></div>' +
        '<p class="adv-help">' + (full ? 'This map has the most pictures it can hold.' : 'Or drop a picture of your map below.') + '</p></section>';
    }

    /** An Encounter section: one tap to its fight in Encounters (made here, placed in this section, if it has none). */
    function fightRow(c, s) {
      if (s.kind !== 'encounter') return '';
      var e = (doc.content.encounters || []).find(function (x) { return x.sectionId === s.id; });
      var n = e ? (e.monsters || []).reduce(function (t, m) { return t + (Number(m.count) || 1); }, 0) : 0;
      return '<div class="adv-fight-row"><span class="adv-label">⚔ The fight</span>' +
        (e ? '<span class="adv-muted">' + esc(e.name) + (n ? ' · ' + n + ' monster' + (n === 1 ? '' : 's') : ' · no monsters yet') + '</span>' : '<span class="adv-muted">Not built yet</span>') +
        '<button type="button" class="btn btn-secondary btn-sm" data-ed-act="open-fight" data-cid="' + esc(c.id) + '" data-sid="' + esc(s.id) + '">' + (e ? 'Edit the fight' : 'Build the fight') + '</button></div>';
    }
    function sectionPanel(ref) {
      var c = ref.chapter;
      var s = ref.section;
      var kind = M().KINDS[s.kind];
      var all = [];
      doc.content.chapters.forEach(function (ch) { ch.sections.forEach(function (x) { all.push({ cid: ch.id, sid: x.id, title: x.title }); }); });
      var pos = all.findIndex(function (x) { return x.sid === s.id; });
      var prev = all[pos - 1];
      var next = all[pos + 1];
      var fields = kind.fields.map(function (f) {
        var v = s.fields[f.key] || '';
        if (f.options) return select('field.' + f.key, v, f.label, f.options.map(function (o) { return [o, o || '—']; }));
        return f.multiline ? area('field.' + f.key, v, f.label, { rows: 3, max: M().LIMITS.field, placeholder: f.placeholder }) : input('field.' + f.key, v, f.label, { max: M().LIMITS.field, placeholder: f.placeholder });
      }).join('');
      return '<section class="adv-panel"><header class="adv-panel-head"><div>' +
        '<p class="adv-crumb"><button type="button" class="link-btn" data-ed-sel="chapter" data-cid="' + esc(c.id) + '">' + esc(c.title) + '</button> › ' + esc(kind.label) + ' ' + (ref.index + 1) + ' of ' + c.sections.length + '</p>' +
        '<h2><span class="adv-kind adv-kind-' + esc(s.kind) + '" aria-hidden="true">' + esc(kind.icon) + '</span> ' + esc(s.title) + '</h2></div>' +
        orderTools('Section options',
          '<button type="button" class="link-btn" data-ed-act="section-up" data-sid="' + esc(s.id) + '"' + (ref.index === 0 ? ' disabled' : '') + '>Move earlier</button>' +
          '<button type="button" class="link-btn" data-ed-act="section-down" data-sid="' + esc(s.id) + '"' + (ref.index === c.sections.length - 1 ? ' disabled' : '') + '>Move later</button>' +
          '<button type="button" class="link-btn adv-danger-link" data-ed-act="section-delete" data-sid="' + esc(s.id) + '">Delete section</button>') + '</header>' +
        '<div class="adv-fields">' +
        select('section.kind', s.kind, 'Type', M().KIND_ORDER.map(function (k) { return [k, M().KINDS[k].label]; })) +
        input('section.title', s.title, 'Title', { max: 120 }) +
        fields +
        area('section.playerText', s.playerText, 'For the players', { rows: 8, cls: 'adv-player', icon: '📜', hint: 'read aloud or share', placeholder: s.kind === 'npc' ? 'What the NPC says or what the players see…' : 'Boxed text: what the players see, hear and feel.' }) +
        area('section.dmNotes', s.dmNotes, 'DM only', { rows: 8, cls: 'adv-dm', icon: '🔒', hint: 'secrets, clues, tactics — never shown to players', placeholder: 'What is really going on, checks and DCs, what happens next…' }) +
        '</div>' + fightRow(c, s) + extras(s, c.id, s.id) +
        flowTools(c) +
        '<nav class="adv-pager" aria-label="Sections">' +
        (prev ? '<button type="button" class="btn btn-secondary btn-sm" data-ed-sel="section" data-cid="' + esc(prev.cid) + '" data-sid="' + esc(prev.sid) + '">← ' + esc(prev.title) + '</button>' : '<span></span>') +
        '<span class="adv-muted">' + M().words(s.playerText + ' ' + s.dmNotes).toLocaleString() + ' words</span>' +
        (next ? '<button type="button" class="btn btn-secondary btn-sm" data-ed-sel="section" data-cid="' + esc(next.cid) + '" data-sid="' + esc(next.sid) + '">' + esc(next.title) + ' →</button>' : '<span></span>') +
        '</nav></section>';
    }

    // -------------------------------------------------------------------------
    // Images (chapters and sections): stored in the private "content-images" bucket, shown with signed URLs
    // -------------------------------------------------------------------------
    function imageHost() {
      if (sel.type === 'chapter') return chapterById(sel.id);
      if (sel.type === 'section') { var r = sectionRef(sel.chapterId, sel.id); return r && r.section; }
      if (sel.type === 'asset') return assetById(sel.id);
      return null;
    }
    function imageLimit(host) { return host && host.type && M().ASSET_TYPES[host.type] && host.fields && !host.sections ? M().LIMITS.assetImages : M().LIMITS.images; }
    function imagesBlock(host) {
      var list = host.images || [];
      var max = imageLimit(host);
      var full = list.length >= max;
      var busy = uploads.filter(function (u) { return u.hostId === host.id; });
      return '<section class="adv-images" aria-label="Images">' +
        '<div class="adv-images-head"><span class="adv-label">Images <em>(' + list.length + ' of ' + max + ')</em></span>' +
        '</div>' +
        (list.length || busy.length ? '<ul class="adv-image-grid">' + list.map(function (im, i) {
          return '<li class="adv-image' + (im.handout ? ' is-handout' : '') + '" data-img-id="' + esc(im.id) + '">' +
            '<button type="button" class="adv-image-frame" data-ed-act="img-view" data-img-id="' + esc(im.id) + '" aria-label="View image larger"><img data-img-path="' + esc(im.path) + '" alt="' + esc(im.caption || 'Adventure image') + '"><span class="adv-image-loading" aria-hidden="true"></span>' +
            (im.handout ? '<span class="adv-image-badge">Handout</span>' : '') + '</button>' +
            '<input type="text" class="form-control-dark adv-image-caption" data-img-caption="' + esc(im.id) + '" value="' + esc(im.caption) + '" maxlength="' + M().LIMITS.caption + '" placeholder="Caption" aria-label="Caption">' +
            '<div class="adv-image-row"><label class="adv-image-handout"><input type="checkbox" data-img-handout="' + esc(im.id) + '"' + (im.handout ? ' checked' : '') + '> Player handout</label>' +
            '<span class="adv-image-tools">' +
            '<button type="button" class="adv-icon-btn" data-ed-act="img-move" data-dir="-1" data-img-id="' + esc(im.id) + '"' + (i === 0 ? ' disabled' : '') + ' aria-label="Move left">◀</button>' +
            '<button type="button" class="adv-icon-btn" data-ed-act="img-move" data-dir="1" data-img-id="' + esc(im.id) + '"' + (i === list.length - 1 ? ' disabled' : '') + ' aria-label="Move right">▶</button>' +
            '<button type="button" class="adv-icon-btn" data-ed-act="img-remove" data-img-id="' + esc(im.id) + '" aria-label="Remove image">✕</button></span></div></li>';
        }).join('') + busy.map(function (u) {
          return '<li class="adv-image is-uploading"><div class="adv-image-frame"><span class="adv-image-spinner" aria-hidden="true"></span></div><p class="adv-help">Uploading ' + esc(u.name) + '…</p></li>';
        }).join('') + '</ul>' : '') +
        (full ? '<p class="adv-help">This has the maximum of ' + max + ' images.</p>'
          : '<label class="adv-dropzone" tabindex="0" data-dropzone><input type="file" accept="image/png,image/jpeg,image/webp,image/gif" multiple data-ed-file="images" hidden>' +
            '<span class="adv-dropzone-icon" aria-hidden="true"><svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="8.5" cy="9.5" r="1.8"/><path d="M21 16l-5.5-5.5L5 20"/></svg></span>' +
            '<span><strong>Drop images here</strong>, paste them, or <span class="adv-dropzone-link">choose files</span></span>' +
            '<span class="adv-help">JPG, PNG, WEBP or GIF, resized to 1600 px and private to you.</span></label>') +
        '<p class="adv-form-error" id="adv-img-error" role="alert" hidden></p></section>';
    }
    function refreshImages() {
      var host = imageHost();
      var block = $('#adv-main .adv-images');
      if (!host || !block) return;
      block.outerHTML = imagesBlock(host);
      hydrateImages();
    }
    function imageError(msg) {
      var el = $('#adv-img-error');
      if (!el) return;
      el.textContent = msg || '';
      el.hidden = !msg;
    }
    async function hydrateImages() {
      var imgs = Array.prototype.slice.call(root.querySelectorAll('img[data-img-path]'));
      if (!imgs.length || !global.FogContentImages) return;
      var res = await global.FogContentImages.urls(imgs.map(function (i) { return i.getAttribute('data-img-path'); }));
      if (!alive) return;
      imgs.forEach(function (img) {
        var url = res.urls && res.urls[img.getAttribute('data-img-path')];
        var frame = img.parentNode;
        if (url) {
          img.onload = function () { frame.classList.add('is-loaded'); };
          img.onerror = function () { frame.classList.add('is-missing'); };
          img.src = url;
        } else {
          frame.classList.add('is-missing');
        }
      });
      if (!res.ok) imageError(res.message);
    }
    async function addImages(files) {
      var host = imageHost();
      if (!host || !doc || conflict) return;
      if (!global.FogContentImages) { imageError('Images can\'t be added on this page.'); return; }
      files = Array.prototype.slice.call(files || []).filter(function (f) { return f && f.type && f.type.indexOf('image/') === 0; });
      if (!files.length) { imageError('That isn\'t an image file.'); return; }
      var max = imageLimit(host);
      var room = max - host.images.length - uploads.filter(function (u) { return u.hostId === host.id; }).length;
      if (room <= 0) { imageError('This already has the maximum of ' + max + ' images.'); return; }
      var skipped = Math.max(0, files.length - room);
      files = files.slice(0, room);
      imageError('');
      var jobs = files.map(function (f) { var u = { hostId: host.id, name: f.name || 'image' }; uploads.push(u); return { file: f, job: u }; });
      refreshImages();
      var errors = [];
      for (var i = 0; i < jobs.length; i++) {
        var res = await global.FogContentImages.upload('adventures', doc.id, jobs[i].file);
        uploads.splice(uploads.indexOf(jobs[i].job), 1);
        if (!alive) return;
        if (res.ok) {
          host.images.push(M().newImage(res.path, ''));
          changed();
        } else {
          errors.push(res.message);
        }
        if (imageHost() === host) refreshImages();
      }
      if (skipped) errors.push(skipped + ' image' + (skipped === 1 ? ' was' : 's were') + ' not added: the most is ' + max + '.');
      if (errors.length && imageHost() === host) imageError(errors.join(' '));
    }
    function imageById(host, imgId) {
      return (host && host.images || []).filter(function (im) { return im.id === imgId; })[0] || null;
    }
    function viewImage(im) {
      var img = root.querySelector('img[data-img-path="' + im.path + '"]');
      if (!img || !img.src) return;
      var box = document.createElement('div');
      box.className = 'adv-lightbox';
      box.setAttribute('role', 'dialog');
      box.setAttribute('aria-modal', 'true');
      box.setAttribute('aria-label', im.caption || 'Image');
      box.innerHTML = '<figure><img alt=""><figcaption></figcaption></figure><button type="button" class="adv-lightbox-close" aria-label="Close">✕</button>';
      box.querySelector('img').src = img.src;
      box.querySelector('img').alt = im.caption || 'Adventure image';
      box.querySelector('figcaption').textContent = im.caption || '';
      var close = function () { box.remove(); document.removeEventListener('keydown', esc_); };
      var esc_ = function (e) { if (e.key === 'Escape') close(); };
      box.addEventListener('click', function (e) { if (e.target === box || e.target.closest('.adv-lightbox-close')) close(); });
      document.addEventListener('keydown', esc_);
      root.appendChild(box);
      box.querySelector('.adv-lightbox-close').focus();
    }

    var encCleanup = null;
    function renderMain(focusFirst) {
      if (encCleanup && sel.type !== 'encounters') { encCleanup(); encCleanup = null; }
      sel = validSel(sel);
      try { global.sessionStorage.setItem(SEL_KEY, JSON.stringify(sel)); } catch (e) { /* preference only */ }
      var main = $('#adv-main');
      if (sel.type === 'chapter') main.innerHTML = chapterPanel(chapterById(sel.id));
      else if (sel.type === 'section') main.innerHTML = sectionPanel(sectionRef(sel.chapterId, sel.id));
      else if (sel.type === 'assets') main.innerHTML = assetsPanel();
      else if (sel.type === 'encounters') {
        main.innerHTML = '<section class="adv-panel" id="adv-enc"></section>';
        if (encCleanup) encCleanup();
        encCleanup = global.FogEncounterEditor ? global.FogEncounterEditor.mount(main.querySelector('#adv-enc'), {
          adventure: doc, onChange: function () { changed(); outlineSoon(); },
          // A monster opens in Monsters & Spells in this tab, with "← Back to <adventure>" there (FogNav); this encounter stays open.
          refLink: global.FogNav ? function (kind, key, label) { return global.FogNav.link('#bestiary-spells/' + kind + '/' + encodeURIComponent(key), label || doc.title); } : null,
          openId: global.FogNav ? global.FogNav.state('encOpen') : null,
          onOpen: function (oid) { if (global.FogNav) global.FogNav.state('encOpen', oid); },
        }) : null;
      }
      else if (sel.type === 'asset') main.innerHTML = assetPanel(assetById(sel.id));
      else main.innerHTML = detailsPanel();
      main.querySelectorAll('textarea.adv-text').forEach(grow);
      hydrateImages();
      if (focusFirst) {
        var f = main.querySelector('[data-bind$=".title"]');
        if (f) { f.focus(); f.select(); }
      }
    }
    function grow(t) {
      t.style.height = 'auto';
      t.style.height = Math.min(t.scrollHeight + 2, 1400) + 'px';
    }
    function renderAll(focusFirst) {
      $('#adv-ed-title').textContent = doc.title;
      $('#adv-ed-status').value = doc.status;
      renderKicker();
      renderOutline();
      renderMain(focusFirst);
      renderSave();
      renderFoggieBtn();
    }
    /** "Adventure · Draft": the status stays in view now that its picker is under "More". */
    function renderKicker() {
      var k = $('.adv-ed-kicker');
      if (k && doc) k.textContent = 'Adventure · ' + (M().STATUS_LABEL[doc.status] || doc.status);
    }
    function select_(s, focusFirst) {
      sel = s;
      renderOutline();
      renderMain(focusFirst);
      var main = $('#adv-main');
      if (!focusFirst) main.focus({ preventScroll: true });
      // Bring the top of the panel into view below the sticky headers, but only when it is above the screen.
      var head = $('.adv-ed-header');
      var offset = (parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--header-height')) || 0) + (head ? head.offsetHeight : 0) + 12;
      var top = main.getBoundingClientRect().top - offset;
      if (top < 0) global.scrollBy({ top: top, behavior: 'instant' });
    }

    // -------------------------------------------------------------------------
    // Events
    // -------------------------------------------------------------------------
    function onInput(e) {
      var t = e.target;
      var capId = t.getAttribute && t.getAttribute('data-img-caption');
      if (capId && doc) {
        var capImg = imageById(imageHost(), capId);
        if (capImg) { capImg.caption = t.value.slice(0, M().LIMITS.caption); changed('cap:' + capId); }
        return;
      }
      var bind = t.getAttribute && t.getAttribute('data-bind');
      if (!bind || !doc) return;
      var v = t.value;
      var parts = bind.split('.');
      var titleChanged = false;
      if (parts[0] === 'book') {
        doc.content.book[parts[1]] = t.type === 'checkbox' ? t.checked : v;
        changed();
        return;
      }
      if (parts[0] === 'asset' || parts[0] === 'afield') {
        var x = assetById(sel.id);
        if (!x) return;
        if (parts[0] === 'afield') x.fields[parts[1]] = v;
        else if (parts[1] === 'printable' || parts[1] === 'playerVisible') { x[parts[1]] = t.checked; changed(); return; }
        else if (parts[1] === 'type') {
          x.type = v;
          var keepA = {};
          M().ASSET_TYPES[v].fields.forEach(function (f) { if (x.fields[f.key]) keepA[f.key] = x.fields[f.key]; });
          x.fields = keepA;
          if (x.type !== 'monster' && x.type !== 'spell' && x.type !== 'item') x.ref = null;
          changed(); renderOutline(); renderMain(false);
          return;
        } else if (parts[1] === 'link') {
          var lp = v.split('|');
          x.link = lp[0] ? { chapterId: lp[0], sectionId: lp[1] || null } : null;
        } else if (parts[1] === 'refSource' || parts[1] === 'refName') {
          var src = parts[1] === 'refSource' ? v : (x.ref ? x.ref.source : '');
          var nm = parts[1] === 'refName' ? v : (x.ref ? x.ref.name : '');
          if (parts[1] === 'refName' && !src) { var srcSel = root.querySelector('[data-bind="asset.refSource"]'); src = srcSel ? srcSel.value : ''; }
          x.ref = src || nm ? { source: src || 'other', name: nm } : null;
        } else x[parts[1]] = v;
        titleChanged = parts[1] === 'title';
        if (t.tagName === 'TEXTAREA') grow(t);
        changed(sel.id + ':' + bind);
        outlineSoon();
        return;
      }
      if (parts[0] === 'adv') {
        if (parts[1] === 'levelMin' || parts[1] === 'levelMax') doc[parts[1]] = v === '' ? null : Number(v);
        else doc[parts[1]] = v;
        if (parts[1] === 'title') { $('#adv-ed-title').textContent = v.trim() || 'Untitled adventure'; titleChanged = true; }
      } else if (parts[0] === 'chapter') {
        var c = chapterById(sel.id);
        c[parts[1]] = v;
        titleChanged = parts[1] === 'title';
      } else if (parts[0] === 'section' || parts[0] === 'field') {
        var ref = sectionRef(sel.chapterId, sel.id);
        if (parts[0] === 'field') ref.section.fields[parts[1]] = v;
        else if (parts[1] === 'kind') {
          ref.section.kind = v;
          var keep = {};
          M().KINDS[v].fields.forEach(function (f) { if (ref.section.fields[f.key]) keep[f.key] = ref.section.fields[f.key]; });
          ref.section.fields = keep;
          changed();
          renderOutline();
          renderMain(false);
          return;
        } else ref.section[parts[1]] = v;
        titleChanged = parts[1] === 'title';
      }
      if (t.tagName === 'TEXTAREA') grow(t);
      if (titleChanged) {
        var h = $('#adv-main .adv-panel-head h2');
        if (h && sel.type !== 'section') h.textContent = v;
      }
      // typing in one field merges into one undo step (record() in the undo section)
      changed(t.tagName === 'SELECT' ? null : (sel.id || sel.type) + ':' + bind);
      outlineSoon();
    }

    /** Confirmations in the shared app dialog (JS/fod-ui.js); the browser's own box only if that script is missing. Resolves to true or false. */
    function ask(o) {
      return global.FodUI ? global.FodUI.confirm(o) : Promise.resolve(global.confirm(o.message ? o.title + ' ' + o.message : o.title));
    }

    function confirmDelete(what) {
      return ask({ title: 'Delete ' + what + '?', message: 'This cannot be undone once it is saved.', confirmLabel: 'Delete', danger: true });
    }

    async function onClick(e) {
      var go = e.target.closest('[data-fog-go]');
      if (go && root.contains(go)) {
        e.preventDefault();
        router.navigateTo(go.getAttribute('data-fog-go'));
        return;
      }
      var s = e.target.closest('[data-ed-sel]');
      if (s && root.contains(s) && doc) {
        var type = s.getAttribute('data-ed-sel');
        select_(type === 'details' ? { type: 'details' } : type === 'assets' ? { type: 'assets' } : type === 'encounters' ? { type: 'encounters' } : type === 'asset' ? { type: 'asset', id: s.getAttribute('data-aid') } : type === 'chapter' ? { type: 'chapter', id: s.getAttribute('data-cid') } : { type: 'section', chapterId: s.getAttribute('data-cid'), id: s.getAttribute('data-sid') }, false);
        return;
      }
      var a = e.target.closest('[data-ed-act]');
      if (!a || !root.contains(a)) return;
      var act = a.getAttribute('data-ed-act');
      if (act === 'retry') { saveNow(); return; }
      if (act === 'reload') { reload(); return; }
      if (act === 'restore-backup' || act === 'discard-backup') { handleBackup(act === 'restore-backup'); return; }
      if (!doc) return;
      var chapters = doc.content.chapters;
      if (act === 'add-chapter') {
        if (chapters.length >= M().LIMITS.chapters) return;
        var ch = M().newChapter('Chapter ' + (chapters.length + 1));
        chapters.push(ch);
        changed();
        select_({ type: 'chapter', id: ch.id }, true);
      } else if (act === 'chapter-up' || act === 'chapter-down') {
        var i = chapters.indexOf(chapterById(a.getAttribute('data-cid') || sel.id));
        M().move(chapters, i, act === 'chapter-up' ? -1 : 1);
        changed();
        renderOutline();
        renderMain(false);
      } else if (act === 'chapter-delete') {
        var cd = chapterById(a.getAttribute('data-cid') || sel.id);
        if (!cd) return;
        var wasOpen = (sel.type === 'chapter' && sel.id === cd.id) || (sel.type === 'section' && sel.chapterId === cd.id);
        var idx = chapters.indexOf(cd);
        chapters.splice(idx, 1);
        doc.content.assets.forEach(function (x) { if (x.link && x.link.chapterId === cd.id) x.link = null; }); // the assets stay, unplaced
        changed();
        var after = chapters[idx] || chapters[idx - 1];
        if (wasOpen) select_(after ? { type: 'chapter', id: after.id } : { type: 'details' }, false);
        else { renderOutline(); renderMain(false); }
        undoToast('Chapter "' + cd.title + '" deleted.');
      } else if (act === 'ol-add-scene') {
        var oc = chapterById(a.getAttribute('data-cid'));
        if (!oc || oc.sections.length >= M().LIMITS.sections) return;
        var os = M().newSection('scene');
        oc.sections.push(os);
        changed();
        select_({ type: 'section', chapterId: oc.id, id: os.id }, true);
      } else if (act === 'add-section') {
        var host = sel.type === 'chapter' ? chapterById(sel.id) : sel.type === 'section' ? chapterById(sel.chapterId) : null;
        if (!host || host.sections.length >= M().LIMITS.sections) return;
        var em = a.closest('details.adv-event-menu'); if (em) em.open = false;
        var ns = M().newSection(a.getAttribute('data-kind') || 'scene');
        var at = sel.type === 'section' ? host.sections.indexOf(sectionRef(host.id, sel.id).section) + 1 : host.sections.length;
        host.sections.splice(at, 0, ns);
        changed();
        select_({ type: 'section', chapterId: host.id, id: ns.id }, true);
      } else if (act === 'section-up' || act === 'section-down' || act === 'section-delete') {
        var cid = sel.type === 'section' ? sel.chapterId : sel.id;
        var ref = sectionRef(cid, a.getAttribute('data-sid'));
        if (!ref) return;
        if (act === 'section-delete') {
          ref.chapter.sections.splice(ref.chapter.sections.indexOf(ref.section), 1);
          doc.content.assets.forEach(function (x) { if (x.link && x.link.sectionId === ref.section.id) x.link.sectionId = null; });
          changed();
          if (sel.type === 'section') select_({ type: 'chapter', id: ref.chapter.id }, false);
          else { renderOutline(); renderMain(false); }
          undoToast('"' + ref.section.title + '" deleted.');
          return;
        }
        M().move(ref.chapter.sections, ref.index, act === 'section-up' ? -1 : 1);
        changed();
        renderOutline();
        renderMain(false);
      } else if (act === 'img-view' || act === 'img-move' || act === 'img-remove') {
        var ih = imageHost();
        var im = imageById(ih, a.getAttribute('data-img-id'));
        if (!im) return;
        if (act === 'img-view') { viewImage(im); return; }
        var ii = ih.images.indexOf(im);
        if (act === 'img-move') {
          M().move(ih.images, ii, Number(a.getAttribute('data-dir')));
        } else {
          if (!(await ask({ title: 'Remove this image' + (im.caption ? ' ("' + im.caption + '")' : '') + '?', confirmLabel: 'Remove', danger: true }))) return;
          ih.images.splice(ih.images.indexOf(im), 1);
          pendingDeletes.push(im.path);
        }
        changed();
        refreshImages();
      } else if (act === 'map-draw' || act === 'map-foggie') {
        var mx = sel.type === 'asset' ? assetById(sel.id) : null;
        if (!mx || !global.FogAdventureMaps) return;
        (async function () {
          var file = null;
          if (act === 'map-draw') file = await global.FogAdventureMaps.draw();
          else {
            var made = await global.FogAdventureMaps.foggie({ title: mx.title, description: mx.summary, remake: (mx.images || []).length > 0, loadService: function () { return global.FogFoggy ? null : router && router.loadScripts ? router.loadScripts(['Dashboard/foggy/foggy-service.js']) : null; } });
            file = made && made.file;
          }
          if (file && alive && sel.type === 'asset' && sel.id === mx.id) addImages([file]);
        })();
      } else if (act === 'add-asset') {
        if (doc.content.assets.length >= M().LIMITS.assets) return;
        var lcid = a.getAttribute('data-link-cid');
        var na = M().newAsset(a.getAttribute('data-type'), null, lcid ? { link: { chapterId: lcid, sectionId: a.getAttribute('data-link-sid') || null } } : null);
        if (lcid) na.link = { chapterId: lcid, sectionId: a.getAttribute('data-link-sid') || null };
        doc.content.assets.push(na);
        changed();
        select_({ type: 'asset', id: na.id }, true);
      } else if (act === 'asset-up' || act === 'asset-down') {
        var ai = doc.content.assets.indexOf(assetById(sel.id));
        M().move(doc.content.assets, ai, act === 'asset-up' ? -1 : 1);
        changed();
        renderOutline();
        renderMain(false);
      } else if (act === 'asset-delete') {
        var ad = assetById(sel.id);
        if (!ad || !(await confirmDelete('the ' + M().ASSET_TYPES[ad.type].label.toLowerCase() + ' "' + ad.title + '"'))) return;
        doc.content.assets.splice(doc.content.assets.indexOf(ad), 1);
        ad.images.forEach(function (im) { pendingDeletes.push(im.path); });
        changed();
        select_({ type: 'assets' }, false);
      } else if (act === 'open-fight') {
        var fsid = a.getAttribute('data-sid'), fcid = a.getAttribute('data-cid');
        if (!doc.content.encounters) doc.content.encounters = [];
        var fe = doc.content.encounters.find(function (x) { return x.sectionId === fsid; });
        if (!fe) {
          var fref = sectionRef(fcid, fsid);
          fe = M().newEncounter(fref ? fref.section.title : 'Encounter');
          fe.sectionId = fsid; fe.chapterId = fcid;
          doc.content.encounters.push(fe);
          changed();
        }
        if (global.FogNav) global.FogNav.state('encOpen', fe.id);
        select_({ type: 'encounters' }, false);
      } else if (act === 'remove-cover') {
        doc.coverImage = null;
        changed();
        renderMain(false);
      }
    }

    function onChange(e) {
      var t = e.target;
      if (t.id === 'adv-ed-status' && doc) {
        doc.status = t.value;
        renderKicker();
        changed();
        return;
      }
      var hoId = t.getAttribute('data-img-handout');
      if (hoId && doc) {
        var hoImg = imageById(imageHost(), hoId);
        if (hoImg) { hoImg.handout = t.checked; changed(); refreshImages(); }
        return;
      }
      if (t.getAttribute('data-ed-file') === 'images' && t.files && t.files.length) {
        var picked = Array.prototype.slice.call(t.files);
        t.value = '';
        addImages(picked);
        return;
      }
      if (t.getAttribute('data-ed-file') === 'cover' && t.files && t.files[0]) {
        var err = $('#adv-cover-error');
        global.FogAccount.compressImage(t.files[0], 640).then(function (dataUrl) {
          if (!/^data:image\/jpeg/.test(dataUrl) || dataUrl.length > 200000) throw new Error('That image is too large even after resizing. Try a smaller one.');
          doc.coverImage = dataUrl;
          changed();
          renderMain(false);
        }).catch(function (x) {
          if (!err) return;
          err.textContent = x.message || 'The image could not be used.';
          err.hidden = false;
        });
        t.value = '';
      }
      // Other fields (including selects, which also fire "input") are handled by onInput.
    }

    function inTextField(el) {
      return !!el && (el.isContentEditable || /^(TEXTAREA|SELECT)$/.test(el.tagName) || (el.tagName === 'INPUT' && !/^(button|checkbox|radio|file|submit|reset)$/i.test(el.type)));
    }
    function onKey(e) {
      if ((e.ctrlKey || e.metaKey) && (e.key === 's' || e.key === 'S')) {
        e.preventDefault();
        saveNow();
        return;
      }
      // Undo / redo of the whole adventure, except while typing in a field (the browser undoes the text there).
      if ((e.ctrlKey || e.metaKey) && !e.altKey && !inTextField(document.activeElement)) {
        var k = e.key.toLowerCase();
        if (k === 'z' && !e.shiftKey) { if (undo()) e.preventDefault(); }
        else if ((k === 'z' && e.shiftKey) || (k === 'y' && e.ctrlKey)) { if (redo()) e.preventDefault(); }
      }
    }
    function onBeforeUnload(e) {
      if (dirty || saving) {
        e.preventDefault();
        e.returnValue = '';
      }
    }

    // -------------------------------------------------------------------------
    // Loading, backups, reload
    // -------------------------------------------------------------------------
    function banner(html) {
      $('#adv-banner').innerHTML = html || '';
      $('#adv-banner').hidden = !html;
    }

    function handleBackup(restore) {
      var b = readBackup();
      if (restore && b && b.doc) {
        var keepVersion = doc.version;
        doc = M().normalize(b.doc);
        doc.id = id;
        doc.version = keepVersion;
        conflict = false;
        banner('');
        renderAll(false);
        changed();
      } else {
        clearBackup();
        banner('');
      }
    }

    async function load() {
      var res = await Store().get(id);
      if (!alive) return;
      if (!res.ok) {
        $('#adv-ed-title').textContent = res.notFound ? 'Adventure not found' : 'Adventure';
        banner('<p>' + esc(res.message) + '</p><p><a class="btn btn-secondary" href="#adventures" data-fog-go="#adventures">Back to Adventures</a></p>');
        $('#adv-save').textContent = '';
        $('#adv-save-now').hidden = true; // nothing to save or change here: only the way back
        $('#adv-ed-menu').hidden = true;
        return;
      }
      doc = res.adventure;
      campaigns = res.campaigns || [];
      try { sel = JSON.parse(global.sessionStorage.getItem(SEL_KEY) || 'null') || { type: 'details' }; } catch (e) { sel = { type: 'details' }; }
      $('#adv-ed-layout').hidden = false;
      $('#adv-ed-status').disabled = false;
      $('#adv-read').hidden = false;
      $('#adv-pdf').hidden = !global.FogAdventurePdf;
      $('#adv-file').hidden = false;
      $('#adv-read').setAttribute('href', readHash());
      $('#adv-read').setAttribute('data-fog-go', readHash());
      lastSaved = doc.updatedAt ? new Date(doc.updatedAt) : null;
      resetHistory();
      renderAll(false);
      var b = readBackup();
      if (b && b.doc && JSON.stringify(M().normalize(Object.assign({}, b.doc, { version: null, updatedAt: null, createdAt: null }))) !== JSON.stringify(M().normalize(Object.assign({}, doc, { version: null, updatedAt: null, createdAt: null })))) {
        var newer = b.baseVersion !== doc.version;
        banner('<p><strong>Unsaved changes were found</strong> from ' + esc(new Date(b.at).toLocaleString()) + ' in this browser' +
          (newer ? ', and restoring them replaces a newer version saved from another tab or device.' : ', and they were never saved to your account.') + '</p>' +
          '<p><button type="button" class="btn btn-secondary btn-sm" data-ed-act="restore-backup">Restore my unsaved changes</button> ' +
          '<button type="button" class="btn btn-secondary btn-sm" data-ed-act="discard-backup">Discard them</button></p>');
      } else if (b) {
        clearBackup();
      }
    }

    async function reload() {
      if (dirty && !(await ask({ title: 'Reload the saved version?', message: 'Your unsaved text stays in the local backup, and you can restore it afterwards.', confirmLabel: 'Reload' }))) return;
      conflict = false;
      saveError = null;
      dirty = false;
      await load();
    }

    function onDragOver(e) {
      var z = e.target.closest && e.target.closest('.adv-images');
      if (!z || !e.dataTransfer || Array.prototype.indexOf.call(e.dataTransfer.types || [], 'Files') < 0) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'copy';
      z.classList.add('is-dragover');
    }
    function onDragLeave(e) {
      var z = e.target.closest && e.target.closest('.adv-images');
      if (z && !z.contains(e.relatedTarget)) z.classList.remove('is-dragover');
    }
    function onDrop(e) {
      var z = e.target.closest && e.target.closest('.adv-images');
      if (!z) return;
      e.preventDefault();
      z.classList.remove('is-dragover');
      addImages(e.dataTransfer && e.dataTransfer.files);
    }
    function onPaste(e) {
      if (!doc || !imageHost() || !e.clipboardData) return;
      var files = Array.prototype.slice.call(e.clipboardData.files || []).filter(function (f) { return f.type && f.type.indexOf('image/') === 0; });
      if (!files.length) return; // plain text pastes normally
      e.preventDefault();
      addImages(files);
    }
    function onZoneKey(e) {
      var z = e.target.closest && e.target.closest('[data-dropzone]');
      if (z && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); z.querySelector('input[type=file]').click(); }
    }

    // -------------------------------------------------------------------------
    // Edit with Foggie (JS/Dashboard/foggy/foggie-adventures.js), loaded on first use. It works on THIS open document:
    // approved changes go through changed() and the normal save, so there is never a second copy to conflict with.
    // -------------------------------------------------------------------------
    var foggie = null;
    var foggieLoading = false;
    var foggieStyle = null;
    var FOGGIE_SCRIPTS = ['Dashboard/foggy/foggy-service.js', 'Dashboard/foggy/foggie-panel.js', 'Dashboard/foggy/foggie-adventures.js'];
    function foggieUnfinished() {
      var f = doc && doc.content.foggie;
      return !!(f && f.status !== 'done' && f.plan.chapters.length && f.next < f.plan.chapters.length);
    }
    function renderFoggieBtn() {
      var b = $('#adv-foggie');
      if (!b || !doc) return;
      b.hidden = false;
      b.querySelector('span').textContent = foggieUnfinished() ? 'Continue with Foggie' : 'Edit with Foggie';
    }
    /** The folder a loaded file came from (works on the dashboard and in the test harness alike). */
    function baseOf(selector, attr, tail) {
      var el = document.querySelector(selector);
      var v = el && el.getAttribute(attr);
      var i = v ? v.indexOf(tail) : -1;
      return i >= 0 ? v.slice(0, i) : null;
    }
    function loadFoggie() {
      if (!document.querySelector('link[href$="Dashboard/foggy.css"]')) {
        var sBase = baseOf('link[href$="Dashboard/adventures.css"]', 'href', 'adventures.css');
        if (sBase != null) {
          foggieStyle = document.createElement('link');
          foggieStyle.rel = 'stylesheet';
          foggieStyle.href = sBase + 'foggy.css';
          document.head.appendChild(foggieStyle);
        }
      }
      if (router && typeof router.loadScripts === 'function') return router.loadScripts(FOGGIE_SCRIPTS);
      var jBase = baseOf('script[src$="Dashboard/adventures/adventure-editor.js"]', 'src', 'Dashboard/adventures/adventure-editor.js') || '../JS/';
      var have = { 'Dashboard/foggy/foggy-service.js': function () { return global.FogFoggy; }, 'Dashboard/foggy/foggie-panel.js': function () { return global.FogFoggie && global.FogFoggie.panel; }, 'Dashboard/foggy/foggie-adventures.js': function () { return global.FogFoggie && global.FogFoggie.adventureEdit; } };
      return FOGGIE_SCRIPTS.reduce(function (chain, file) {
        return chain.then(function () {
          if (have[file]()) return null;
          return new Promise(function (resolve, reject) {
            var s = document.createElement('script');
            s.src = jBase + file;
            s.onload = resolve;
            s.onerror = function () { reject(new Error('Failed to load ' + file)); };
            document.body.appendChild(s);
          });
        });
      }, Promise.resolve());
    }
    async function settleSave() {
      for (var k = 0; k < 60 && (saving || (dirty && !saveError && !conflict)); k++) {
        if (!saving && dirty) await saveNow();
        else await new Promise(function (r) { setTimeout(r, 150); });
      }
    }
    function foggieAdapter() {
      return {
        id: id,
        get: function () { return Promise.resolve(doc ? { ok: true, adventure: doc } : { ok: false, message: 'The adventure is still loading.' }); },
        flush: async function () { if (dirty && !conflict) { await saveNow(); await settleSave(); } },
        commit: async function (mutate) {
          if (!doc) return { ok: false, message: 'The adventure is still loading.' };
          if (conflict) return { ok: false, message: 'This adventure was saved somewhere else and nothing was changed: reload it in the editor first.' };
          var err = mutate(doc);
          if (typeof err === 'string') return { ok: false, message: err };
          changed();
          renderAll(false);
          await saveNow();
          await settleSave();
          return saveError || conflict ? { ok: false, message: saveError || 'The adventure couldn\'t be saved.' } : { ok: true, adventure: doc };
        },
      };
    }
    async function openFoggie() {
      var btn = $('#adv-foggie');
      if (!doc || foggieLoading) return;
      if (!foggie) {
        foggieLoading = true;
        btn.disabled = true;
        btn.setAttribute('aria-busy', 'true');
        var failed = false;
        try { await loadFoggie(); } catch (e) { failed = true; }
        foggieLoading = false;
        btn.disabled = false;
        btn.removeAttribute('aria-busy');
        if (!alive) return;
        if (failed || !(global.FogFoggie && global.FogFoggie.adventureEdit)) {
          var msg = 'Foggie couldn\'t be loaded: check your connection and try again.';
          if (global.FodUI && global.FodUI.toast) global.FodUI.toast(msg, { kind: 'error' }); else banner('<p>' + esc(msg) + '</p>');
          return;
        }
        foggie = global.FogFoggie.adventureEdit(root, {
          adapter: foggieAdapter(),
          resume: foggieUnfinished(),
          navigate: function (h) { router.navigateTo(h); },
          focus: function () { return sel.type === 'chapter' ? sel.id : sel.type === 'section' ? sel.chapterId : ''; },
        });
      }
      foggie.open($('#adv-ed-menu summary') || btn); // the button itself sits in the closed "More" menu
    }
    $('#adv-foggie').addEventListener('click', openFoggie);
    // Chapter rail: drag a chapter onto another to move it there; Alt+Up / Alt+Down on a focused chapter does the same.
    var dragCid = null;
    function olClear() { root.querySelectorAll('.adv-ol-chapter.is-drop-before, .adv-ol-chapter.is-drop-after, .adv-ol-chapter.is-dragging').forEach(function (li) { li.classList.remove('is-drop-before', 'is-drop-after', 'is-dragging'); }); }
    function moveChapter(cid, to) {
      var list = doc.content.chapters;
      var from = list.indexOf(chapterById(cid));
      to = Math.max(0, Math.min(list.length - 1, to));
      if (from < 0 || from === to) return false;
      list.splice(to, 0, list.splice(from, 1)[0]);
      changed();
      renderOutline();
      renderMain(false);
      return true;
    }
    function focusChapter(cid) {
      var b = root.querySelector('.adv-ol-chapter[data-ol-cid="' + (global.CSS && CSS.escape ? CSS.escape(cid) : cid) + '"] [data-ed-sel="chapter"]');
      if (b) b.focus();
    }
    root.addEventListener('dragstart', function (e) {
      var li = e.target.closest && e.target.closest('.adv-ol-chapter[data-ol-cid]');
      if (!li || !doc) return;
      dragCid = li.getAttribute('data-ol-cid');
      li.classList.add('is-dragging');
      try { e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', dragCid); } catch (err) { /* old browser */ }
    });
    root.addEventListener('dragover', function (e) {
      if (!dragCid) return;
      var li = e.target.closest && e.target.closest('.adv-ol-chapter[data-ol-cid]');
      if (!li) return;
      e.preventDefault();
      var r = li.getBoundingClientRect();
      var before = e.clientY < r.top + r.height / 2;
      olClear();
      root.querySelector('.adv-ol-chapter[data-ol-cid="' + (global.CSS && CSS.escape ? CSS.escape(dragCid) : dragCid) + '"]').classList.add('is-dragging');
      li.classList.add(before ? 'is-drop-before' : 'is-drop-after');
    });
    root.addEventListener('drop', function (e) {
      if (!dragCid) return;
      var li = e.target.closest && e.target.closest('.adv-ol-chapter[data-ol-cid]');
      var cid = dragCid;
      dragCid = null;
      if (!li) { olClear(); return; }
      e.preventDefault();
      var list = doc.content.chapters;
      var target = list.indexOf(chapterById(li.getAttribute('data-ol-cid')));
      var from = list.indexOf(chapterById(cid));
      var after = li.classList.contains('is-drop-after');
      olClear();
      var to = target + (after ? 1 : 0);
      if (from < to) to -= 1;
      if (moveChapter(cid, to)) focusChapter(cid);
    });
    root.addEventListener('dragend', function () { dragCid = null; olClear(); });
    root.addEventListener('keydown', function (e) {
      if (!e.altKey || (e.key !== 'ArrowUp' && e.key !== 'ArrowDown')) return;
      var b = e.target.closest && e.target.closest('.adv-ol-chapter [data-ed-sel="chapter"]');
      if (!b || !doc) return;
      e.preventDefault();
      var cid = b.getAttribute('data-cid');
      var i = doc.content.chapters.indexOf(chapterById(cid));
      if (moveChapter(cid, i + (e.key === 'ArrowUp' ? -1 : 1))) focusChapter(cid);
    });
    root.addEventListener('dragover', onDragOver);
    root.addEventListener('dragleave', onDragLeave);
    root.addEventListener('drop', onDrop);
    root.addEventListener('keydown', onZoneKey);
    document.addEventListener('paste', onPaste);
    root.addEventListener('input', onInput);
    root.addEventListener('change', onChange);
    root.addEventListener('click', onClick);
    $('#adv-undo').addEventListener('click', function () { undo(); });
    $('#adv-redo').addEventListener('click', function () { redo(); });
    $('#adv-save-now').addEventListener('click', function () { if (doc && (dirty || saveError) && !conflict) saveNow(); });
    $('#adv-file').addEventListener('click', function () { if (doc) { closeEdMenu(false); downloadFile(doc); } });
    // "More": one open at a time; a choice, a click elsewhere or Escape closes it.
    function closeEdMenu(focusSummary) {
      var m = $('#adv-ed-menu');
      if (!m || !m.open) return;
      m.open = false;
      if (focusSummary) m.querySelector('summary').focus();
    }
    function onDocClickMenu(e) {
      root.querySelectorAll('details.adv-ed-menu[open], details.adv-order-tools[open], details.adv-event-menu[open]').forEach(function (d) { if (!d.contains(e.target)) d.open = false; });
    }
    function onMenuKey(e) {
      if (e.key !== 'Escape') return;
      var open = root.querySelector('details.adv-ed-menu[open], details.adv-order-tools[open], details.adv-event-menu[open]');
      if (open && open.contains(document.activeElement)) { e.preventDefault(); open.open = false; open.querySelector('summary').focus(); }
    }
    document.addEventListener('click', onDocClickMenu);
    root.addEventListener('keydown', onMenuKey);
    $('#adv-foggie').addEventListener('click', function () { closeEdMenu(false); });
    $('#adv-pdf').addEventListener('click', function () {
      closeEdMenu(false);
      if (!doc || !global.FogAdventurePdf) return;
      var cid = sel.type === 'chapter' ? sel.id : sel.type === 'section' ? sel.chapterId : null;
      var ci = cid ? doc.content.chapters.indexOf(chapterById(cid)) : -1;
      global.FogAdventurePdf.openDialog(doc, { chapter: ci >= 0 ? ci : null, opener: $('#adv-ed-menu summary') });
    });
    // "Pictures and assets" stays open once the DM opened it (the panels redraw after changes).
    root.addEventListener('toggle', function (e) { if (e.target && e.target.classList && e.target.classList.contains('adv-extras')) extrasOpen = e.target.open; }, true);
    document.addEventListener('keydown', onKey);
    global.addEventListener('beforeunload', onBeforeUnload);
    load();

    return function cleanup() {
      alive = false;
      if (foggie) foggie.destroy();
      if (foggieStyle) foggieStyle.remove();
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('click', onDocClickMenu);
      document.removeEventListener('paste', onPaste);
      global.removeEventListener('beforeunload', onBeforeUnload);
      clearTimeout(outlineTimer);
      if (dirty && !conflict) {
        // Leaving the editor: write the backup now and save in the background. If the save fails,
        // the backup is offered the next time this adventure opens.
        try { global.localStorage.setItem(BACKUP_KEY, JSON.stringify({ doc: doc, baseVersion: doc.version, at: new Date().toISOString() })); } catch (e) { /* ignore */ }
        alive = true; // let the background save finish its bookkeeping
        saveNow().then(function () { alive = false; });
      }
    };
  }

  global.FogPageInits = global.FogPageInits || {};
  global.FogPageInits.adventureEditor = init;
})(window);
