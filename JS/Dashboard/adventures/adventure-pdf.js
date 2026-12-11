/**
 * Adventure → PDF download (Export PDF in the adventure editor and the reader, also in the Campaign's reading mode).
 *
 * A text PDF (selectable text, white pages) built in the browser with jsPDF (MIT). jsPDF is loaded from jsDelivr only when
 * someone exports, pinned to the same exact version and Subresource Integrity hash as the character sheet PDF.
 * Nothing is uploaded: the adventure and its pictures go from this page straight into the file.
 *
 * Two copies, with the same rules as the reader (adventure-reader.js):
 *   DM copy      everything: read-aloud text, stats and fields, secret notes, DM-only sections and assets;
 *   Player copy  only text written "For the players", pictures marked as handouts and assets the DM made visible.
 * The book settings in the editor (Assets & book) apply: page size (the default paper), the appendix of assets that are
 * not placed in a chapter, handouts as separate pages, and assets not marked "In the book" are left out.
 *
 * FogAdventurePdf.openDialog(adventure, { playersOnly, view, chapter, opener })  the options dialog, then the download
 * FogAdventurePdf.outline(adventure, { view, chapter, pictures })              what the copy contains (plain data)
 * FogAdventurePdf.build(outline, jsPDF, { paper, images, compress })            jsPDF document (used by the tests)
 * FogAdventurePdf.exportPdf(adventure, options)                                → Promise<{ ok, fileName, skipped } | { ok:false, message }>
 */
(function (global) {
  'use strict';

  var JSPDF_URL = 'https://cdn.jsdelivr.net/npm/jspdf@2.5.2/dist/jspdf.umd.min.js';
  var JSPDF_SRI = 'sha384-en/ztfPSRkGfME4KIm05joYXynqzUgbsG5nMrj/xEFAHXkeZfO3yMK8QQ+mP7p1/';
  var loading = null;
  var M = function () { return global.FogAdventureModel; };

  var C = { ink: [30, 24, 26], muted: [112, 102, 104], accent: [128, 20, 32], rule: [196, 176, 176], dm: [74, 58, 60] };
  var ROMAN = [[1000, 'M'], [900, 'CM'], [500, 'D'], [400, 'CD'], [100, 'C'], [90, 'XC'], [50, 'L'], [40, 'XL'], [10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I']];
  function roman(n) { var out = ''; ROMAN.forEach(function (m) { while (n >= m[0]) { out += m[1]; n -= m[0]; } }); return out; }

  /** The PDF's standard fonts cover Latin-1 only: typographic characters become their plain forms, others are dropped. */
  function clean(s) {
    return String(s == null ? '' : s)
      .replace(/[‘’ʼ′]/g, "'")
      .replace(/[“”″]/g, '"')
      .replace(/[–—−]/g, '-')
      .replace(/→/g, '->')
      .replace(/…/g, '...')
      .replace(/[•●]/g, '-')
      .replace(/[   ]/g, ' ')
      .replace(/\r\n?/g, '\n')
      .replace(/[^\x09\x0A\x20-\x7E¡-ÿ]/g, '');
  }
  function slug(s) { return clean(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'adventure'; }
  function has(s) { return !!String(s || '').trim(); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; });
  }

  // ===================================================================================================================
  // What goes into the copy
  // ===================================================================================================================
  function outline(a, o) {
    o = o || {};
    var dm = o.view !== 'players';
    var pictures = o.pictures !== false;
    var content = a.content || {};
    var chapters = content.chapters || [];
    var assets = content.assets || [];
    var book = content.book || {};
    var only = typeof o.chapter === 'number' && chapters[o.chapter] ? o.chapter : null;

    function images(list) { return pictures ? (list || []).filter(function (im) { return im && im.path && (dm || im.handout); }).map(function (im) { return { path: im.path, caption: im.caption || '' }; }) : []; }
    function assetVisible(x) { return (dm || x.playerVisible) && x.printable !== false; }
    function assetsAt(cid, sid) { return assets.filter(function (x) { return x.link && x.link.chapterId === cid && (x.link.sectionId || null) === (sid || null) && assetVisible(x); }).map(asset); }
    function asset(x) {
      var T = (M() && M().ASSET_TYPES[x.type]) || { label: x.type, fields: [] };
      return {
        type: x.type, label: T.label, title: x.title || T.label,
        tag: dm && !x.playerVisible ? 'DM only' : '',
        text: x.summary || '',
        stats: dm ? (T.fields || []).filter(function (f) { return x.fields && has(x.fields[f.key]); }).map(function (f) { return [f.label, x.fields[f.key]]; }) : [],
        ref: dm && x.ref ? 'Rules: ' + x.ref.name + ' (' + ((M() && M().REF_SOURCES[x.ref.source]) || x.ref.source) + ')' : '',
        secret: dm ? x.dmNotes || '' : '',
        images: images((x.images || []).slice(0, x.type === 'map' || x.type === 'location' ? 4 : 1).map(function (im) { return Object.assign({}, im, { handout: true }); })),
      };
    }
    function sectionVisible(c, s) {
      if (dm) return true;
      return s.kind !== 'note' && (has(s.playerText) || images(s.images).length > 0 || assetsAt(c.id, s.id).length > 0);
    }
    var list = chapters.map(function (c, ci) {
      if (only !== null && ci !== only) return null;
      var secs = c.sections.filter(function (s) { return sectionVisible(c, s); });
      return {
        num: ci + 1, title: c.title,
        summary: c.summary || '',
        images: images(c.images),
        assets: assetsAt(c.id, null),
        secret: dm ? c.dmNotes || '' : '',
        hidden: c.sections.length - secs.length,
        sections: secs.map(function (s) {
          var K = (M() && M().KINDS[s.kind]) || { label: s.kind, fields: [] };
          return {
            kind: K.label, title: s.title,
            stats: dm ? (K.fields || []).filter(function (f) { return s.fields && has(s.fields[f.key]); }).map(function (f) { return [f.label, s.fields[f.key]]; }) : [],
            readAloud: s.playerText || '',
            images: images(s.images),
            assets: assetsAt(c.id, s.id),
            secretTitle: s.kind === 'clue' ? 'The secret' : 'For the Dungeon Master',
            secret: dm ? s.dmNotes || '' : '',
          };
        }),
      };
    }).filter(Boolean);
    var placed = {};
    chapters.forEach(function (c) { placed[c.id] = c; });
    var appendix = only === null && book.appendix !== false ? assets.filter(function (x) {
      var p = x.link && placed[x.link.chapterId] && (!x.link.sectionId || placed[x.link.chapterId].sections.some(function (s) { return s.id === x.link.sectionId; }));
      return !p && assetVisible(x);
    }).map(asset) : [];
    var handouts = only === null && book.includeHandouts !== false ? assets.filter(function (x) { return x.type === 'handout' && assetVisible(x) && (dm || x.playerVisible); }).map(asset) : [];
    var lvl = M() && M().levelLabel ? M().levelLabel(a) : '';
    var who = lvl ? ' for ' + lvl.toLowerCase().replace(/^levels /, 'characters of levels ').replace(/^level /, 'characters of level ') : '';
    return {
      view: dm ? 'dm' : 'players',
      title: a.title || 'Adventure',
      overline: a.theme || 'Fog of the Dragon',
      meta: [(a.genre ? 'A ' + a.genre.toLowerCase() + ' adventure' : 'An adventure') + who, a.playtime ? 'about ' + a.playtime : ''].filter(Boolean).join(' - '),
      description: a.description || '',
      cover: pictures && a.coverImage ? a.coverImage : '',
      notes: dm && only === null ? a.notes || '' : '',
      chapterOnly: only,
      contents: only === null ? chapters.map(function (c, ci) { return { num: ci + 1, title: c.title }; }) : [],
      chapters: list,
      appendix: appendix,
      handouts: handouts,
      paper: book.pageSize === 'a4' ? 'a4' : 'letter',
    };
  }

  /** Every picture the copy uses (paths, and the cover, which is stored with the adventure). */
  function picturesOf(ol) {
    var out = [];
    var add = function (list) { (list || []).forEach(function (im) { if (out.indexOf(im.path) < 0) out.push(im.path); }); };
    var addAssets = function (list) { (list || []).forEach(function (x) { add(x.images); }); };
    ol.chapters.forEach(function (c) { add(c.images); addAssets(c.assets); c.sections.forEach(function (s) { add(s.images); addAssets(s.assets); }); });
    addAssets(ol.appendix); addAssets(ol.handouts);
    return out;
  }

  // ===================================================================================================================
  // Layout
  // ===================================================================================================================
  function build(ol, JsPDF, opts) {
    opts = opts || {};
    var pics = opts.images || {};
    // Two passes: the first finds the page each chapter starts on, for the contents.
    var first = layout(ol, JsPDF, opts, pics, null);
    return layout(ol, JsPDF, opts, pics, first.starts);
  }

  function layout(ol, JsPDF, opts, pics, starts) {
    var paper = opts.paper === 'a4' || opts.paper === 'letter' ? opts.paper : ol.paper;
    var doc = new JsPDF({ unit: 'mm', format: paper, compress: opts.compress !== false });
    var W = doc.internal.pageSize.getWidth(), H = doc.internal.pageSize.getHeight();
    var L = 20, R = W - 20, TOP = 22, BOTTOM = H - 18, CW = R - L;
    var y = TOP;
    var chapterStarts = {};
    var copyLabel = ol.view === 'dm' ? 'DM copy - contains secrets' : 'Player copy';
    doc.setProperties({ title: clean(ol.title), subject: copyLabel, creator: 'Fog of the Dragon' });

    function color(c) { doc.setTextColor(c[0], c[1], c[2]); }
    function font(face, style, size) { doc.setFont(face, style); doc.setFontSize(size); }
    function lineH(size, gap) { return size * 0.3528 * (gap || 1.38); }
    function newPage() { doc.addPage(); y = TOP; }
    function ensure(h) { if (y + h > BOTTOM) newPage(); }
    /** Wrapped text; returns nothing, moves y. o: face, style, size, color, indent, align ('center'), bar (read-aloud), gap */
    function text(str, o) {
      o = o || {};
      var size = o.size || 11;
      font(o.face || 'times', o.style || 'normal', size);
      color(o.color || C.ink);
      var indent = o.indent || 0;
      var width = CW - indent - (o.right || 0);
      var lh = lineH(size, o.gap);
      clean(str).split('\n').forEach(function (raw) {
        var lines = raw.trim() ? doc.splitTextToSize(raw, width) : [''];
        lines.forEach(function (ln) {
          ensure(lh);
          if (o.bar) { doc.setDrawColor(o.bar[0], o.bar[1], o.bar[2]); doc.setLineWidth(o.barW || 0.8); if (o.dash) doc.setLineDashPattern([0.8, 0.8], 0); doc.line(L + 1.2, y - lh * 0.1, L + 1.2, y + lh * 0.9); if (o.dash) doc.setLineDashPattern([], 0); }
          if (ln) {
            if (o.align === 'center') doc.text(ln, W / 2, y + lh * 0.72, { align: 'center', charSpace: o.charSpace || 0 });
            else doc.text(ln, L + indent, y + lh * 0.72, { charSpace: o.charSpace || 0 });
          }
          y += lh;
        });
      });
    }
    function paras(str, o) {
      String(str || '').trim().split(/\n{2,}/).filter(function (p) { return p.trim(); }).forEach(function (p, i) {
        if (i) y += (o && o.paraGap) || 1.8;
        text(p.trim(), o);
      });
    }
    function kicker(label, o) {
      o = o || {};
      text(String(label).toUpperCase(), { face: 'helvetica', style: 'bold', size: o.size || 7.5, color: o.color || C.accent, charSpace: 0.6, align: o.align, indent: o.indent, gap: 1.2 });
    }
    function rule(o) {
      o = o || {};
      doc.setDrawColor(C.rule[0], C.rule[1], C.rule[2]); doc.setLineWidth(o.w || 0.3);
      if (o.center) {
        var cx = W / 2, half = o.half || 30;
        doc.setDrawColor(C.accent[0], C.accent[1], C.accent[2]);
        doc.line(cx - half, y, cx - 3, y); doc.line(cx + 3, y, cx + half, y);
        doc.setFillColor(C.accent[0], C.accent[1], C.accent[2]);
        doc.triangle(cx - 2, y, cx, y - 1.6, cx + 2, y, 'F'); doc.triangle(cx - 2, y, cx, y + 1.6, cx + 2, y, 'F');
      } else doc.line(L, y, R, y);
      y += o.after == null ? 3 : o.after;
    }
    function picture(im, o) {
      o = o || {};
      var p = pics[im.path];
      if (!p) return;
      var maxW = o.maxW || CW, maxH = o.maxH || 95;
      var w = maxW, h = w * p.h / p.w;
      if (h > maxH) { h = maxH; w = h * p.w / p.h; }
      var capH = im.caption ? lineH(9) + 1 : 0;
      ensure(h + capH + 2);
      try { doc.addImage(p.data, 'JPEG', o.center === false ? L : (W - w) / 2, y, w, h); } catch (e) { return; }
      y += h + 1.5;
      if (im.caption) text(im.caption, { size: 9, style: 'italic', color: C.muted, align: 'center' });
      y += 2;
    }
    function secret(title, body) {
      if (!has(body)) return;
      ensure(lineH(7.5) + lineH(10.5) * 2);
      y += 1;
      text('DM  ' + String(title).toUpperCase(), { face: 'helvetica', style: 'bold', size: 7.5, color: C.accent, indent: 5, charSpace: 0.5, bar: C.accent, dash: true, gap: 1.3 });
      paras(body, { size: 10.5, color: C.dm, indent: 5, bar: C.accent, dash: true });
      y += 3;
    }
    function readAloud(body, dm) {
      if (!has(body)) return;
      ensure(lineH(11) * 2);
      if (dm) text('READ ALOUD', { face: 'helvetica', style: 'bold', size: 7, color: C.accent, indent: 5, charSpace: 0.6, bar: C.accent, gap: 1.3 });
      paras(body, { size: 11.5, style: 'italic', indent: 5, bar: C.accent });
      y += 3;
    }
    function stats(list) {
      (list || []).forEach(function (st) {
        ensure(lineH(9) + lineH(10.5));
        text(st[0], { face: 'helvetica', style: 'bold', size: 8, color: C.muted, gap: 1.25 });
        paras(st[1], { size: 10.5 });
        y += 1.2;
      });
    }
    function assetBlock(x) {
      ensure(30);
      y += 1;
      kicker(x.label + (x.tag ? ' - ' + x.tag : ''), { size: 7 });
      text(x.title, { size: 12.5, style: 'bold' });
      y += 0.8;
      (x.images || []).forEach(function (im) { picture(im, { maxH: x.type === 'map' || x.type === 'location' ? 110 : 70 }); });
      if (has(x.text)) paras(x.text, x.type === 'handout' ? { size: 11, style: 'italic', indent: 5, bar: C.rule, barW: 0.5 } : { size: 10.5 });
      y += 1;
      stats(x.stats);
      if (x.ref) text(x.ref, { size: 9.5, style: 'italic', color: C.muted });
      secret('For the Dungeon Master', x.secret);
      y += 2.5;
    }
    function footer() {
      var n = doc.internal.getNumberOfPages();
      for (var i = 2; i <= n; i++) {
        doc.setPage(i);
        font('helvetica', 'normal', 7.5); color(C.muted);
        doc.setDrawColor(C.rule[0], C.rule[1], C.rule[2]); doc.setLineWidth(0.2); doc.line(L, H - 13, R, H - 13);
        doc.text(clean(ol.title), L, H - 9);
        doc.text(copyLabel, W / 2, H - 9, { align: 'center' });
        doc.text(String(i), R, H - 9, { align: 'right' });
      }
    }

    // ---- Title page ----
    y = 42;
    kicker(ol.overline, { align: 'center', size: 9, color: C.muted });
    y += 4;
    text(ol.title, { size: 30, style: 'bold', color: C.accent, align: 'center', gap: 1.15 });
    y += 4; rule({ center: true, half: 32, after: 6 });
    if (ol.meta) text(ol.meta, { size: 11, color: C.muted, align: 'center' });
    text(ol.view === 'dm' ? 'Dungeon Master\'s copy' : 'Player copy', { face: 'helvetica', style: 'bold', size: 8, color: C.accent, align: 'center', charSpace: 0.5 });
    y += 6;
    if (ol.cover && pics.__cover) picture({ path: '__cover', caption: '' }, { maxH: 85, maxW: CW * 0.7 });
    if (has(ol.description)) { paras(ol.description, { size: 12, style: 'italic', align: 'center' }); y += 4; }
    if (ol.contents.length) {
      ensure(30);
      y += 4;
      kicker('Contents', { align: 'center', size: 10 });
      y += 3;
      font('times', 'normal', 11.5);
      ol.contents.forEach(function (c) {
        ensure(lineH(11.5));
        var lh = lineH(11.5);
        color(C.accent); font('times', 'bold', 11.5); doc.text(roman(c.num), L + 10, y + lh * 0.72);
        color(C.ink); font('times', 'normal', 11.5);
        var name = doc.splitTextToSize(clean(c.title), CW - 50)[0] || '';
        doc.text(name, L + 24, y + lh * 0.72);
        var pg = starts && starts[c.num] ? String(starts[c.num]) : '';
        if (pg) {
          doc.text(pg, R - 10, y + lh * 0.72, { align: 'right' });
          doc.setDrawColor(C.rule[0], C.rule[1], C.rule[2]); doc.setLineDashPattern([0.4, 1.2], 0); doc.setLineWidth(0.3);
          doc.line(L + 26 + doc.getTextWidth(name), y + lh * 0.62, R - 12 - doc.getTextWidth(pg), y + lh * 0.62);
          doc.setLineDashPattern([], 0);
        }
        y += lh + 1;
      });
    }
    if (has(ol.notes)) { y += 4; secret('General notes', ol.notes); }

    // ---- Chapters ----
    ol.chapters.forEach(function (c) {
      newPage();
      chapterStarts[c.num] = doc.internal.getNumberOfPages();
      y += 6;
      kicker('Chapter ' + roman(c.num), { align: 'center', size: 9, color: C.muted });
      y += 2;
      text(c.title, { size: 22, style: 'bold', color: C.accent, align: 'center', gap: 1.15 });
      y += 3; rule({ center: true, half: 26, after: 7 });
      if (has(c.summary)) { paras(c.summary, { size: 11.5 }); y += 3; }
      c.images.forEach(function (im) { picture(im); });
      c.assets.forEach(assetBlock);
      secret('Running this chapter', c.secret);
      if (!c.sections.length) text(ol.view === 'dm' ? 'This chapter has no sections yet.' : 'Nothing in this chapter is for the players yet.', { size: 10.5, style: 'italic', color: C.muted });
      c.sections.forEach(function (s) {
        ensure(28);
        y += 3;
        kicker(s.kind);
        text(s.title, { size: 15, style: 'bold', gap: 1.2 });
        y += 0.5; rule({ after: 3 });
        stats(s.stats);
        readAloud(s.readAloud, ol.view === 'dm');
        s.images.forEach(function (im) { picture(im); });
        s.assets.forEach(assetBlock);
        secret(s.secretTitle, s.secret);
        y += 2;
      });
      if (ol.view !== 'dm' && c.hidden) text(c.hidden + ' part' + (c.hidden === 1 ? ' is' : 's are') + ' only for the Dungeon Master.', { size: 9.5, style: 'italic', color: C.muted, align: 'center' });
    });

    // ---- Appendix and handouts ----
    if (ol.appendix.length) {
      newPage();
      y += 6;
      kicker('Appendix', { align: 'center', size: 9, color: C.muted });
      y += 2;
      text(ol.view === 'dm' ? 'Other assets' : 'For the players', { size: 20, style: 'bold', color: C.accent, align: 'center' });
      y += 3; rule({ center: true, half: 26, after: 7 });
      ol.appendix.forEach(assetBlock);
    }
    ol.handouts.forEach(function (x) {
      newPage();
      y += 4;
      kicker('Handout - cut out and give to the players', { align: 'center', size: 8, color: C.muted });
      y += 3;
      text(x.title, { size: 20, style: 'bold', color: C.accent, align: 'center' });
      y += 3; rule({ center: true, half: 26, after: 8 });
      (x.images || []).forEach(function (im) { picture(im, { maxH: 150 }); });
      if (has(x.text)) paras(x.text, { size: 14, style: 'italic', gap: 1.5 });
    });

    footer();
    doc.__starts = chapterStarts;
    return { doc: doc, starts: chapterStarts };
  }

  // ===================================================================================================================
  // Pictures: signed URLs (or the stored cover) → JPEG data the PDF can hold, at most 1600 px wide
  // ===================================================================================================================
  function toJpeg(src) {
    return new Promise(function (resolve) {
      var img = new global.Image();
      var timer = setTimeout(function () { resolve(null); }, 20000);
      if (!/^data:/.test(src)) img.crossOrigin = 'anonymous';
      img.onload = function () {
        clearTimeout(timer);
        try {
          var w = img.naturalWidth || img.width, h = img.naturalHeight || img.height;
          if (!w || !h) { resolve(null); return; }
          var k = Math.min(1, 1600 / w);
          var cv = document.createElement('canvas');
          cv.width = Math.round(w * k); cv.height = Math.round(h * k);
          var cx = cv.getContext('2d');
          cx.fillStyle = '#ffffff'; cx.fillRect(0, 0, cv.width, cv.height);
          cx.drawImage(img, 0, 0, cv.width, cv.height);
          resolve({ data: cv.toDataURL('image/jpeg', 0.86), w: cv.width, h: cv.height });
        } catch (e) { resolve(null); }
      };
      img.onerror = function () { clearTimeout(timer); resolve(null); };
      img.src = src;
    });
  }
  async function loadPictures(ol) {
    var out = {}, skipped = 0;
    var paths = picturesOf(ol);
    if (paths.length) {
      var res = global.FogContentImages ? await global.FogContentImages.urls(paths) : { urls: {} };
      var urls = (res && res.urls) || {};
      for (var i = 0; i < paths.length; i++) {
        var u = urls[paths[i]];
        var j = u ? await toJpeg(u) : null;
        if (j) out[paths[i]] = j; else skipped += 1;
      }
    }
    if (ol.cover) { var c = await toJpeg(ol.cover); if (c) out.__cover = c; else skipped += 1; }
    return { images: out, skipped: skipped };
  }

  function loadJsPdf() {
    if (global.jspdf && global.jspdf.jsPDF) return Promise.resolve(global.jspdf.jsPDF);
    if (loading) return loading;
    loading = new Promise(function (resolve, reject) {
      var s = document.createElement('script');
      s.src = JSPDF_URL;
      s.integrity = JSPDF_SRI;
      s.crossOrigin = 'anonymous';
      s.onload = function () { if (global.jspdf && global.jspdf.jsPDF) resolve(global.jspdf.jsPDF); else { loading = null; reject(new Error('The PDF library did not load correctly.')); } };
      s.onerror = function () { loading = null; reject(new Error('Could not download the PDF library. Check your connection and try again.')); };
      document.head.appendChild(s);
    });
    return loading;
  }

  function fileNameFor(a, o) {
    var chapter = typeof o.chapter === 'number' ? '-chapter-' + (o.chapter + 1) : '';
    return slug(a.title) + (o.view === 'players' ? '-players' : '-dm') + chapter + '.pdf';
  }

  async function exportPdf(a, o) {
    o = o || {};
    var JsPDF;
    try { JsPDF = await loadJsPdf(); } catch (e) { return { ok: false, message: e.message }; }
    var ol = outline(a, o);
    var p = await loadPictures(ol);
    try {
      var doc = build(ol, JsPDF, { paper: o.paper, images: p.images }).doc;
      var name = fileNameFor(a, o);
      doc.save(name);
      return { ok: true, fileName: name, skipped: p.skipped, pages: doc.internal.getNumberOfPages() };
    } catch (e) {
      return { ok: false, message: 'The PDF couldn\'t be made: ' + (e && e.message ? e.message : 'unknown error') + '.' };
    }
  }

  // ===================================================================================================================
  // Options dialog
  // ===================================================================================================================
  var STYLE = '.adv-pdf-dlg .fod-dialog-body{display:grid;gap:var(--fod-space-4,16px)}' +
    '.adv-pdf-set{margin:0;padding:0;border:0;display:grid;gap:8px}' +
    '.adv-pdf-set legend{margin-bottom:6px;font-size:var(--fod-type-label,13px);font-weight:600;color:var(--fod-text-strong)}' +
    '.adv-pdf-opt{display:grid;grid-template-columns:auto 1fr;gap:10px;align-items:start;padding:10px 12px;border:1px solid var(--fod-border,rgba(255,255,255,.12));border-radius:var(--fod-radius-md,8px);cursor:pointer}' +
    '.adv-pdf-opt:has(input:checked){border-color:var(--fod-accent,#b3263a);background:color-mix(in srgb,var(--fod-accent,#b3263a) 8%,transparent)}' +
    '.adv-pdf-opt input{margin-top:3px;accent-color:var(--fod-accent,#b3263a)}' +
    '.adv-pdf-opt strong{display:block;color:var(--fod-text-strong)}.adv-pdf-opt em{display:block;font-style:normal;font-size:13px;line-height:18px;color:var(--fod-text-muted)}' +
    '.adv-pdf-row{display:flex;flex-wrap:wrap;gap:12px 20px;align-items:center}' +
    '.adv-pdf-row label{display:inline-flex;gap:8px;align-items:center;color:var(--fod-text)}.adv-pdf-row input{accent-color:var(--fod-accent,#b3263a)}' +
    '.adv-pdf-row select{max-width:100%}' +
    '.adv-pdf-status{margin:0;min-height:20px;font-size:13px;color:var(--fod-text-muted)}.adv-pdf-status.is-error{color:var(--fod-danger,#e5484d)}';
  function ensureStyle() {
    if (document.getElementById('adv-pdf-style')) return;
    var st = document.createElement('style');
    st.id = 'adv-pdf-style';
    st.textContent = STYLE;
    document.head.appendChild(st);
  }

  /** o.chapter only preselects that chapter in the list; the whole adventure stays the default. */
  function openDialog(a, o) {
    o = o || {};
    if (!a || document.querySelector('dialog.adv-pdf-dlg')) return;
    ensureStyle();
    var chapters = (a.content && a.content.chapters) || [];
    var players = !!o.playersOnly;
    var view = players ? 'players' : (o.view === 'players' ? 'players' : 'dm');
    var cur = typeof o.chapter === 'number' && chapters[o.chapter] ? o.chapter : 0;
    var paper = a.content && a.content.book && a.content.book.pageSize === 'a4' ? 'a4' : 'letter';
    var d = document.createElement('dialog');
    d.className = 'fod-dialog adv-pdf-dlg';
    d.setAttribute('aria-labelledby', 'adv-pdf-h');
    d.innerHTML = '<form class="fod-dialog-body" method="dialog">' +
      '<div><h2 class="fod-dialog-title" id="adv-pdf-h">Export to PDF</h2><p class="fod-dialog-text">A PDF of <strong>' + esc(a.title) + '</strong> with selectable text, ready to print or share. It is made on this device; nothing is uploaded.</p></div>' +
      (players ? '' : '<fieldset class="adv-pdf-set"><legend>Which copy</legend>' +
        '<label class="adv-pdf-opt"><input type="radio" name="view" value="dm"' + (view === 'dm' ? ' checked' : '') + '><span><strong>DM copy</strong><em>Everything: read-aloud text, stats, secret notes and DM-only parts.</em></span></label>' +
        '<label class="adv-pdf-opt"><input type="radio" name="view" value="players"' + (view === 'players' ? ' checked' : '') + '><span><strong>Player copy</strong><em>Only what the players may see: read-aloud text, handouts and visible assets.</em></span></label></fieldset>') +
      '<fieldset class="adv-pdf-set"><legend>Chapters</legend><div class="adv-pdf-row">' +
        '<label><input type="radio" name="scope" value="all" checked> The whole adventure</label>' +
        (chapters.length ? '<label><input type="radio" name="scope" value="one"> One chapter:</label>' +
          '<select class="form-control-dark" name="chapter" aria-label="Chapter">' + chapters.map(function (c, i) { return '<option value="' + i + '"' + (i === cur ? ' selected' : '') + '>' + (i + 1) + '. ' + esc(c.title) + '</option>'; }).join('') + '</select>' : '') +
      '</div></fieldset>' +
      '<div class="adv-pdf-row"><label><input type="checkbox" name="pictures" checked> Include pictures</label>' +
        '<label>Paper <select class="form-control-dark" name="paper"><option value="letter"' + (paper === 'letter' ? ' selected' : '') + '>US Letter</option><option value="a4"' + (paper === 'a4' ? ' selected' : '') + '>A4</option></select></label></div>' +
      '<p class="adv-pdf-status" role="status" aria-live="polite"></p>' +
      '</form><div class="fod-dialog-actions"><button type="button" class="btn btn-secondary" data-pdf-cancel>Cancel</button><button type="button" class="btn btn-primary" data-pdf-go>Download PDF</button></div>';
    document.body.appendChild(d);
    var f = d.querySelector('form');
    var status = d.querySelector('.adv-pdf-status');
    var go = d.querySelector('[data-pdf-go]');
    var busy = false;
    // Leaving the page (Back button, a link) takes the dialog with it, even while a PDF is being made.
    function onRoute() { busy = false; close(); }
    function close() {
      if (busy) return;
      global.removeEventListener('hashchange', onRoute);
      global.removeEventListener('popstate', onRoute);
      try { d.close(); } catch (e) { /* already closed */ }
      d.remove();
      if (o.opener && document.contains(o.opener)) o.opener.focus();
    }
    var sel = f.querySelector('[name=chapter]');
    if (sel) sel.addEventListener('change', function () { var one = f.querySelector('[name=scope][value=one]'); if (one) one.checked = true; });
    d.addEventListener('cancel', function (ev) { ev.preventDefault(); close(); });
    d.addEventListener('click', async function (ev) {
      if (ev.target === d || ev.target.closest('[data-pdf-cancel]')) { close(); return; }
      if (!ev.target.closest('[data-pdf-go]') || busy) return;
      busy = true;
      go.disabled = true;
      status.className = 'adv-pdf-status';
      status.textContent = 'Making the PDF…';
      var v = players ? 'players' : (f.querySelector('[name=view]:checked') || {}).value || 'dm';
      var one = f.querySelector('[name=scope][value=one]');
      var res = await exportPdf(a, {
        view: v,
        chapter: one && one.checked && sel ? Number(sel.value) : null,
        pictures: f.querySelector('[name=pictures]').checked,
        paper: f.querySelector('[name=paper]').value,
      });
      busy = false;
      go.disabled = false;
      if (!res.ok) { status.className = 'adv-pdf-status is-error'; status.textContent = res.message; return; }
      close();
      var note = 'Saved ' + res.fileName + (res.skipped ? '. ' + res.skipped + ' picture' + (res.skipped === 1 ? '' : 's') + ' couldn\'t be added.' : '.');
      if (global.FodUI && global.FodUI.toast) global.FodUI.toast(note);
    });
    global.addEventListener('hashchange', onRoute);
    global.addEventListener('popstate', onRoute);
    if (typeof d.showModal === 'function') d.showModal(); else d.setAttribute('open', '');
    go.focus();
  }

  global.FogAdventurePdf = { openDialog: openDialog, outline: outline, build: function (ol, JsPDF, o) { return build(ol, JsPDF, o).doc; }, exportPdf: exportPdf, fileNameFor: fileNameFor, clean: clean };
})(typeof window !== 'undefined' ? window : globalThis);
