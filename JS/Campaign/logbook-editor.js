/**
 * Rich text editor for the Logbook.
 *
 * FogLogbookEditor.create(container, {
 *   value, placeholder, maxLength, onChange,
 *   simple                (optional: start with bold, italic and lists only; "More tools" opens the full toolbar)
 *   uploadImage(file)     → Promise<{ ok, path, url, message }>   (optional: without it there is no "Picture" button)
 *   resolveImages(paths)  → Promise<{ path: url }>                 (optional: shows pictures already in the content)
 * }) → { getValue, setValue, getImagePaths, focus, destroy, el }
 *
 * The editor knows nothing about storage: pictures are uploaded and resolved through the two callbacks.
 * The stored HTML only ever holds references, never URLs or base64 data:
 *   picture  <figure class="le-figure" data-size="full|half"><img data-mem-path="<campaign>/<players|dm>/<id>.jpg" alt="…"><figcaption>…</figcaption></figure>
 *   video    <div class="le-video" data-video="youtube:<id>|vimeo:<id>"><p class="le-video-caption">…</p></div>
 *   box      <div class="le-box le-box-note|le-box-read|le-callout">…</div>
 * renderContent(content, { urls, skipPath }) turns that into what readers see: signed picture URLs filled in and videos as
 * an <iframe> built only from the validated id (plus a link that replaces it in print). Plain-text and older HTML content
 * (including legacy data: images) still render as before.
 */
(function (global) {
  'use strict';

  var FONTS = [
    ['inherit', 'Default'],
    ["'Cinzel', Georgia, serif", 'Cinzel'],
    ["'EB Garamond', Georgia, serif", 'EB Garamond'],
    ["'Lato', Helvetica, sans-serif", 'Lato'],
    ['Georgia, serif', 'Georgia'],
    ["'Courier New', monospace", 'Monospace'],
  ];

  var SIZES = [
    ['0.85rem', 'Small'],
    ['1rem', 'Normal'],
    ['1.2rem', 'Large'],
    ['1.5rem', 'X-Large'],
  ];

  var COLORS = [
    ['', 'Default'],
    ['#f6efe1', 'Parchment'],
    ['#c9b98a', 'Gold'],
    ['#8b1523', 'Blood Red'],
    ['#4a1a2e', 'Burgundy'],
    ['#1a3a1a', 'Forest'],
    ['#1a2a4a', 'Deep Blue'],
    ['#f5f5f5', 'White'],
    ['#999999', 'Gray'],
    ['#2a2118', 'Ink'],
  ];

  var HIGHLIGHTS = [
    ['', 'None'],
    ['rgba(139,21,35,0.15)', 'Red'],
    ['rgba(201,185,138,0.25)', 'Gold'],
    ['rgba(26,58,26,0.15)', 'Green'],
    ['rgba(26,42,74,0.15)', 'Blue'],
    ['rgba(74,26,46,0.15)', 'Purple'],
    ['rgba(246,239,225,0.3)', 'Parchment'],
  ];

  // Text box styles: [key, class, label, description, placeholder]
  var BOXES = [
    ['note', 'le-box le-box-note', 'Note', 'A side note for the reader', 'Write your note here…'],
    ['read', 'le-box le-box-read', 'Read-aloud', 'Boxed text to read to the table', 'Read this to the players…'],
    ['callout', 'le-box le-callout', 'Callout', 'Make something stand out', 'Something worth remembering…'],
  ];

  // A stored picture reference: <campaign uuid>/<players|dm>/<file id>.<jpg|png|webp>
  var PATH_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/(players|dm)\/[A-Za-z0-9_-]{1,64}\.(jpg|png|webp)$/;
  var VIDEO_RE = /^(youtube:[A-Za-z0-9_-]{11}|vimeo:[0-9]{1,12})$/;
  var LEGACY_SRC_RE = /^(https?:\/\/|data:image\/(png|jpe?g|gif|webp);base64,)/i;

  function svg(paths) { return '<svg class="le-icon" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">' + paths + '</svg>'; }
  var ICON = {
    alignL: svg('<line x1="4" y1="6" x2="20" y2="6"/><line x1="4" y1="12" x2="14" y2="12"/><line x1="4" y1="18" x2="18" y2="18"/>'),
    alignC: svg('<line x1="4" y1="6" x2="20" y2="6"/><line x1="7" y1="12" x2="17" y2="12"/><line x1="5" y1="18" x2="19" y2="18"/>'),
    alignR: svg('<line x1="4" y1="6" x2="20" y2="6"/><line x1="10" y1="12" x2="20" y2="12"/><line x1="6" y1="18" x2="20" y2="18"/>'),
    bullets: svg('<line x1="9" y1="6" x2="20" y2="6"/><line x1="9" y1="12" x2="20" y2="12"/><line x1="9" y1="18" x2="20" y2="18"/><circle cx="4.5" cy="6" r="1" fill="currentColor"/><circle cx="4.5" cy="12" r="1" fill="currentColor"/><circle cx="4.5" cy="18" r="1" fill="currentColor"/>'),
    numbers: svg('<line x1="10" y1="6" x2="20" y2="6"/><line x1="10" y1="12" x2="20" y2="12"/><line x1="10" y1="18" x2="20" y2="18"/><path d="M4 4.5h1.5V9M4 9h3" stroke-width="1.6"/><path d="M4 14.5c0-.8.6-1.3 1.4-1.3.8 0 1.4.5 1.4 1.2 0 1.2-2.8 2.1-2.8 3.6h2.9" stroke-width="1.6"/>'),
    clear: svg('<path d="M5 6V5h12v1"/><line x1="11" y1="5" x2="9" y2="19"/><line x1="7" y1="19" x2="11" y2="19"/><line x1="15" y1="14" x2="20" y2="19"/><line x1="20" y1="14" x2="15" y2="19"/>'),
    undo: svg('<path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/>'),
    redo: svg('<path d="m15 14 5-5-5-5"/><path d="M20 9H9.5a5.5 5.5 0 0 0 0 11H13"/>'),
    highlight: svg('<path d="m9 11-6 6v3h9l3-3"/><path d="m22 12-4.6 4.6a2 2 0 0 1-2.8 0l-5.2-5.2a2 2 0 0 1 0-2.8L14 4"/>'),
    box: svg('<rect x="3" y="4" width="18" height="16" rx="2"/><line x1="7" y1="9" x2="17" y2="9"/><line x1="7" y1="13" x2="17" y2="13"/><line x1="7" y1="17" x2="13" y2="17"/>'),
    picture: svg('<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="m21 15-5-5L5 21"/>'),
    video: svg('<rect x="2" y="5" width="15" height="14" rx="2"/><path d="m22 8-5 4 5 4z"/>'),
    columns: svg('<rect x="3" y="4" width="18" height="16" rx="2"/><line x1="12" y1="4" x2="12" y2="20"/>'),
    quote: svg('<path d="M10 11H6a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h3a1 1 0 0 1 1 1v5c0 2.5-1.5 4-4 5"/><path d="M19 11h-4a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h3a1 1 0 0 1 1 1v5c0 2.5-1.5 4-4 5"/>'),
    divider: svg('<line x1="3" y1="12" x2="9" y2="12"/><line x1="15" y1="12" x2="21" y2="12"/><path d="m12 9 3 3-3 3-3-3z"/>'),
    chevron: svg('<polyline points="6 9 12 15 18 9"/>'),
    trash: svg('<polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6M14 11v6"/><path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/>'),
    close: svg('<line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>'),
    play: svg('<circle cx="12" cy="12" r="10"/><path d="m10 8 6 4-6 4z" fill="currentColor"/>'),
  };

  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }

  function isHtml(s) {
    return /<[a-z][\s\S]*>/i.test(s);
  }

  function plainToHtml(s) {
    if (!s) return '';
    return s.split(/\n{2,}/).filter(Boolean).map(function (p) {
      return '<p>' + esc(p).replace(/\n/g, '<br>') + '</p>';
    }).join('');
  }

  function isMemPath(p) { return typeof p === 'string' && PATH_RE.test(p); }

  /** 'youtube:<id>' / 'vimeo:<id>' → the URLs built from the validated id (never from stored text). */
  function videoParts(ref) {
    if (typeof ref !== 'string' || !VIDEO_RE.test(ref)) return null;
    var i = ref.indexOf(':');
    var provider = ref.slice(0, i), id = ref.slice(i + 1);
    var yt = provider === 'youtube';
    return {
      provider: provider, id: id, ref: ref, label: yt ? 'YouTube' : 'Vimeo',
      embed: yt ? 'https://www.youtube-nocookie.com/embed/' + id : 'https://player.vimeo.com/video/' + id,
      watch: yt ? 'https://www.youtube.com/watch?v=' + id : 'https://vimeo.com/' + id,
    };
  }

  /** A pasted YouTube or Vimeo link → { provider, id, ref } or null. */
  function parseVideoUrl(input) {
    var s = String(input || '').trim();
    if (!s) return null;
    if (!/^https?:\/\//i.test(s)) s = 'https://' + s;
    var u;
    try { u = new URL(s); } catch (e) { return null; }
    var host = u.hostname.toLowerCase().replace(/^(www\.|m\.)/, '');
    var id = null, m;
    if (host === 'youtu.be') id = u.pathname.split('/')[1] || null;
    else if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
      if (u.pathname === '/watch') id = u.searchParams.get('v');
      else if ((m = u.pathname.match(/^\/(?:shorts|embed|live)\/([^/]+)/))) id = m[1];
    }
    if (id && /^[A-Za-z0-9_-]{11}$/.test(id)) return { provider: 'youtube', id: id, ref: 'youtube:' + id };
    if (host === 'vimeo.com' || host === 'player.vimeo.com') {
      m = u.pathname.match(/^\/(?:video\/|channels\/[^/]+\/)?(\d{1,12})(?:\/|$)/);
      if (m) return { provider: 'vimeo', id: m[1], ref: 'vimeo:' + m[1] };
    }
    return null;
  }

  // Parsing happens in an inert document: nothing in the HTML loads or runs while it is cleaned.
  var inertDoc = null;
  function scratch(html) {
    if (!inertDoc) inertDoc = document.implementation.createHTMLDocument('');
    var div = inertDoc.createElement('div');
    div.innerHTML = html || '';
    return div;
  }

  var ALLOWED_TAGS = ['p', 'br', 'b', 'strong', 'i', 'em', 'u', 's', 'strike', 'h3', 'h4', 'h5',
    'blockquote', 'ul', 'ol', 'li', 'hr', 'span', 'div', 'sub', 'sup', 'a', 'img', 'figure', 'figcaption'];
  var ALLOWED_ATTRS = ['style', 'class', 'href', 'target', 'src', 'alt', 'data-mem-path', 'data-size', 'data-video'];
  var SAFE_STYLES = ['font-family', 'font-size', 'color', 'background-color', 'background', 'text-align',
    'text-decoration', 'font-weight', 'font-style', 'margin', 'margin-left', 'padding', 'border-left', 'line-height'];

  function sanitize(html) {
    var tmp = scratch(html);
    tmp.querySelectorAll('script, style, iframe, object, embed, form, input, textarea, select, button, link, meta, video, audio, source, svg, math, template, noscript, .le-chrome').forEach(function (el) { el.remove(); });
    tmp.querySelectorAll('*').forEach(function (el) {
      var tag = el.tagName.toLowerCase();
      if (ALLOWED_TAGS.indexOf(tag) < 0) {
        while (el.firstChild) el.parentNode.insertBefore(el.firstChild, el);
        el.remove();
        return;
      }
      Array.from(el.attributes).forEach(function (a) {
        if (ALLOWED_ATTRS.indexOf(a.name) < 0) el.removeAttribute(a.name);
      });
      if (el.hasAttribute('href')) {
        var href = el.getAttribute('href');
        if (!/^https?:\/\//i.test(href) && !/^#/.test(href)) el.removeAttribute('href');
      }
      // Pictures: a valid storage reference (shown through a signed URL at render time), or an older inline/web image.
      if (el.hasAttribute('data-mem-path') && (tag !== 'img' || !isMemPath(el.getAttribute('data-mem-path')))) el.removeAttribute('data-mem-path');
      if (el.hasAttribute('src')) {
        if (tag !== 'img' || el.hasAttribute('data-mem-path') || !LEGACY_SRC_RE.test(el.getAttribute('src'))) el.removeAttribute('src');
      }
      if (tag === 'img' && !el.hasAttribute('src') && !el.hasAttribute('data-mem-path')) { el.remove(); return; }
      if (el.hasAttribute('data-size') && (tag !== 'figure' || !/^(full|half)$/.test(el.getAttribute('data-size')))) el.removeAttribute('data-size');
      if (el.hasAttribute('data-video') && (tag !== 'div' || !VIDEO_RE.test(el.getAttribute('data-video')))) el.removeAttribute('data-video');
      if (el.classList.contains('le-video') && !el.hasAttribute('data-video')) { el.remove(); return; }
      if (el.hasAttribute('style')) {
        var st = el.style;
        var safe = '';
        SAFE_STYLES.forEach(function (prop) {
          var v = st.getPropertyValue(prop);
          if (v && !/url\s*\(|expression\s*\(/i.test(v)) safe += prop + ':' + v + ';';
        });
        if (safe) el.setAttribute('style', safe); else el.removeAttribute('style');
      }
      if (el.hasAttribute('class') && !el.getAttribute('class').trim()) el.removeAttribute('class');
    });
    // Videos keep only their caption text; the player is rebuilt from the id when shown.
    tmp.querySelectorAll('div[data-video]').forEach(function (v) {
      var capEl = v.querySelector('.le-video-caption');
      var cap = (capEl ? capEl.textContent : '').trim();
      v.className = 'le-video';
      v.innerHTML = cap ? '<p class="le-video-caption">' + esc(cap) + '</p>' : '';
    });
    // Picture blocks keep the picture and an optional caption.
    tmp.querySelectorAll('figure.le-figure').forEach(function (fig) {
      if (!fig.querySelector('img')) { fig.remove(); return; }
      Array.from(fig.children).forEach(function (c) { if (c.tagName !== 'IMG' && c.tagName !== 'FIGCAPTION') c.remove(); });
      var cap = fig.querySelector('figcaption');
      if (cap && !cap.textContent.trim()) cap.remove();
    });
    return tmp.innerHTML.trim();
  }

  /** Picture references in stored content, in order (duplicates removed). */
  function imagePaths(content) {
    if (!content || !isHtml(content)) return [];
    var out = [];
    scratch(content).querySelectorAll('img[data-mem-path]').forEach(function (img) {
      var p = img.getAttribute('data-mem-path');
      if (isMemPath(p) && out.indexOf(p) < 0) out.push(p);
    });
    return out;
  }

  function videoHtml(vp, cap) {
    return '<div class="le-video-frame"><iframe src="' + esc(vp.embed) + '" title="' + esc(cap || vp.label + ' video') + '" loading="lazy" ' +
      'allow="accelerometer; encrypted-media; gyroscope; picture-in-picture; fullscreen" allowfullscreen referrerpolicy="strict-origin-when-cross-origin"></iframe></div>' +
      '<p class="le-video-print">' + esc(vp.label) + ' video: <a href="' + esc(vp.watch) + '" target="_blank" rel="noopener">' + esc(vp.watch) + '</a></p>' +
      (cap ? '<p class="le-video-caption">' + esc(cap) + '</p>' : '');
  }

  /**
   * Stored content → HTML for readers.
   * opts.urls: { path: signedUrl } for the pictures (a picture without a URL is left out, never guessed).
   * opts.skipPath: leave this picture out (it is already shown as the cover).
   */
  function renderContent(content, opts) {
    if (!content) return '';
    if (!isHtml(content)) return plainToHtml(content);
    opts = opts || {};
    var urls = opts.urls || {};
    var skip = opts.skipPath || null;
    var root = scratch(sanitize(content));
    root.querySelectorAll('img[data-mem-path]').forEach(function (img) {
      var p = img.getAttribute('data-mem-path');
      var fig = img.closest('figure.le-figure');
      if (skip && p === skip) { skip = null; (fig || img).remove(); return; }
      if (!urls[p]) { (fig || img).remove(); return; }
      img.setAttribute('src', urls[p]);
      img.setAttribute('loading', 'lazy');
      if (!img.hasAttribute('alt')) img.setAttribute('alt', '');
    });
    root.querySelectorAll('div.le-video[data-video]').forEach(function (v) {
      var vp = videoParts(v.getAttribute('data-video'));
      if (!vp) { v.remove(); return; }
      v.innerHTML = videoHtml(vp, v.textContent.trim());
    });
    return root.innerHTML;
  }

  /** Points <img data-mem-path> inside an element at fresh signed URLs (e.g. a saved book whose old URLs expired). */
  function refreshImages(rootEl, urls) {
    if (!rootEl) return;
    rootEl.querySelectorAll('img[data-mem-path]').forEach(function (img) {
      var u = urls && urls[img.getAttribute('data-mem-path')];
      if (u) img.setAttribute('src', u);
    });
  }

  function cmd(c, val) {
    document.execCommand(c, false, val || null);
  }

  var seq = 0;

  function create(container, opts) {
    opts = opts || {};
    var onChange = opts.onChange || function () {};
    var maxLen = opts.maxLength || 20000;
    var canUpload = typeof opts.uploadImage === 'function';
    var canVideo = opts.allowVideo !== false; // false: no "Video" button (the basic Logbook)
    var urlCache = {};
    var lastRange = null;
    var selected = null;
    var destroyed = false;
    var id = 'le' + (++seq);
    var placeholder = opts.placeholder || 'Write your content here...';

    function btn(action, icon, label, extra) {
      return '<button type="button" class="le-btn" data-le="' + action + '" title="' + esc(label) + '" aria-label="' + esc(label) + '"' + (extra || '') + '>' + icon + '</button>';
    }
    function ins(action, icon, label, tip, extra) {
      return '<button type="button" class="le-ins" data-le="' + action + '" title="' + esc(tip) + '"' + (extra || '') + '>' + icon + '<span>' + esc(label) + '</span></button>';
    }

    // simple: only bold, italic and lists show at first; "More tools" opens the full toolbar (fonts, colours, boxes,
    // pictures, videos, columns…). Everything still works the same once it is open.
    var simple = !!opts.simple;
    var hideFull = simple ? ' style="display:none"' : '';
    var html = '<div class="le-wrap' + (simple ? ' is-simple' : '') + '">' +
      '<div class="le-toolbar" role="toolbar" aria-label="Text editor">' +
        (simple ? '<div class="le-row le-row-simple" role="group" aria-label="Basic formatting">' +
          '<div class="le-group">' + btn('bold', '<b>B</b>', 'Bold (Ctrl+B)') + btn('italic', '<i>I</i>', 'Italic (Ctrl+I)') + '</div>' +
          '<span class="le-sep" aria-hidden="true"></span>' +
          '<div class="le-group">' + btn('insertUnorderedList', ICON.bullets, 'Bullet list') + btn('insertOrderedList', ICON.numbers, 'Numbered list') + '</div>' +
          '<span class="le-spacer" aria-hidden="true"></span>' +
          '<button type="button" class="le-ins le-more-tools" data-le-more aria-expanded="false" aria-controls="' + id + '-full">' + ICON.chevron + '<span>More tools</span></button>' +
        '</div>' : '') +
        '<div class="le-row le-row-format" role="group" aria-label="Format" id="' + id + '-full"' + hideFull + '>' +
          '<span class="le-row-label" aria-hidden="true">Format</span>' +
          '<select class="le-select" data-le="block" title="Paragraph or heading" aria-label="Paragraph or heading">' +
            '<option value="p">Paragraph</option><option value="h3">Heading</option><option value="h4">Subheading</option><option value="h5">Small heading</option>' +
          '</select>' +
          '<span class="le-sep" aria-hidden="true"></span>' +
          '<div class="le-group">' +
            btn('bold', '<b>B</b>', 'Bold (Ctrl+B)') + btn('italic', '<i>I</i>', 'Italic (Ctrl+I)') +
            btn('underline', '<u>U</u>', 'Underline (Ctrl+U)') + btn('strikeThrough', '<s>S</s>', 'Strikethrough') +
          '</div>' +
          '<span class="le-sep" aria-hidden="true"></span>' +
          '<div class="le-group">' +
            '<select class="le-select" data-le="font" title="Font" aria-label="Font">' +
              FONTS.map(function (f) { return '<option value="' + esc(f[0]) + '">' + esc(f[1]) + '</option>'; }).join('') +
            '</select>' +
            '<select class="le-select le-select-sm" data-le="size" title="Text size" aria-label="Text size">' +
              SIZES.map(function (s) { return '<option value="' + esc(s[0]) + '"' + (s[0] === '1rem' ? ' selected' : '') + '>' + esc(s[1]) + '</option>'; }).join('') +
            '</select>' +
          '</div>' +
          '<span class="le-sep" aria-hidden="true"></span>' +
          '<div class="le-group">' +
            '<div class="le-dropdown">' +
              '<button type="button" class="le-btn le-btn-color" data-le="menu" data-menu="colors" title="Text color" aria-label="Text color" aria-haspopup="true" aria-expanded="false"><span class="le-color-a" aria-hidden="true">A</span></button>' +
              '<div class="le-dropdown-menu le-colors" role="menu" aria-label="Text color" hidden>' +
                COLORS.map(function (c) { return '<button type="button" role="menuitem" class="le-color-btn" data-le="foreColor" data-val="' + esc(c[0]) + '" title="' + esc(c[1]) + '" aria-label="' + esc(c[1]) + '"><span class="le-swatch' + (c[0] ? '" style="background:' + c[0] + '"' : ' le-swatch-none"') + '></span></button>'; }).join('') +
              '</div>' +
            '</div>' +
            '<div class="le-dropdown">' +
              '<button type="button" class="le-btn" data-le="menu" data-menu="highlight" title="Highlight" aria-label="Highlight" aria-haspopup="true" aria-expanded="false">' + ICON.highlight + '</button>' +
              '<div class="le-dropdown-menu le-colors" role="menu" aria-label="Highlight" hidden>' +
                HIGHLIGHTS.map(function (c) { return '<button type="button" role="menuitem" class="le-color-btn" data-le="hiliteColor" data-val="' + esc(c[0]) + '" title="' + esc(c[1]) + '" aria-label="' + esc(c[1]) + '"><span class="le-swatch' + (c[0] ? '" style="background:' + c[0] + '"' : ' le-swatch-none"') + '></span></button>'; }).join('') +
              '</div>' +
            '</div>' +
          '</div>' +
          '<span class="le-sep" aria-hidden="true"></span>' +
          '<div class="le-group">' + btn('justifyLeft', ICON.alignL, 'Align left') + btn('justifyCenter', ICON.alignC, 'Align center') + btn('justifyRight', ICON.alignR, 'Align right') + '</div>' +
          '<span class="le-sep" aria-hidden="true"></span>' +
          '<div class="le-group">' + btn('insertUnorderedList', ICON.bullets, 'Bullet list') + btn('insertOrderedList', ICON.numbers, 'Numbered list') + btn('removeFormat', ICON.clear, 'Clear formatting') + '</div>' +
          '<span class="le-spacer" aria-hidden="true"></span>' +
          '<div class="le-group">' + btn('undo', ICON.undo, 'Undo (Ctrl+Z)') + btn('redo', ICON.redo, 'Redo (Ctrl+Y)') + '</div>' +
        '</div>' +
        '<div class="le-row le-row-insert" role="group" aria-label="Insert"' + hideFull + '>' +
          '<span class="le-row-label" aria-hidden="true">Insert</span>' +
          '<div class="le-dropdown">' +
            '<button type="button" class="le-ins" data-le="menu" data-menu="boxes" title="Insert a text box: note, read-aloud or callout" aria-haspopup="true" aria-expanded="false">' + ICON.box + '<span>Text box</span>' + ICON.chevron + '</button>' +
            '<div class="le-dropdown-menu le-box-menu" role="menu" aria-label="Text box style" hidden>' +
              BOXES.map(function (b) { return '<button type="button" role="menuitem" class="le-box-opt" data-le="box" data-val="' + b[0] + '"><span class="le-box-sample le-box-sample-' + b[0] + '" aria-hidden="true"></span><span><strong>' + esc(b[2]) + '</strong><small>' + esc(b[3]) + '</small></span></button>'; }).join('') +
            '</div>' +
          '</div>' +
          (canUpload ? ins('picture', ICON.picture, 'Picture', 'Insert a picture (JPEG, PNG or WebP)') : '') +
          (canVideo ? ins('video', ICON.video, 'Video', 'Insert a YouTube or Vimeo video (plays online)', ' aria-expanded="false" aria-controls="' + id + '-video"') : '') +
          ins('columns', ICON.columns, 'Two columns', 'Split the text into two columns') +
          ins('quote', ICON.quote, 'Quote', 'Turn the paragraph into a quote') +
          ins('divider', ICON.divider, 'Divider', 'Insert a divider line') +
        '</div>' +
      '</div>' +
      '<div class="le-panel" id="' + id + '-video" hidden>' +
        '<div class="le-panel-fields">' +
          '<label class="le-panel-field"><span>YouTube or Vimeo link</span><input type="url" class="form-control" data-le-video-url placeholder="https://www.youtube.com/watch?v=…" autocomplete="off" spellcheck="false"></label>' +
          '<label class="le-panel-field"><span>Caption (optional)</span><input type="text" class="form-control" data-le-video-cap maxlength="200" autocomplete="off"></label>' +
        '</div>' +
        '<p class="le-panel-error" role="alert" hidden></p>' +
        '<div class="le-panel-foot"><p class="le-panel-hint">Videos play in the online Logbook. The printed book shows the link instead.</p>' +
          '<div class="le-panel-actions"><button type="button" class="btn btn-secondary btn-sm" data-le="panel-close">Cancel</button><button type="button" class="btn btn-primary btn-sm" data-le="video-add">Add video</button></div></div>' +
      '</div>' +
      '<div class="le-body" contenteditable="true" role="textbox" aria-multiline="true" aria-label="' + esc(placeholder) + '" data-placeholder="' + esc(placeholder) + '"></div>' +
      '<div class="le-context" role="group" aria-label="Selected block" hidden></div>' +
      '<div class="le-footer"><span class="le-status" role="status" aria-live="polite"></span><span class="le-count" title="Stored size, including formatting"></span></div>' +
    '</div>';

    container.innerHTML = html;
    var wrap = container.querySelector('.le-wrap');
    var editable = container.querySelector('.le-body');
    var countEl = container.querySelector('.le-count');
    var statusEl = container.querySelector('.le-status');
    var toolbar = container.querySelector('.le-toolbar');
    var contextEl = container.querySelector('.le-context');
    var videoPanel = container.querySelector('.le-panel');
    var videoBtn = toolbar.querySelector('[data-le="video"]');

    try { document.execCommand('defaultParagraphSeparator', false, 'p'); } catch (e) { /* older browsers */ }

    // ---- Status, size --------------------------------------------------------------------------------------------
    var statusTimer = null;
    function status(text, isError) {
      statusEl.textContent = text || '';
      statusEl.classList.toggle('is-error', !!isError);
      clearTimeout(statusTimer);
      if (text && !isError) statusTimer = setTimeout(function () { statusEl.textContent = ''; }, 6000);
    }

    function updateCount(value) {
      var len = (value == null ? getValue() : value).length;
      countEl.textContent = len.toLocaleString() + ' / ' + maxLen.toLocaleString();
      countEl.classList.toggle('le-near', len > maxLen * 0.9 && len <= maxLen);
      countEl.classList.toggle('le-over', len > maxLen);
      if (len > maxLen) status('Too long to save. Shorten the text or split it into two memories.', true);
      else if (statusEl.classList.contains('is-error') && /Too long/.test(statusEl.textContent)) status('');
    }

    function emit() {
      if (destroyed) return;
      var v = getValue();
      updateCount(v);
      onChange(v);
    }

    // ---- Selection -----------------------------------------------------------------------------------------------
    function rememberRange() {
      var sel = window.getSelection();
      if (sel.rangeCount && editable.contains(sel.getRangeAt(0).commonAncestorContainer)) lastRange = sel.getRangeAt(0).cloneRange();
    }

    function refocusEditor() {
      editable.focus();
      var sel = window.getSelection();
      if (sel.rangeCount && editable.contains(sel.anchorNode)) return;
      var range;
      if (lastRange && editable.contains(lastRange.commonAncestorContainer)) range = lastRange;
      else { range = document.createRange(); range.selectNodeContents(editable); range.collapse(false); }
      sel.removeAllRanges();
      sel.addRange(range);
    }

    function caretInto(el, selectAll) {
      if (!el) return;
      var range = document.createRange();
      range.selectNodeContents(el);
      if (!selectAll) range.collapse(false);
      var sel = window.getSelection();
      sel.removeAllRanges();
      sel.addRange(range);
      rememberRange();
    }

    // ---- Dropdowns and the video panel --------------------------------------------------------------------------
    function closeDropdowns(returnFocus) {
      toolbar.querySelectorAll('.le-dropdown-menu').forEach(function (m) {
        if (m.hidden) return;
        m.hidden = true;
        var t = m.parentNode.querySelector('[data-le="menu"]');
        if (t) { t.setAttribute('aria-expanded', 'false'); if (returnFocus) t.focus(); }
      });
    }

    function openMenu(toggle) {
      var menu = toggle.parentNode.querySelector('.le-dropdown-menu');
      var wasHidden = menu.hidden;
      closeDropdowns();
      if (!wasHidden) return;
      menu.hidden = false;
      toggle.setAttribute('aria-expanded', 'true');
      // Keep the menu inside the editor on narrow screens.
      menu.classList.remove('le-menu-right');
      var r = menu.getBoundingClientRect(), w = wrap.getBoundingClientRect();
      if (r.right > w.right - 4) menu.classList.add('le-menu-right');
    }

    function menuKeys(e) {
      var menu = e.target.closest('.le-dropdown-menu');
      if (!menu) return false;
      var items = Array.from(menu.querySelectorAll('[role="menuitem"]'));
      var i = items.indexOf(document.activeElement);
      var step = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[e.key];
      if (step) { e.preventDefault(); items[(i + step + items.length) % items.length].focus(); return true; }
      return false;
    }

    function showVideoPanel(show) {
      videoPanel.hidden = !show;
      videoBtn.setAttribute('aria-expanded', String(show));
      videoPanel.querySelector('.le-panel-error').hidden = true;
      if (show) {
        rememberRange();
        videoPanel.querySelector('[data-le-video-url]').value = '';
        videoPanel.querySelector('[data-le-video-cap]').value = '';
        videoPanel.querySelector('[data-le-video-url]').focus();
      }
    }

    function addVideo() {
      var urlIn = videoPanel.querySelector('[data-le-video-url]');
      var errEl = videoPanel.querySelector('.le-panel-error');
      var v = parseVideoUrl(urlIn.value);
      if (!v) { errEl.textContent = 'Paste a YouTube or Vimeo link, for example https://www.youtube.com/watch?v=… or https://vimeo.com/123456.'; errEl.hidden = false; urlIn.focus(); return; }
      var cap = videoPanel.querySelector('[data-le-video-cap]').value.trim();
      showVideoPanel(false);
      var el = insertBlock('<div class="le-video" data-video="' + esc(v.ref) + '" data-le-new="1">' + (cap ? '<p class="le-video-caption">' + esc(cap) + '</p>' : '') + '</div>');
      if (el) { select(el); status((v.provider === 'youtube' ? 'YouTube' : 'Vimeo') + ' video added.'); }
    }

    // ---- Editor-only decoration of pictures and videos ----------------------------------------------------------
    function chromeRemove(label) {
      return '<button type="button" class="le-chrome le-media-remove" data-le-remove title="' + esc(label) + '" aria-label="' + esc(label) + '">' + ICON.close + '</button>';
    }

    function decorate() {
      editable.querySelectorAll('figure.le-figure').forEach(function (fig) {
        var img = fig.querySelector('img');
        if (!img) { fig.remove(); return; }
        fig.setAttribute('contenteditable', 'false');
        if (!/^(full|half)$/.test(fig.getAttribute('data-size') || '')) fig.setAttribute('data-size', 'full');
        var cap = fig.querySelector('figcaption');
        if (!cap) { cap = document.createElement('figcaption'); fig.appendChild(cap); }
        cap.setAttribute('contenteditable', 'true');
        cap.setAttribute('data-placeholder', 'Add a caption (optional)');
        if (!fig.querySelector('.le-media-remove')) fig.insertAdjacentHTML('afterbegin', chromeRemove('Remove picture'));
        var p = img.getAttribute('data-mem-path');
        if (p && urlCache[p] && img.getAttribute('src') !== urlCache[p]) img.setAttribute('src', urlCache[p]);
      });
      editable.querySelectorAll('div.le-video').forEach(function (v) {
        var vp = videoParts(v.getAttribute('data-video'));
        if (!vp) { v.remove(); return; }
        v.setAttribute('contenteditable', 'false');
        if (!v.querySelector('.le-video-card')) {
          v.insertAdjacentHTML('afterbegin', '<div class="le-chrome le-video-card">' + ICON.play + '<span><strong>' + esc(vp.label) + ' video</strong><small>' + esc(vp.watch) + '</small><small class="le-video-note">Plays in the online Logbook · the printed book shows the link</small></span></div>');
        }
        if (!v.querySelector('.le-media-remove')) v.insertAdjacentHTML('afterbegin', chromeRemove('Remove video'));
        var cap = v.querySelector('.le-video-caption');
        if (!cap) { cap = document.createElement('p'); cap.className = 'le-video-caption'; v.appendChild(cap); }
        cap.setAttribute('contenteditable', 'true');
        cap.setAttribute('data-placeholder', 'Add a caption (optional)');
      });
    }

    async function resolveAll() {
      if (typeof opts.resolveImages !== 'function') return;
      var want = getImagePaths().filter(function (p) { return !urlCache[p]; });
      if (!want.length) return;
      var urls = {};
      try { urls = (await opts.resolveImages(want)) || {}; } catch (e) { urls = {}; }
      if (destroyed) return;
      Object.keys(urls).forEach(function (p) { if (urls[p]) urlCache[p] = urls[p]; });
      decorate();
      editable.querySelectorAll('img[data-mem-path]').forEach(function (img) {
        if (!urlCache[img.getAttribute('data-mem-path')]) img.closest('figure') && img.closest('figure').classList.add('is-missing');
      });
    }

    // ---- Inserting blocks ---------------------------------------------------------------------------------------
    // Blocks (boxes, columns, pictures, videos) go below the paragraph holding the caret, or replace it when it is empty.
    // They are placed directly rather than with insertHTML, which flattens custom blocks into styled spans.
    function insertBlock(markup) {
      refocusEditor();
      var el = document.importNode(scratch(markup).firstElementChild, true);
      var sel = window.getSelection();
      var block = sel.rangeCount ? topBlock(sel.anchorNode, sel.anchorOffset) : null;
      if (block && block.nodeType === 1 && block.matches('p, h3, h4, h5') && !block.textContent.trim() && !block.querySelector('img')) block.replaceWith(el);
      else if (block) block.after(el);
      else editable.appendChild(el);
      el.removeAttribute('data-le-new');
      var nextEl = el.nextElementSibling;
      if (!nextEl || nextEl.matches('figure.le-figure, div.le-video')) {
        var p = document.createElement('p');
        p.appendChild(document.createElement('br'));
        el.after(p);
      }
      decorate();
      emit();
      return el;
    }

    // The direct child of the editing area that holds the caret (a text node at the top level counts too).
    function topBlock(node, offset) {
      if (!node || !editable.contains(node)) return null;
      if (node === editable) return editable.childNodes[Math.max(0, (offset || 0) - 1)] || null;
      var n = node;
      while (n.parentNode && n.parentNode !== editable) n = n.parentNode;
      return n.parentNode === editable ? n : null;
    }

    // Text typed straight into the empty area becomes a paragraph, like every later line.
    function wrapLooseText() {
      if (Array.prototype.some.call(editable.childNodes, function (n) { return n.nodeType === 3 && n.textContent.trim(); })) cmd('formatBlock', 'p');
    }

    function insertBox(kind) {
      var b = BOXES.find(function (x) { return x[0] === kind; }) || BOXES[0];
      var sel = window.getSelection();
      var text = sel.rangeCount && editable.contains(sel.anchorNode) ? sel.toString().trim() : '';
      if (text) { refocusEditor(); cmd('delete'); } // the selected text moves into the box
      var el = insertBlock('<div class="' + b[1] + '" data-le-new="1"><p>' + (text ? esc(text) : esc(b[4])) + '</p></div>');
      if (el) { caretInto(el.querySelector('p'), !text); select(el); }
    }

    function insertColumns() {
      var el = insertBlock('<div class="le-columns" data-le-new="1"><div class="le-col"><p>Left column</p></div><div class="le-col"><p>Right column</p></div></div>');
      if (el) { caretInto(el.querySelector('.le-col p'), true); select(el); }
    }

    function insertQuote() {
      refocusEditor();
      var sel = window.getSelection();
      var block = topBlock(sel.anchorNode, sel.anchorOffset);
      if (block && block.nodeType === 1 && block.textContent.trim() && !block.matches('figure, div.le-video, .le-columns, .le-box, .le-callout')) cmd('formatBlock', 'blockquote');
      else {
        var el = insertBlock('<blockquote data-le-new="1"><p>Quote text here…</p></blockquote>');
        if (el) caretInto(el.querySelector('p'), true);
      }
      emit();
    }

    function insertDivider() {
      refocusEditor();
      cmd('insertHorizontalRule');
      emit();
    }

    function pickPicture() {
      rememberRange();
      var input = document.createElement('input');
      input.type = 'file';
      input.accept = 'image/png,image/jpeg,image/webp,image/gif';
      input.addEventListener('change', function () { if (input.files[0]) uploadPicture(input.files[0]); });
      input.click();
    }

    async function uploadPicture(file) {
      if (!canUpload) return;
      if (!file || !/^image\//.test(file.type || '')) { status('That file isn\'t a picture. Use a JPEG, PNG or WebP image.', true); return; }
      var fig = insertBlock('<figure class="le-figure is-uploading" data-size="full" data-le-new="1"><img alt=""><figcaption></figcaption></figure>');
      if (!fig) { status('The picture couldn\'t be placed here. Click in the text and try again.', true); return; }
      fig.insertAdjacentHTML('beforeend', '<span class="le-chrome le-fig-progress">Uploading picture…</span>');
      status('Uploading picture…');
      var res;
      try { res = await opts.uploadImage(file); } catch (e) { res = { ok: false, message: 'Could not upload the picture.' }; }
      if (destroyed) return;
      if (!res || !res.ok || !isMemPath(res.path)) {
        fig.remove();
        status((res && res.message) || 'Could not upload the picture.', true);
        emit();
        return;
      }
      if (res.url) urlCache[res.path] = res.url;
      var img = fig.querySelector('img');
      img.setAttribute('data-mem-path', res.path);
      if (res.url) img.setAttribute('src', res.url);
      fig.classList.remove('is-uploading');
      var prog = fig.querySelector('.le-fig-progress');
      if (prog) prog.remove();
      if (!editable.contains(fig)) { emit(); return; } // removed while it was uploading
      select(fig);
      status('Picture added. Add a caption, a short description (alt text) or make it half width below.');
      emit();
    }

    // ---- Context bar for the selected picture, video or box ----------------------------------------------------
    function kindOf(el) {
      if (!el) return null;
      if (el.matches('figure.le-figure')) return 'picture';
      if (el.matches('div.le-video')) return 'video';
      if (el.matches('.le-box, .le-callout')) return 'box';
      if (el.matches('.le-columns')) return 'columns';
      if (el.matches('blockquote')) return 'quote';
      return null;
    }

    function blockAt(node) {
      var n = node && (node.nodeType === 1 ? node : node.parentNode);
      while (n && n !== editable && editable.contains(n)) {
        if (kindOf(n)) return n;
        n = n.parentNode;
      }
      return null;
    }

    function boxKind(el) { return el.classList.contains('le-box-note') ? 'note' : el.classList.contains('le-box-read') ? 'read' : 'callout'; }

    function ctxBtn(action, label, extra, pressed) {
      return '<button type="button" class="le-ctx-btn' + (extra || '') + '" data-le-ctx="' + action + '"' + (pressed == null ? '' : ' aria-pressed="' + pressed + '"') + '>' + label + '</button>';
    }

    function select(el) {
      if (el === selected && (el || contextEl.hidden)) return;
      if (selected) selected.classList.remove('is-selected');
      selected = el && editable.contains(el) ? el : null;
      var kind = kindOf(selected);
      if (!kind) { contextEl.hidden = true; contextEl.innerHTML = ''; selected = null; return; }
      selected.classList.add('is-selected');
      var h = '';
      if (kind === 'picture') {
        var size = selected.getAttribute('data-size') || 'full';
        var img = selected.querySelector('img');
        h = '<span class="le-ctx-label">' + ICON.picture + 'Picture</span>' +
          '<span class="le-ctx-group" role="group" aria-label="Picture width">' + ctxBtn('size-full', 'Full width', '', size === 'full') + ctxBtn('size-half', 'Half width', '', size === 'half') + '</span>' +
          '<label class="le-ctx-alt"><span>Alt text</span><input type="text" class="form-control" data-le-alt maxlength="200" placeholder="Describe the picture for screen readers" value="' + esc(img ? img.getAttribute('alt') || '' : '') + '"></label>' +
          ctxBtn('remove', ICON.trash + 'Remove picture', ' le-ctx-danger');
      } else if (kind === 'video') {
        var vp = videoParts(selected.getAttribute('data-video'));
        h = '<span class="le-ctx-label">' + ICON.video + (vp ? esc(vp.label) + ' video' : 'Video') + '</span>' +
          '<span class="le-ctx-hint">Write the caption under the video card.</span>' +
          ctxBtn('remove', ICON.trash + 'Remove video', ' le-ctx-danger');
      } else if (kind === 'box') {
        var bk = boxKind(selected);
        h = '<span class="le-ctx-label">' + ICON.box + 'Text box</span>' +
          '<span class="le-ctx-group" role="group" aria-label="Box style">' + BOXES.map(function (b) { return ctxBtn('box-' + b[0], esc(b[2]), '', bk === b[0]); }).join('') + '</span>' +
          ctxBtn('unwrap', 'Remove box, keep text') + ctxBtn('remove', ICON.trash + 'Delete box', ' le-ctx-danger');
      } else if (kind === 'columns') {
        h = '<span class="le-ctx-label">' + ICON.columns + 'Two columns</span>' + ctxBtn('unwrap', 'Back to one column') + ctxBtn('remove', ICON.trash + 'Delete columns', ' le-ctx-danger');
      } else if (kind === 'quote') {
        h = '<span class="le-ctx-label">' + ICON.quote + 'Quote</span>' + ctxBtn('unwrap', 'Remove quote, keep text');
      }
      contextEl.innerHTML = h;
      contextEl.hidden = false;
    }

    function unwrap(el) {
      var parent = el.parentNode;
      var nodes = el.matches('.le-columns') ? Array.from(el.querySelectorAll(':scope > .le-col')).reduce(function (a, c) { return a.concat(Array.from(c.childNodes)); }, []) : Array.from(el.childNodes);
      var last = null;
      nodes.forEach(function (n) { parent.insertBefore(n, el); last = n; });
      el.remove();
      select(null);
      if (last && last.nodeType === 1) { editable.focus(); caretInto(last); }
      emit();
    }

    function removeBlock(el) {
      var next = el.nextElementSibling || el.previousElementSibling;
      el.remove();
      select(null);
      if (!editable.firstChild) editable.innerHTML = '';
      editable.focus();
      if (next && editable.contains(next)) caretInto(next);
      emit();
    }

    contextEl.addEventListener('click', function (e) {
      var b = e.target.closest('[data-le-ctx]');
      if (!b || !selected) return;
      var a = b.getAttribute('data-le-ctx');
      var el = selected;
      if (a === 'size-full' || a === 'size-half') {
        el.setAttribute('data-size', a === 'size-full' ? 'full' : 'half');
        var keep = el; selected = null; select(keep);
        emit();
      } else if (a.indexOf('box-') === 0) {
        var bx = BOXES.find(function (x) { return 'box-' + x[0] === a; });
        if (bx) { el.className = bx[1] + ' is-selected'; var k2 = el; selected = null; select(k2); emit(); }
      } else if (a === 'unwrap') unwrap(el);
      else if (a === 'remove') removeBlock(el);
    });
    contextEl.addEventListener('input', function (e) {
      if (!e.target.hasAttribute('data-le-alt') || !selected) return;
      var img = selected.querySelector('img');
      if (img) { img.setAttribute('alt', e.target.value); emit(); }
    });
    contextEl.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' && e.target.tagName === 'INPUT') { e.preventDefault(); editable.focus(); }
    });

    // ---- Toolbar ------------------------------------------------------------------------------------------------
    function applyStyle(styleProp, val) {
      var sel = window.getSelection();
      if (!sel.rangeCount) return;
      var range = sel.getRangeAt(0);
      if (range.collapsed) { status('Select some text first.'); return; }
      var span = document.createElement('span');
      span.style[styleProp] = val;
      try {
        range.surroundContents(span);
      } catch (e) {
        span.appendChild(range.extractContents());
        range.insertNode(span);
      }
      sel.removeAllRanges();
      var nr = document.createRange();
      nr.selectNodeContents(span);
      sel.addRange(nr);
    }

    toolbar.addEventListener('mousedown', function (e) {
      if (e.target.closest('select')) return;
      e.preventDefault(); // keep the text selection while using the toolbar
    });

    var SIMPLE = ['bold', 'italic', 'underline', 'strikeThrough', 'justifyLeft', 'justifyCenter', 'justifyRight', 'insertUnorderedList', 'insertOrderedList', 'removeFormat', 'undo', 'redo'];

    toolbar.addEventListener('click', function (e) {
      var b = e.target.closest('[data-le]');
      if (!b) return;
      var action = b.getAttribute('data-le');
      if (action === 'menu') {
        rememberRange();
        openMenu(b);
        var first = b.parentNode.querySelector('.le-dropdown-menu:not([hidden]) [role="menuitem"]');
        if (first && e.detail === 0) first.focus(); // opened from the keyboard
        return;
      }
      if (action === 'foreColor' || action === 'hiliteColor') {
        var val = b.getAttribute('data-val');
        closeDropdowns();
        refocusEditor();
        if (val) cmd(action, val);
        else if (action === 'hiliteColor') cmd('hiliteColor', 'transparent');
        else cmd('removeFormat');
        emit();
        return;
      }
      if (action === 'box') { closeDropdowns(); insertBox(b.getAttribute('data-val')); return; }
      closeDropdowns();
      if (action === 'picture') { pickPicture(); return; }
      if (action === 'video') { showVideoPanel(videoPanel.hidden); return; }
      if (action === 'columns') { insertColumns(); return; }
      if (action === 'quote') { insertQuote(); return; }
      if (action === 'divider') { insertDivider(); return; }
      if (SIMPLE.indexOf(action) >= 0) {
        refocusEditor();
        cmd(action);
        if (action === 'undo' || action === 'redo') decorate();
        emit();
      }
    });

    toolbar.addEventListener('change', function (e) {
      var sel = e.target;
      var action = sel.getAttribute('data-le');
      refocusEditor();
      if (action === 'font') { if (sel.value === 'inherit') cmd('removeFormat'); else applyStyle('fontFamily', sel.value); }
      else if (action === 'size') applyStyle('fontSize', sel.value);
      else if (action === 'block') cmd('formatBlock', sel.value);
      emit();
    });

    toolbar.addEventListener('keydown', menuKeys);

    var moreTools = toolbar.querySelector('[data-le-more]');
    if (moreTools) {
      moreTools.addEventListener('click', function () {
        var open = moreTools.getAttribute('aria-expanded') !== 'true';
        moreTools.setAttribute('aria-expanded', String(open));
        moreTools.querySelector('span').textContent = open ? 'Fewer tools' : 'More tools';
        wrap.classList.toggle('is-simple', !open);
        toolbar.querySelectorAll('.le-row-format, .le-row-insert').forEach(function (r) { r.style.display = open ? '' : 'none'; });
        if (!open) closeDropdowns();
      });
    }

    // Escape closes the innermost editor thing (menu, video panel, block selection), never the surrounding dialog with it.
    wrap.addEventListener('keydown', function (e) {
      if (e.key !== 'Escape') return;
      if (toolbar.querySelector('.le-dropdown-menu:not([hidden])')) closeDropdowns(toolbar.contains(document.activeElement));
      else if (!videoPanel.hidden) { showVideoPanel(false); videoBtn.focus(); }
      else if (selected) select(null);
      else return;
      e.preventDefault();
      e.stopPropagation();
    });

    videoPanel.addEventListener('click', function (e) {
      var b = e.target.closest('[data-le]');
      if (!b) return;
      if (b.getAttribute('data-le') === 'video-add') addVideo();
      else if (b.getAttribute('data-le') === 'panel-close') { showVideoPanel(false); videoBtn.focus(); }
    });
    videoPanel.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' && e.target.tagName === 'INPUT') { e.preventDefault(); addVideo(); } // never submit the surrounding form
    });

    // ---- Editing area -------------------------------------------------------------------------------------------
    editable.addEventListener('input', function () {
      wrapLooseText();
      if (selected && !editable.contains(selected)) select(null);
      emit();
    });

    // Pictures and videos aren't editable text, so a click on them selects the block (the caption stays editable).
    var mediaPickedAt = 0;
    editable.addEventListener('mousedown', function (e) {
      var media = e.target.closest('figure.le-figure, div.le-video');
      if (media && !e.target.closest('figcaption, .le-video-caption')) { mediaPickedAt = Date.now(); select(media); }
    });
    editable.addEventListener('click', function (e) {
      var rm = e.target.closest('[data-le-remove]');
      if (rm) { e.preventDefault(); var blk = rm.closest('figure.le-figure, div.le-video'); if (blk) removeBlock(blk); return; }
      var media = e.target.closest('figure.le-figure, div.le-video');
      if (media && !e.target.closest('figcaption, .le-video-caption')) { mediaPickedAt = Date.now(); select(media); }
    });

    function onSelectionChange() {
      if (destroyed) return;
      var sel = window.getSelection();
      if (!sel.rangeCount || !editable.contains(sel.anchorNode)) return;
      rememberRange();
      var b = blockAt(sel.anchorNode);
      if (!b && Date.now() - mediaPickedAt < 400) return; // the click on a picture moved the caret next to it
      select(b);
    }
    document.addEventListener('selectionchange', onSelectionChange);

    editable.addEventListener('paste', function (e) {
      var cd = e.clipboardData;
      if (!cd) return;
      var files = Array.from(cd.files || []).filter(function (f) { return /^image\//.test(f.type); });
      e.preventDefault();
      if (files.length) {
        if (canUpload) files.forEach(uploadPicture);
        else status('Pictures can\'t be added here.', true);
        return;
      }
      var text = cd.getData('text/html');
      if (text) {
        var clean = scratch(sanitize(text));
        var dropped = 0;
        // Only pictures already stored for the Logbook come along; web and pasted inline images are left out.
        clean.querySelectorAll('img:not([data-mem-path])').forEach(function (img) { dropped++; var f = img.closest('figure'); (f || img).remove(); });
        cmd('insertHTML', clean.innerHTML);
        decorate();
        if (dropped) status('Pasted pictures were left out. Use Insert → Picture to add them.');
      } else {
        cmd('insertText', cd.getData('text/plain'));
      }
      emit();
    });

    editable.addEventListener('dragover', function (e) {
      if (e.dataTransfer && Array.from(e.dataTransfer.types || []).indexOf('Files') >= 0) { e.preventDefault(); editable.classList.add('is-dragover'); }
    });
    editable.addEventListener('dragleave', function () { editable.classList.remove('is-dragover'); });
    editable.addEventListener('drop', function (e) {
      editable.classList.remove('is-dragover');
      var files = e.dataTransfer ? Array.from(e.dataTransfer.files || []).filter(function (f) { return /^image\//.test(f.type); }) : [];
      if (!files.length && e.dataTransfer && Array.from(e.dataTransfer.types || []).indexOf('Files') < 0) return;
      e.preventDefault();
      if (!files.length) return;
      if (!canUpload) { status('Pictures can\'t be added here.', true); return; }
      if (document.caretRangeFromPoint) {
        var r = document.caretRangeFromPoint(e.clientX, e.clientY);
        if (r && editable.contains(r.startContainer)) { var s = window.getSelection(); s.removeAllRanges(); s.addRange(r); rememberRange(); }
      }
      files.forEach(uploadPicture);
    });

    editable.addEventListener('keydown', function (e) {
      if (e.key === 'Tab') {
        // Inside lists Tab indents; elsewhere it moves on to the next control as usual (no keyboard trap).
        var an = window.getSelection().anchorNode;
        var n = an && (an.nodeType === 1 ? an : an.parentNode);
        var li = n && n.closest ? n.closest('li') : null;
        if (li && editable.contains(li)) { e.preventDefault(); cmd(e.shiftKey ? 'outdent' : 'indent'); emit(); }
      }
    });

    function docClick(e) {
      if (!e.target.closest || !e.target.closest('.le-dropdown')) closeDropdowns();
    }
    document.addEventListener('click', docClick);

    // ---- Value --------------------------------------------------------------------------------------------------
    function getValue() {
      var clone = editable.cloneNode(true);
      clone.querySelectorAll('.le-chrome, figure.is-uploading').forEach(function (el) { el.remove(); });
      clone.querySelectorAll('[contenteditable]').forEach(function (el) { el.removeAttribute('contenteditable'); });
      clone.querySelectorAll('.is-selected, .is-missing').forEach(function (el) { el.classList.remove('is-selected', 'is-missing'); });
      clone.querySelectorAll('img[data-mem-path]').forEach(function (img) { img.removeAttribute('src'); });
      return sanitize(clone.innerHTML);
    }

    function getImagePaths() { return imagePaths(getValue()); }

    function load(val) {
      val = val || '';
      editable.innerHTML = isHtml(val) ? sanitize(val) : plainToHtml(val);
      select(null);
      decorate();
      updateCount();
      resolveAll();
    }

    load(opts.value);

    return {
      getValue: getValue,
      setValue: load,
      getImagePaths: getImagePaths,
      focus: function () { editable.focus(); },
      destroy: function () {
        destroyed = true;
        document.removeEventListener('click', docClick);
        document.removeEventListener('selectionchange', onSelectionChange);
        clearTimeout(statusTimer);
        container.innerHTML = '';
      },
      el: wrap
    };
  }

  global.FogLogbookEditor = {
    create: create,
    renderContent: renderContent,
    refreshImages: refreshImages,
    imagePaths: imagePaths,
    isHtml: isHtml,
    isMemPath: isMemPath,
    parseVideoUrl: parseVideoUrl,
    videoParts: videoParts,
    sanitize: sanitize
  };
})(window);
