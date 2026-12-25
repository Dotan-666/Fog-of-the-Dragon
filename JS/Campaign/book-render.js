/**
 * Campaign book: turns the data returned by the database function campaign_book() into the pages of a printed-style
 * chronicle (title page, the party, timeline, one chapter per played meeting, then the campaign's memorable people,
 * places, quotes and decisions). It only formats what it is given: the database already limits that to published,
 * player-visible memories, completed meetings and public history, so DM-only notes can't appear here.
 * All text is escaped. The same HTML is read on the site (watermarked and protected, see protect()) and makes up the
 * digital copy a buyer can print or save as PDF (memories.js, openCopy), with the cover of the binding they chose.
 */
(function (global) {
  'use strict';

  var KIND_LABEL = {
    recap: 'Recap', event: 'Event', character: 'Character moment', npc: 'Important NPC', quote: 'Quote', location: 'Location', discovery: 'Discovery',
    decision: 'Decision', battle: 'Battle', milestone: 'Milestone', map: 'Map', image: 'Image', note: 'Note',
  };
  var RECAP_SECTIONS = [
    ['happened', 'What happened'], ['decisions', 'Important decisions'], ['changes', 'What changed in the campaign'],
    ['moments', 'Key moments'], ['discoveries', 'New discoveries'], ['threads', 'Unresolved threads'],
  ];
  // Memories that aren't tied to a meeting are grouped like this at the back of the book.
  var GROUPS = [
    ['npc', 'Important people'], ['location', 'Places'], ['map', 'Maps'], ['discovery', 'Discoveries'], ['decision', 'Decisions'], ['battle', 'Battles'],
    ['character', 'Character moments'], ['quote', 'Memorable words'], ['milestone', 'Milestones'], ['event', 'Events'], ['image', 'Images'], ['note', 'Notes'],
  ];

  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function para(t) { return String(t || '').split(/\n{2,}/).filter(Boolean).map(function (p) { return '<p>' + esc(p).replace(/\n/g, '<br>') + '</p>'; }).join(''); }
  function date(d) {
    if (!d) return '';
    var x = new Date(String(d).length <= 10 ? d + 'T12:00:00' : d);
    return isNaN(x) ? '' : x.toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' });
  }
  function roman(n) { var r = ''; [[10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I']].forEach(function (p) { while (n >= p[0]) { r += p[1]; n -= p[0]; } }); return r; }

  // Rich (editor) content: pictures get their signed URLs, videos become a player on screen and a link in print.
  function richContent(text, urls) {
    if (!text) return '';
    var LE = window.FogLogbookEditor;
    if (LE && LE.isHtml(text)) return '<div class="cw-rich-content">' + LE.renderContent(text, { urls: urls }) + '</div>';
    return para(text);
  }

  function memoryHtml(m, urls) {
    // data-mem-path lets a saved (edited) book point the picture at a fresh signed URL later.
    var img = m.image_path && urls[m.image_path] ? '<figure class="bk-figure"><img src="' + esc(urls[m.image_path]) + '" data-mem-path="' + esc(m.image_path) + '" alt="' + esc(m.title) + '">' + (m.kind === 'map' || m.kind === 'image' ? '<figcaption>' + esc(m.title) + '</figcaption>' : '') + '</figure>' : '';
    if (m.kind === 'quote') return '<blockquote class="bk-quote">' + richContent(m.content, urls) + (m.subject ? '<cite>' + esc(m.subject) + '</cite>' : '') + '</blockquote>' + img;
    var recap = m.recap ? RECAP_SECTIONS.map(function (s) { return m.recap[s[0]] ? '<h5>' + s[1] + '</h5>' + para(m.recap[s[0]]) : ''; }).join('') : '';
    return '<section class="bk-memory"><h4>' + esc(m.title) + '</h4><p class="bk-meta">' + esc(KIND_LABEL[m.kind] || 'Memory') + (m.subject ? ' · ' + esc(m.subject) : '') + (m.occurred_on ? ' · ' + esc(date(m.occurred_on)) : '') + '</p>' + img + richContent(m.content, urls) + recap + '</section>';
  }

  function timeline(book) {
    var items = [];
    (book.history || []).forEach(function (h) { items.push({ at: h.at, text: h.summary }); });
    (book.meetings || []).forEach(function (m) { items.push({ at: m.starts_at, text: 'Session: ' + m.title }); });
    (book.memories || []).forEach(function (m) { if (m.occurred_on && ['milestone', 'battle', 'decision', 'discovery', 'event'].indexOf(m.kind) >= 0) items.push({ at: m.occurred_on, text: m.title }); });
    items.sort(function (a, b) { return new Date(a.at) - new Date(b.at); });
    return items.length ? '<ol class="bk-timeline">' + items.map(function (i) { return '<li><time>' + esc(date(i.at)) + '</time><span>' + esc(i.text) + '</span></li>'; }).join('') + '</ol>' : '<p class="bk-muted">The timeline fills in as the campaign is played.</p>';
  }

  /** @param book the object returned by campaign_book(); @param urls map of image path → signed URL */
  function render(book, urls) {
    urls = urls || {};
    var c = book.campaign || {};
    var memories = book.memories || [];
    var byMeeting = {};
    memories.forEach(function (m) { if (m.meeting_id) (byMeeting[m.meeting_id] = byMeeting[m.meeting_id] || []).push(m); });
    var chapters = (book.meetings || []).map(function (t, i) {
      var tied = byMeeting[t.id] || [];
      var recaps = tied.filter(function (m) { return m.kind === 'recap'; });
      var rest = tied.filter(function (m) { return m.kind !== 'recap'; });
      return '<section class="bk-chapter"><p class="bk-chapter-no">Chapter ' + roman(i + 1) + '</p><h3>' + esc(t.title) + '</h3><p class="bk-meta">' + esc(date(t.starts_at)) + '</p>' +
        (recaps.length ? recaps.map(function (m) { return memoryHtml(m, urls); }).join('') : (t.summary ? para(t.summary) : '<p class="bk-muted">No recap was written for this session.</p>')) +
        (recaps.length && t.summary && !recaps.some(function (m) { return m.recap || m.content; }) ? para(t.summary) : '') +
        rest.map(function (m) { return memoryHtml(m, urls); }).join('') + '</section>';
    }).join('');
    var loose = memories.filter(function (m) { return !m.meeting_id || !(book.meetings || []).some(function (t) { return t.id === m.meeting_id; }); });
    var back = GROUPS.map(function (g) {
      var items = loose.filter(function (m) { return m.kind === g[0]; });
      return items.length ? '<section class="bk-group"><h3>' + g[1] + '</h3>' + items.map(function (m) { return memoryHtml(m, urls); }).join('') + '</section>' : '';
    }).join('');
    var recapsLoose = loose.filter(function (m) { return m.kind === 'recap'; });
    return '<article class="cw-book" aria-label="Campaign book">' + // copy-ok: legal CC BY 4.0 attribution joined into this book string
      '<section class="bk-title-page">' + (c.cover_url ? '<img class="bk-cover" src="' + esc(c.cover_url) + '" alt="">' : '<div class="bk-ornament" aria-hidden="true">✦</div>') +
      '<h1>' + esc(c.name) + '</h1><p class="bk-sub">A chronicle of the campaign</p>' + (book.dm ? '<p class="bk-by">Told at the table of ' + esc(book.dm) + ', Dungeon Master</p>' : '') +
      (c.description ? '<div class="bk-desc">' + para(c.description) + '</div>' : '') + '</section>' +
      '<section class="bk-page"><h2>The Party</h2>' + ((book.party || []).length ? '<ul class="bk-party">' + book.party.map(function (p) { return '<li><strong>' + esc(p.character || 'Unnamed character') + '</strong><span>played by ' + esc(p.player) + '</span></li>'; }).join('') + '</ul>' : '<p class="bk-muted">No party yet.</p>') + '</section>' +
      '<section class="bk-page"><h2>Timeline</h2>' + timeline(book) + '</section>' +
      '<section class="bk-page"><h2>The Story So Far</h2>' + (chapters || '<p class="bk-muted">Chapters appear as sessions are completed.</p>') + recapsLoose.map(function (m) { return memoryHtml(m, urls); }).join('') + '</section>' +
      (back ? '<section class="bk-page"><h2>Remembered</h2>' + back + '</section>' : '') +
      '<footer class="bk-foot">Made with Fog of the Dragon · D&amp;D 5e 2024 rules content (CC BY 4.0)</footer></article>'; // copy-ok: legal text (CC BY 4.0 attribution)
  }

  /** Every picture the book shows (main pictures and pictures inside the content), to sign before rendering. */
  function imagePaths(book) {
    var LE = global.FogLogbookEditor;
    var out = [];
    ((book && book.memories) || []).forEach(function (m) {
      [m.image_path].concat(LE ? LE.imagePaths(m.content) : []).forEach(function (p) { if (p && out.indexOf(p) < 0) out.push(p); });
    });
    return out;
  }

  // ---- Bindings: the cover styles a person can choose for their copy (drawn in CSS, Styles/Campaign/book-offer.css) ----
  var COVERS = [
    { id: 'leather', name: 'Leather', note: 'Oxblood leather, gilt frame' },
    { id: 'cloth', name: 'Cloth', note: 'Charcoal cloth, paper label' },
    { id: 'parchment', name: 'Parchment', note: 'Vellum boards, red ribbon' },
  ];
  function coverOf(id) { return COVERS.find(function (c) { return c.id === id; }) || COVERS[0]; }
  /** A rendered cover: the campaign's name on the chosen binding. size: 'sm' | 'md' | 'lg' (the digital copy's cover page). */
  function coverHtml(id, title, size, sub) {
    var c = coverOf(id);
    return '<div class="bo-cover is-' + c.id + ' is-' + (size || 'md') + '" aria-hidden="true"><div class="bo-cover-frame">' +
      '<span class="bo-cover-orn">✦</span><span class="bo-cover-title">' + esc(title || 'The Campaign') + '</span>' +
      (sub ? '<span class="bo-cover-sub">' + esc(sub) + '</span>' : '') + '</div></div>';
  }

  // ---- Protection for the book read on the site --------------------------------------------------------------------
  // The on-site book is not the digital copy. While it is shown: a repeating watermark with the reader's name and the date,
  // no text selection, no context menu, no dragging pictures, Ctrl/Cmd+P, +S and +C blocked, a print stylesheet that prints
  // a notice instead (body.bo-protected, book-offer.css), and the book is hidden while the window is in the background or
  // right after Print Screen (the clipboard is cleared when the browser allows it). None of this can stop a determined
  // person (a phone camera, the browser's developer tools); it discourages casual copying and marks any copy with a name.
  var guards = 0;
  function xml(s) { return String(s).replace(/[&<>"']/g, function (ch) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' }[ch]; }); }
  function watermark(name, when) {
    var t = (name || 'Reader') + ' · ' + when + ' · Fog of the Dragon';
    var w = Math.max(360, Math.round(t.length * 8.2) + 80);
    var svg = '<svg xmlns="http://www.w3.org/2000/svg" width="' + w + '" height="220"><g transform="rotate(-24 ' + (w / 2) + ' 110)" font-family="Georgia, serif" font-size="15" fill="rgb(110,20,30)" fill-opacity="0.14">' +
      '<text x="40" y="96">' + xml(t) + '</text><text x="' + Math.round(w / 3) + '" y="176">' + xml(t) + '</text></g></svg>';
    return 'url("data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg) + '")';
  }
  /**
   * protect(el, { name, editable, onBlocked }) → { destroy, veil }
   *   el        the element that holds the book (gets .bo-guard, a watermark layer and a veil)
   *   editable  the DM's design workspace: text can still be selected and copied inside the page being edited
   *   onBlocked (what) called when a print/save/copy shortcut was blocked (to explain why)
   */
  function protect(el, opts) {
    opts = opts || {};
    if (!el) return { destroy: function () {}, veil: function () {} };
    var doc = el.ownerDocument;
    var win = doc.defaultView;
    var when = new Date().toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
    el.classList.add('bo-guard');
    if (opts.editable) el.classList.add('is-editable');
    var mark = doc.createElement('div');
    mark.className = 'bo-mark';
    mark.setAttribute('aria-hidden', 'true');
    mark.style.backgroundImage = watermark(opts.name, when);
    var veilEl = doc.createElement('div');
    veilEl.className = 'bo-veil';
    veilEl.setAttribute('role', 'status');
    veilEl.innerHTML = '<p><strong>The book is hidden while this window is in the background.</strong><span>Click here to keep reading.</span></p>';
    el.appendChild(mark);
    el.appendChild(veilEl);
    guards += 1;
    doc.body.classList.add('bo-protected');
    var veilTimer = null;

    function copyOpen() { return doc.body.classList.contains('bo-copy-open'); }
    function noDrag() { el.querySelectorAll('img').forEach(function (i) { i.setAttribute('draggable', 'false'); }); }
    noDrag();
    var mo = win.MutationObserver ? new win.MutationObserver(noDrag) : null;
    if (mo) mo.observe(el, { childList: true, subtree: true });

    function veil(on) { el.classList.toggle('is-veiled', !!on); }
    function clearClipboard() {
      try { if (win.navigator.clipboard && win.navigator.clipboard.writeText) win.navigator.clipboard.writeText('').catch(function () {}); } catch (e) { /* not allowed: nothing more to do */ }
    }
    function inEditable(t) { return !!(t && t.closest && t.closest('input, textarea, select, [contenteditable="true"]')); }
    function onKey(e) {
      if (copyOpen()) return;
      var k = String(e.key || '').toLowerCase();
      if (k === 'printscreen') {
        veil(true); clearClipboard();
        if (veilTimer) win.clearTimeout(veilTimer);
        veilTimer = win.setTimeout(function () { if (doc.hasFocus()) veil(false); }, 1500);
        return;
      }
      if (!(e.ctrlKey || e.metaKey)) return;
      // copying text inside a form field (or the page the DM is designing) still works
      if (k === 'p' || k === 's' || ((k === 'c' || k === 'x') && !inEditable(e.target))) {
        e.preventDefault(); e.stopPropagation();
        if (opts.onBlocked) opts.onBlocked(k === 'p' ? 'print' : k === 's' ? 'save' : 'copy');
      }
    }
    function onCopy(e) {
      if (copyOpen()) return;
      if (opts.editable && inEditable(e.target)) return;
      var sel = win.getSelection && win.getSelection();
      if (el.contains(e.target) || (sel && sel.rangeCount && el.contains(sel.getRangeAt(0).commonAncestorContainer))) { e.preventDefault(); if (opts.onBlocked) opts.onBlocked('copy'); }
    }
    function onMenu(e) { if (!copyOpen()) e.preventDefault(); }
    function onDrag(e) { if (!(opts.editable && inEditable(e.target) && e.target.tagName !== 'IMG')) e.preventDefault(); }
    // a click into a video in the book moves focus into its frame: that isn't leaving the page
    function onBlur() {
      win.setTimeout(function () {
        var a = doc.activeElement;
        if (copyOpen() || (a && a.tagName === 'IFRAME' && el.contains(a))) return;
        veil(true);
      }, 0);
    }
    function onFocus() { veil(false); }
    function onVisibility() { if (doc.visibilityState === 'hidden') veil(true); else if (doc.hasFocus()) veil(false); }
    function onVeilClick() { veil(false); }
    doc.addEventListener('keydown', onKey, true);
    doc.addEventListener('keyup', onKey, true);
    doc.addEventListener('copy', onCopy, true);
    doc.addEventListener('cut', onCopy, true);
    el.addEventListener('contextmenu', onMenu);
    el.addEventListener('dragstart', onDrag);
    veilEl.addEventListener('click', onVeilClick);
    win.addEventListener('blur', onBlur);
    win.addEventListener('focus', onFocus);
    doc.addEventListener('visibilitychange', onVisibility);
    return {
      veil: veil,
      destroy: function () {
        doc.removeEventListener('keydown', onKey, true);
        doc.removeEventListener('keyup', onKey, true);
        doc.removeEventListener('copy', onCopy, true);
        doc.removeEventListener('cut', onCopy, true);
        el.removeEventListener('contextmenu', onMenu);
        el.removeEventListener('dragstart', onDrag);
        win.removeEventListener('blur', onBlur);
        win.removeEventListener('focus', onFocus);
        doc.removeEventListener('visibilitychange', onVisibility);
        if (mo) mo.disconnect();
        if (veilTimer) win.clearTimeout(veilTimer);
        if (mark.parentNode) mark.parentNode.removeChild(mark);
        if (veilEl.parentNode) veilEl.parentNode.removeChild(veilEl);
        el.classList.remove('bo-guard', 'is-editable', 'is-veiled');
        guards = Math.max(0, guards - 1);
        if (!guards) doc.body.classList.remove('bo-protected');
      },
    };
  }

  global.FogBookRender = { render: render, imagePaths: imagePaths, RECAP_SECTIONS: RECAP_SECTIONS, KIND_LABEL: KIND_LABEL, esc: esc,
    COVERS: COVERS, coverOf: coverOf, coverHtml: coverHtml, protect: protect };
})(typeof window !== 'undefined' ? window : globalThis);
