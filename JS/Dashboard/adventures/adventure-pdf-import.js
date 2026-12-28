/**
 * Adventures → Import a PDF (2026-12-28): the text of a PDF, read in the browser (no upload, no AI, no library), turned
 * into the outline text FogAdventureModel.fromText reads.
 *
 *   FogAdventurePdfImport.toOutline(arrayBuffer) → Promise<{ ok, text, pages } | { ok: false, message }>
 *
 * What it reads: text drawn with the usual text operators, in page order, with each font's ToUnicode map (so embedded
 * and subset fonts read correctly); compressed streams (FlateDecode, through the browser's DecompressionStream) and
 * object streams. Headings come from the font size: the largest heading size is the title (#), the next sizes are
 * chapters (##) and sections (###); everything else is DM notes, joined into paragraphs.
 * What it can't read: scanned pages (pictures of text: there is no text to read), password-protected PDFs, and the
 * rare fonts with no Unicode map (their text is skipped, never guessed).
 */
(function (global) {
  'use strict';

  var MAX_BYTES = 40 * 1024 * 1024;

  function latin1(bytes) {
    var out = '', CH = 0x8000;
    for (var i = 0; i < bytes.length; i += CH) out += String.fromCharCode.apply(null, bytes.subarray(i, i + CH));
    return out;
  }
  function toBytes(str) { var b = new Uint8Array(str.length); for (var i = 0; i < str.length; i++) b[i] = str.charCodeAt(i) & 255; return b; }

  async function inflate(bytes) {
    if (typeof DecompressionStream !== 'function') throw new Error('no-inflate');
    var ds = new DecompressionStream('deflate');
    var w = ds.writable.getWriter();
    w.write(bytes).catch(function () {}); w.close().catch(function () {});
    var r = ds.readable.getReader(), parts = [], n = 0;
    try {
      for (;;) { var x = await r.read(); if (x.done) break; parts.push(x.value); n += x.value.length; }
    } catch (e) { if (!n) throw e; } // a stream with junk after its end still gives what it had
    var out = new Uint8Array(n), o = 0;
    parts.forEach(function (p) { out.set(p, o); o += p.length; });
    return out;
  }

  // ---- objects -------------------------------------------------------------------------------------------------------
  /** id → { dict: string, stream: Uint8Array|null } for every object, including those inside object streams. */
  async function readObjects(src) {
    var objs = {};
    var re = /(\d+)\s+(\d+)\s+obj\b/g, m;
    var starts = [];
    while ((m = re.exec(src))) starts.push({ id: m[1], at: m.index + m[0].length });
    for (var i = 0; i < starts.length; i++) {
      var end = src.indexOf('endobj', starts[i].at);
      if (end < 0) end = i + 1 < starts.length ? starts[i + 1].at : src.length;
      var body = src.slice(starts[i].at, end);
      var si = body.search(/stream\r?\n/);
      var dict = si >= 0 ? body.slice(0, si) : body;
      var stream = null;
      if (si >= 0) {
        var ds = body.indexOf('\n', si) + 1;
        var lm = /\/Length\s+(\d+)(?!\s+\d+\s+R)/.exec(dict);
        var es = lm ? ds + Number(lm[1]) : body.lastIndexOf('endstream');
        if (es < ds || es > body.length) es = body.lastIndexOf('endstream');
        stream = toBytes(body.slice(ds, es));
      }
      objs[starts[i].id] = { dict: dict, stream: stream };
    }
    // object streams (PDF 1.5+): many objects live compressed inside one
    var ids = Object.keys(objs);
    for (var j = 0; j < ids.length; j++) {
      var o = objs[ids[j]];
      if (!o.stream || !/\/Type\s*\/ObjStm/.test(o.dict)) continue;
      var data;
      try { data = latin1(await decode(o)); } catch (e) { continue; }
      var first = Number((/\/First\s+(\d+)/.exec(o.dict) || [])[1] || 0);
      var nums = data.slice(0, first).trim().split(/\s+/).map(Number);
      for (var k = 0; k + 1 < nums.length; k += 2) {
        var from = first + nums[k + 1], to = k + 3 < nums.length ? first + nums[k + 3] : data.length;
        if (!objs[nums[k]]) objs[nums[k]] = { dict: data.slice(from, to), stream: null };
      }
    }
    return objs;
  }
  async function decode(o) {
    if (!o || !o.stream) return new Uint8Array(0);
    if (/\/Filter\s*\[?\s*\/FlateDecode\s*\]?/.test(o.dict)) return inflate(o.stream);
    if (/\/Filter/.test(o.dict)) throw new Error('filter');
    return o.stream;
  }
  function ref(s, key) { var m = new RegExp('/' + key + '\\s+(\\d+)\\s+\\d+\\s+R').exec(s); return m ? m[1] : null; }
  function refs(s, key) {
    var m = new RegExp('/' + key + '\\s*\\[([^\\]]*)\\]').exec(s);
    if (m) return (m[1].match(/(\d+)\s+\d+\s+R/g) || []).map(function (x) { return x.split(/\s+/)[0]; });
    var one = ref(s, key);
    return one ? [one] : [];
  }
  /** The inline dictionary that follows /Key (balanced << >>), or the dictionary of the object it references. */
  function subDict(objs, s, key) {
    var i = s.search(new RegExp('/' + key + '\\s*<<'));
    if (i >= 0) {
      var at = s.indexOf('<<', i), depth = 0;
      for (var j = at; j < s.length - 1; j++) {
        if (s[j] === '<' && s[j + 1] === '<') { depth++; j++; } else if (s[j] === '>' && s[j + 1] === '>') { depth--; j++; if (!depth) return s.slice(at, j + 1); }
      }
      return s.slice(at);
    }
    var r = ref(s, key);
    return r && objs[r] ? objs[r].dict : '';
  }

  // ---- pages ---------------------------------------------------------------------------------------------------------
  function pagesInOrder(objs) {
    var catalog = Object.keys(objs).find(function (k) { return /\/Type\s*\/Catalog/.test(objs[k].dict); });
    var out = [], seen = {};
    function walk(id, inherited) {
      if (!id || seen[id] || !objs[id]) return;
      seen[id] = true;
      var d = objs[id].dict;
      var res = /\/Resources/.test(d) ? d : inherited;
      if (/\/Type\s*\/Pages\b/.test(d)) refs(d, 'Kids').forEach(function (k) { walk(k, res); });
      else if (/\/Type\s*\/Page\b/.test(d)) out.push({ id: id, dict: d, res: res || '' });
    }
    if (catalog) walk(ref(objs[catalog].dict, 'Pages'), '');
    if (!out.length) Object.keys(objs).filter(function (k) { return /\/Type\s*\/Page\b/.test(objs[k].dict); }).forEach(function (k) { out.push({ id: k, dict: objs[k].dict, res: objs[k].dict }); });
    return out;
  }

  // ---- fonts ---------------------------------------------------------------------------------------------------------
  function hexToStr(h) { var s = ''; for (var i = 0; i + 3 < h.length; i += 4) s += String.fromCharCode(parseInt(h.substr(i, 4), 16)); if (h.length % 4 === 2) s += String.fromCharCode(parseInt(h.slice(-2), 16)); return s; }
  function parseCMap(text) {
    var map = {}, bytes = 1;
    var cs = /begincodespacerange\s*<([0-9a-fA-F]+)>/.exec(text);
    if (cs) bytes = Math.max(1, Math.ceil(cs[1].length / 2));
    text.replace(/beginbfchar([\s\S]*?)endbfchar/g, function (_, body) {
      body.replace(/<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]*)>/g, function (__, a, b) { map[parseInt(a, 16)] = hexToStr(b); return ''; });
      return '';
    });
    text.replace(/beginbfrange([\s\S]*?)endbfrange/g, function (_, body) {
      body.replace(/<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>\s*(<([0-9a-fA-F]*)>|\[([^\]]*)\])/g, function (__, lo, hi, ___, dst, list) {
        var a = parseInt(lo, 16), z = Math.min(parseInt(hi, 16), a + 65535);
        if (list != null) { (list.match(/<([0-9a-fA-F]*)>/g) || []).forEach(function (h, i) { map[a + i] = hexToStr(h.slice(1, -1)); }); return ''; }
        var base = parseInt(dst.slice(-4) || '0', 16), prefix = hexToStr(dst.slice(0, -4));
        for (var c = a; c <= z; c++) map[c] = prefix + String.fromCharCode(base + (c - a));
        return '';
      });
      return '';
    });
    return { map: map, bytes: bytes };
  }
  async function fontsOf(objs, resDict, cache) {
    var fd = subDict(objs, resDict, 'Font');
    var out = {};
    var re = /\/([^\s/<>\[\]()]+)\s+(\d+)\s+\d+\s+R/g, m;
    while ((m = re.exec(fd))) {
      var id = m[2];
      if (!cache[id]) {
        var f = objs[id] ? objs[id].dict : '';
        var tu = ref(f, 'ToUnicode');
        var cmap = null;
        if (tu && objs[tu]) { try { cmap = parseCMap(latin1(await decode(objs[tu]))); } catch (e) { cmap = null; } }
        cache[id] = { cmap: cmap, twoByte: /\/Subtype\s*\/Type0/.test(f) };
      }
      out[m[1]] = cache[id];
    }
    return out;
  }
  function decodeText(raw, font) {
    if (!font) return raw.replace(/[^\x20-\x7e\xa0-\xff]/g, '');
    if (font.cmap) {
      var n = font.cmap.bytes, s = '';
      for (var i = 0; i + n <= raw.length; i += n) {
        var code = n === 2 ? (raw.charCodeAt(i) << 8) | raw.charCodeAt(i + 1) : raw.charCodeAt(i);
        var u = font.cmap.map[code];
        s += u != null ? u : (n === 1 && code >= 32 && code < 127 ? String.fromCharCode(code) : '');
      }
      return s;
    }
    if (font.twoByte) return ''; // no map: never guess
    return raw.replace(/[^\x20-\x7e\xa0-\xff]/g, '');
  }

  // ---- content streams -----------------------------------------------------------------------------------------------
  function tokens(src) {
    var out = [], i = 0, n = src.length;
    while (i < n) {
      var c = src[i];
      if (/\s/.test(c)) { i++; continue; }
      if (c === '%') { while (i < n && src[i] !== '\n' && src[i] !== '\r') i++; continue; }
      if (c === '(') {
        var depth = 1, s = ''; i++;
        while (i < n && depth) {
          var ch = src[i];
          if (ch === '\\') {
            var nx = src[i + 1];
            if (/[0-7]/.test(nx)) { var oc = /^[0-7]{1,3}/.exec(src.slice(i + 1, i + 4))[0]; s += String.fromCharCode(parseInt(oc, 8)); i += 1 + oc.length; continue; }
            s += { n: '\n', r: '\r', t: '\t', b: '\b', f: '\f' }[nx] || (nx === '\n' || nx === '\r' ? '' : nx); i += 2; continue;
          }
          if (ch === '(') depth++; else if (ch === ')') { depth--; if (!depth) break; }
          s += ch; i++;
        }
        i++; out.push({ t: 's', v: s }); continue;
      }
      if (c === '<' && src[i + 1] !== '<') {
        var e = src.indexOf('>', i); var h = src.slice(i + 1, e).replace(/\s+/g, ''); if (h.length % 2) h += '0';
        var hs = ''; for (var k = 0; k < h.length; k += 2) hs += String.fromCharCode(parseInt(h.substr(k, 2), 16));
        out.push({ t: 's', v: hs }); i = e + 1; continue;
      }
      if (c === '[') { out.push({ t: '[' }); i++; continue; }
      if (c === ']') { out.push({ t: ']' }); i++; continue; }
      if (c === '<' || c === '>') { i += 2; out.push({ t: 'd' }); continue; }
      if (c === '/') { var nm = /^\/[^\s/<>\[\]()%{}]*/.exec(src.slice(i, i + 128))[0]; out.push({ t: 'n', v: nm.slice(1) }); i += nm.length; continue; }
      var w = /^[^\s/<>\[\]()%{}]+/.exec(src.slice(i, i + 64));
      if (!w) { i++; continue; }
      var word = w[0]; i += word.length;
      if (/^[+-]?(\d+\.?\d*|\.\d+)$/.test(word)) out.push({ t: '#', v: Number(word) });
      else out.push({ t: 'o', v: word });
    }
    return out;
  }
  /** Text runs of one page: [{ y, size, text }] in reading order (top to bottom as drawn). */
  function runsOf(content, fonts) {
    var tk = tokens(content), stack = [], runs = [];
    var font = null, size = 12, tm = [1, 0, 0, 1, 0, 0], lm = [1, 0, 0, 1, 0, 0], leading = 0;
    var cur = null;
    function scale() { return Math.abs(tm[3]) || Math.abs(tm[0]) || 1; }
    function emit(str) {
      var text = decodeText(str, font);
      if (!text) return;
      var y = Math.round(tm[5]), sz = Math.round(size * scale() * 10) / 10;
      if (cur && Math.abs(cur.y - y) <= Math.max(2, sz * 0.3)) { cur.text += text; cur.size = Math.max(cur.size, sz); }
      else { cur = { y: y, size: sz, text: text }; runs.push(cur); }
    }
    function moveTo(tx, ty) { lm = [lm[0], lm[1], lm[2], lm[3], lm[4] + tx * lm[0] + ty * lm[2], lm[5] + tx * lm[1] + ty * lm[3]]; tm = lm.slice(); }
    for (var i = 0; i < tk.length; i++) {
      var t = tk[i];
      if (t.t !== 'o') { stack.push(t); if (stack.length > 400) stack.shift(); continue; }
      var op = t.v, nums = stack.filter(function (x) { return x.t === '#'; }).map(function (x) { return x.v; });
      if (op === 'BT') { tm = [1, 0, 0, 1, 0, 0]; lm = tm.slice(); }
      else if (op === 'Tf') { var fn = stack.filter(function (x) { return x.t === 'n'; }).pop(); font = fn ? fonts[fn.v] || null : null; size = nums.length ? nums[nums.length - 1] : size; }
      else if (op === 'Tm' && nums.length >= 6) { tm = nums.slice(-6); lm = tm.slice(); }
      else if (op === 'Td' && nums.length >= 2) moveTo(nums[nums.length - 2], nums[nums.length - 1]);
      else if (op === 'TD' && nums.length >= 2) { leading = -nums[nums.length - 1]; moveTo(nums[nums.length - 2], nums[nums.length - 1]); }
      else if (op === 'TL' && nums.length) leading = nums[nums.length - 1];
      else if (op === 'T*') moveTo(0, -leading);
      else if (op === 'Tj' || op === "'" || op === '"') {
        if (op !== 'Tj') moveTo(0, -leading);
        var s = stack.filter(function (x) { return x.t === 's'; }).pop();
        if (s) emit(s.v);
      } else if (op === 'TJ') {
        var open = -1;
        for (var j = stack.length - 1; j >= 0; j--) if (stack[j].t === '[') { open = j; break; }
        var parts = open >= 0 ? stack.slice(open + 1) : stack;
        var joined = '';
        parts.forEach(function (p) {
          if (p.t === 's') joined += p.v;
          else if (p.t === '#' && p.v < -180) { emit(joined); joined = ''; if (cur && !/\s$/.test(cur.text)) cur.text += ' '; }
        });
        emit(joined);
      }
      stack = [];
    }
    return runs;
  }

  // ---- outline -------------------------------------------------------------------------------------------------------
  function outline(pages) {
    var lines = [];
    pages.forEach(function (runs) { runs.forEach(function (r) { var t = r.text.replace(/\s+/g, ' ').trim(); if (t) lines.push({ y: r.y, size: r.size, text: t }); }); lines.push(null); });
    var weight = {};
    lines.forEach(function (l) { if (l) weight[l.size] = (weight[l.size] || 0) + l.text.length; });
    var body = Number(Object.keys(weight).sort(function (a, b) { return weight[b] - weight[a]; })[0] || 12);
    var heads = Object.keys(weight).map(Number).filter(function (s) { return s >= body * 1.15; }).sort(function (a, b) { return b - a; });
    function isHead(l) { return l.size >= body * 1.15 && l.text.length <= 120 && !(/[.,;:]$/.test(l.text) && l.text.length > 60) && !/^\d+$/.test(l.text); }
    // The largest heading size is the title only when it is used once; otherwise it is the chapters (and the file name
    // becomes the title).
    var largestCount = lines.filter(function (l) { return l && isHead(l) && l.size === heads[0]; }).length;
    var shift = largestCount === 1 ? 0 : 1;
    function levelOf(l) {
      if (!isHead(l)) return 0;
      return Math.min(3, Math.max(0, heads.indexOf(l.size)) + 1 + shift);
    }
    var out = [], para = [], titled = false, lastY = null;
    function flush() { if (para.length) { out.push(para.join(' ').replace(/(\w)- (\w)/g, '$1$2')); out.push(''); } para = []; }
    lines.forEach(function (l) {
      if (!l) { lastY = null; return; }
      var lv = levelOf(l);
      if (lv) {
        flush();
        if (lv === 1 && titled) lv = 2;
        if (lv === 1) titled = true;
        out.push(new Array(lv + 1).join('#') + ' ' + l.text); out.push('');
        lastY = l.y; return;
      }
      if (lastY != null && Math.abs(lastY - l.y) > body * 1.9) flush();
      if (/^\d+$/.test(l.text) && l.text.length < 4) return; // page numbers
      para.push(l.text);
      lastY = l.y;
    });
    flush();
    return out.join('\n').replace(/\n{3,}/g, '\n\n').trim();
  }

  async function toOutline(buffer) {
    var bytes = new Uint8Array(buffer);
    if (bytes.length > MAX_BYTES) return { ok: false, message: 'This PDF is larger than 40 MB.' };
    var src = latin1(bytes);
    if (src.slice(0, 1024).indexOf('%PDF') < 0) return { ok: false, message: 'This file isn\'t a PDF.' };
    if (/\/Encrypt\s/.test(src.slice(-4096)) || /\/Encrypt\s+\d+\s+\d+\s+R/.test(src)) return { ok: false, message: 'This PDF is password-protected, so its text can\'t be read.' };
    if (typeof DecompressionStream !== 'function') return { ok: false, message: 'This browser can\'t read PDFs here: try an up-to-date Chrome, Edge, Firefox or Safari.' };
    var objs = await readObjects(src);
    var pages = pagesInOrder(objs);
    var cache = {}, pageRuns = [];
    for (var i = 0; i < pages.length; i++) {
      var p = pages[i];
      var fonts = await fontsOf(objs, p.res, cache);
      var content = '';
      var ids = refs(p.dict, 'Contents');
      for (var j = 0; j < ids.length; j++) {
        var o = objs[ids[j]];
        if (o && !o.stream && /^\s*\[/.test(o.dict)) { // an indirect array of content streams
          var inner = (o.dict.match(/(\d+)\s+\d+\s+R/g) || []).map(function (x) { return x.split(/\s+/)[0]; });
          for (var q = 0; q < inner.length; q++) { try { content += '\n' + latin1(await decode(objs[inner[q]])); } catch (e) { /* skip */ } }
          continue;
        }
        try { content += '\n' + latin1(await decode(o)); } catch (e) { /* a stream it can't decode is skipped */ }
      }
      pageRuns.push(runsOf(content, fonts));
    }
    var text = outline(pageRuns);
    if (!text || text.replace(/[#\s]/g, '').length < 20) return { ok: false, message: 'No text was found in this PDF, which may be scanned pages that can\'t be read here.' };
    return { ok: true, text: text, pages: pages.length };
  }

  global.FogAdventurePdfImport = { toOutline: toOutline, _outline: outline, _runsOf: runsOf, _parseCMap: parseCMap };
})(window);
