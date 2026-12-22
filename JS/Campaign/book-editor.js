/**
 * Book editor: a focused design workspace for the campaign book.
 *
 * FogBookEditor.attach(bookEl, campaignId, onReset) → { enterEdit, exitEdit, resetToDefault, hasSaved, destroy }
 *
 * "Edit book" opens a full-screen workspace: a top bar (save status, undo/redo, preview, cancel, save), a grouped
 * formatting toolbar, and the book as a page centred on a dark desk. The page is a copy of the book; nothing changes
 * until Save, and Cancel asks before throwing changes away.
 *
 * Where it's kept: in this browser (localStorage, one designed version per campaign), as before. It is stored as
 * { v: 2, html, savedAt, source } where `source` fingerprints the book it was designed from, so the book page can say
 * when memories were added or changed afterwards. Versions saved by the older editor (plain HTML) still load.
 *
 * No printing from the site (owner, 2026-12-05): the workspace has no Print button and the page being designed is
 * watermarked and protected like the book itself (FogBookRender.protect, opts.readerName). Buyers print their own
 * digital copy, which uses this design.
 */
(function (global) {
  'use strict';

  var STORAGE_PREFIX = 'fog_book_custom_';
  var HISTORY_MAX = 80;

  var STYLES = [
    ['p', 'Body text'], ['h2', 'Page title'], ['h3', 'Chapter title'], ['h4', 'Heading'], ['h5', 'Small heading'], ['blockquote', 'Quote'],
  ];
  var FONTS = [
    ['', 'Book font'], ["'EB Garamond', Georgia, serif", 'EB Garamond'], ["'Cinzel', Georgia, serif", 'Cinzel'],
    ["'Playfair Display', Georgia, serif", 'Playfair Display'], ['Georgia, serif', 'Georgia'], ["'Lato', Helvetica, sans-serif", 'Lato'],
    ["'Courier New', monospace", 'Typewriter'],
  ];
  var SIZES = [['', 'Size'], ['0.85rem', 'Small'], ['1rem', 'Normal'], ['1.15rem', 'Medium'], ['1.3rem', 'Large'], ['1.6rem', 'X-Large'], ['2rem', 'Huge']];
  var COLORS = [
    ['', 'Book ink (default)'], ['#2a2118', 'Ink'], ['#5b4b3d', 'Sepia'], ['#8b1523', 'Blood red'], ['#4a1a2e', 'Burgundy'],
    ['#d4a44c', 'Amber'], ['#1a3a1a', 'Forest'], ['#1a2a4a', 'Deep blue'], ['#999999', 'Grey'], ['#f5f5f5', 'White'],
  ];
  var HIGHLIGHTS = [
    ['', 'No highlight'], ['rgba(139,21,35,0.12)', 'Red tint'], ['rgba(201,185,138,0.28)', 'Gold tint'], ['rgba(26,58,26,0.12)', 'Green tint'],
    ['rgba(26,42,74,0.12)', 'Blue tint'], ['rgba(0,0,0,0.06)', 'Soft grey'],
  ];

  // Small line icons (24×24, stroke = currentColor)
  var ICONS = {
    undo: '<path d="M9 14 4 9l5-5"/><path d="M4 9h11a5 5 0 0 1 0 10h-3"/>',
    redo: '<path d="m15 14 5-5-5-5"/><path d="M20 9H9a5 5 0 0 0 0 10h3"/>',
    eye: '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
    print: '<path d="M6 9V2h12v7"/><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><rect x="6" y="14" width="12" height="8"/>',
    bold: '<path d="M6 4h8a4 4 0 0 1 0 8H6z"/><path d="M6 12h9a4 4 0 0 1 0 8H6z"/>',
    italic: '<line x1="19" y1="4" x2="10" y2="4"/><line x1="14" y1="20" x2="5" y2="20"/><line x1="15" y1="4" x2="9" y2="20"/>',
    underline: '<path d="M6 3v7a6 6 0 0 0 12 0V3"/><line x1="4" y1="21" x2="20" y2="21"/>',
    left: '<line x1="21" y1="6" x2="3" y2="6"/><line x1="15" y1="12" x2="3" y2="12"/><line x1="17" y1="18" x2="3" y2="18"/>',
    center: '<line x1="21" y1="6" x2="3" y2="6"/><line x1="17" y1="12" x2="7" y2="12"/><line x1="19" y1="18" x2="5" y2="18"/>',
    right: '<line x1="21" y1="6" x2="3" y2="6"/><line x1="21" y1="12" x2="9" y2="12"/><line x1="21" y1="18" x2="7" y2="18"/>',
    justify: '<line x1="21" y1="6" x2="3" y2="6"/><line x1="21" y1="12" x2="3" y2="12"/><line x1="21" y1="18" x2="3" y2="18"/>',
    image: '<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="9" cy="9" r="2"/><path d="m21 15-5-5L5 21"/>',
    divider: '<line x1="3" y1="12" x2="21" y2="12"/><circle cx="12" cy="12" r="1.5"/>',
    clear: '<path d="M4 7V4h16v3"/><path d="M9 20h6"/><path d="M12 4 8 20"/><line x1="15" y1="15" x2="21" y2="21"/><line x1="21" y1="15" x2="15" y2="21"/>',
    chevron: '<polyline points="6 9 12 15 18 9"/>',
  };
  function icon(n) { return '<svg class="bke-ico" viewBox="0 0 24 24" aria-hidden="true">' + ICONS[n] + '</svg>'; }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function UI() { return global.FogCampaignUI; }
  function notice(msg, kind) { if (UI() && UI().notice) UI().notice(msg, kind); }

  // ---------------------------------------------------------------------------------------------- storage
  function storageKey(campaignId) { return STORAGE_PREFIX + campaignId; }
  function readSaved(campaignId) {
    var raw = null;
    try { raw = localStorage.getItem(storageKey(campaignId)); } catch (e) { return null; }
    if (!raw) return null;
    if (raw.charAt(0) === '{') {
      try { var o = JSON.parse(raw); if (o && o.v === 2 && typeof o.html === 'string') return o; } catch (e) { /* older plain HTML */ }
    }
    return { v: 1, html: raw, savedAt: null, source: null };
  }
  function writeSaved(campaignId, html, source) {
    try {
      localStorage.setItem(storageKey(campaignId), JSON.stringify({ v: 2, html: html, savedAt: new Date().toISOString(), source: source }));
      return { ok: true };
    } catch (e) {
      return { ok: false, message: 'This browser has no room left to keep the designed book. Remove a picture or two (pictures take the most space) and save again.' };
    }
  }
  function clearSaved(campaignId) { try { localStorage.removeItem(storageKey(campaignId)); } catch (e) { /* ignore */ } }

  /** Fingerprint of the book's content, ignoring picture URLs (they're signed and change every hour). */
  function fingerprint(html) {
    var s = String(html || '').replace(/\s(src|href)="[^"]*"/g, '').replace(/\s+/g, ' ');
    var h = 5381;
    for (var i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
    return (h >>> 0).toString(36) + '.' + s.length.toString(36);
  }
  // ---------------------------------------------------------------------------------------------- sanitizing
  // A designed book is written by the DM and shown to every player, so it is cleaned before saving and before showing:
  // only book markup, safe styles, pictures (https, data:image or a campaign storage reference) and the two video players.
  var BOOK_TAGS = /^(section|header|footer|div|span|p|br|h1|h2|h3|h4|h5|h6|strong|b|em|i|u|s|sub|sup|small|blockquote|cite|q|ul|ol|li|figure|figcaption|img|hr|time|a|iframe)$/;
  var STYLE_PROPS = ['font-family', 'font-size', 'font-weight', 'font-style', 'color', 'background-color', 'text-align', 'text-decoration', 'line-height', 'margin', 'margin-left', 'padding'];
  var MEM_PATH = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/(players|dm)\/[A-Za-z0-9_-]{1,64}\.(jpg|png|webp)$/;
  var VIDEO_SRC = /^https:\/\/(www\.youtube-nocookie\.com\/embed\/[A-Za-z0-9_-]{11}|player\.vimeo\.com\/video\/\d{1,12})(\?[A-Za-z0-9_=&.-]*)?$/;
  function sanitizeBook(html) {
    var doc = document.implementation.createHTMLDocument('');
    var root = doc.createElement('div');
    root.innerHTML = String(html || '');
    Array.from(root.querySelectorAll('*')).forEach(function (el) {
      if (!el.parentNode) return;
      var tag = el.tagName.toLowerCase();
      if (/^(script|style|object|embed|link|meta|base|form|input|textarea|select|button|svg|math|template|noscript)$/.test(tag)) { el.remove(); return; }
      if (!BOOK_TAGS.test(tag)) { while (el.firstChild) el.parentNode.insertBefore(el.firstChild, el); el.remove(); return; }
      if (tag === 'iframe' && !VIDEO_SRC.test(el.getAttribute('src') || '')) { el.remove(); return; }
      Array.from(el.attributes).forEach(function (a) {
        var n = a.name.toLowerCase();
        var v = a.value;
        var keep = n === 'class' || n === 'alt' || n === 'title' || n === 'datetime' || n === 'data-size' || n === 'data-video' ||
          (n === 'data-mem-path' && tag === 'img' && MEM_PATH.test(v)) ||
          (n === 'src' && tag === 'img' && (/^https:\/\//i.test(v) || /^data:image\/(png|jpe?g|webp|gif);base64,[A-Za-z0-9+\/=\s]+$/i.test(v))) ||
          (n === 'src' && tag === 'iframe') ||
          (tag === 'iframe' && /^(allow|allowfullscreen|loading|referrerpolicy|frameborder|width|height)$/.test(n)) ||
          (n === 'href' && tag === 'a' && /^https?:\/\//i.test(v)) || (n === 'target' && tag === 'a') || (n === 'rel' && tag === 'a') || n === 'style';
        if (!keep) el.removeAttribute(a.name);
      });
      if (el.hasAttribute('style')) {
        var safe = '';
        STYLE_PROPS.forEach(function (p) {
          var val = el.style.getPropertyValue(p);
          if (val && !/url\(|expression|javascript/i.test(val)) safe += p + ':' + val + ';';
        });
        if (safe) el.setAttribute('style', safe); else el.removeAttribute('style');
      }
      if (tag === 'a' && el.hasAttribute('href')) { el.setAttribute('rel', 'noopener noreferrer'); el.setAttribute('target', '_blank'); }
    });
    return root.innerHTML;
  }
  /** For storage: pictures kept as campaign references lose their (expiring) signed URL. */
  function stripSignedUrls(html) {
    var doc = document.implementation.createHTMLDocument('');
    var root = doc.createElement('div');
    root.innerHTML = html;
    root.querySelectorAll('img[data-mem-path]').forEach(function (img) { img.removeAttribute('src'); });
    root.querySelectorAll('[data-bke-active]').forEach(function (el) { el.removeAttribute('data-bke-active'); });
    return root.innerHTML;
  }
  function dataUrlToFile(dataUrl, name) {
    var m = /^data:([^;]+);base64,(.*)$/.exec(dataUrl);
    if (!m) return null;
    var bin = atob(m[2]);
    var bytes = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    try { return new File([bytes], name, { type: m[1] }); } catch (e) { var b = new Blob([bytes], { type: m[1] }); b.name = name; return b; }
  }

  function when(iso) {
    if (!iso) return '';
    var d = new Date(iso);
    return isNaN(d) ? '' : d.toLocaleString(undefined, { year: 'numeric', month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit' });
  }

  // ---------------------------------------------------------------------------------------------- markup
  function selectHtml(name, label, options, cls) {
    return '<label class="bke-field ' + (cls || '') + '"><span class="bke-vh">' + esc(label) + '</span><select class="bke-select" data-bke="' + name + '" aria-label="' + esc(label) + '" title="' + esc(label) + '">' +
      options.map(function (o) { return '<option value="' + esc(o[0]) + '">' + esc(o[1]) + '</option>'; }).join('') + '</select></label>';
  }
  function btn(action, iconName, label, extra) {
    return '<button type="button" class="bke-btn" data-bke="' + action + '" title="' + esc(label) + '" aria-label="' + esc(label) + '"' + (extra || '') + '>' + icon(iconName) + '</button>';
  }
  function swatches(action, list) {
    return list.map(function (c) {
      return '<button type="button" class="bke-swatch-btn' + (c[0] ? '' : ' is-none') + '" role="menuitem" data-bke="' + action + '" data-val="' + esc(c[0]) + '" title="' + esc(c[1]) + '" aria-label="' + esc(c[1]) + '">' +
        '<span class="bke-swatch" style="background:' + (c[0] || 'transparent') + '"></span></button>';
    }).join('');
  }
  function popover(action, label, preview, list, menuLabel) {
    return '<div class="bke-pop">' +
      '<button type="button" class="bke-btn bke-btn-pop" data-bke="' + action + '" title="' + esc(label) + '" aria-label="' + esc(label) + '" aria-haspopup="true" aria-expanded="false">' + preview + icon('chevron') + '</button>' +
      '<div class="bke-pop-menu" role="menu" aria-label="' + esc(menuLabel) + '" hidden><p class="bke-pop-title">' + esc(menuLabel) + '</p><div class="bke-swatches">' + list + '</div></div></div>';
  }

  // Simplified (owner, 2026-12-22): fonts, sizes, colours, highlights and alignment are no longer offered. Their controls
  // stay in the page, hidden, so every code path (and books designed with them) keeps working; the book font is the default.
  var HIDE = ' style="display:none" aria-hidden="true"';
  function workspaceHtml() {
    return '<div class="bke-ws" role="dialog" aria-modal="true" aria-labelledby="bke-title">' +
      '<header class="bke-top">' +
        '<div class="bke-top-title"><span class="bke-eyebrow">Campaign book</span><h2 id="bke-title">Correct the book\'s text</h2></div>' +
        '<p class="bke-status" data-state="clean" role="status" aria-live="polite"><span class="bke-status-dot" aria-hidden="true"></span><span class="bke-status-text">No changes yet</span></p>' +
        '<div class="bke-top-actions">' +
          '<div class="bke-history">' + btn('undo', 'undo', 'Undo (Ctrl+Z)', ' disabled') + btn('redo', 'redo', 'Redo (Ctrl+Y)', ' disabled') + '</div>' +
          '<button type="button" class="bke-btn bke-btn-text" data-bke="preview" aria-pressed="false" title="See the page as readers will see it">' + icon('eye') + '<span>Preview</span></button>' +
          '<button type="button" class="bke-action bke-action-ghost" data-bke="cancel">Cancel</button>' +
          '<button type="button" class="bke-action bke-action-primary" data-bke="save">Save</button>' +
        '</div>' +
      '</header>' +
      '<div class="bke-toolbar" role="toolbar" aria-label="Formatting">' +
        '<div class="bke-group bke-group-type">' + selectHtml('block', 'Text style', STYLES, 'bke-field-style') + '<span' + HIDE + '>' + selectHtml('font', 'Font', FONTS, 'bke-field-font') + selectHtml('size', 'Text size', SIZES, 'bke-field-size') + '</span></div>' +
        '<div class="bke-group">' + btn('bold', 'bold', 'Bold (Ctrl+B)') + btn('italic', 'italic', 'Italic (Ctrl+I)') + btn('underline', 'underline', 'Underline (Ctrl+U)') + '</div>' +
        '<div class="bke-group"' + HIDE + '>' +
          popover('pop-color', 'Text colour', '<span class="bke-color-a">A<span class="bke-color-bar" data-bke-swatch="color"></span></span>', swatches('color', COLORS), 'Text colour') +
          popover('pop-hilite', 'Highlight', '<span class="bke-hilite-chip" data-bke-swatch="hilite"></span>', swatches('hilite', HIGHLIGHTS), 'Highlight') +
        '</div>' +
        '<div class="bke-group"' + HIDE + '>' + btn('justifyLeft', 'left', 'Align left') + btn('justifyCenter', 'center', 'Align centre') + btn('justifyRight', 'right', 'Align right') + btn('justifyFull', 'justify', 'Justify') + '</div>' +
        '<div class="bke-group">' +
          '<button type="button" class="bke-btn bke-btn-text" data-bke="image" title="Insert a picture below the selected paragraph">' + icon('image') + '<span>Picture</span></button>' +
          '<button type="button" class="bke-btn bke-btn-text" data-bke="divider" title="Insert a divider">' + icon('divider') + '<span>Divider</span></button>' +
        '</div>' +
        '<div class="bke-group">' + btn('removeFormat', 'clear', 'Clear formatting from the selection') + '</div>' +
      '</div>' +
      '<div class="bke-desk">' +
        '<div class="bke-sheet"><article class="cw-book bke-page" aria-label="Book page" spellcheck="true"></article></div>' +
        '<p class="bke-desk-note">Click any text on the page to edit it.</p>' +
      '</div>' +
    '</div>';
  }

  // ---------------------------------------------------------------------------------------------- the editor
  /**
   * opts (all optional; without opts.store the design is kept in this browser only, as the first editor did):
   *   canEdit       the DM: may open the editor (players only see the designed book)
   *   design        the campaign's design { html, source, version, updated_at, updated_by_name } or null
   *   store         { save(html, source, version) → Promise<{ ok, version, message, conflict }>, remove() → Promise<{ ok, message }> }
   *   uploadImage   (file) → Promise<{ ok, path, message }>   a picture into the campaign's storage (players folder)
   *   resolveImages (paths) → Promise<{ path: signedUrl }>
   *   readerName    the signed-in person's name, for the watermark on the page being designed
   *   onBlocked     (what) called when a print / save / copy shortcut was blocked
   */
  function attach(bookEl, campaignId, onReset, opts) {
    if (!bookEl) return null;
    opts = opts || {};
    var store = opts.store || null;
    var canEdit = opts.canEdit !== false;
    var defaultSource = fingerprint(bookEl.innerHTML);
    var saved = null;
    var browserDesign = null; // a design that so far only exists in this browser (from the first editor)
    if (store) {
      var d = opts.design;
      saved = d && d.html ? { v: 3, html: sanitizeBook(d.html), savedAt: d.updated_at || null, source: d.source || null, version: d.version || 0, by: d.updated_by_name || '' } : null;
      if (!saved && canEdit) browserDesign = readSaved(campaignId);
    } else if (canEdit) {
      saved = readSaved(campaignId);
      if (saved) saved.html = sanitizeBook(saved.html);
    }
    var noteEl = null;
    var ws = null;
    var page = null;
    var editing = false;
    var dirty = false;
    var history = [];
    var future = [];
    var typingTimer = null;
    var savedSelection = null;
    var offs = [];
    var guard = null;

    if (saved) bookEl.innerHTML = saved.html;
    drawNote();

    // A line above the book saying which version is shown, and whether the campaign changed since it was designed.
    function drawNote() {
      if (noteEl && noteEl.parentNode) noteEl.parentNode.removeChild(noteEl);
      noteEl = null;
      var text = '';
      var actions = '';
      var stale = false;
      if (saved && !canEdit) {
        text = 'Your Dungeon Master corrected this book.';
      } else if (saved) {
        stale = !!(saved.source && saved.source !== defaultSource);
        var whenSaved = saved.savedAt ? ' on ' + esc(when(saved.savedAt)) : '';
        text = stale
          ? '<strong>New or changed memories aren\'t in your corrected book yet.</strong> The campaign changed after your corrections were saved' + whenSaved + '.'
          : 'You\'re viewing your corrected version of the book, ' + (store ? 'saved for the whole campaign' : 'saved in this browser') + whenSaved + (store && saved.by ? ' by ' + esc(saved.by) : '') + '.' + (store ? ' Every player sees this version.' : '');
        actions = '<button type="button" class="btn btn-secondary btn-sm" data-bke-note="latest">' + (stale ? 'Use the latest book' : 'Show the latest book') + '</button>';
      } else if (browserDesign) {
        text = '<strong>You have book corrections saved only in this browser.</strong> Save them to the campaign so every device and every player sees them.';
        actions = '<button type="button" class="btn btn-primary btn-sm" data-bke-note="migrate">Save it to the campaign</button> <button type="button" class="btn btn-secondary btn-sm" data-bke-note="forget">Discard it</button>';
      }
      if (!text) return;
      noteEl = document.createElement('div');
      noteEl.className = 'bke-note' + (stale ? ' is-stale' : '') + (saved && !canEdit ? ' is-quiet' : '');
      noteEl.setAttribute('role', 'status');
      noteEl.innerHTML = '<p>' + text + '</p>' + (actions ? '<div class="bke-note-actions">' + actions + '</div>' : '');
      noteEl.addEventListener('click', function (e) {
        var b = e.target.closest('[data-bke-note]');
        if (!b) return;
        var a = b.getAttribute('data-bke-note');
        if (a === 'latest') resetToDefault();
        else if (a === 'migrate') migrateBrowserDesign(b);
        else if (a === 'forget') { clearSaved(campaignId); browserDesign = null; drawNote(); }
      });
      bookEl.parentNode.insertBefore(noteEl, bookEl);
    }

    // The first editor kept designs in the browser: move one to the campaign (its pictures go to the campaign's storage).
    async function migrateBrowserDesign(button) {
      if (!browserDesign || !store) return;
      if (button) button.disabled = true;
      var doc = document.implementation.createHTMLDocument('');
      var root = doc.createElement('div');
      root.innerHTML = sanitizeBook(browserDesign.html);
      var imgs = Array.from(root.querySelectorAll('img[src^="data:image"]'));
      for (var i = 0; i < imgs.length; i++) {
        if (!opts.uploadImage) break;
        var file = dataUrlToFile(imgs[i].getAttribute('src'), 'book-picture-' + (i + 1) + '.jpg');
        var up = file ? await opts.uploadImage(file) : null;
        if (up && up.ok && up.path) { imgs[i].setAttribute('data-mem-path', up.path); imgs[i].removeAttribute('src'); }
      }
      var res = await store.save(stripSignedUrls(root.innerHTML), browserDesign.source || defaultSource, 0);
      if (!res.ok) { if (button) button.disabled = false; notice(res.message, 'error'); return; }
      clearSaved(campaignId);
      browserDesign = null;
      notice('Your book design is now saved for the whole campaign.');
      if (onReset) onReset();
    }

    function setStatus(state, text) {
      if (!ws) return;
      var s = ws.querySelector('.bke-status');
      s.setAttribute('data-state', state);
      s.querySelector('.bke-status-text').textContent = text;
    }
    function markDirty() {
      if (!dirty) { dirty = true; setStatus('dirty', 'Unsaved changes'); }
    }
    function updateHistoryButtons() {
      if (!ws) return;
      ws.querySelector('[data-bke="undo"]').disabled = !history.length;
      ws.querySelector('[data-bke="redo"]').disabled = !future.length;
    }
    // Snapshots of the page for undo/redo (formatting here mixes execCommand and direct DOM changes, so the browser's own
    // undo stack can't be trusted).
    function snapshot() {
      var html = page.innerHTML;
      if (history.length && history[history.length - 1] === html) return;
      history.push(html);
      if (history.length > HISTORY_MAX) history.shift();
      future = [];
      updateHistoryButtons();
    }
    function restore(html) {
      page.innerHTML = html;
      markDirty();
      updateHistoryButtons();
      markActive();
    }
    function undo() {
      flushTyping();
      if (!history.length) return;
      future.push(page.innerHTML);
      restore(history.pop());
    }
    function redo() {
      if (!future.length) return;
      history.push(page.innerHTML);
      restore(future.pop());
    }
    function flushTyping() {
      if (typingTimer) { clearTimeout(typingTimer); typingTimer = null; }
    }

    // ---- selection helpers
    function selectionInPage() {
      var sel = global.getSelection();
      return sel.rangeCount && page.contains(sel.anchorNode) ? sel : null;
    }
    function keepSelection() {
      var sel = selectionInPage();
      if (sel) savedSelection = sel.getRangeAt(0).cloneRange();
    }
    function restoreSelection() {
      page.focus({ preventScroll: true });
      if (savedSelection && page.contains(savedSelection.startContainer)) {
        var sel = global.getSelection();
        sel.removeAllRanges();
        sel.addRange(savedSelection);
      }
      return selectionInPage();
    }
    function currentBlock() {
      var sel = selectionInPage();
      var n = sel ? sel.anchorNode : null;
      if (n && n.nodeType === 3) n = n.parentNode;
      while (n && n !== page) {
        if (/^(P|H1|H2|H3|H4|H5|H6|BLOCKQUOTE|LI|FIGURE|FOOTER)$/.test(n.tagName)) return n;
        n = n.parentNode;
      }
      return null;
    }
    // Shows which paragraph is being edited.
    function markActive() {
      if (!page) return;
      page.querySelectorAll('[data-bke-active]').forEach(function (el) { el.removeAttribute('data-bke-active'); });
      var b = currentBlock();
      if (b) b.setAttribute('data-bke-active', '');
      syncToolbar(b);
    }
    function syncToolbar(block) {
      if (!ws) return;
      var tag = block ? block.tagName.toLowerCase() : '';
      var styleSel = ws.querySelector('[data-bke="block"]');
      styleSel.value = STYLES.some(function (s) { return s[0] === tag; }) ? tag : 'p';
      ['bold', 'italic', 'underline'].forEach(function (c) {
        var on = false;
        try { on = !!(selectionInPage() && document.queryCommandState(c)); } catch (e) { on = false; }
        ws.querySelector('[data-bke="' + c + '"]').setAttribute('aria-pressed', String(on));
      });
      var align = block ? (block.style.textAlign || global.getComputedStyle(block).textAlign) : '';
      [['justifyLeft', /^(left|start)$/], ['justifyCenter', /^center$/], ['justifyRight', /^(right|end)$/], ['justifyFull', /^justify$/]].forEach(function (a) {
        ws.querySelector('[data-bke="' + a[0] + '"]').setAttribute('aria-pressed', String(!!block && a[1].test(align)));
      });
    }

    function wrapSelection(prop, val) {
      var sel = selectionInPage();
      if (!sel) return false;
      var range = sel.getRangeAt(0);
      if (range.collapsed) {
        // Nothing selected: style the whole paragraph the caret is in.
        var b = currentBlock();
        if (!b) return false;
        b.style[prop] = val || '';
        return true;
      }
      var span = document.createElement('span');
      span.style[prop] = val;
      try { range.surroundContents(span); } catch (e) { span.appendChild(range.extractContents()); range.insertNode(span); }
      sel.removeAllRanges();
      var nr = document.createRange();
      nr.selectNodeContents(span);
      sel.addRange(nr);
      return true;
    }
    function insertBlock(node) {
      var b = currentBlock();
      if (b && b.parentNode) b.parentNode.insertBefore(node, b.nextSibling);
      else page.appendChild(node);
      node.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }

    // ---- actions
    function run(action, val) {
      if (action === 'undo') return undo();
      if (action === 'redo') return redo();
      restoreSelection();
      flushTyping();
      snapshot();
      var changed = true;
      if (/^(bold|italic|underline|justifyLeft|justifyCenter|justifyRight|justifyFull|removeFormat)$/.test(action)) {
        document.execCommand(action, false, null);
      } else if (action === 'block') {
        document.execCommand('formatBlock', false, val);
      } else if (action === 'font') {
        changed = wrapSelection('fontFamily', val);
      } else if (action === 'size') {
        changed = wrapSelection('fontSize', val);
      } else if (action === 'color') {
        if (val) document.execCommand('foreColor', false, val); else changed = wrapSelection('color', '');
        ws.querySelector('[data-bke-swatch="color"]').style.background = val || '';
      } else if (action === 'hilite') {
        document.execCommand('hiliteColor', false, val || 'transparent');
        ws.querySelector('[data-bke-swatch="hilite"]').style.background = val || '';
      } else if (action === 'divider') {
        insertBlock(document.createElement('hr'));
      }
      if (changed === false) history.pop();
      else markDirty();
      updateHistoryButtons();
      markActive();
    }

    function insertImage() {
      keepSelection();
      var input = document.createElement('input');
      input.type = 'file';
      input.accept = 'image/png,image/jpeg,image/webp,image/gif';
      input.addEventListener('change', async function () {
        var file = input.files[0];
        if (!file) return;
        var src = null;
        var memPath = null;
        setStatus('saving', 'Adding the picture…');
        if (store && opts.uploadImage) {
          var up = await opts.uploadImage(file);
          if (up && up.ok && up.path) {
            memPath = up.path;
            var urls = opts.resolveImages ? await opts.resolveImages([up.path]) : {};
            src = urls[up.path] || '';
          } else if (up && up.message) {
            notice('The picture couldn\'t be stored with the campaign (' + up.message + '). It is added to the page directly instead.', 'error');
          }
        }
        if (!memPath) {
          try {
            // Kept inside the book itself: shrink it first so the book stays small.
            src = global.FogAccount && global.FogAccount.compressImage ? await global.FogAccount.compressImage(file, 1000) : await readAsDataUrl(file);
          } catch (e) { setStatus(dirty ? 'dirty' : 'clean', dirty ? 'Unsaved changes' : 'No changes yet'); notice(e.message || 'That file isn\'t a readable picture.', 'error'); return; }
        }
        if (!ws) return;
        restoreSelection();
        snapshot();
        dirty = false; // markDirty() below sets the status again
        var fig = document.createElement('figure');
        fig.className = 'bk-figure';
        fig.innerHTML = '<img' + (src ? ' src="' + esc(src) + '"' : '') + (memPath ? ' data-mem-path="' + esc(memPath) + '"' : '') + ' alt="' + esc(file.name.replace(/\.[a-z0-9]+$/i, '')) + '"><figcaption>Add a caption</figcaption>';
        insertBlock(fig);
        markDirty();
        markActive();
      });
      input.click();
    }
    function readAsDataUrl(file) {
      return new Promise(function (resolve, reject) {
        var r = new FileReader();
        r.onload = function () { resolve(r.result); };
        r.onerror = function () { reject(new Error('That file isn\'t a readable picture.')); };
        r.readAsDataURL(file);
      });
    }

    // ---- popovers (colour palettes), anchored to their button and kept on screen
    function closePopovers(except) {
      if (!ws) return;
      ws.querySelectorAll('.bke-pop').forEach(function (p) {
        if (p === except) return;
        p.querySelector('.bke-pop-menu').hidden = true;
        p.querySelector('.bke-btn-pop').setAttribute('aria-expanded', 'false');
      });
    }
    function togglePopover(button) {
      var pop = button.closest('.bke-pop');
      var menu = pop.querySelector('.bke-pop-menu');
      var open = menu.hidden;
      closePopovers(pop);
      menu.hidden = !open;
      button.setAttribute('aria-expanded', String(open));
      if (!open) return;
      keepSelection();
      menu.style.left = '0px';
      var r = menu.getBoundingClientRect();
      var over = r.right - (global.innerWidth - 8);
      if (over > 0) menu.style.left = -over + 'px';
      var first = menu.querySelector('button');
      if (first) first.focus();
    }

    function setPreview(on) {
      ws.classList.toggle('is-preview', on);
      page.setAttribute('contenteditable', on ? 'false' : 'true');
      var b = ws.querySelector('[data-bke="preview"]');
      b.setAttribute('aria-pressed', String(on));
      b.querySelector('span').textContent = on ? 'Back to editing' : 'Preview';
      if (on) page.querySelectorAll('[data-bke-active]').forEach(function (el) { el.removeAttribute('data-bke-active'); });
    }

    function cleanHtml() {
      var clone = page.cloneNode(true);
      clone.querySelectorAll('[data-bke-active]').forEach(function (el) { el.removeAttribute('data-bke-active'); });
      return clone.innerHTML;
    }

    var saving = false;
    async function save() {
      if (saving) return false;
      saving = true;
      setStatus('saving', 'Saving…');
      var html = sanitizeBook(cleanHtml());
      var res;
      if (store) {
        res = await store.save(stripSignedUrls(html), defaultSource, saved ? saved.version : 0);
        if (res.ok) saved = { v: 3, html: html, savedAt: new Date().toISOString(), source: defaultSource, version: res.version, by: '' };
      } else {
        res = writeSaved(campaignId, stripSignedUrls(html), defaultSource);
        if (res.ok) { saved = readSaved(campaignId); saved.html = html; }
      }
      saving = false;
      if (!res.ok) { setStatus('error', 'Not saved'); notice(res.message || 'Could not save the book.', 'error'); return false; }
      if (store && browserDesign) { clearSaved(campaignId); browserDesign = null; }
      bookEl.innerHTML = html;
      dirty = false;
      setStatus('saved', store ? 'Saved for the campaign' : 'Saved in this browser');
      drawNote();
      return true;
    }

    async function cancel() {
      if (dirty && UI() && UI().confirm) {
        var ok = await UI().confirm({ title: 'Discard your changes?', message: 'The book goes back to how it was before you started editing.', confirmLabel: 'Discard changes', danger: true });
        if (!ok) return;
      } else if (dirty && !global.confirm('Discard your changes?')) return;
      close();
    }

    function enterEdit() {
      if (editing || !canEdit) return;
      editing = true;
      dirty = false;
      history = [];
      future = [];
      var holder = document.createElement('div');
      holder.innerHTML = workspaceHtml();
      ws = holder.firstElementChild;
      page = ws.querySelector('.bke-page');
      page.innerHTML = bookEl.innerHTML;
      ws.querySelector('.bke-desk-note').textContent = store
        ? 'Click any text on the page to edit it. When you save, every player in the campaign sees your corrections, and exported copies use them.'
        : 'Click any text on the page to edit it. Your corrections are kept in this browser.';
      page.setAttribute('contenteditable', 'true');
      document.body.appendChild(ws);
      if (global.FogBookRender && global.FogBookRender.protect) guard = global.FogBookRender.protect(ws.querySelector('.bke-sheet'), { name: opts.readerName, editable: true, onBlocked: opts.onBlocked });
      document.body.classList.add('bke-open');
      updateHistoryButtons();

      ws.addEventListener('mousedown', function (e) {
        // Keep the text selection when clicking toolbar buttons (selects and palettes manage their own focus).
        if (e.target.closest('.bke-btn, .bke-swatch-btn') && !e.target.closest('select')) e.preventDefault();
      });
      ws.addEventListener('click', function (e) {
        var b = e.target.closest('[data-bke]');
        if (!b || b.tagName === 'SELECT') { if (!e.target.closest('.bke-pop')) closePopovers(); return; }
        var a = b.getAttribute('data-bke');
        if (a === 'pop-color' || a === 'pop-hilite') { togglePopover(b); return; }
        if (a === 'color' || a === 'hilite') { run(a, b.getAttribute('data-val')); closePopovers(); return; }
        closePopovers();
        if (a === 'save') { save().then(function (ok) { if (ok) { notice(store ? 'Book saved for the whole campaign.' : 'Book saved in this browser.'); close(); } }); return; }
        if (a === 'cancel') { cancel(); return; }
        if (a === 'preview') { setPreview(!ws.classList.contains('is-preview')); return; }
        if (a === 'image') { insertImage(); return; }
        if (ws.classList.contains('is-preview')) return;
        run(a);
      });
      ws.addEventListener('change', function (e) {
        var s = e.target.closest('select[data-bke]');
        if (!s) return;
        var a = s.getAttribute('data-bke');
        if (s.value || a === 'font') run(a, s.value);
        if (a === 'font' || a === 'size') s.selectedIndex = 0;
      });
      ws.querySelectorAll('select[data-bke]').forEach(function (s) { s.addEventListener('focus', keepSelection); });

      page.addEventListener('beforeinput', function () {
        // One undo step per burst of typing.
        if (!typingTimer) snapshot();
        else clearTimeout(typingTimer);
        typingTimer = setTimeout(function () { typingTimer = null; }, 700);
      });
      page.addEventListener('input', markDirty);
      page.addEventListener('keyup', markActive);
      page.addEventListener('mouseup', markActive);
      page.addEventListener('focus', markActive);
      page.addEventListener('paste', function (e) {
        // Paste as plain text so foreign styles don't leak into the book.
        var text = e.clipboardData && e.clipboardData.getData('text/plain');
        if (text == null) return;
        e.preventDefault();
        snapshot();
        document.execCommand('insertText', false, text);
      });
      page.addEventListener('input', function (e) {
        // A caption that's still the placeholder clears itself on the first keystroke.
        var cap = e.target && e.target.closest && e.target.closest('figcaption');
        if (cap && /^Add a caption/.test(cap.textContent) && cap.textContent.length > 13) cap.textContent = cap.textContent.replace('Add a caption', '');
      });

      function onKey(e) {
        if (!ws) return;
        var mod = e.ctrlKey || e.metaKey;
        if (e.key === 'Escape') {
          var open = ws.querySelector('.bke-pop-menu:not([hidden])');
          if (open) { closePopovers(); var pb = open.parentNode.querySelector('.bke-btn-pop'); if (pb) pb.focus(); e.preventDefault(); return; }
          if (ws.classList.contains('is-preview')) { setPreview(false); e.preventDefault(); }
          return;
        }
        if (mod && !e.altKey && e.key.toLowerCase() === 's') { e.preventDefault(); save().then(function (ok) { if (ok) notice(store ? 'Book saved for the whole campaign.' : 'Book saved in this browser.'); }); return; }
        if (!page.contains(document.activeElement) && document.activeElement !== page) return;
        if (mod && e.key.toLowerCase() === 'z' && !e.shiftKey) { e.preventDefault(); undo(); }
        else if (mod && (e.key.toLowerCase() === 'y' || (e.key.toLowerCase() === 'z' && e.shiftKey))) { e.preventDefault(); redo(); }
        else if (mod && /^[biu]$/i.test(e.key)) { e.preventDefault(); run({ b: 'bold', i: 'italic', u: 'underline' }[e.key.toLowerCase()]); }
      }
      function onSelection() { if (ws && !ws.classList.contains('is-preview') && selectionInPage()) { keepSelection(); markActive(); } }
      function onBeforeUnload(e) { if (dirty) { e.preventDefault(); e.returnValue = ''; } }
      document.addEventListener('keydown', onKey);
      document.addEventListener('selectionchange', onSelection);
      global.addEventListener('beforeunload', onBeforeUnload);
      offs = [
        function () { document.removeEventListener('keydown', onKey); },
        function () { document.removeEventListener('selectionchange', onSelection); },
        function () { global.removeEventListener('beforeunload', onBeforeUnload); },
      ];

      // Start with the caret at the top of the page.
      page.focus({ preventScroll: true });
      var first = page.querySelector('h1, h2, p');
      if (first) {
        var r = document.createRange();
        r.selectNodeContents(first);
        r.collapse(true);
        var sel = global.getSelection();
        sel.removeAllRanges();
        sel.addRange(r);
      }
      markActive();
    }

    function close() {
      if (!editing) return;
      editing = false;
      flushTyping();
      offs.forEach(function (f) { f(); });
      offs = [];
      if (guard) { guard.destroy(); guard = null; }
      if (ws && ws.parentNode) ws.parentNode.removeChild(ws);
      ws = null;
      page = null;
      dirty = false;
      document.body.classList.remove('bke-open');
    }

    // exitEdit(true) keeps the page's changes (saves them); exitEdit(false) discards them. Kept for callers of the old API.
    function exitEdit(keep) {
      if (!editing) return;
      if (keep) { save().then(function (ok) { if (ok) close(); }); return; }
      close();
    }

    async function resetToDefault() {
      if (saved && UI() && UI().confirm) {
        var ok = await UI().confirm({ title: 'Show the latest book?', message: store
          ? 'The designed version (fonts, colours, pictures and edits) is removed for the whole campaign, and the book is rebuilt from the campaign\'s memories.'
          : 'Your designed version (fonts, colours, pictures and edits) is removed from this browser, and the book is rebuilt from the campaign\'s memories.', confirmLabel: 'Use the latest book', danger: true });
        if (!ok) return;
      }
      if (store) {
        var r = await store.remove();
        if (!r.ok) { notice(r.message || 'Could not remove the design.', 'error'); return; }
      } else clearSaved(campaignId);
      saved = null;
      if (editing) close();
      drawNote();
      if (onReset) onReset();
      notice('Showing the latest book, built from the campaign\'s memories.');
    }

    return {
      enterEdit: enterEdit,
      exitEdit: exitEdit,
      resetToDefault: resetToDefault,
      hasSaved: function () { return !!saved; },
      destroy: function () { close(); if (noteEl && noteEl.parentNode) noteEl.parentNode.removeChild(noteEl); },
    };
  }

  global.FogBookEditor = { attach: attach, sanitize: sanitizeBook };
})(window);
