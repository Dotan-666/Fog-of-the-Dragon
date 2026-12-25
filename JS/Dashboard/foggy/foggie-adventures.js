/**
 * Adventures → Foggie, the adventure co-writer. Two ways in, one drawer (foggie-panel.js):
 *
 *   FogFoggie.adventures(root, { navigate, onCreated(id), onChanged(id) })              "Write with Foggie" (library header)
 *     1. Talk     the DM describes the idea; Foggie asks a few focused questions (step "questions"), then the conversation
 *                 continues in the same thread (action "chat"). Optional party level, length and tone travel along.
 *     2. Plan     Foggie proposes a title, pitch and chapter list (step "outline"). The DM edits, reorders, adds or removes
 *                 chapters, or asks Foggie to revise. Nothing is written into any adventure until the DM approves.
 *     2b. Cast    Foggie proposes the important characters (name, role, motive, secret, description) and places (name, what it
 *                 is, which chapters use them) from the plan, as one "chapter"-step request. The DM edits, adds, removes, asks
 *                 again with a note, approves (saved as npc / location assets; content.foggie.cast records it) or skips. Every
 *                 chapter request then carries this list (castText, trimmed to CAST_MAX), and so does Edit with Foggie.
 *     (No request ever writes the whole adventure: the plan is one request, the characters and places one, each chapter one.)
 *     3. Build    approving creates the adventure (with the plan in content.foggie) and Foggie writes chapter 1 (step
 *                 "chapter"). Each chapter is saved as soon as it is written; the DM picks Next chapter, Redo this chapter
 *                 or Stop here. Stopping or reloading keeps what is done, and the plan can be resumed later.
 *
 *   FogFoggie.adventureEdit(root, { adapter | adventureId, navigate, focus(), onChanged(id), resume })   "Edit with Foggie"
 *     Foggie reads the adventure (the server adds its outline) plus the chapter in focus in full, and the DM asks for a
 *     change: rewrite the chapter, rewrite one section, or add a new chapter after it. The answer is a PROPOSAL; it is
 *     applied only on approval, can be undone right away, and the replaced chapter is kept under "Earlier versions"
 *     (content.foggie.history) so the previous text stays recoverable. An unfinished plan can be continued from here.
 *
 *   adapter: { id, get() → { ok, adventure }, commit(mutate) → { ok } , flush?() }  (the editor passes one working on its
 *   open document; otherwise FogAdventureStore is used: fresh read, change, save with the version check).
 *
 * Every request goes through FogFoggy (foggy-service.js → Edge Function foggy-assistant); the browser holds no AI key.
 * Plan gating, the owner's switch and the daily limit are the panel's and the server's (unchanged).
 */
(function (global) {
  'use strict';

  var F = function () { return global.FogFoggy; };
  var M = function () { return global.FogAdventureModel; };
  var Store = function () { return global.FogAdventureStore; };
  var LENGTHS = [
    ['', 'Any', ''],
    ['one-shot', 'One-shot', 'a one-shot: a single session of about four hours'],
    ['short', '2–3 sessions', 'a short adventure of two or three sessions'],
    ['arc', '4–6 sessions', 'a longer arc of four to six sessions'],
  ];
  var ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII', 'XIII', 'XIV', 'XV', 'XVI', 'XVII', 'XVIII', 'XIX', 'XX'];
  var SERVER_KIND = { item: 'object', handout: 'clue' }; // the server's section kinds → the adventure model's
  var PLAN_KIND_LABEL = { scene: 'Scene', npc: 'NPC', location: 'Location', encounter: 'Encounter', item: 'Item', handout: 'Handout', note: 'Note' };
  var FIELD_ALIASES = { creatures: ['monsters', 'enemies', 'foes'], tactics: ['terrain', 'terrain & tactics'], motivation: ['wants', 'goal', 'goals', 'wants / motivation'], voice: ['mannerisms', 'voice & mannerisms'], features: ['notable features'], foundBy: ['found by', 'how it is found', 'how found'], reveals: ['what it reveals'], treasure: ['loot'], milestone: ['xp', 'milestone / xp'] };
  var DIFFICULTY = { low: 'Low', easy: 'Low', moderate: 'Moderate', medium: 'Moderate', high: 'High', hard: 'High', deadly: 'High' };
  var CHAT_LEAD = '(We are shaping a new adventure together; the plan comes later. Reply as a co-writer: react to the idea, offer a couple of options, and ask at most two short questions. Do not write the plan or finished content yet.)\n\n';
  // THE one limit to change when the server's changes: foggy-assistant keeps this many characters of a chapter brief
  // (payload.chapter, core.ts adventureRequest → clean(payload.chapter, 8000)). Everything below is derived from it.
  var SERVER_CHAPTER_TEXT = 8000;
  var BRIEF_MAX = SERVER_CHAPTER_TEXT - 200;              // a little room under the server's cut
  var CAST_MAX = Math.round(BRIEF_MAX * 0.3);             // the characters-and-places list inside a chapter brief
  // "Rewrite this chapter" sends payload.how = 'rewrite', which the server (core.ts CHAPTER_REWRITE_MAX) lets through
  // up to 24,000 characters. An older deploy cuts at SERVER_CHAPTER_TEXT; a rejected long rewrite is retried once at BRIEF_MAX.
  var SERVER_REWRITE_TEXT = 24000;
  var REWRITE_MAX = SERVER_REWRITE_TEXT - 200;

  // ---------------------------------------------------------------------------------------------------------------
  // Pure helpers (exported as FogFoggie.adventureKit for tests)
  // ---------------------------------------------------------------------------------------------------------------
  function clip(s, n) { s = String(s == null ? '' : s).trim(); return s.length > n ? s.slice(0, Math.max(0, n - 1)).trimEnd() + '…' : s; }
  function oneLine(s, n) { return clip(String(s || '').replace(/\s+/g, ' '), n); }
  function clone(x) { return JSON.parse(JSON.stringify(x)); }
  function roman(i) { return ROMAN[i] || String(i + 1); }

  /** Server fields ({ "Role": "…" } or { role: "…" }) → the kind's own fields; anything else goes into the DM notes. */
  function mapFields(kind, fields) {
    var defs = (M().KINDS[kind] || M().KINDS.scene).fields;
    var out = {}, extra = [];
    Object.keys(fields || {}).forEach(function (label) {
      var v = String(fields[label] == null ? '' : fields[label]).trim();
      if (!v) return;
      var l = label.toLowerCase().trim();
      var def = defs.filter(function (d) { return d.key.toLowerCase() === l || d.label.toLowerCase() === l || (FIELD_ALIASES[d.key] || []).indexOf(l) >= 0; })[0];
      if (def && def.options) { var o = DIFFICULTY[v.toLowerCase()] || (def.options.indexOf(v) >= 0 ? v : ''); if (o) { out[def.key] = o; return; } }
      else if (def && !out[def.key]) { out[def.key] = v; return; }
      extra.push(label + ': ' + v);
    });
    return { fields: out, extra: extra };
  }
  function toModelSection(s) {
    s = s || {};
    var kind = SERVER_KIND[s.kind] || (M().KINDS[s.kind] ? s.kind : 'scene');
    var sec = M().newSection(kind, String(s.title || '').trim() || M().KINDS[kind].label);
    var f = mapFields(kind, s.fields);
    sec.playerText = String(s.playerText || s.summary || '');
    sec.dmNotes = [String(s.dmNotes || '').trim(), f.extra.join('\n')].filter(Boolean).join('\n\n');
    sec.fields = f.fields;
    return sec;
  }
  /** A written chapter from the server ({ title, summary, dmNotes, sections }) → an adventure-model chapter. */
  function toModelChapter(r, title) {
    var ch = M().newChapter(String(title || (r && r.title) || '').trim() || 'Chapter');
    ch.summary = String((r && r.summary) || '');
    ch.dmNotes = String((r && r.dmNotes) || '');
    ch.sections = ((r && r.sections) || []).slice(0, M().LIMITS.sections).map(toModelSection);
    return ch;
  }
  function planFromOutline(o) {
    return {
      title: String(o.title || '').trim() || 'Untitled adventure', pitch: String(o.pitch || ''), levelMin: o.levelMin || null, levelMax: o.levelMax || null, genre: String(o.genre || ''), theme: String(o.theme || ''),
      chapters: (o.chapters || []).slice(0, M().FOGGIE_LIMITS.planChapters).map(function (c) {
        return { title: String(c.title || '').trim() || 'Chapter', summary: String(c.summary || ''), dmNotes: String(c.dmNotes || ''), sections: (c.sections || []).slice(0, M().FOGGIE_LIMITS.planSections).map(function (s) { return { kind: s.kind, title: s.title, summary: s.summary || '' }; }), chapterId: '' };
      }),
    };
  }
  function planText(plan, mark) {
    return plan.chapters.map(function (c, j) { return (j + 1) + '. ' + c.title + (j === mark ? '  ← this one' : '') + (c.summary ? ': ' + oneLine(c.summary, 220) : ''); }).join('\n');
  }
  // ---- characters and places (step 2: between the approved plan and the chapters) ----
  /** The adventure's important characters (npc assets) and places (location assets), as text for a request. The ones the
   * plan uses in chapter `focus` come first; the list is trimmed to CAST_MAX (whole lines only). */
  function castText(adv, focus) {
    if (!adv || !adv.content) return '';
    var f = adv.content.foggie, uses = (f && f.cast && f.cast.uses) || {};
    var list = (adv.content.assets || []).filter(function (x) { return x.type === 'npc' || x.type === 'location'; });
    if (!list.length) return '';
    function inFocus(x) { return focus != null && (uses[x.id] || []).indexOf(focus) >= 0; }
    list = list.filter(inFocus).concat(list.filter(function (x) { return !inFocus(x); }));
    var lines = list.map(function (x) {
      var ch = (uses[x.id] || []).map(function (n) { return n + 1; });
      if (x.type === 'npc') {
        return '- ' + x.title + (x.fields.role ? ' (' + oneLine(x.fields.role, 60) + ')' : '') + ': ' + oneLine(x.summary, 200) +
          (x.fields.motivation ? ' Wants: ' + oneLine(x.fields.motivation, 160) + '.' : '') + (x.dmNotes ? ' Secret: ' + oneLine(x.dmNotes, 200) + '.' : '') + (ch.length ? ' Chapters ' + ch.join(', ') + '.' : '');
      }
      return '- ' + x.title + ' (place): ' + oneLine(x.summary, 200) + (ch.length ? ' Chapters ' + ch.join(', ') + '.' : '');
    });
    var out = '', npcHead = 'Characters and places of this adventure (keep names, roles and secrets consistent; reuse them rather than inventing duplicates):\n';
    for (var k = 0; k < lines.length; k++) { if ((npcHead + out + lines[k]).length > CAST_MAX) break; out += lines[k] + '\n'; }
    return out ? npcHead + out.trimEnd() : '';
  }
  /** The request for step 2: from the plan, propose the important characters and places (sent as the "chapter" step,
   * which already answers with typed sections: npc and location). */
  function castBrief(plan) {
    var lv = plan.levelMin ? 'Party level ' + plan.levelMin + (plan.levelMax && plan.levelMax !== plan.levelMin ? '–' + plan.levelMax : '') + '.' : '';
    var ask = 'Do NOT write a chapter yet. From the approved plan above, propose the adventure\'s important characters and places, as sections:\n' +
      '- one section of kind "npc" per important character (allies, villains, key NPCs; 4 to 8): title = the name; playerText = a short description (what the players notice); dmNotes = their secret; fields: Role (e.g. villain, patron, rival), Motive.\n' +
      '- one section of kind "location" per important place (3 to 8): title = the name; playerText = what it is; fields: Chapters = the numbers of the chapters that use it, e.g. "1, 3".\n' +
      'Use the title "Characters and places". Nothing else.';
    return (clip('Adventure: ' + plan.title + '\n' + clip(plan.pitch, 900) + (lv ? '\n' + lv : '') + '\n\nThe approved plan (chapter by chapter):\n' + planText(plan), BRIEF_MAX - ask.length - 4) + '\n\n' + ask).slice(0, BRIEF_MAX);
  }
  function fieldOf(fields, names) {
    var keys = Object.keys(fields || {});
    for (var i = 0; i < keys.length; i++) if (names.indexOf(keys[i].toLowerCase().trim()) >= 0 && String(fields[keys[i]]).trim()) return String(fields[keys[i]]).trim();
    return '';
  }
  /** Step 2's answer → { characters: [{ name, role, motive, secret, description }], places: [{ name, what, chapters: [indexes] }] }. */
  function parseCast(r, chapterCount) {
    var characters = [], places = [];
    ((r && r.sections) || []).forEach(function (s) {
      var name = String(s.title || '').trim();
      if (!name) return;
      if (s.kind === 'npc') {
        characters.push({ name: name, role: fieldOf(s.fields, ['role']), motive: fieldOf(s.fields, ['motive', 'motivation', 'wants', 'goal']), secret: String(s.dmNotes || fieldOf(s.fields, ['secret'])).trim(), description: String(s.playerText || '').trim() });
      } else if (s.kind === 'location') {
        var nums = (fieldOf(s.fields, ['chapters', 'chapter', 'used in']).match(/\d+/g) || []).map(Number).filter(function (n) { return n >= 1 && n <= chapterCount; }).map(function (n) { return n - 1; });
        places.push({ name: name, what: String(s.playerText || '').trim(), chapters: nums.filter(function (n, k) { return nums.indexOf(n) === k; }) });
      }
    });
    return { characters: characters.slice(0, 12), places: places.slice(0, 12) };
  }
  /** Characters and places the DM approved → adventure assets (the model's own npc and location types). */
  function castAssets(cast) {
    var made = [];
    cast.characters.forEach(function (c) {
      if (!c.name.trim()) return;
      made.push({ asset: M().newAsset('npc', c.name.trim(), { summary: c.description, dmNotes: c.secret, fields: { role: c.role, motivation: c.motive }, origin: 'foggy' }), uses: [] });
    });
    cast.places.forEach(function (pl) {
      if (!pl.name.trim()) return;
      made.push({ asset: M().newAsset('location', pl.name.trim(), { summary: pl.what, origin: 'foggy' }), uses: pl.chapters || [] });
    });
    return made;
  }

  /** What the server needs to write chapter i of the plan (the whole arc, the cast, then this chapter in detail). */
  function chapterBrief(plan, i, cast) {
    var c = plan.chapters[i], n = plan.chapters.length;
    var lv = plan.levelMin ? 'Party level ' + plan.levelMin + (plan.levelMax && plan.levelMax !== plan.levelMin ? '–' + plan.levelMax : '') + '.' : '';
    var head = 'Adventure: ' + plan.title + '\n' + clip(plan.pitch, 900) + (lv ? '\n' + lv : '') + '\n\nThe approved plan (chapter by chapter):\n' + planText(plan, i);
    var cs = cast ? '\n\n' + cast : '';
    var me = '\n\nWrite chapter ' + (i + 1) + ' of ' + n + ': ' + c.title + '\n' + c.summary + (c.dmNotes ? '\nDM notes: ' + c.dmNotes : '') +
      ((c.sections || []).length ? '\nPlanned sections:\n' + c.sections.map(function (s) { return '- (' + s.kind + ') ' + s.title + (s.summary ? ': ' + oneLine(s.summary, 300) : ''); }).join('\n') : '') +
      (i > 0 ? '\nEarlier chapters are already written (see the adventure); continue from them.' : '');
    me = clip(me, Math.round(BRIEF_MAX * 0.4));
    return (clip(head, BRIEF_MAX - me.length - cs.length) + cs + me).slice(0, BRIEF_MAX);
  }
  function sectionText(s, budget) {
    var f = Object.keys(s.fields || {}).map(function (k) { return k + ': ' + s.fields[k]; }).join('; ');
    var body = (s.playerText ? 'Read aloud: ' + s.playerText : '') + (s.dmNotes ? '\nDM notes: ' + s.dmNotes : '') + (f ? '\nFields: ' + f : '');
    return '### (' + s.kind + ') ' + s.title + '\n' + clip(body, Math.max(160, budget));
  }
  /** An existing chapter, in full as far as the server's limit allows, for "rewrite this chapter". */
  /** The plan index of an adventure chapter (for "which places does this chapter use"), or null. */
  function planIndexOf(adv, chapterId) {
    var f = adv.content.foggie;
    if (!f || !f.plan) return null;
    for (var i = 0; i < f.plan.chapters.length; i++) if (f.plan.chapters[i].chapterId === chapterId) return i;
    return null;
  }
  function chapterSource(adv, ci, max) {
    max = max || BRIEF_MAX;
    var c = adv.content.chapters[ci], n = adv.content.chapters.length;
    var cs = castText(adv, planIndexOf(adv, c.id));
    var head = 'Rewrite this existing chapter of "' + adv.title + '" (chapter ' + (ci + 1) + ' of ' + n + '). Keep what works and every section\'s purpose unless the instructions say otherwise, and keep section titles where the section stays.\n\n' +
      (cs ? cs + '\n\n' : '') +
      'Chapter: ' + c.title + '\nSummary: ' + clip(c.summary, 1200) + (c.dmNotes ? '\nDM notes: ' + clip(c.dmNotes, 900) : '') + '\n\nSections:\n';
    var per = Math.floor((max - head.length - 40) / Math.max(1, c.sections.length)) - 40;
    return (head + c.sections.map(function (s) { return sectionText(s, per); }).join('\n\n')).slice(0, max);
  }
  function insertBrief(adv, after) {
    var ch = adv.content.chapters, prev = ch[after], next = ch[after + 1];
    var cs = castText(adv, null);
    return ('Write a NEW chapter for "' + adv.title + '", to be inserted ' + (prev ? 'after chapter ' + (after + 1) + ' "' + prev.title + '"' : 'at the start') + (next ? ' and before "' + next.title + '"' : '') + '.\n' +
      (prev ? '\nThe chapter before it: ' + prev.title + '\n' + clip(prev.summary, 1500) : '') + (next ? '\n\nThe chapter after it: ' + next.title + '\n' + clip(next.summary, 1500) : '') +
      (cs ? '\n\n' + cs : '') +
      '\n\nAll chapters:\n' + ch.map(function (c, j) { return (j + 1) + '. ' + c.title + (c.summary ? ': ' + oneLine(c.summary, 160) : ''); }).join('\n')).slice(0, BRIEF_MAX);
  }
  function norm(t) { return String(t || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim(); }
  /** Pairs Foggie's sections with the current ones: same title first, then the same place and kind. */
  function matchSections(oldList, newList) {
    var used = {}, pairs = newList.map(function (n) { return { n: n, o: null }; });
    pairs.forEach(function (p) { var o = oldList.filter(function (x) { return !used[x.id] && norm(x.title) === norm(p.n.title); })[0]; if (o) { p.o = o; used[o.id] = 1; } });
    pairs.forEach(function (p, i) { var o = oldList[i]; if (!p.o && o && !used[o.id] && o.kind === p.n.kind) { p.o = o; used[o.id] = 1; } });
    return { pairs: pairs, left: oldList.filter(function (x) { return !used[x.id]; }) };
  }
  /** The chapter after applying the picked parts of a proposal; kept sections keep their ids, images and links. */
  function mergeChapter(old, neu, picks) {
    var m = matchSections(old.sections, neu.sections);
    var out = clone(old);
    if (picks.head) { out.title = neu.title || old.title; out.summary = neu.summary || old.summary; out.dmNotes = neu.dmNotes || old.dmNotes; }
    out.sections = [];
    m.pairs.forEach(function (p, i) {
      if (!picks['s' + i]) { if (p.o) out.sections.push(clone(p.o)); return; }
      if (p.o) out.sections.push(Object.assign(clone(p.o), { kind: p.n.kind, title: p.n.title, playerText: p.n.playerText, dmNotes: p.n.dmNotes, fields: Object.assign({}, p.o.kind === p.n.kind ? p.o.fields : {}, p.n.fields) }));
      else out.sections.push(clone(p.n));
    });
    m.left.forEach(function (o) { if (!picks['r' + o.id]) out.sections.push(clone(o)); });
    return out;
  }
  function pushHistory(f, chapter, label) {
    f.history = (f.history || []).concat([{ at: new Date().toISOString(), label: oneLine(label, 200), chapter: clone(chapter) }]).slice(-M().FOGGIE_LIMITS.history);
  }
  function chapterIndex(a, id) { var list = a.content.chapters; for (var i = 0; i < list.length; i++) if (list[i].id === id) return i; return -1; }

  // ---------------------------------------------------------------------------------------------------------------
  // Where things are kept: the unapproved conversation and plan in this browser; progress shown on library cards
  // ---------------------------------------------------------------------------------------------------------------
  function uid() { var a = global.FogAccount && global.FogAccount.getAccount && global.FogAccount.getAccount(); return a ? a.id : 'local'; }
  function draftKey() { return 'fog_foggie_adv_draft_' + uid(); }
  function progressKey() { return 'fog_foggie_progress_' + uid(); }
  function readJson(k) { try { return JSON.parse(global.localStorage.getItem(k) || 'null'); } catch (e) { return null; } }
  function writeJson(k, v) { try { if (v == null) global.localStorage.removeItem(k); else global.localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* storage full or blocked */ } }
  /** { adventureId: { title, done, total, status } } for the library's "Continue with Foggie". Only unfinished plans. */
  function progressAll() { return readJson(progressKey()) || {}; }
  function setProgress(a) {
    var all = progressAll(), f = a && a.content && a.content.foggie;
    if (!a || !a.id) return;
    if (f && f.status !== 'done' && f.plan.chapters.length && f.next < f.plan.chapters.length) all[a.id] = { title: a.title, done: f.next, total: f.plan.chapters.length, status: f.status };
    else delete all[a.id];
    writeJson(progressKey(), all);
  }

  function storeAdapter(id) {
    return {
      id: id,
      get: function () { return Store().get(id); },
      commit: async function (mutate) {
        var got = await Store().get(id);
        if (!got.ok) return got;
        var a = got.adventure;
        var err = mutate(a);
        if (typeof err === 'string') return { ok: false, message: err };
        var saved = await Store().save(a);
        if (!saved.ok) return saved;
        a.version = saved.version;
        return { ok: true, adventure: a };
      },
    };
  }

  /** A little Markdown (paragraphs, **bold**, _italic_, lists) on ESCAPED text, for Foggie's chat replies. */
  function md(t, esc) {
    var out = [], list = false;
    esc(String(t || '')).split(/\n/).forEach(function (l) {
      var li = /^\s*(?:[-*•]|\d+\.)\s+(.*)$/.exec(l);
      if (li) { if (!list) { out.push('<ul>'); list = true; } out.push('<li>' + inline(li[1]) + '</li>'); return; }
      if (list) { out.push('</ul>'); list = false; }
      var h = /^\s*#{1,4}\s+(.*)$/.exec(l);
      if (h) out.push('<p><strong>' + inline(h[1]) + '</strong></p>');
      else if (l.trim()) out.push('<p>' + inline(l) + '</p>');
    });
    if (list) out.push('</ul>');
    return out.join('');
    function inline(s) { return s.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>').replace(/(^|\W)_([^_]+)_(?=\W|$)/g, '$1<em>$2</em>'); }
  }

  // ---------------------------------------------------------------------------------------------------------------
  // The drawer
  // ---------------------------------------------------------------------------------------------------------------
  function mount(root, opts, mode) {
    opts = opts || {};
    var FP = global.FogFoggie;
    var esc = FP.esc, para = FP.para;
    var S = {
      view: mode === 'edit' ? 'edit' : 'talk',
      thread: [], basics: { levelMin: '', levelMax: '', length: '', tone: '' }, threadId: null,
      plan: null, prevPlan: null, extras: null,
      adapter: opts.adapter || (opts.adventureId ? storeAdapter(opts.adventureId) : null),
      adv: null,          // the adventure as last read (edit / build)
      last: null,         // { index, chapter } the chapter just written
      unsaved: null,      // { index, chapter, redo } written but not saved yet
      edit: { focus: '', what: 'chapter', section: '', request: '' },
      proposal: null, undo: null, resumed: false,
      taskId: null,       // the build in progress (cast + chapters): one task for the server's Gold Coin grace
    };
    var p;

    // ---- shared bits ----
    function adventureId() { return S.adapter ? S.adapter.id : null; }
    function persistDraft() {
      if (mode !== 'create' || S.adapter) return;
      writeJson(draftKey(), S.thread.length || S.plan ? { threadId: S.threadId, thread: S.thread, basics: S.basics, plan: S.plan, prevPlan: S.prevPlan, extras: S.extras, view: S.view === 'plan' ? 'plan' : 'talk', at: new Date().toISOString() } : null);
    }
    /**
     * The build of this adventure (its characters and places, then its chapters) is one task: when the Gold Coins run out
     * part-way, the server lets the rest of the build finish within its bounds and refuses the next build. A new id each
     * time a build starts or resumes; stopping ends it. Edits and plan talk are separate calls (no task).
     */
    function buildTask() {
      if (!S.taskId) S.taskId = (global.crypto && global.crypto.randomUUID ? global.crypto.randomUUID() : 'b' + Date.now().toString(36) + Math.random().toString(36).slice(2, 10)).replace(/[^A-Za-z0-9_-]/g, '').slice(0, 64);
      return S.taskId;
    }
    async function step(name, payload, task) {
      var body = { scope: 'dashboard', step: name, threadId: S.threadId, adventureId: adventureId(), payload: payload, taskId: task || null };
      var r = await F().adventureStep(body);
      // A conversation that no longer exists (deleted, or copied with an imported adventure): start a new one once.
      if (!r.ok && r.code === 'not_found' && S.threadId) { S.threadId = null; body.threadId = null; r = await F().adventureStep(body); }
      if (r.ok && r.threadId) S.threadId = r.threadId;
      return r;
    }
    function remainingNote(r) {
      if (r.credits && r.credits.grace) { p.note('Your Gold Coins ran out during this build, so Foggie finished this step without charging you. Get more Gold Coins to start another adventure.'); return; }
      p.note(p.remaining(r.remainingToday, r.credits) || null);
    }
    function tooLong(r) { return r.code === 'too_long' || r.code === 'payload_too_large' || /too long|too large|413/i.test(String(r.message || '')); }
    function kindLabel(k) { return (M().KINDS[k] && M().KINDS[k].label) || PLAN_KIND_LABEL[k] || k; }
    function sectionsHtml(list, cls) {
      return '<ol class="foggie-secs' + (cls ? ' ' + cls : '') + '">' + list.map(function (s) {
        var f = Object.keys(s.fields || {});
        return '<li class="foggie-sec"><p class="foggie-sec-kind">' + esc(kindLabel(s.kind)) + '</p><h5 class="foggie-sec-title">' + esc(s.title) + '</h5>' +
          (s.playerText ? '<div class="foggie-sec-text">' + para(s.playerText) + '</div>' : '') +
          (f.length ? '<dl class="foggie-sec-fields">' + f.map(function (k) { var d = (M().KINDS[s.kind] || { fields: [] }).fields.filter(function (x) { return x.key === k; })[0]; return '<div><dt>' + esc(d ? d.label : k) + '</dt><dd>' + esc(s.fields[k]) + '</dd></div>'; }).join('') + '</dl>' : '') +
          (s.dmNotes ? '<details class="foggie-sec-dm"><summary>DM notes</summary>' + para(s.dmNotes) + '</details>' : '') + '</li>';
      }).join('') + '</ol>';
    }

    // =============================================================================================================
    // 1. Talk
    // =============================================================================================================
    function levelOptions(sel) {
      return '<option value="">Any</option>' + Array.from({ length: 20 }, function (_, i) { var v = String(i + 1); return '<option value="' + v + '"' + (v === sel ? ' selected' : '') + '>' + v + '</option>'; }).join('');
    }
    function basicsText() {
      var b = S.basics, lo = Number(b.levelMin) || null, hi = Number(b.levelMax) || null;
      if (lo && hi && hi < lo) { var t = lo; lo = hi; hi = t; }
      var len = LENGTHS.filter(function (l) { return l[0] && l[0] === b.length; })[0];
      var tone = F().TONES.filter(function (t) { return t[0] && t[0] === b.tone; })[0];
      return [lo || hi ? 'Party level: ' + (lo || hi) + (hi && hi !== lo ? '–' + hi : '') + '.' : '', len ? 'Length: ' + len[2] + '.' : '', tone ? 'Tone: ' + tone[1].toLowerCase() + '.' : ''].filter(Boolean).join('\n');
    }
    function drawTalk() {
      S.view = 'talk';
      var dmSaid = S.thread.some(function (m) { return m.role === 'dm'; });
      var b = S.basics, anyBasics = b.levelMin || b.levelMax || b.length || b.tone;
      p.work.innerHTML =
        '<div class="foggie-chat" role="log" aria-label="Conversation with Foggie">' +
          (S.thread.length ? S.thread.map(function (m) {
            return '<div class="foggie-msg is-' + m.role + '"><p class="foggie-msg-who">' + (m.role === 'dm' ? 'You' : 'Foggie') + '</p>' +
              (m.role === 'dm' ? para(m.text) : md(m.text, esc)) +
              (m.list && m.list.length ? '<ol class="foggie-msg-qs">' + m.list.map(function (q) { return '<li>' + esc(q) + '</li>'; }).join('') + '</ol>' : '') + '</div>';
          }).join('') : '<div class="foggie-chat-empty"><p class="foggie-empty-title">Tell Foggie the idea</p><p>A place, a villain, a mystery, a feeling: a few sentences are enough. Foggie asks a few questions (tone, level, length, setting, hooks), then proposes a plan of chapters for you to approve.</p></div>') +
        '</div>' +
        '<form class="foggie-compose" novalidate>' +
          '<label class="foggie-field"><span>' + (dmSaid ? 'Your answer' : 'Your idea') + '</span>' +
          '<textarea class="form-control-dark" name="msg" rows="3" maxlength="2000" placeholder="' + (dmSaid ? 'Answer Foggie, add details, or ask for suggestions…' : 'A drowned village, a bell that rings by itself, a mayor who lies…') + '"></textarea></label>' +
          '<div class="foggie-compose-row"><small class="foggie-fine">Enter sends; Shift+Enter starts a new line.</small>' +
          '<button type="submit" class="btn ' + (dmSaid ? 'btn-secondary' : 'btn-primary') + ' btn-sm" data-fa="send">Send</button></div>' +
        '</form>' +
        '<details class="foggie-basics"' + (anyBasics ? ' open' : '') + '><summary>Party level, length and tone <span class="foggie-fine">(optional)</span></summary><div class="foggie-adv-opts">' +
          '<fieldset class="foggie-field foggie-levels"><legend>Party level</legend><span class="foggie-pair">' +
            '<select class="form-control-dark" name="levelMin" aria-label="Lowest party level">' + levelOptions(b.levelMin) + '</select><span aria-hidden="true">to</span>' +
            '<select class="form-control-dark" name="levelMax" aria-label="Highest party level">' + levelOptions(b.levelMax) + '</select></span></fieldset>' +
          '<label class="foggie-field"><span>Tone</span><select class="form-control-dark" name="tone">' + F().TONES.map(function (t) { return '<option value="' + esc(t[0]) + '"' + (t[0] === b.tone ? ' selected' : '') + '>' + esc(t[1]) + '</option>'; }).join('') + '</select></label>' +
          '<fieldset class="foggie-field foggie-len"><legend>Length</legend><div class="foggie-seg">' +
            LENGTHS.map(function (l) { return '<label class="foggie-seg-opt"><input type="radio" name="length" value="' + l[0] + '"' + (l[0] === b.length ? ' checked' : '') + '><span>' + esc(l[1]) + '</span></label>'; }).join('') +
          '</div></fieldset></div></details>';
      p.foot(dmSaid ? '<button type="button" class="btn btn-ghost" data-fa="restart">Start over</button>' +
        '<span class="foggie-foot-end">' + (S.plan ? '<button type="button" class="btn btn-secondary" data-fa="to-plan">Back to the plan</button>' : '') +
        '<button type="button" class="btn btn-primary" data-fa="plan">' + (S.plan ? 'Draft a new plan' : 'Draft the plan') + '</button></span>' : '');
      var log = p.work.querySelector('.foggie-chat');
      if (log && S.thread.length) log.scrollTop = log.scrollHeight;
      var last = p.work.querySelector('.foggie-msg:last-child');
      if (last && S.thread.length > 1) last.scrollIntoView({ block: 'nearest' });
    }
    function readBasics() {
      var w = p.work;
      ['levelMin', 'levelMax', 'tone'].forEach(function (n) { var el = w.querySelector('[name=' + n + ']'); if (el) S.basics[n] = el.value; });
      var r = w.querySelector('input[name=length]:checked');
      if (r) S.basics.length = r.value;
    }
    async function send() {
      var box = p.work.querySelector('[name=msg]');
      var text = box ? box.value.trim() : '';
      if (text.length < 3) { p.alert('Write a sentence or two first.'); if (box) box.focus(); return; }
      readBasics();
      p.alert(null);
      var first = !S.thread.some(function (m) { return m.role === 'foggie'; });
      S.thread.push({ role: 'dm', text: text });
      drawTalk();
      p.busy(first ? 'Foggie is reading your idea…' : 'Foggie is thinking…');
      var r;
      if (first) r = await step('questions', { idea: text + (basicsText() ? '\n\n' + basicsText() : '') });
      else {
        r = await F().chat({ scope: 'dashboard', threadId: S.threadId, message: CHAT_LEAD + text });
        if (r.ok && r.threadId) S.threadId = r.threadId;
      }
      if (!r.ok) {
        S.thread.pop();
        p.fail(r);
        drawTalk();
        var again = p.work.querySelector('[name=msg]'); if (again) { again.value = text; again.focus(); }
        return;
      }
      p.busy(null);
      if (first) {
        var qs = (r.result && r.result.questions) || [];
        S.thread.push({ role: 'foggie', text: qs.length ? 'A few questions before I plan:' : 'I have what I need. Draft the plan whenever you are ready.', list: qs });
      } else {
        var reply = r.result && r.result.reply;
        if (!reply) { S.thread.pop(); p.alert('Foggie answered without a reply. Try again.'); drawTalk(); return; }
        S.thread.push({ role: 'foggie', text: reply });
      }
      persistDraft();
      drawTalk();
      remainingNote(r);
      var nb = p.work.querySelector('[name=msg]'); if (nb) nb.focus();
    }
    /** The conversation as the outline step's idea and answers (each within the server's 4000 characters). */
    function conversation() {
      var dm = S.thread.filter(function (m) { return m.role === 'dm'; });
      var idea = clip(dm.length ? dm[0].text : '', 3900);
      var rest = S.thread.slice(1).map(function (m) { return (m.role === 'dm' ? 'DM: ' : 'Foggie: ') + m.text + (m.list && m.list.length ? '\n' + m.list.map(function (q) { return '- ' + q; }).join('\n') : ''); }).join('\n\n');
      var b = basicsText();
      return { idea: idea, answers: clip((b ? b + '\n\n' : '') + rest, 3900) };
    }

    // =============================================================================================================
    // 2. Plan
    // =============================================================================================================
    async function draftPlan(revision) {
      readBasics(); readPlan();
      if (!S.thread.some(function (m) { return m.role === 'dm'; })) { p.alert('Tell Foggie the idea first.'); return; }
      p.alert(null);
      var c = conversation(), instruction = '';
      if (revision) {
        instruction = 'Revise the current plan (also under "Draft being written") as the DM asks, keeping everything they did not ask to change: ' + revision;
        c.answers = clip(c.answers + '\n\nThe current plan: ' + S.plan.title + '\n' + planText(S.plan), 3950);
        if (S.threadId && F().saveWorkspace) { try { await F().saveWorkspace(S.threadId, { plan: S.plan }); } catch (e) { /* the plan also travels in the answers */ } }
      }
      p.busy(revision ? 'Foggie is revising the plan…' : 'Foggie is drafting the plan…');
      var r = await step('outline', { idea: c.idea, answers: c.answers, instruction: instruction });
      if (!r.ok) { p.fail(r); return; }
      p.busy(null);
      var o = r.result;
      if (!o || !Array.isArray(o.chapters) || !o.chapters.length) { p.alert('Foggie answered without a plan. Try again.'); return; }
      S.prevPlan = S.plan;
      S.plan = planFromOutline(o);
      S.extras = { twists: o.twists || [], sideQuests: o.sideQuests || [], endings: o.endings || [] };
      persistDraft();
      drawPlan();
      remainingNote(r);
    }
    function drawPlan() {
      S.view = 'plan';
      var pl = S.plan, n = pl.chapters.length, x = S.extras || {};
      var lv = pl.levelMin ? 'Levels ' + pl.levelMin + (pl.levelMax && pl.levelMax !== pl.levelMin ? '–' + pl.levelMax : '') : '';
      var extras = [['Twists', x.twists], ['Side quests', x.sideQuests], ['Endings', x.endings]].filter(function (g) { return g[1] && g[1].length; });
      p.work.innerHTML =
        '<div class="foggie-plan">' +
          '<p class="foggie-kicker">Plan · nothing is written into an adventure until you approve it</p>' +
          '<label class="foggie-field"><span>Title</span><input class="form-control-dark foggie-plan-name" name="planTitle" maxlength="100" value="' + esc(pl.title) + '"></label>' +
          '<label class="foggie-field"><span>Pitch</span><textarea class="form-control-dark" name="planPitch" rows="3" maxlength="1000">' + esc(pl.pitch) + '</textarea></label>' +
          ([pl.genre, pl.theme, lv].filter(Boolean).length ? '<p class="foggie-ms-meta">' + [pl.genre, pl.theme, lv].filter(Boolean).map(function (m) { return '<span>' + esc(m) + '</span>'; }).join('') + '</p>' : '') +
          '<div class="foggie-plan-head"><h3>Chapters <span class="foggie-count">' + n + '</span></h3></div>' +
          '<ol class="foggie-plan-list">' + pl.chapters.map(function (c, i) {
            return '<li class="foggie-plan-ch">' +
              '<span class="foggie-toc-num" aria-hidden="true">' + roman(i) + '</span>' +
              '<div class="foggie-plan-body">' +
                '<input class="form-control-dark foggie-plan-title" data-pc="title" data-i="' + i + '" maxlength="100" value="' + esc(c.title) + '" aria-label="Chapter ' + (i + 1) + ' title">' +
                '<textarea class="form-control-dark foggie-plan-sum" data-pc="summary" data-i="' + i + '" rows="2" maxlength="3000" aria-label="Chapter ' + (i + 1) + ' summary" placeholder="What happens in this chapter, in a line or two">' + esc(c.summary) + '</textarea>' +
                ((c.sections || []).length ? '<p class="foggie-plan-secs">' + c.sections.map(function (s) { return esc(s.title); }).join(' · ') + '</p>' : '') +
              '</div>' +
              '<div class="foggie-plan-tools" role="group" aria-label="Chapter ' + (i + 1) + '">' +
                '<button type="button" class="foggie-icon-btn" data-fa="ch-up" data-i="' + i + '"' + (i === 0 ? ' disabled' : '') + ' aria-label="Move chapter ' + (i + 1) + ' up">▲</button>' +
                '<button type="button" class="foggie-icon-btn" data-fa="ch-down" data-i="' + i + '"' + (i === n - 1 ? ' disabled' : '') + ' aria-label="Move chapter ' + (i + 1) + ' down">▼</button>' +
                '<button type="button" class="foggie-icon-btn" data-fa="ch-remove" data-i="' + i + '"' + (n === 1 ? ' disabled' : '') + ' aria-label="Remove chapter ' + (i + 1) + '">✕</button>' +
              '</div></li>';
          }).join('') + '</ol>' +
          '<button type="button" class="btn btn-secondary btn-sm foggie-plan-add" data-fa="ch-add"' + (n >= M().FOGGIE_LIMITS.planChapters ? ' disabled' : '') + '>+ Add a chapter</button>' +
          (extras.length ? '<details class="foggie-ms-extra"><summary>Twists, side quests and endings Foggie suggested</summary>' + extras.map(function (g) { return '<p class="foggie-ms-extra-h">' + g[0] + '</p><ul>' + g[1].map(function (t) { return '<li>' + esc(t) + '</li>'; }).join('') + '</ul>'; }).join('') + '</details>' : '') +
          '<div class="foggie-revise">' +
            '<label class="foggie-field"><span>Ask Foggie to revise the plan</span><textarea class="form-control-dark" name="revise" rows="2" maxlength="1500" placeholder="e.g. Add a heist chapter before the finale, and make the mayor a red herring."></textarea></label>' +
            '<div class="foggie-compose-row">' + (S.prevPlan ? '<button type="button" class="link-btn" data-fa="plan-undo">Restore the previous plan</button>' : '<span></span>') +
            '<button type="button" class="btn btn-secondary btn-sm" data-fa="revise">Revise the plan</button></div>' +
          '</div>' +
          '<p class="foggie-fine">Approving creates a new draft adventure and Foggie writes chapter 1 into it. You review each chapter before the next one.</p>' +
        '</div>';
      p.foot('<button type="button" class="btn btn-ghost" data-fa="to-talk">Back to the conversation</button>' +
        '<span class="foggie-foot-end"><button type="button" class="btn btn-primary" data-fa="approve">Approve and write chapter 1</button></span>');
    }
    function readPlan() {
      if (S.view !== 'plan' || !S.plan) return;
      var t = p.work.querySelector('[name=planTitle]'), pi = p.work.querySelector('[name=planPitch]');
      if (t) S.plan.title = t.value;
      if (pi) S.plan.pitch = pi.value;
      p.work.querySelectorAll('[data-pc]').forEach(function (el) { var c = S.plan.chapters[Number(el.getAttribute('data-i'))]; if (c) c[el.getAttribute('data-pc')] = el.value; });
    }
    async function approve() {
      readPlan();
      var pl = S.plan;
      pl.title = pl.title.trim();
      if (!pl.title) { p.alert('Give the adventure a title.'); p.work.querySelector('[name=planTitle]').focus(); return; }
      var blank = pl.chapters.findIndex(function (c) { return !c.title.trim(); });
      if (blank >= 0) { p.alert('Chapter ' + (blank + 1) + ' needs a title.'); p.work.querySelector('[data-pc=title][data-i="' + blank + '"]').focus(); return; }
      p.alert(null);
      p.busy('Creating the adventure…');
      var lo = Number(S.basics.levelMin) || null, hi = Number(S.basics.levelMax) || null;
      var made = await Store().create({
        title: pl.title, description: pl.pitch, genre: pl.genre, theme: pl.theme, levelMin: pl.levelMin || lo, levelMax: pl.levelMax || hi || pl.levelMin || lo,
        content: { schema: 1, chapters: [], foggie: { threadId: S.threadId, status: 'building', next: 0, plan: pl, history: [], cast: { status: 'pending', assetIds: [], uses: {} } } },
      });
      if (!made.ok) { p.busy(null); p.alert(made.message || 'The adventure couldn\'t be created.'); return; }
      S.adapter = storeAdapter(made.adventure.id);
      S.adv = made.adventure;
      S.plan = clone(made.adventure.content.foggie.plan);
      writeJson(draftKey(), null); // the plan now lives with the adventure
      setProgress(made.adventure);
      if (opts.onCreated) opts.onCreated(made.adventure.id);
      await proposeCast('');
    }

    // =============================================================================================================
    // 2b. Characters and places (one request, from the approved plan; nothing is added until the DM approves)
    // =============================================================================================================
    function castKey() { return 'fog_foggie_cast_' + uid() + '_' + adventureId(); }
    function castStatus() { var f = S.adv && S.adv.content.foggie; return f && f.cast ? f.cast.status : null; }
    function castDone() { var s = castStatus(); return s === 'approved' || s === 'skipped'; }
    function castCount() { return ((S.adv && S.adv.content.assets) || []).filter(function (x) { return x.type === 'npc' || x.type === 'location'; }).length; }
    async function proposeCast(note) {
      p.alert(null);
      p.busy(note ? 'Foggie is reworking the characters and places…' : 'Foggie is proposing the important characters and places…');
      var r = await step('chapter', { chapter: castBrief(S.plan), instruction: note ? 'The DM asks: ' + note : '' }, buildTask());
      if (!r.ok) { p.fail(r); if (S.cast) drawCast(); else drawBuild(); return; }
      p.busy(null);
      var c = parseCast(r.result, total());
      if (!c.characters.length && !c.places.length) { p.alert('Foggie answered without characters or places. Try again, or skip this step.'); if (S.cast) drawCast(); else drawBuild(); return; }
      S.cast = c;
      writeJson(castKey(), S.cast);
      drawCast();
      remainingNote(r);
    }
    function chapterChecks(name, chosen) {
      return S.plan.chapters.map(function (c, j) {
        return '<label class="foggie-chip" title="' + esc(c.title) + '"><input type="checkbox" data-cpch="' + name + '" value="' + j + '"' + ((chosen || []).indexOf(j) >= 0 ? ' checked' : '') + '><span>' + roman(j) + '</span></label>';
      }).join('');
    }
    function drawCast() {
      S.view = 'cast';
      var c = S.cast, n = total();
      p.work.innerHTML = '<div class="foggie-cast">' +
        '<p class="foggie-kicker">Step 2 of 3 · characters and places · nothing is added until you approve</p>' +
        '<p class="foggie-fine">Every chapter Foggie writes next gets this list, so names, roles and secrets stay the same from chapter to chapter. Approved, they are saved as NPC and Location assets of the adventure.</p>' +
        '<div class="foggie-plan-head"><h3>Characters <span class="foggie-count">' + c.characters.length + '</span></h3></div>' +
        '<ol class="foggie-cast-list">' + c.characters.map(function (x, i) {
          var L = 'Character ' + (i + 1);
          return '<li class="foggie-cast-row">' +
            '<div class="foggie-cast-grid">' +
              '<label class="foggie-field"><span>Name</span><input class="form-control-dark" data-cc="name" data-i="' + i + '" maxlength="120" value="' + esc(x.name) + '"></label>' +
              '<label class="foggie-field"><span>Role</span><input class="form-control-dark" data-cc="role" data-i="' + i + '" maxlength="120" value="' + esc(x.role) + '" placeholder="Villain, patron, rival…"></label>' +
            '</div>' +
            '<label class="foggie-field"><span>Description</span><textarea class="form-control-dark" data-cc="description" data-i="' + i + '" rows="2" maxlength="1500">' + esc(x.description) + '</textarea></label>' +
            '<div class="foggie-cast-grid">' +
              '<label class="foggie-field"><span>Motive</span><input class="form-control-dark" data-cc="motive" data-i="' + i + '" maxlength="400" value="' + esc(x.motive) + '"></label>' +
              '<label class="foggie-field"><span>Secret <span class="foggie-fine">(DM only)</span></span><input class="form-control-dark" data-cc="secret" data-i="' + i + '" maxlength="1500" value="' + esc(x.secret) + '"></label>' +
            '</div>' +
            '<button type="button" class="foggie-icon-btn foggie-cast-remove" data-fa="cc-remove" data-i="' + i + '" aria-label="Remove ' + esc(x.name || L) + '">✕</button></li>';
        }).join('') + '</ol>' +
        '<button type="button" class="btn btn-secondary btn-sm foggie-plan-add" data-fa="cc-add">+ Add a character</button>' +
        '<div class="foggie-plan-head"><h3>Places <span class="foggie-count">' + c.places.length + '</span></h3></div>' +
        '<ol class="foggie-cast-list">' + c.places.map(function (x, i) {
          return '<li class="foggie-cast-row">' +
            '<label class="foggie-field"><span>Name</span><input class="form-control-dark" data-cp="name" data-i="' + i + '" maxlength="120" value="' + esc(x.name) + '"></label>' +
            '<label class="foggie-field"><span>What it is</span><textarea class="form-control-dark" data-cp="what" data-i="' + i + '" rows="2" maxlength="1500">' + esc(x.what) + '</textarea></label>' +
            '<fieldset class="foggie-field"><legend>Used in chapters</legend><div class="foggie-chips">' + chapterChecks(String(i), x.chapters) + '</div></fieldset>' +
            '<button type="button" class="foggie-icon-btn foggie-cast-remove" data-fa="cp-remove" data-i="' + i + '" aria-label="Remove ' + esc(x.name || 'place ' + (i + 1)) + '">✕</button></li>';
        }).join('') + '</ol>' +
        '<button type="button" class="btn btn-secondary btn-sm foggie-plan-add" data-fa="cp-add">+ Add a place</button>' +
        '<div class="foggie-revise">' +
          '<label class="foggie-field"><span>Ask Foggie again, with a note</span><textarea class="form-control-dark" name="castNote" rows="2" maxlength="1500" placeholder="e.g. Fewer villains, and a place for the finale on the coast."></textarea></label>' +
          '<div class="foggie-compose-row"><span></span><button type="button" class="btn btn-secondary btn-sm" data-fa="cast-again">Redo the list</button></div>' +
        '</div>' +
      '</div>';
      var nx = nextIndex();
      p.foot('<button type="button" class="btn btn-ghost" data-fa="cast-skip">Skip this step</button>' +
        '<span class="foggie-foot-end"><button type="button" class="btn btn-primary" data-fa="cast-approve">' + (nx < n ? 'Approve and write chapter ' + (nx + 1) : 'Approve') + '</button></span>');
      p.scrollTop();
    }
    function readCast() {
      if (S.view !== 'cast' || !S.cast) return;
      p.work.querySelectorAll('[data-cc]').forEach(function (el) { var x = S.cast.characters[Number(el.getAttribute('data-i'))]; if (x) x[el.getAttribute('data-cc')] = el.value; });
      p.work.querySelectorAll('[data-cp]').forEach(function (el) { var x = S.cast.places[Number(el.getAttribute('data-i'))]; if (x) x[el.getAttribute('data-cp')] = el.value; });
      S.cast.places.forEach(function (x, i) {
        x.chapters = Array.prototype.slice.call(p.work.querySelectorAll('[data-cpch="' + i + '"]:checked')).map(function (cb) { return Number(cb.value); });
      });
    }
    async function approveCast() {
      readCast();
      var c = S.cast;
      var blank = c.characters.findIndex(function (x) { return !x.name.trim(); });
      if (blank >= 0) { p.alert('Character ' + (blank + 1) + ' needs a name (or remove it).'); p.work.querySelector('[data-cc=name][data-i="' + blank + '"]').focus(); return; }
      var blankP = c.places.findIndex(function (x) { return !x.name.trim(); });
      if (blankP >= 0) { p.alert('Place ' + (blankP + 1) + ' needs a name (or remove it).'); p.work.querySelector('[data-cp=name][data-i="' + blankP + '"]').focus(); return; }
      p.alert(null);
      p.busy('Saving the characters and places…');
      var made = castAssets(c);
      var res = await S.adapter.commit(function (a) {
        var f = a.content.foggie;
        if (!f) return 'There is no plan to add them to.';
        if (a.content.assets.length + made.length > M().LIMITS.assets) return 'This adventure can hold ' + M().LIMITS.assets + ' assets; remove some characters or places.';
        var uses = {};
        made.forEach(function (m) { a.content.assets.push(m.asset); uses[m.asset.id] = m.uses; });
        f.cast = { status: 'approved', assetIds: made.map(function (m) { return m.asset.id; }), uses: uses };
        if (S.taskId) f.taskId = S.taskId; // the build has started: a reload before chapter 1 keeps it
      });
      if (!res.ok) { p.busy(null); p.alert(res.message || 'They couldn\'t be saved.'); return; }
      writeJson(castKey(), null);
      S.cast = null;
      await refresh(); // still busy: the drawer goes straight on to chapter 1 without a moment of live buttons
      if (opts.onChanged) opts.onChanged(adventureId());
      if (nextIndex() < total()) await writeChapter(nextIndex(), '', false); else { p.busy(null); drawBuild(); }
    }
    async function skipCast() {
      readCast();
      p.busy('Skipping this step…');
      var res = await S.adapter.commit(function (a) { var f = a.content.foggie; if (f) f.cast = { status: 'skipped', assetIds: [], uses: {} }; });
      p.busy(null);
      if (!res.ok) { p.alert(res.message || 'Couldn\'t save that.'); return; }
      writeJson(castKey(), null);
      S.cast = null;
      await refresh();
      drawBuild();
      p.note('Skipped. Foggie writes the chapters from the plan alone' + (castCount() ? ', plus the NPCs and locations already in the adventure.' : '.'));
    }

    // =============================================================================================================
    // 3. Build, chapter by chapter
    // =============================================================================================================
    function total() { return S.plan ? S.plan.chapters.length : 0; }
    function nextIndex() { var f = S.adv && S.adv.content.foggie; return f ? f.next : 0; }
    async function writeChapter(i, instruction, redo) {
      var c = S.plan.chapters[i];
      p.alert(null);
      p.busy((redo ? 'Foggie is rewriting' : 'Foggie is writing') + ' chapter ' + (i + 1) + ' of ' + total() + ': ' + c.title + '…');
      if (S.adapter.flush) await S.adapter.flush();
      // One request writes ONE chapter: the plan, the characters and places, and this chapter's brief.
      var r = await step('chapter', { chapter: chapterBrief(S.plan, i, castText(S.adv, i)), instruction: instruction ? 'The DM asks: ' + instruction : (redo ? 'Write a different version of this chapter.' : '') }, buildTask());
      if (!r.ok) { p.fail(r); drawBuild(); return; }
      if (!r.result || !(r.result.sections || []).length) { p.busy(null); p.alert('Foggie answered without the chapter. Try again.'); drawBuild(); return; }
      var ch = toModelChapter(r.result, c.title);
      await saveChapter(i, ch, redo);
      remainingNote(r);
    }
    async function saveChapter(i, ch, redo) {
      p.busy('Saving chapter ' + (i + 1) + '…');
      var placed = null;
      var res = await S.adapter.commit(function (a) {
        var f = a.content.foggie;
        if (!f || !f.plan) f = a.content.foggie = { threadId: S.threadId, status: 'building', next: 0, plan: clone(S.plan), history: [] };
        f.plan = clone(S.plan);
        if (S.threadId) f.threadId = S.threadId;
        if (S.taskId) f.taskId = S.taskId; // a reload resumes the same build (and its Gold Coin grace)
        var pc = f.plan.chapters[i], list = a.content.chapters;
        var at = pc.chapterId ? chapterIndex(a, pc.chapterId) : -1;
        placed = clone(ch);
        if (at >= 0) {
          var old = list[at];
          pushHistory(f, old, (redo ? 'Before Foggie rewrote it' : 'Before Foggie wrote it') + ' (chapter ' + (i + 1) + ')');
          placed.id = old.id; placed.images = old.images || [];
          list[at] = placed;
        } else {
          if (list.length >= M().LIMITS.chapters) return 'This adventure already has the most chapters it can hold (' + M().LIMITS.chapters + ').';
          var pos = list.length;
          for (var j = i - 1; j >= 0; j--) { var k = f.plan.chapters[j].chapterId ? chapterIndex(a, f.plan.chapters[j].chapterId) : -1; if (k >= 0) { pos = k + 1; break; } }
          list.splice(pos, 0, placed);
        }
        pc.chapterId = placed.id;
        f.next = Math.max(f.next || 0, i + 1);
        f.status = f.next >= f.plan.chapters.length ? 'done' : 'building';
        if (f.status === 'done') delete f.taskId; // the build is over
      });
      p.busy(null);
      if (!res.ok) {
        S.unsaved = { index: i, chapter: ch, redo: redo };
        p.alert((res.message || 'The chapter couldn\'t be saved.') + ' Foggie\'s chapter is kept here: save it again when you can.');
        drawBuild();
        return;
      }
      S.unsaved = null;
      await refresh();
      S.last = { index: i, chapter: placed };
      if (opts.onChanged) opts.onChanged(adventureId());
      drawBuild();
    }
    async function refresh() {
      var got = await S.adapter.get();
      if (got.ok) {
        S.adv = got.adventure;
        if (S.adv.content.foggie) S.plan = clone(S.adv.content.foggie.plan);
        setProgress(S.adv);
      }
      return got;
    }
    function drawBuild() {
      S.view = 'build';
      var n = total(), done = nextIndex(), last = S.last, uns = S.unsaved;
      var shown = uns ? { index: uns.index, chapter: uns.chapter } : last;
      var steps = '<ol class="foggie-steps" aria-label="Chapters in the plan">' + S.plan.chapters.map(function (c, i) {
        var st = i < done ? 'is-done' : i === done ? 'is-next' : '';
        if (shown && shown.index === i) st += ' is-current';
        return '<li class="foggie-step ' + st + '"><span class="foggie-step-num" aria-hidden="true">' + roman(i) + '</span><span class="foggie-step-title">' + esc(c.title) + '</span>' +
          '<span class="visually-hidden">' + (i < done ? ' (written)' : ' (not written yet)') + '</span></li>';
      }).join('') + '</ol>';
      var head = '<div class="foggie-progress"><p class="foggie-progress-label"><strong>' + (shown ? 'Chapter ' + (shown.index + 1) + ' of ' + n : done >= n ? 'All ' + n + ' chapters written' : 'Chapter ' + (done + 1) + ' of ' + n + ' is next') + '</strong>' +
        '<span>' + done + ' of ' + n + ' written · saved in “' + esc(S.adv ? S.adv.title : S.plan.title) + '”</span></p>' +
        '<div class="foggie-bar" role="progressbar" aria-label="Chapters written" aria-valuemin="0" aria-valuemax="' + n + '" aria-valuenow="' + done + '"><span style="width:' + (n ? Math.round(done / n * 100) : 0) + '%"></span></div></div>';
      var body;
      if (shown) {
        var ch = shown.chapter;
        body = '<article class="foggie-chapter" aria-label="Chapter ' + (shown.index + 1) + '">' +
          '<p class="foggie-kicker">' + (uns ? 'Written · not saved yet' : 'Chapter ' + roman(shown.index) + ' · just written and saved') + '</p>' +
          '<h3 class="foggie-ms-title">' + esc(ch.title) + '</h3>' + (ch.summary ? '<div class="foggie-ms-pitch">' + para(ch.summary) + '</div>' : '') +
          (ch.dmNotes ? '<details class="foggie-sec-dm"><summary>Chapter DM notes</summary>' + para(ch.dmNotes) + '</details>' : '') +
          sectionsHtml(ch.sections) + '</article>' +
          (uns ? '' : '<label class="foggie-field"><span>Note for a redo <span class="foggie-fine">(optional)</span></span><input class="form-control-dark" name="redoNote" maxlength="500" placeholder="e.g. Shorter, and the mayor should be openly hostile"></label>');
      } else {
        var nc = S.plan.chapters[Math.min(done, n - 1)];
        body = done >= n ? '<p class="foggie-fine">Every chapter of the plan is in the adventure.</p>' :
          '<div class="foggie-up-next"><p class="foggie-kicker">Up next</p><h3 class="foggie-ms-title">' + esc(nc.title) + '</h3>' + (nc.summary ? para(nc.summary) : '') + '</div>';
      }
      // Step 2 not done yet (an adventure from before it existed, or a failed proposal): offer it, or skipping it.
      var castOpen = !shown && !uns && done < n && !castDone();
      var draft = castOpen ? readJson(castKey()) : null;
      var castLine = castDone() && castStatus() === 'approved' ? '<p class="foggie-fine foggie-cast-note">Characters and places: ' + castCount() + ', sent with every chapter.</p>' : '';
      if (castOpen) {
        body = '<div class="foggie-resume foggie-cast-offer"><div><p class="foggie-resume-title">Characters and places' + (draft ? ': a proposal is waiting for you' : ' aren\'t set yet') + '</p>' +
          '<p>' + (draft ? 'Review the list Foggie proposed, then approve it or skip it.' : 'Foggie can propose the important characters and places from the plan, so every chapter uses the same names. Or skip it and write from the plan alone.') + '</p></div></div>' + body;
      }
      p.work.innerHTML = '<div class="foggie-build">' + head + steps + castLine + body + '</div>';
      var more = done < n;
      if (castOpen) {
        p.foot('<button type="button" class="btn btn-ghost" data-fa="stop">Stop here</button>' +
          '<span class="foggie-foot-end"><button type="button" class="btn btn-secondary" data-fa="cast-skip">Skip this step</button>' +
          (draft ? '<button type="button" class="btn btn-primary" data-fa="cast-review">Review characters and places</button>' : '<button type="button" class="btn btn-primary" data-fa="cast-propose">Propose characters and places</button>') + '</span>');
      } else if (uns) {
        p.foot('<button type="button" class="btn btn-ghost" data-fa="discard-unsaved">Discard it</button><span class="foggie-foot-end"><button type="button" class="btn btn-primary" data-fa="save-again">Save the chapter again</button></span>');
      } else if (shown) {
        p.foot('<button type="button" class="btn btn-ghost" data-fa="stop">' + (more ? 'Stop here' : 'Close') + '</button>' +
          '<span class="foggie-foot-end"><button type="button" class="btn btn-secondary" data-fa="redo">Redo this chapter</button>' +
          (more ? '<button type="button" class="btn btn-primary" data-fa="next">Next chapter</button>' : '<button type="button" class="btn btn-primary" data-fa="finish">Finish</button>') + '</span>');
      } else {
        p.foot((more ? '<button type="button" class="btn btn-ghost" data-fa="stop">Stop here</button>' : '') +
          '<span class="foggie-foot-end">' + (more ? '<button type="button" class="btn btn-primary" data-fa="next">Write chapter ' + (done + 1) + ' of ' + n + '</button>' : '<button type="button" class="btn btn-primary" data-fa="finish">Finish</button>') + '</span>');
      }
      p.scrollTop();
    }
    async function stop() {
      S.taskId = null; // a stopped build is over: continuing later is a new task
      p.busy('Saving where you stopped…');
      var res = await S.adapter.commit(function (a) { var f = a.content.foggie; if (f && f.status !== 'done') f.status = 'paused'; if (f) delete f.taskId; });
      p.busy(null);
      if (!res.ok) { p.alert(res.message || 'Couldn\'t save that.'); return; }
      await refresh();
      if (opts.onChanged) opts.onChanged(adventureId());
      drawStopped();
    }
    function drawStopped() {
      S.view = 'stopped';
      var n = total(), done = nextIndex(), rest = S.plan.chapters.slice(done);
      var inEditor = !!opts.adapter;
      p.work.innerHTML = '<div class="foggie-done" role="status"><p class="foggie-kicker">Paused</p><h3 class="foggie-ms-title">' + esc(S.adv.title) + '</h3>' +
        '<p>' + done + ' of ' + n + ' chapters are written and saved. The plan is kept with the adventure: open <strong>Edit with Foggie</strong> from the adventure or its card to continue.</p></div>' +
        (rest.length ? '<div class="foggie-rest"><p class="foggie-kicker">Still to write</p><ol class="foggie-toc" start="' + (done + 1) + '">' + rest.map(function (c, k) {
          return '<li class="foggie-toc-ch"><span class="foggie-toc-num" aria-hidden="true">' + roman(done + k) + '</span><div class="foggie-toc-body"><h4>' + esc(c.title) + '</h4>' + (c.summary ? '<p class="foggie-toc-sum">' + esc(c.summary) + '</p>' : '') + '</div></li>';
        }).join('') + '</ol><p class="foggie-fine">“Add them as outlines” puts these chapters into the adventure with their summaries and planned sections, for you to write yourself. Foggie won\'t continue the plan after that.</p></div>' : '');
      p.foot('<button type="button" class="btn btn-ghost" data-fa="resume">Continue writing</button>' +
        '<span class="foggie-foot-end">' + (rest.length ? '<button type="button" class="btn btn-secondary" data-fa="outline-rest">Add them as outlines</button>' : '') +
        (inEditor ? '<button type="button" class="btn btn-primary" data-foggie="close">Back to the editor</button>' : '<button type="button" class="btn btn-primary" data-fa="open">Open the adventure</button>') + '</span>');
    }
    async function outlineRest() {
      p.busy('Adding the remaining chapters as outlines…');
      var res = await S.adapter.commit(function (a) {
        var f = a.content.foggie;
        if (!f) return 'There is no plan to finish.';
        for (var i = f.next; i < f.plan.chapters.length; i++) {
          var pc = f.plan.chapters[i];
          if (pc.chapterId && chapterIndex(a, pc.chapterId) >= 0) continue;
          if (a.content.chapters.length >= M().LIMITS.chapters) return 'This adventure already has the most chapters it can hold.';
          var ch = M().newChapter(pc.title);
          ch.summary = pc.summary; ch.dmNotes = pc.dmNotes;
          ch.sections = pc.sections.map(function (s) { var sec = toModelSection({ kind: s.kind, title: s.title }); sec.dmNotes = s.summary ? 'Planned: ' + s.summary : ''; return sec; });
          a.content.chapters.push(ch);
          pc.chapterId = ch.id;
        }
        f.next = f.plan.chapters.length;
        f.status = 'done';
        delete f.taskId;
      });
      p.busy(null);
      if (!res.ok) { p.alert(res.message || 'Couldn\'t add them.'); return; }
      await refresh();
      if (opts.onChanged) opts.onChanged(adventureId());
      drawDone(true);
    }
    function drawDone(outlined) {
      S.view = 'done';
      S.taskId = null;
      var inEditor = !!opts.adapter;
      p.work.innerHTML = '<div class="foggie-done" role="status"><p class="foggie-kicker">Done</p><h3 class="foggie-ms-title">' + esc(S.adv.title) + '</h3>' +
        '<p>' + (outlined ? 'The written chapters and the outlines of the rest are in the adventure.' : 'All ' + total() + ' chapters of the plan are written and saved in the adventure.') + ' Edit anything in the editor, or ask Foggie for changes with <strong>Edit with Foggie</strong>.</p></div>';
      p.foot(inEditor ? '<span class="foggie-foot-end"><button type="button" class="btn btn-secondary" data-fa="to-edit">Ask for changes</button><button type="button" class="btn btn-primary" data-foggie="close">Back to the editor</button></span>'
        : (mode === 'create' ? '<button type="button" class="btn btn-ghost" data-fa="new">Write another</button>' : '') + '<span class="foggie-foot-end"><button type="button" class="btn btn-primary" data-fa="open">Open the adventure</button></span>');
    }
    async function finish() {
      if (S.adv && S.adv.content.foggie && S.adv.content.foggie.status !== 'done') {
        var res = await S.adapter.commit(function (a) { if (a.content.foggie) { a.content.foggie.status = 'done'; delete a.content.foggie.taskId; } });
        if (res.ok) await refresh();
      }
      drawDone(false);
    }

    // =============================================================================================================
    // 4. Edit an existing adventure
    // =============================================================================================================
    async function loadEdit() {
      p.alert(null);
      p.busy('Reading the adventure…');
      var got = await S.adapter.get();
      p.busy(null);
      if (!got.ok) { p.work.innerHTML = '<div class="foggie-empty"><p class="foggie-empty-title">The adventure couldn\'t be opened.</p><p>' + esc(got.message || '') + '</p></div>'; p.foot('<span class="foggie-foot-end"><button type="button" class="btn btn-secondary" data-fa="to-edit">Try again</button></span>'); return; }
      S.adv = got.adventure;
      var f = S.adv.content.foggie;
      if (f && f.threadId && !S.threadId) S.threadId = f.threadId;
      if (f && f.taskId && f.status === 'building' && !S.taskId) S.taskId = f.taskId; // the build a reload interrupted
      if (f && f.plan) S.plan = clone(f.plan);
      setProgress(S.adv);
      var focus = opts.focus ? opts.focus() : '';
      if (focus && chapterIndex(S.adv, focus) >= 0) S.edit.focus = focus;
      if (!S.edit.focus || chapterIndex(S.adv, S.edit.focus) < 0) S.edit.focus = S.adv.content.chapters.length ? S.adv.content.chapters[0].id : '';
      if (opts.resume && !S.resumed && unfinished()) { S.resumed = true; S.last = null; drawBuild(); return; }
      drawEdit();
    }
    function unfinished() { var f = S.adv && S.adv.content.foggie; return !!(f && f.status !== 'done' && f.plan.chapters.length && f.next < f.plan.chapters.length); }
    function drawEdit() {
      S.view = 'edit';
      var a = S.adv, chs = a.content.chapters, f = a.content.foggie, e = S.edit;
      var ci = chapterIndex(a, e.focus), c = chs[ci];
      if (!c) e.what = 'add';
      var secs = c ? c.sections : [];
      if (e.what === 'section' && !secs.length) e.what = 'chapter';
      if (e.what === 'section' && !secs.some(function (s) { return s.id === e.section; })) e.section = secs[0].id;
      var hist = (f && f.history) || [];
      p.work.innerHTML =
        (unfinished() ? '<div class="foggie-resume"><div><p class="foggie-resume-title">Foggie\'s plan: ' + f.next + ' of ' + f.plan.chapters.length + ' chapters written</p><p>Next: chapter ' + (f.next + 1) + ', “' + esc(f.plan.chapters[f.next].title) + '”.</p></div>' +
          '<button type="button" class="btn btn-secondary btn-sm" data-fa="resume">Continue the plan</button></div>' : '') +
        (S.undo ? '<p class="foggie-applied" role="status"><span>Applied: ' + esc(S.undo.label) + '</span> <button type="button" class="link-btn" data-fa="undo">Undo</button></p>' : '') +
        '<form class="foggie-edit" novalidate>' +
          (chs.length ? '<label class="foggie-field"><span>Chapter in focus</span><select class="form-control-dark" name="focus">' + chs.map(function (x, i) { return '<option value="' + esc(x.id) + '"' + (x.id === e.focus ? ' selected' : '') + '>' + (i + 1) + '. ' + esc(x.title) + '</option>'; }).join('') + '</select>' +
            (c && c.summary ? '<small>' + esc(oneLine(c.summary, 220)) + '</small>' : '') + '</label>' +
            '<fieldset class="foggie-field"><legend>What should change?</legend><div class="foggie-seg foggie-seg--wrap">' +
              [['chapter', 'Rewrite the chapter'], ['section', 'One section'], ['add', 'Add a chapter after it']].map(function (o) {
                return '<label class="foggie-seg-opt"><input type="radio" name="what" value="' + o[0] + '"' + (o[0] === e.what ? ' checked' : '') + (o[0] === 'section' && !secs.length ? ' disabled' : '') + '><span>' + o[1] + '</span></label>';
              }).join('') + '</div></fieldset>' +
            (e.what === 'section' ? '<label class="foggie-field"><span>Section</span><select class="form-control-dark" name="section">' + secs.map(function (s) { return '<option value="' + esc(s.id) + '"' + (s.id === e.section ? ' selected' : '') + '>' + esc(kindLabel(s.kind)) + ': ' + esc(s.title) + '</option>'; }).join('') + '</select></label>' : '')
            : '<div class="foggie-empty"><p class="foggie-empty-title">No chapters yet</p><p>Ask Foggie for a first chapter below, or write one in the editor.</p></div>') +
          '<label class="foggie-field"><span>Your request</span><textarea class="form-control-dark" name="request" rows="4" maxlength="1800" placeholder="' + esc(e.what === 'add' ? 'e.g. A tense negotiation with the smugglers before the party reaches the chapel.' : e.what === 'section' ? 'e.g. Make the mayor openly hostile, and give her a reason to lie.' : 'e.g. Make it darker: the villagers are hiding the drowned.') + '">' + esc(e.request) + '</textarea>' +
          '<small>Foggie reads the adventure\'s outline and ' + (e.what === 'section' ? 'this section' : 'this chapter') + ' in full' + (castCount() ? ', plus the adventure\'s ' + castCount() + ' characters and places' : '') + '. You see the proposal before anything changes.</small></label>' +
        '</form>' +
        (hist.length ? '<details class="foggie-history"><summary>Earlier versions kept (' + hist.length + ')</summary><ul>' + hist.slice().reverse().map(function (h, k) {
          var idx = hist.length - 1 - k;
          return '<li><div><strong>' + esc(h.chapter.title) + '</strong><small>' + esc(h.label) + (h.at ? ' · ' + esc(new Date(h.at).toLocaleString()) : '') + '</small></div>' +
            '<button type="button" class="btn btn-secondary btn-sm" data-fa="restore" data-h="' + idx + '">Restore</button></li>';
        }).join('') + '</ul><p class="foggie-fine">Restoring puts that version back; the current one is kept here in its place.</p></details>' : '');
      p.foot('<span class="foggie-foot-end"><button type="button" class="btn btn-primary" data-fa="ask">' + (e.what === 'add' ? (chs.length ? 'Ask Foggie for the chapter' : 'Ask Foggie for a first chapter') : 'Ask Foggie') + '</button></span>');
    }
    function readEdit() {
      var w = p.work;
      var fo = w.querySelector('[name=focus]'), wh = w.querySelector('[name=what]:checked'), se = w.querySelector('[name=section]'), rq = w.querySelector('[name=request]');
      if (fo) S.edit.focus = fo.value;
      if (wh) S.edit.what = wh.value;
      if (se) S.edit.section = se.value;
      if (rq) S.edit.request = rq.value;
    }
    async function ask() {
      readEdit();
      var e = S.edit, req = e.request.trim();
      if (req.length < 3) { p.alert('Tell Foggie what to change.'); var t = p.work.querySelector('[name=request]'); if (t) t.focus(); return; }
      p.alert(null);
      if (S.adapter.flush) { p.busy('Saving your latest edits first…'); await S.adapter.flush(); }
      var got = await S.adapter.get();
      if (got.ok) S.adv = got.adventure;
      var a = S.adv, ci = chapterIndex(a, e.focus), c = a.content.chapters[ci], r;
      if (e.what === 'section' && c) {
        var sec = c.sections.filter(function (s) { return s.id === e.section; })[0];
        if (!sec) { p.busy(null); p.alert('That section isn\'t in the chapter any more.'); drawEdit(); return; }
        p.busy('Foggie is reworking “' + sec.title + '”…');
        var cs = castText(a, planIndexOf(a, c.id));
        r = await step('section', { how: 'rewrite', section: (cs ? cs + '\n\n' : '') + 'In chapter "' + c.title + '" of "' + a.title + '":\n' + sectionText(sec, 11000 - cs.length), instruction: req });
        if (!r.ok) { p.fail(r); return; }
        if (!r.result) { p.busy(null); p.alert('Foggie answered without a new version. Try again.'); return; }
        S.proposal = { what: 'section', chapterId: c.id, sectionId: sec.id, request: req, section: toModelSection(r.result) };
      } else if (e.what === 'add' || !c) {
        p.busy('Foggie is writing the new chapter…');
        r = await step('chapter', { chapter: insertBrief(a, ci), instruction: req });
        if (!r.ok) { p.fail(r); return; }
        if (!r.result || !(r.result.sections || []).length) { p.busy(null); p.alert('Foggie answered without the chapter. Try again.'); return; }
        S.proposal = { what: 'add', afterId: c ? c.id : '', request: req, chapter: toModelChapter(r.result) };
      } else {
        p.busy('Foggie is rewriting “' + c.title + '”…');
        r = await step('chapter', { how: 'rewrite', chapter: chapterSource(a, ci, REWRITE_MAX), instruction: req });
        // An older server that refuses the long text: once more, trimmed to the old limit (never for limits or plans).
        if (!r.ok && tooLong(r)) r = await step('chapter', { how: 'rewrite', chapter: chapterSource(a, ci, BRIEF_MAX), instruction: req });
        if (!r.ok) { p.fail(r); return; }
        if (!r.result || !(r.result.sections || []).length) { p.busy(null); p.alert('Foggie answered without the chapter. Try again.'); return; }
        S.proposal = { what: 'chapter', chapterId: c.id, request: req, chapter: toModelChapter(r.result) };
      }
      p.busy(null);
      drawProposal();
      remainingNote(r);
    }
    function drawProposal() {
      S.view = 'proposal';
      var pr = S.proposal, a = S.adv, h = '<div class="foggie-proposal"><p class="foggie-kicker">Proposal · nothing has changed yet</p><p class="foggie-asked">You asked: “' + esc(oneLine(pr.request, 300)) + '”</p>';
      if (pr.what === 'section') {
        var c = a.content.chapters[chapterIndex(a, pr.chapterId)], old = c && c.sections.filter(function (s) { return s.id === pr.sectionId; })[0];
        if (!old) { S.proposal = null; p.alert('That section isn\'t in the adventure any more.'); drawEdit(); return; }
        var n = pr.section;
        h += '<h3 class="foggie-ms-title">' + esc(n.title) + '</h3><p class="foggie-fine">' + esc(kindLabel(n.kind)) + ' in “' + esc(c.title) + '”</p>' +
          '<div class="foggie-diff"><div class="foggie-diff-col is-new"><p class="foggie-diff-h">Proposed</p>' + (para(n.playerText) || '<p class="foggie-fine">No read-aloud text.</p>') + (n.dmNotes ? '<details class="foggie-sec-dm" open><summary>DM notes</summary>' + para(n.dmNotes) + '</details>' : '') + '</div>' +
          '<div class="foggie-diff-col is-old"><p class="foggie-diff-h">Now</p>' + (para(old.playerText) || '<p class="foggie-fine">No read-aloud text.</p>') + (old.dmNotes ? '<details class="foggie-sec-dm"><summary>DM notes</summary>' + para(old.dmNotes) + '</details>' : '') + '</div></div>';
      } else if (pr.what === 'add') {
        var at = pr.afterId ? chapterIndex(a, pr.afterId) : -1, ch = pr.chapter;
        h += '<h3 class="foggie-ms-title">' + esc(ch.title) + '</h3><p class="foggie-fine">A new chapter ' + (at + 2) + (at >= 0 ? ', after “' + esc(a.content.chapters[at].title) + '”' : '') + (a.content.chapters[at + 1] ? ' and before “' + esc(a.content.chapters[at + 1].title) + '”' : '') + '.</p>' +
          (ch.summary ? '<div class="foggie-ms-pitch">' + para(ch.summary) + '</div>' : '') +
          '<ol class="foggie-prop-secs">' + ch.sections.map(function (s, i) { return propSec(s, null, i, 'New'); }).join('') + '</ol>';
      } else {
        var oc = a.content.chapters[chapterIndex(a, pr.chapterId)];
        if (!oc) { S.proposal = null; p.alert('That chapter isn\'t in the adventure any more.'); drawEdit(); return; }
        var nc = pr.chapter, m = matchSections(oc.sections, nc.sections);
        var headChanged = nc.title !== oc.title || nc.summary !== oc.summary;
        h += '<h3 class="foggie-ms-title">' + esc(nc.title) + '</h3>' +
          (headChanged ? '<label class="foggie-keep"><input type="checkbox" data-pick="head" checked> Use the new title and summary</label>' +
            '<div class="foggie-diff"><div class="foggie-diff-col is-new"><p class="foggie-diff-h">Proposed</p><p><strong>' + esc(nc.title) + '</strong></p>' + para(nc.summary) + '</div>' +
            '<div class="foggie-diff-col is-old"><p class="foggie-diff-h">Now</p><p><strong>' + esc(oc.title) + '</strong></p>' + para(oc.summary) + '</div></div>' : '') +
          '<ol class="foggie-prop-secs">' + m.pairs.map(function (pp, i) { return propSec(pp.n, pp.o, i, pp.o ? 'Changed' : 'New'); }).join('') +
          m.left.map(function (o) {
            return '<li class="foggie-prop-sec is-left"><label class="foggie-keep"><input type="checkbox" data-pick="r' + esc(o.id) + '"> <span class="foggie-tag">Not in the proposal</span> <strong>' + esc(o.title) + '</strong> <small>' + esc(kindLabel(o.kind)) + '</small></label>' +
              '<p class="foggie-fine">Kept as it is unless you tick it to remove it.</p></li>';
          }).join('') + '</ol>';
      }
      h += '<p class="foggie-fine">Untick anything you don\'t want. Kept sections keep their images, encounters and assets. ' + (pr.what === 'add' ? 'You can undo the new chapter right after applying it.' : 'The current version is saved under “Earlier versions”, so you can restore it later.') + '</p></div>';
      p.work.innerHTML = h;
      p.foot('<button type="button" class="btn btn-ghost" data-fa="discard">Discard</button><span class="foggie-foot-end"><button type="button" class="btn btn-secondary" data-fa="ask-again">Ask again</button><button type="button" class="btn btn-primary" data-fa="apply">Apply the changes</button></span>');
      p.scrollTop();
    }
    function propSec(n, o, i, tag) {
      return '<li class="foggie-prop-sec is-' + tag.toLowerCase() + '"><label class="foggie-keep"><input type="checkbox" data-pick="s' + i + '" checked> <span class="foggie-tag">' + tag + '</span> <strong>' + esc(n.title) + '</strong> <small>' + esc(kindLabel(n.kind)) + '</small></label>' +
        (n.playerText ? '<div class="foggie-sec-text">' + para(n.playerText) + '</div>' : '') +
        (n.dmNotes ? '<details class="foggie-sec-dm"><summary>DM notes</summary>' + para(n.dmNotes) + '</details>' : '') +
        (o ? '<details class="foggie-prop-old"><summary>Current text of “' + esc(o.title) + '”</summary>' + (para(o.playerText) || '<p class="foggie-fine">No read-aloud text.</p>') + (o.dmNotes ? '<p class="foggie-diff-h">DM notes</p>' + para(o.dmNotes) : '') + '</details>' : '') + '</li>';
    }
    function picks() {
      var out = {};
      p.work.querySelectorAll('[data-pick]').forEach(function (cb) { out[cb.getAttribute('data-pick')] = cb.checked; });
      if (!('head' in out)) out.head = true;
      return out;
    }
    async function apply() {
      var pr = S.proposal, pk = picks(), undo = null, label = oneLine(pr.request, 80);
      p.alert(null);
      p.busy('Applying the changes…');
      var res = await S.adapter.commit(function (a) {
        var f = a.content.foggie || (a.content.foggie = { threadId: S.threadId, status: 'done', next: 0, plan: { title: a.title, chapters: [] }, history: [] });
        if (S.threadId) f.threadId = S.threadId;
        var list = a.content.chapters;
        if (pr.what === 'add') {
          if (list.length >= M().LIMITS.chapters) return 'This adventure already has the most chapters it can hold.';
          var ch = clone(pr.chapter);
          ch.sections = ch.sections.filter(function (s, i) { return pk['s' + i] !== false; });
          var at = pr.afterId ? chapterIndex(a, pr.afterId) : -1;
          if (pr.afterId && at < 0) return 'The chapter it was meant to follow isn\'t in the adventure any more.';
          list.splice(at + 1, 0, ch);
          undo = { type: 'remove', id: ch.id, label: 'new chapter “' + ch.title + '”' };
          return;
        }
        var ci = chapterIndex(a, pr.chapterId);
        if (ci < 0) return 'That chapter isn\'t in the adventure any more.';
        var old = clone(list[ci]);
        if (pr.what === 'section') {
          var si = list[ci].sections.findIndex(function (s) { return s.id === pr.sectionId; });
          if (si < 0) return 'That section isn\'t in the adventure any more.';
          var cur = list[ci].sections[si], n = pr.section;
          list[ci].sections[si] = Object.assign({}, cur, { kind: n.kind, title: n.title, playerText: n.playerText, dmNotes: n.dmNotes, fields: Object.assign({}, cur.kind === n.kind ? cur.fields : {}, n.fields) });
          pushHistory(f, old, 'Before “' + label + '” (section “' + cur.title + '”)');
          undo = { type: 'chapter', chapter: old, label: '“' + label + '” on “' + cur.title + '”' };
        } else {
          list[ci] = mergeChapter(list[ci], pr.chapter, pk);
          pushHistory(f, old, 'Before “' + label + '”');
          undo = { type: 'chapter', chapter: old, label: '“' + label + '” on “' + old.title + '”' };
        }
      });
      p.busy(null);
      if (!res.ok) { p.alert(res.message || 'The changes couldn\'t be applied.'); return; }
      S.undo = undo; S.proposal = null; S.edit.request = '';
      if (undo.type === 'remove') S.edit.focus = undo.id;
      if (opts.onChanged) opts.onChanged(adventureId());
      await refresh();
      drawEdit();
      p.note('Applied and saved.');
    }
    async function doUndo() {
      var u = S.undo;
      if (!u) return;
      p.busy('Undoing…');
      var res = await S.adapter.commit(function (a) {
        if (u.type === 'remove') { a.content.chapters = a.content.chapters.filter(function (c) { return c.id !== u.id; }); return; }
        var ci = chapterIndex(a, u.chapter.id);
        if (ci >= 0) a.content.chapters[ci] = clone(u.chapter); else a.content.chapters.push(clone(u.chapter));
      });
      p.busy(null);
      if (!res.ok) { p.alert(res.message || 'Couldn\'t undo that.'); return; }
      S.undo = null;
      if (opts.onChanged) opts.onChanged(adventureId());
      await refresh();
      if (chapterIndex(S.adv, S.edit.focus) < 0) S.edit.focus = '';
      await loadEdit();
      p.note('Undone.');
    }
    async function restore(hi) {
      var f = S.adv.content.foggie, h = f && f.history[hi];
      if (!h) return;
      p.busy('Restoring the earlier version…');
      var res = await S.adapter.commit(function (a) {
        var ff = a.content.foggie, hh = ff && ff.history[hi];
        if (!hh) return 'That version isn\'t kept any more.';
        var ci = chapterIndex(a, hh.chapter.id);
        ff.history.splice(hi, 1);
        if (ci >= 0) { pushHistory(ff, a.content.chapters[ci], 'Before restoring an earlier version'); a.content.chapters[ci] = clone(hh.chapter); }
        else { if (a.content.chapters.length >= M().LIMITS.chapters) return 'This adventure already has the most chapters it can hold.'; a.content.chapters.push(clone(hh.chapter)); }
      });
      p.busy(null);
      if (!res.ok) { p.alert(res.message || 'Couldn\'t restore it.'); return; }
      S.undo = null;
      if (opts.onChanged) opts.onChanged(adventureId());
      await refresh();
      S.edit.focus = h.chapter.id;
      drawEdit();
      p.note('Restored “' + h.chapter.title + '”.');
    }

    // =============================================================================================================
    // Events
    // =============================================================================================================
    function restart() {
      S.thread = []; S.plan = null; S.prevPlan = null; S.extras = null; S.threadId = null; S.adapter = null; S.adv = null; S.last = null; S.unsaved = null;
      writeJson(draftKey(), null);
      p.alert(null); p.note(null);
      drawTalk();
      var t = p.work.querySelector('[name=msg]'); if (t) t.focus();
    }
    function onClick(e) {
      var b = e.target.closest('[data-fa]');
      if (!b || !p.el.contains(b) || b.disabled) return;
      var a = b.getAttribute('data-fa'), i = Number(b.getAttribute('data-i'));
      if (S.view === 'plan') readPlan();
      if (a === 'send') { e.preventDefault(); send(); }
      else if (a === 'plan') draftPlan('');
      else if (a === 'to-plan') { p.alert(null); drawPlan(); }
      else if (a === 'to-talk') { p.alert(null); persistDraft(); drawTalk(); }
      else if (a === 'restart') restart();
      else if (a === 'revise') {
        var rv = p.work.querySelector('[name=revise]'), txt = rv ? rv.value.trim() : '';
        if (txt.length < 3) { p.alert('Tell Foggie what to change in the plan.'); if (rv) rv.focus(); return; }
        draftPlan(txt);
      }
      else if (a === 'plan-undo') { var t = S.plan; S.plan = S.prevPlan; S.prevPlan = t; persistDraft(); drawPlan(); }
      else if (a === 'ch-up' || a === 'ch-down') { M().move(S.plan.chapters, i, a === 'ch-up' ? -1 : 1); persistDraft(); drawPlan(); var mv = p.work.querySelector('[data-fa="' + a + '"][data-i="' + Math.max(0, Math.min(total() - 1, i + (a === 'ch-up' ? -1 : 1))) + '"]'); if (mv && !mv.disabled) mv.focus(); }
      else if (a === 'ch-remove') { S.plan.chapters.splice(i, 1); persistDraft(); drawPlan(); }
      else if (a === 'ch-add') { S.plan.chapters.push({ title: 'New chapter', summary: '', dmNotes: '', sections: [], chapterId: '' }); persistDraft(); drawPlan(); var nt = p.work.querySelector('[data-pc=title][data-i="' + (total() - 1) + '"]'); if (nt) { nt.focus(); nt.select(); } }
      else if (a === 'approve') approve();
      else if (a === 'cast-propose') proposeCast('');
      else if (a === 'cast-review') { S.cast = readJson(castKey()); if (S.cast) drawCast(); else proposeCast(''); }
      else if (a === 'cast-again') { readCast(); var cn = p.work.querySelector('[name=castNote]'); proposeCast(cn ? cn.value.trim() : ''); }
      else if (a === 'cast-approve') approveCast();
      else if (a === 'cast-skip') skipCast();
      else if (a === 'cc-remove' || a === 'cp-remove') { readCast(); S.cast[a === 'cc-remove' ? 'characters' : 'places'].splice(i, 1); writeJson(castKey(), S.cast); drawCast(); }
      else if (a === 'cc-add' || a === 'cp-add') {
        readCast();
        if (a === 'cc-add') S.cast.characters.push({ name: '', role: '', motive: '', secret: '', description: '' }); else S.cast.places.push({ name: '', what: '', chapters: [] });
        writeJson(castKey(), S.cast); drawCast();
        var nf = p.work.querySelectorAll(a === 'cc-add' ? '[data-cc=name]' : '[data-cp=name]'); if (nf.length) nf[nf.length - 1].focus();
      }
      else if (a === 'next') { S.last = null; writeChapter(nextIndex(), '', false); }
      else if (a === 'redo') { var note = p.work.querySelector('[name=redoNote]'); writeChapter(S.last.index, note ? note.value.trim() : '', true); }
      else if (a === 'save-again') { var u = S.unsaved; saveChapter(u.index, u.chapter, u.redo); }
      else if (a === 'discard-unsaved') { S.unsaved = null; p.alert(null); drawBuild(); }
      else if (a === 'stop') { if (nextIndex() >= total()) finish(); else stop(); }
      else if (a === 'finish') finish();
      else if (a === 'resume') { p.alert(null); p.note(null); S.last = null; S.undo = null; drawBuild(); }
      else if (a === 'outline-rest') outlineRest();
      else if (a === 'to-edit') { S.proposal = null; loadEdit(); }
      else if (a === 'ask' || a === 'ask-again') ask();
      else if (a === 'discard') { S.proposal = null; p.alert(null); drawEdit(); }
      else if (a === 'apply') apply();
      else if (a === 'undo') doUndo();
      else if (a === 'restore') restore(Number(b.getAttribute('data-h')));
      else if (a === 'new') restart();
      else if (a === 'open') { var id = adventureId(); p.close(); if (id && opts.navigate) opts.navigate('#adventures/' + encodeURIComponent(id)); }
    }
    function onSubmit(e) { e.preventDefault(); if (S.view === 'talk') send(); else if (S.view === 'edit') ask(); }
    function onKey(e) {
      if (e.target.name === 'msg' && e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); send(); }
    }
    function onInput(e) {
      if (S.view === 'talk') readBasics();
      else if (S.view === 'plan') { readPlan(); persistSoon(); }
      else if (S.view === 'cast') { readCast(); writeJson(castKey(), S.cast); }
    }
    function onChange(e) {
      if (S.view !== 'edit') return;
      var n = e.target.name;
      if (n === 'focus' || n === 'what' || n === 'section') { readEdit(); drawEdit(); var el = p.work.querySelector('[name="' + n + '"]' + (n === 'what' ? ':checked' : '')); if (el) el.focus(); }
    }
    var persistTimer = null;
    function persistSoon() { clearTimeout(persistTimer); persistTimer = setTimeout(persistDraft, 400); }

    var isEdit = mode === 'edit';
    p = FP.panel({
      root: root, variant: 'adventures', navigate: opts.navigate,
      eyebrow: isEdit ? 'Foggie · adventure editing' : 'Foggie · adventure writing',
      title: isEdit ? 'Edit with Foggie' : 'Write with Foggie',
      lead: isEdit ? 'Ask for a change to a chapter or section, or a new chapter. Foggie proposes it; nothing changes until you apply it.'
        : 'In steps: talk the idea through and approve a plan, then the main characters and places, then Foggie writes the adventure chapter by chapter while you review each one.',
      ready: function () {
        if (isEdit) { loadEdit(); return; }
        var d = readJson(draftKey());
        if (d && (d.thread && d.thread.length || d.plan)) {
          S.threadId = d.threadId || null; S.thread = d.thread || []; S.basics = Object.assign(S.basics, d.basics || {}); S.plan = d.plan || null; S.prevPlan = d.prevPlan || null; S.extras = d.extras || null;
          if (d.view === 'plan' && S.plan) drawPlan(); else drawTalk();
          p.note('Picked up where you left off. “Start over” clears it.');
        } else drawTalk();
      },
    });
    p.el.addEventListener('click', onClick);
    p.el.addEventListener('submit', onSubmit);
    p.el.addEventListener('keydown', onKey);
    p.el.addEventListener('input', onInput);
    p.el.addEventListener('change', onChange);

    // Opening again refreshes what the drawer shows from the adventure (the editor may have changed it meanwhile).
    var openPanel = p.open;
    p.open = function (from) {
      openPanel(from);
      if (isEdit && S.adv && (S.view === 'edit')) loadEdit();
    };
    return p;
  }

  global.FogFoggie = global.FogFoggie || {};
  global.FogFoggie.adventures = function (root, opts) { return mount(root, opts, 'create'); };
  global.FogFoggie.adventureEdit = function (root, opts) { return mount(root, opts, 'edit'); };
  global.FogFoggie.adventureProgress = progressAll;
  global.FogFoggie.adventureKit = { toModelChapter: toModelChapter, toModelSection: toModelSection, mapFields: mapFields, planFromOutline: planFromOutline, chapterBrief: chapterBrief, castText: castText, castBrief: castBrief, parseCast: parseCast, castAssets: castAssets, BRIEF_MAX: BRIEF_MAX, REWRITE_MAX: REWRITE_MAX, chapterSource: chapterSource, insertBrief: insertBrief, matchSections: matchSections, mergeChapter: mergeChapter };
})(window);
