/**
 * Adventure data model (no UI code). An adventure is structured data, never one big HTML string:
 *
 *   { id, title, description, coverImage, genre, theme, levelMin, levelMax, playtime, status, notes,
 *     content: { schema: 1, chapters: [ { id, title, summary, dmNotes,
 *                                         images: [...], sections: [ { id, kind, title, playerText, dmNotes, fields: {}, images: [...] } ] } ] },
 *     version, createdAt, updatedAt }
 *
 * Text is plain text (line breaks kept). "playerText" is what the players hear or see; "dmNotes" is private.
 * Section kinds add a few labelled fields of their own (for example an NPC's motivation or an encounter's creatures).
 *
 * Images (chapters and sections): [ { id, path, caption, handout } ] — path points into the private "content-images"
 * bucket (see JS/Dashboard/content-images.js); handout = may be shown to the players in the reader's Player view.
 *
 * Assets (content.assets): the things an adventure carries besides its text, kept apart so they can be reused and,
 * later, printed as the book's appendix:
 *   [ { id, type: npc|portrait|map|location|monster|item|spell|handout, title, summary, dmNotes, fields: {},
 *       images: [...], link: { chapterId, sectionId? } | null, ref: { source: srd|homebrew|other, name } | null,
 *       printable, playerVisible, origin: manual|foggy, createdAt } ]
 *   summary is what players may see (when playerVisible), dmNotes is private. ref names a stat block in Monsters & Spells
 *   (SRD 5.2.1 or your homebrew) instead of copying it. origin "foggy" marks content saved from Foggy.
 * Encounters (content.encounters, in play order): [ { id, name, intro (read aloud, may be shared), description (DM), difficulty,
 *   monsters: [ { ref (Monsters & Spells key), name, count } ], npcs: [names], mapAssetId (a map asset), musicRef ('rec:<id>'),
 *   rewards, dmNotes, triggers, chapterId, sectionId, autoMode: manual|assist|auto } ] — monsters are REFERENCES to stat blocks
 *   (never copied); starting one prepares Combat (JS/Campaign/encounter-launcher.js).
 * Music plan (content.musicCues): [ { id, moment, when: start|change|stop|sfx, ref: 'rec:<catalog id>' | '', chapterId, sectionId,
 *   keywords: [..], note } ] — a cue sheet (made with Foggy or by hand); refs point at the licensed music catalog only.
 * Book layout (content.book): { pageSize: letter|a4, appendix: bool, includeHandouts: bool } — used by Export PDF
 *   (adventure-pdf.js): the default paper, the appendix of unplaced assets and handouts as separate pages.
 * Foggie's work (content.foggie, only present when Foggie helped; JS/Dashboard/foggy/foggie-adventures.js):
 *   { threadId, status: building|paused|done, next, plan: { title, pitch, levelMin, levelMax, genre, theme,
 *       chapters: [ { title, summary, dmNotes, sections: [ { kind, title, summary } ], chapterId } ] },
 *     history: [ { at, label, chapter } ], cast: { status: pending|approved|skipped, assetIds, uses: { assetId: [plan chapter
 *     indexes] } } | null } — the approved plan and how far the chapter-by-chapter writing got (so it can
 *   be resumed), and the last few chapter versions Foggie's approved changes replaced (so earlier text stays recoverable).
 */
(function (global) {
  'use strict';

  var IMAGE_PATH = /^[\w-]{1,64}\/adventures\/[\w-]{1,64}\/[\w-]{1,64}\.(jpg|png|webp)$/;
  var LIMITS = { images: 12, caption: 200, title: 100, description: 1000, genre: 40, theme: 80, playtime: 40, notes: 20000, chapterTitle: 100, sectionTitle: 120, text: 50000, field: 4000, chapters: 100, sections: 200, assets: 200, assetImages: 4, summary: 4000 };
  var STATUSES = ['draft', 'ready', 'archived'];
  var STATUS_LABEL = { draft: 'Draft', ready: 'Ready', archived: 'Archived' };
  var GENRES = ['Classic fantasy', 'Dungeon crawl', 'Wilderness & exploration', 'Mystery & investigation', 'Horror', 'Intrigue & politics', 'Heist', 'War & battle', 'Sea & travel', 'Comedy', 'One-shot', 'Other'];

  var KINDS = {
    scene: { label: 'Scene', icon: '✦', hint: 'A moment the players experience.', fields: [] },
    location: { label: 'Location', icon: '⌂', hint: 'A place the players can visit.', fields: [
      { key: 'features', label: 'Notable features', multiline: true, placeholder: 'Exits, hazards, light, what stands out…' },
    ] },
    npc: { label: 'NPC', icon: '☺', hint: 'A character the players meet.', fields: [
      { key: 'role', label: 'Role', placeholder: 'Innkeeper, cult leader, rival…' },
      { key: 'appearance', label: 'Appearance', placeholder: 'What the players notice first' },
      { key: 'motivation', label: 'Wants / motivation', placeholder: 'What drives them' },
      { key: 'voice', label: 'Voice & mannerisms', placeholder: 'How to play them at the table' },
    ] },
    encounter: { label: 'Encounter', icon: '⚔', hint: 'A fight or dangerous challenge.', fields: [
      { key: 'creatures', label: 'Creatures', multiline: true, placeholder: 'e.g. 4 Goblin Warriors, 1 Goblin Boss (see Monsters & Spells)' },
      { key: 'difficulty', label: 'Difficulty', options: ['', 'Low', 'Moderate', 'High'] },
      { key: 'tactics', label: 'Terrain & tactics', multiline: true, placeholder: 'Cover, ambush, what the enemies do' },
    ] },
    object: { label: 'Important object', icon: '◆', hint: 'An item, artifact or clue object.', fields: [
      { key: 'properties', label: 'Properties', multiline: true, placeholder: 'What it does, what it is worth' },
    ] },
    hook: { label: 'Story hook', icon: '⚑', hint: 'A reason for the players to get involved.', fields: [] },
    clue: { label: 'Secret / clue', icon: '?', hint: 'Information the players can discover.', fields: [
      { key: 'reveals', label: 'What it reveals', placeholder: 'The truth behind it' },
      { key: 'foundBy', label: 'How it is found', placeholder: 'Check, location, NPC…' },
    ] },
    reward: { label: 'Reward / treasure', icon: '✪', hint: 'Treasure, items or other rewards.', fields: [
      { key: 'treasure', label: 'Treasure', multiline: true, placeholder: 'Coins, gems, magic items' },
      { key: 'milestone', label: 'Milestone / XP', placeholder: 'e.g. level up after this chapter' },
    ] },
    note: { label: 'DM note', icon: '✎', hint: 'Notes only for you.', fields: [] },
  };
  var KIND_ORDER = ['scene', 'location', 'npc', 'encounter', 'object', 'hook', 'clue', 'reward', 'note'];

  // Attached assets (the appendix of a future printable book). Field lists follow the same rules as section kinds.
  var ASSET_TYPES = {
    npc: { label: 'NPC', plural: 'NPCs', icon: '☺', hint: 'A character with a page of their own.', fields: [
      { key: 'role', label: 'Role', placeholder: 'Innkeeper, cult leader, rival…' },
      { key: 'appearance', label: 'Appearance', placeholder: 'What the players notice first' },
      { key: 'motivation', label: 'Wants / motivation', placeholder: 'What drives them' },
      { key: 'voice', label: 'Voice & mannerisms', placeholder: 'How to play them at the table' },
    ] },
    portrait: { label: 'Portrait', plural: 'Portraits', icon: '◐', hint: 'A picture of a character to show the table.', fields: [
      { key: 'subject', label: 'Who it shows', placeholder: 'Name of the character' },
    ] },
    map: { label: 'Map', plural: 'Maps', icon: '⌖', hint: 'A dungeon, town or region map.', fields: [
      { key: 'scale', label: 'Scale', placeholder: 'e.g. 1 square = 5 feet' },
      { key: 'legend', label: 'Key / legend', multiline: true, placeholder: '1. Gatehouse, 2. Courtyard…' },
    ] },
    location: { label: 'Location', plural: 'Locations', icon: '⌂', hint: 'A place described once, used in many scenes.', fields: [
      { key: 'features', label: 'Notable features', multiline: true, placeholder: 'Exits, hazards, light, what stands out…' },
    ] },
    monster: { label: 'Monster / encounter', plural: 'Monsters & encounters', icon: '⚔', hint: 'A creature or a prepared fight.', fields: [
      { key: 'creatures', label: 'Creatures', multiline: true, placeholder: 'e.g. 4 Goblin Warriors, 1 Goblin Boss' },
      { key: 'difficulty', label: 'Difficulty', options: ['', 'Low', 'Moderate', 'High'] },
      { key: 'tactics', label: 'Terrain & tactics', multiline: true, placeholder: 'Cover, ambush, what the enemies do' },
    ] },
    item: { label: 'Magic item', plural: 'Magic items', icon: '◆', hint: 'An item with rules of its own.', fields: [
      { key: 'rarity', label: 'Rarity', options: ['', 'Common', 'Uncommon', 'Rare', 'Very Rare', 'Legendary', 'Artifact'] },
      { key: 'attunement', label: 'Requires attunement', options: ['', 'No', 'Yes'] },
      { key: 'properties', label: 'What it does', multiline: true, placeholder: 'Its effect, charges, how it is used' },
    ] },
    spell: { label: 'Spell', plural: 'Spells', icon: '✶', hint: 'A spell used or found in the adventure.', fields: [
      { key: 'level', label: 'Level', options: ['', 'Cantrip', '1', '2', '3', '4', '5', '6', '7', '8', '9'] },
      { key: 'school', label: 'School', placeholder: 'e.g. Evocation' },
      { key: 'effect', label: 'Effect', multiline: true, placeholder: 'Casting time, range, what it does' },
    ] },
    handout: { label: 'Handout', plural: 'Handouts', icon: '✉', hint: 'A letter, poster or note to give the players.', fields: [] },
  };
  var ASSET_ORDER = ['npc', 'portrait', 'map', 'location', 'monster', 'item', 'spell', 'handout'];
  var REF_SOURCES = { srd: '5e 2024 Rules', homebrew: 'My homebrew', other: 'Other book' };
  var PAGE_SIZES = ['letter', 'a4'];

  function uid(prefix) {
    var r = '';
    try {
      var a = new Uint8Array(6);
      (global.crypto || globalThis.crypto).getRandomValues(a);
      r = Array.prototype.map.call(a, function (b) { return b.toString(16).padStart(2, '0'); }).join('');
    } catch (e) {
      r = Math.random().toString(16).slice(2, 14);
    }
    return prefix + Date.now().toString(36) + r;
  }

  function text(v, max) {
    return String(v == null ? '' : v).replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').slice(0, max);
  }
  function line(v, max) {
    return text(v, max).replace(/\n+/g, ' ');
  }
  function level(v) {
    var n = Number(v);
    return v === '' || v == null || !Number.isFinite(n) ? null : Math.min(20, Math.max(1, Math.round(n)));
  }

  function newSection(kind, title) {
    var k = KINDS[kind] ? kind : 'scene';
    return { id: uid('s_'), kind: k, title: line(title == null ? 'New ' + KINDS[k].label.toLowerCase() : title, LIMITS.sectionTitle), playerText: '', dmNotes: '', fields: {}, images: [] };
  }
  function newChapter(title) {
    return { id: uid('c_'), title: line(title || 'New chapter', LIMITS.chapterTitle), summary: '', dmNotes: '', images: [], sections: [] };
  }
  function newAsset(type, title, extra) {
    var t = ASSET_TYPES[type] ? type : 'npc';
    return normalizeAsset(Object.assign({ id: uid('a_'), type: t, title: title == null ? 'New ' + ASSET_TYPES[t].label.toLowerCase() : title, printable: true, createdAt: new Date().toISOString() }, extra || {}));
  }
  function newAdventure(fields) {
    return normalize(Object.assign({ title: 'Untitled adventure', status: 'draft', content: { schema: 1, chapters: [] } }, fields || {}));
  }

  function normalizeImages(list) {
    var seen = {};
    return (Array.isArray(list) ? list : []).filter(function (im) {
      if (!im || typeof im !== 'object' || typeof im.path !== 'string' || !IMAGE_PATH.test(im.path) || seen[im.path]) return false;
      seen[im.path] = true;
      return true;
    }).slice(0, LIMITS.images).map(function (im) {
      return { id: typeof im.id === 'string' && /^[\w-]{1,64}$/.test(im.id) ? im.id : uid('i_'), path: im.path, caption: line(im.caption, LIMITS.caption), handout: im.handout === true };
    });
  }
  function newImage(path, caption) {
    return normalizeImages([{ path: path, caption: caption || '' }])[0] || null;
  }
  /** Every image path used anywhere in the adventure (chapters, sections and assets). */
  function imagePaths(a) {
    var out = [];
    (a.content && a.content.chapters || []).forEach(function (c) {
      (c.images || []).forEach(function (im) { out.push(im.path); });
      (c.sections || []).forEach(function (sec) { (sec.images || []).forEach(function (im) { out.push(im.path); }); });
    });
    (a.content && a.content.assets || []).forEach(function (as) { (as.images || []).forEach(function (im) { out.push(im.path); }); });
    return out;
  }

  function normalizeFields(defs, src) {
    var fields = {};
    defs.forEach(function (f) {
      var v = src && src[f.key];
      if (v == null || v === '') return;
      fields[f.key] = f.options ? (f.options.indexOf(String(v)) >= 0 ? String(v) : '') : (f.multiline ? text(v, LIMITS.field) : line(v, LIMITS.field));
      if (!fields[f.key]) delete fields[f.key];
    });
    return fields;
  }

  /** One asset; `chapters` (normalized) lets a link to a removed chapter or section fall away. */
  function normalizeAsset(x, chapters) {
    x = x && typeof x === 'object' ? x : {};
    var type = ASSET_TYPES[x.type] ? x.type : 'npc';
    var link = null;
    if (x.link && typeof x.link === 'object' && typeof x.link.chapterId === 'string') {
      var ch = chapters ? chapters.filter(function (c) { return c.id === x.link.chapterId; })[0] : { sections: null };
      if (ch) {
        var sid = typeof x.link.sectionId === 'string' && x.link.sectionId ? x.link.sectionId : null;
        if (sid && ch.sections && !ch.sections.some(function (s) { return s.id === sid; })) sid = null;
        link = { chapterId: x.link.chapterId.slice(0, 64), sectionId: sid ? sid.slice(0, 64) : null };
      }
    }
    var ref = null;
    if (x.ref && typeof x.ref === 'object' && REF_SOURCES[x.ref.source] && line(x.ref.name, 120).trim()) ref = { source: x.ref.source, name: line(x.ref.name, 120).trim() };
    return {
      id: typeof x.id === 'string' && /^[\w-]{1,64}$/.test(x.id) ? x.id : uid('a_'),
      type: type,
      title: line(x.title, LIMITS.sectionTitle).trim() || ASSET_TYPES[type].label,
      summary: text(x.summary, LIMITS.summary),
      dmNotes: text(x.dmNotes, LIMITS.text),
      fields: normalizeFields(ASSET_TYPES[type].fields, x.fields),
      images: normalizeImages(x.images).slice(0, LIMITS.assetImages),
      link: link,
      ref: ref,
      printable: x.printable !== false,
      playerVisible: x.playerVisible === true,
      origin: x.origin === 'foggy' ? 'foggy' : 'manual',
      createdAt: typeof x.createdAt === 'string' && !isNaN(Date.parse(x.createdAt)) ? x.createdAt : null,
    };
  }
  function normalizeBook(b) {
    b = b && typeof b === 'object' ? b : {};
    return { pageSize: PAGE_SIZES.indexOf(b.pageSize) >= 0 ? b.pageSize : 'letter', appendix: b.appendix !== false, includeHandouts: b.includeHandouts !== false };
  }
  /** Assets linked to a chapter (and, when given, one of its sections). */
  function assetsFor(a, chapterId, sectionId) {
    return (a.content.assets || []).filter(function (x) { return x.link && x.link.chapterId === chapterId && (sectionId === undefined || x.link.sectionId === sectionId); });
  }

  function normalizeSection(s) {
    s = s && typeof s === 'object' ? s : {};
    var kind = KINDS[s.kind] ? s.kind : 'scene';
    var fields = normalizeFields(KINDS[kind].fields, s.fields);
    return {
      id: typeof s.id === 'string' && s.id ? s.id.slice(0, 64) : uid('s_'),
      kind: kind,
      title: line(s.title, LIMITS.sectionTitle) || KINDS[kind].label,
      playerText: text(s.playerText, LIMITS.text),
      dmNotes: text(s.dmNotes, LIMITS.text),
      fields: fields,
      images: normalizeImages(s.images),
    };
  }
  function normalizeChapter(c) {
    c = c && typeof c === 'object' ? c : {};
    return {
      id: typeof c.id === 'string' && c.id ? c.id.slice(0, 64) : uid('c_'),
      title: line(c.title, LIMITS.chapterTitle) || 'Untitled chapter',
      summary: text(c.summary, LIMITS.text),
      dmNotes: text(c.dmNotes, LIMITS.text),
      images: normalizeImages(c.images),
      sections: (Array.isArray(c.sections) ? c.sections : []).slice(0, LIMITS.sections).map(normalizeSection),
    };
  }
  var ENCOUNTER_MODES = ['manual', 'assist', 'auto'];
  function newEncounter(name) {
    return { id: uid('e_'), name: line(name || 'New encounter', 120), intro: '', description: '', difficulty: '', monsters: [], npcs: [], mapAssetId: '', musicRef: '', rewards: '', dmNotes: '', triggers: '', chapterId: '', sectionId: '', autoMode: 'manual' };
  }
  function normalizeEncounters(list, chapters, assets) {
    var seen = {};
    var secIds = {}, chIds = {}, mapIds = {};
    (chapters || []).forEach(function (c) { chIds[c.id] = 1; c.sections.forEach(function (s) { secIds[s.id] = c.id; }); });
    (assets || []).forEach(function (a) { if (a.type === 'map') mapIds[a.id] = 1; });
    return (Array.isArray(list) ? list : []).slice(0, 100).map(function (e) {
      e = e && typeof e === 'object' ? e : {};
      var id = /^[\w-]{1,64}$/.test(String(e.id || '')) && !seen[e.id] ? e.id : uid('e_');
      seen[id] = true;
      var sec = secIds[e.sectionId] ? e.sectionId : '';
      return {
        id: id, name: line(e.name, 120) || 'Encounter', intro: text(e.intro, LIMITS.field), description: text(e.description, LIMITS.field),
        difficulty: ['', 'Low', 'Moderate', 'High'].indexOf(e.difficulty) >= 0 ? e.difficulty : '',
        monsters: (Array.isArray(e.monsters) ? e.monsters : []).slice(0, 20).map(function (m) {
          m = m || {};
          return { ref: /^[\w:.-]{1,160}$/.test(String(m.ref || '')) ? m.ref : '', name: line(m.name, 100) || 'Creature', count: Math.max(1, Math.min(20, Math.round(Number(m.count) || 1))) };
        }),
        npcs: (Array.isArray(e.npcs) ? e.npcs : []).map(function (n) { return line(n, 100); }).filter(Boolean).slice(0, 20),
        mapAssetId: mapIds[e.mapAssetId] ? e.mapAssetId : '',
        musicRef: /^rec:[\w.-]{1,120}$/.test(String(e.musicRef || '')) ? e.musicRef : '',
        rewards: text(e.rewards, LIMITS.field), dmNotes: text(e.dmNotes, LIMITS.field), triggers: text(e.triggers, LIMITS.field),
        chapterId: sec ? secIds[sec] : chIds[e.chapterId] ? e.chapterId : '', sectionId: sec,
        autoMode: ENCOUNTER_MODES.indexOf(e.autoMode) >= 0 ? e.autoMode : 'manual',
      };
    });
  }
  function normalizeCues(list) {
    var seen = {};
    return (Array.isArray(list) ? list : []).slice(0, 120).map(function (c, i) {
      c = c && typeof c === 'object' ? c : {};
      var id = /^[\w-]{1,40}$/.test(String(c.id || '')) && !seen[c.id] ? c.id : 'cue' + (i + 1) + '_' + Math.random().toString(36).slice(2, 6);
      seen[id] = true;
      return {
        id: id, moment: line(c.moment, 200) || 'Cue ' + (i + 1),
        when: ['start', 'change', 'stop', 'sfx'].indexOf(c.when) >= 0 ? c.when : 'change',
        ref: /^rec:[\w.-]{1,120}$/.test(String(c.ref || '')) ? c.ref : '',
        chapterId: /^[\w-]{1,64}$/.test(String(c.chapterId || '')) ? c.chapterId : '',
        sectionId: /^[\w-]{1,64}$/.test(String(c.sectionId || '')) ? c.sectionId : '',
        keywords: (Array.isArray(c.keywords) ? c.keywords : []).map(function (k) { return line(k, 40).toLowerCase(); }).filter(Boolean).slice(0, 8),
        note: line(c.note, 400),
      };
    });
  }
  var FOGGIE_STATUSES = ['building', 'paused', 'done'];
  var FOGGIE_LIMITS = { planChapters: 20, planSections: 12, history: 5 };
  var FOGGIE_CAST_STATUSES = ['pending', 'approved', 'skipped'];
  /** Foggie's plan, progress and replaced chapter versions (see the header); null when there is nothing to keep. */
  function normalizeFoggie(f) {
    if (!f || typeof f !== 'object') return null;
    var p = f.plan && typeof f.plan === 'object' ? f.plan : {};
    var chapters = (Array.isArray(p.chapters) ? p.chapters : []).slice(0, FOGGIE_LIMITS.planChapters).map(function (c) {
      c = c && typeof c === 'object' ? c : {};
      return {
        title: line(c.title, LIMITS.chapterTitle).trim() || 'Untitled chapter',
        summary: text(c.summary, 3000),
        dmNotes: text(c.dmNotes, 4000),
        sections: (Array.isArray(c.sections) ? c.sections : []).slice(0, FOGGIE_LIMITS.planSections).map(function (s) {
          s = s && typeof s === 'object' ? s : {};
          return { kind: line(s.kind, 20) || 'scene', title: line(s.title, LIMITS.sectionTitle) || 'Section', summary: text(s.summary, 2000) };
        }),
        chapterId: /^[\w-]{1,64}$/.test(String(c.chapterId || '')) ? c.chapterId : '',
      };
    });
    var history = (Array.isArray(f.history) ? f.history : []).filter(function (h) { return h && typeof h === 'object' && h.chapter; }).slice(-FOGGIE_LIMITS.history).map(function (h) {
      return { at: typeof h.at === 'string' && !isNaN(Date.parse(h.at)) ? h.at : null, label: line(h.label, 200), chapter: normalizeChapter(h.chapter) };
    });
    if (!chapters.length && !history.length) return null;
    // cast: the "characters and places" step between the plan and the chapters. The characters and places themselves are
    // ordinary assets (content.assets, types npc and location); this only records the step and which plan chapters use each.
    var cast = null;
    if (f.cast && typeof f.cast === 'object' && FOGGIE_CAST_STATUSES.indexOf(f.cast.status) >= 0) {
      var ids = (Array.isArray(f.cast.assetIds) ? f.cast.assetIds : []).filter(function (x) { return /^[\w-]{1,64}$/.test(String(x)); }).slice(0, 40);
      var uses = {};
      ids.forEach(function (x) {
        var u = f.cast.uses && Array.isArray(f.cast.uses[x]) ? f.cast.uses[x] : [];
        uses[x] = u.map(function (n) { return Math.round(Number(n)); }).filter(function (n) { return n >= 0 && n < FOGGIE_LIMITS.planChapters; }).slice(0, FOGGIE_LIMITS.planChapters);
      });
      cast = { status: f.cast.status, assetIds: ids, uses: uses };
    }
    var next = Math.round(Number(f.next));
    var lmin = level(p.levelMin), lmax = level(p.levelMax);
    return {
      threadId: /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(f.threadId || '')) ? f.threadId : null,
      status: FOGGIE_STATUSES.indexOf(f.status) >= 0 ? f.status : 'done',
      next: Number.isFinite(next) ? Math.max(0, Math.min(chapters.length, next)) : 0,
      plan: { title: line(p.title, LIMITS.title), pitch: text(p.pitch, LIMITS.description), levelMin: lmin, levelMax: lmax, genre: line(p.genre, LIMITS.genre), theme: line(p.theme, LIMITS.theme), chapters: chapters },
      history: history,
      cast: cast,
      // the build in progress, so a reload resumes it with its Gold Coin grace (same rule as _shared/usage.ts taskIdOf)
      taskId: /^[A-Za-z0-9_-]{8,64}$/.test(String(f.taskId || '')) ? f.taskId : null,
    };
  }
  function normalizeContent(content) {
    var chapters = (Array.isArray(content.chapters) ? content.chapters : []).slice(0, LIMITS.chapters).map(normalizeChapter);
    var seen = {};
    var assets = (Array.isArray(content.assets) ? content.assets : []).slice(0, LIMITS.assets).map(function (x) { return normalizeAsset(x, chapters); })
      .filter(function (x) { if (seen[x.id]) return false; seen[x.id] = true; return true; });
    // edition: the D&D 5e rules edition the adventure is written for ('5e-2024' default, or '5e-2014').
    var out = { schema: 1, edition: content.edition === '5e-2014' ? '5e-2014' : '5e-2024', chapters: chapters, assets: assets, book: normalizeBook(content.book), musicCues: normalizeCues(content.musicCues), encounters: normalizeEncounters(content.encounters, chapters, assets) };
    var foggie = normalizeFoggie(content.foggie);
    if (foggie) out.foggie = foggie; // only on adventures Foggie worked on
    return out;
  }
  /** Cleans any adventure-shaped object into the model (lengths, kinds, ids, levels). */
  function normalize(a) {
    a = a && typeof a === 'object' ? a : {};
    var content = a.content && typeof a.content === 'object' ? a.content : {};
    var lmin = level(a.levelMin);
    var lmax = level(a.levelMax);
    if (lmin != null && lmax != null && lmin > lmax) { var t = lmin; lmin = lmax; lmax = t; }
    return {
      id: a.id || null,
      title: line(String(a.title == null ? '' : a.title).trim(), LIMITS.title).trim() || 'Untitled adventure',
      description: text(a.description, LIMITS.description),
      coverImage: typeof a.coverImage === 'string' && /^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(a.coverImage) && a.coverImage.length <= 200000 ? a.coverImage : null,
      genre: line(a.genre, LIMITS.genre),
      theme: line(a.theme, LIMITS.theme),
      levelMin: lmin,
      levelMax: lmax,
      playtime: line(a.playtime, LIMITS.playtime),
      status: STATUSES.indexOf(a.status) >= 0 ? a.status : 'draft',
      notes: text(a.notes, LIMITS.notes),
      content: normalizeContent(content),
      version: a.version || null,
      createdAt: a.createdAt || null,
      updatedAt: a.updatedAt || null,
    };
  }

  /** Problems that block saving (the database enforces the same limits). */
  function validate(a) {
    var errors = [];
    if (!a.title || !a.title.trim()) errors.push('Give the adventure a title.');
    if (a.levelMin != null && a.levelMax != null && a.levelMin > a.levelMax) errors.push('The lowest level must not be higher than the highest level.');
    if (a.content.chapters.length > LIMITS.chapters) errors.push('An adventure can have at most ' + LIMITS.chapters + ' chapters.');
    a.content.chapters.forEach(function (c) {
      if (c.sections.length > LIMITS.sections) errors.push('"' + c.title + '" has more than ' + LIMITS.sections + ' sections.');
    });
    if ((a.content.assets || []).length > LIMITS.assets) errors.push('An adventure can have at most ' + LIMITS.assets + ' assets.');
    if (JSON.stringify(a.content).length > 1900000) errors.push('This adventure is too long to save, about 1.9 million characters at most, so split it into two adventures.');
    return errors;
  }

  function words(s) {
    var m = String(s || '').match(/[\p{L}\p{N}'']+/gu);
    return m ? m.length : 0;
  }
  function stats(a) {
    var sections = 0;
    var w = words(a.description) + words(a.notes);
    a.content.chapters.forEach(function (c) {
      sections += c.sections.length;
      w += words(c.title) + words(c.summary) + words(c.dmNotes);
      c.sections.forEach(function (s) {
        w += words(s.title) + words(s.playerText) + words(s.dmNotes);
        Object.keys(s.fields).forEach(function (k) { w += words(s.fields[k]); });
      });
    });
    (a.content.assets || []).forEach(function (x) {
      w += words(x.title) + words(x.summary) + words(x.dmNotes);
      Object.keys(x.fields).forEach(function (k) { w += words(x.fields[k]); });
    });
    return { chapters: a.content.chapters.length, sections: sections, words: w, assets: (a.content.assets || []).length };
  }

  /** A copy with fresh ids, as a new draft. */
  function duplicate(a, titlePrefix) {
    var copy = JSON.parse(JSON.stringify(normalize(a)));
    copy.id = null;
    copy.version = null;
    copy.createdAt = copy.updatedAt = null;
    copy.status = 'draft';
    copy.title = line((titlePrefix || 'Copy of ') + copy.title, LIMITS.title);
    delete copy.content.foggie; // Foggie's plan and earlier versions point at the original's chapters and conversation
    var ids = {};
    copy.content.chapters.forEach(function (c) {
      var oldC = c.id;
      c.id = uid('c_');
      ids[oldC] = c.id;
      c.sections.forEach(function (s) { var oldS = s.id; s.id = uid('s_'); ids[oldC + '/' + oldS] = s.id; });
    });
    // Assets get new ids too, and their links follow the renamed chapters and sections.
    (copy.content.assets || []).forEach(function (x) {
      x.id = uid('a_');
      if (x.link) x.link = { chapterId: ids[x.link.chapterId], sectionId: x.link.sectionId ? ids[x.link.chapterId + '/' + x.link.sectionId] || null : null };
    });
    return copy;
  }

  /** Moves list[index] by delta (−1 up, +1 down) in place; returns the new index. */
  function move(list, index, delta) {
    var j = index + delta;
    if (index < 0 || index >= list.length || j < 0 || j >= list.length) return index;
    var x = list[index];
    list[index] = list[j];
    list[j] = x;
    return j;
  }

  function levelLabel(a) {
    if (a.levelMin == null && a.levelMax == null) return '';
    if (a.levelMin != null && a.levelMax != null) return a.levelMin === a.levelMax ? 'Level ' + a.levelMin : 'Levels ' + a.levelMin + '–' + a.levelMax;
    return 'Level ' + (a.levelMin != null ? a.levelMin + '+' : 'up to ' + a.levelMax);
  }

  // ---------------------------------------------------------------------------------------------------------------
  // Adventure file (2026-12-27): "Download adventure file" in the editor and the library writes one, Import on the
  // library reads one back as a new draft. JSON:
  //   { format: 'fog-of-the-dragon/adventure', version: 1, exportedAt, adventure: { title, description, coverImage, genre,
  //     theme, levelMin, levelMax, playtime, notes, content } }
  // Pictures stay out of the file: their paths point into the author's private storage folder, which another adventure
  // (or another account) must never reference, so an imported draft starts without them. The cover is a small data URL
  // inside the adventure, so it travels.
  // ---------------------------------------------------------------------------------------------------------------
  var FILE_FORMAT = 'fog-of-the-dragon/adventure';
  var FILE_MAX_CHARS = 2500000;

  function stripImages(content) {
    (content.chapters || []).forEach(function (c) {
      c.images = [];
      (c.sections || []).forEach(function (s) { s.images = []; });
    });
    (content.assets || []).forEach(function (x) { x.images = []; });
  }

  /** The adventure as a file object (JSON.stringify it to save). */
  function toFile(a) {
    var n = JSON.parse(JSON.stringify(normalize(a)));
    delete n.content.foggie; // Foggie's plan points at a conversation of the author's
    stripImages(n.content);
    return {
      format: FILE_FORMAT, version: 1, exportedAt: new Date().toISOString(),
      adventure: { title: n.title, description: n.description, coverImage: n.coverImage, genre: n.genre, theme: n.theme, levelMin: n.levelMin, levelMax: n.levelMax, playtime: n.playtime, notes: n.notes, content: n.content },
    };
  }

  /** "the-sunken-bell.fod-adventure.json" */
  function fileName(a) {
    var base = String(a && a.title || 'adventure').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60);
    return (base || 'adventure') + '.fod-adventure.json';
  }

  /**
   * Reads an adventure file (its text) into a new draft: { ok, adventure, droppedImages } or { ok: false, message }.
   * Only files written by toFile() are accepted; the result is normalized and validated like any save.
   */
  function fromFile(textOrObject) {
    var BAD = 'This file isn\'t a Fog of the Dragon adventure file.';
    var data = textOrObject;
    if (typeof data === 'string') {
      if (data.length > FILE_MAX_CHARS) return { ok: false, message: 'This file is too large to be an adventure.' };
      try { data = JSON.parse(data); } catch (e) { return { ok: false, message: BAD }; }
    }
    if (!data || typeof data !== 'object' || data.format !== FILE_FORMAT || !data.adventure || typeof data.adventure !== 'object') return { ok: false, message: BAD };
    if (Number(data.version) !== 1) return { ok: false, message: 'This adventure file comes from a newer version of Fog of the Dragon.' };
    var src = data.adventure;
    if (!src.content || typeof src.content !== 'object' || !Array.isArray(src.content.chapters)) return { ok: false, message: BAD };
    // Over the limits: refused here, because cleaning the file would quietly cut chapters, sections or assets off.
    if (src.content.chapters.length > LIMITS.chapters) return { ok: false, message: 'An adventure can have at most ' + LIMITS.chapters + ' chapters.' };
    var crowded = src.content.chapters.filter(function (c) { return c && Array.isArray(c.sections) && c.sections.length > LIMITS.sections; })[0];
    if (crowded) return { ok: false, message: '"' + line(crowded.title, LIMITS.chapterTitle) + '" has more than ' + LIMITS.sections + ' sections.' };
    if (Array.isArray(src.content.assets) && src.content.assets.length > LIMITS.assets) return { ok: false, message: 'An adventure can have at most ' + LIMITS.assets + ' assets.' };
    var dropped = imagePaths(normalize(src)).length;
    var a = normalize({
      title: src.title, description: src.description, coverImage: src.coverImage, genre: src.genre, theme: src.theme,
      levelMin: src.levelMin, levelMax: src.levelMax, playtime: src.playtime, notes: src.notes, status: 'draft', content: src.content,
    });
    delete a.content.foggie;
    stripImages(a.content);
    var errs = validate(a);
    if (errs.length) return { ok: false, message: errs[0] };
    return { ok: true, adventure: a, droppedImages: dropped };
  }

  /**
   * Import from Markdown or plain text (2026-12-27): an adventure written anywhere else becomes a draft.
   *   # Title                 the adventure's title (else the file name)
   *   ## Chapter              a chapter; text right under it is its overview
   *   ### Section             a section (a scene; "Encounter: …", "NPC: …", "Location: …", "Clue: …", "Reward: …",
   *                           "Hook: …", "Object: …" or "Note: …" in the heading picks that kind and is dropped from the title)
   *   > quoted lines          "For the players" (read-aloud text)
   *   any other text          DM notes (private by default, so nothing is shown to players by mistake)
   * A file without ## headings: each # after the title is a chapter; a file without any heading is one chapter, one scene.
   */
  var KIND_WORDS = { encounter: 'encounter', fight: 'encounter', combat: 'encounter', npc: 'npc', location: 'location', place: 'location', clue: 'clue', secret: 'clue', reward: 'reward', treasure: 'reward', hook: 'hook', object: 'object', item: 'object', note: 'note', scene: 'scene' };
  function fromText(text, fileName) {
    if (typeof text !== 'string' || !text.trim()) return { ok: false, message: 'This file is empty.' };
    if (text.length > FILE_MAX_CHARS) return { ok: false, message: 'This file is too large to be an adventure.' };
    var lines = text.replace(/\r\n?/g, '\n').split('\n');
    var heads = lines.map(function (l) { var m = /^(#{1,3})\s+(.+?)\s*#*\s*$/.exec(l); return m ? m[1].length : 0; });
    var hasH2 = heads.indexOf(2) >= 0;
    var title = '';
    var desc = '';
    var hasHeadings = heads.some(function (n) { return n > 0; });
    var chapters = [];
    var ch = null, sec = null;
    var buf = { player: [], dm: [] };
    function flush() {
      var player = buf.player.join('\n').replace(/\n{3,}/g, '\n\n').trim();
      var dmText = buf.dm.join('\n').replace(/\n{3,}/g, '\n\n').trim();
      buf = { player: [], dm: [] };
      if (!player && !dmText) return;
      if (sec) { sec.playerText = player.slice(0, LIMITS.text); sec.dmNotes = dmText.slice(0, LIMITS.text); return; }
      if (!ch && title && hasHeadings) { desc = (desc ? desc + '\n\n' : '') + (player || dmText); return; } // under the title: the description
      if (!ch) { ch = newChapter('Chapter 1'); chapters.push(ch); }
      if (player) { var s0 = newSection('scene', 'Opening'); s0.playerText = player.slice(0, LIMITS.text); s0.dmNotes = dmText.slice(0, LIMITS.text); ch.sections.push(s0); return; }
      ch.summary = (ch.summary ? ch.summary + '\n\n' : '') + dmText.slice(0, LIMITS.summary);
    }
    lines.forEach(function (l, i) {
      var level = heads[i];
      var h = level ? /^#{1,3}\s+(.+?)\s*#*\s*$/.exec(l)[1] : '';
      if (level === 1 && !title) { flush(); title = h; return; }
      if (level === 2 || (level === 1 && !hasH2)) { flush(); ch = newChapter(line(h, LIMITS.chapterTitle) || 'Chapter ' + (chapters.length + 1)); chapters.push(ch); sec = null; return; }
      if (level === 3 || level === 1) {
        flush();
        if (!ch) { ch = newChapter('Chapter 1'); chapters.push(ch); }
        var km = /^(\w+)\s*[:\u2013\u2014-]\s*(.+)$/.exec(h);
        var kind = km && KIND_WORDS[km[1].toLowerCase()] ? KIND_WORDS[km[1].toLowerCase()] : 'scene';
        sec = newSection(kind, line(kind !== 'scene' || (km && KIND_WORDS[km[1].toLowerCase()]) ? km[2] : h, LIMITS.sectionTitle));
        ch.sections.push(sec);
        return;
      }
      var q = /^\s*>\s?(.*)$/.exec(l);
      if (q) buf.player.push(q[1]); else buf.dm.push(l);
    });
    flush();
    if (!chapters.length) return { ok: false, message: 'Nothing to import was found in this file.' };
    if (chapters.length > LIMITS.chapters) return { ok: false, message: 'An adventure can have at most ' + LIMITS.chapters + ' chapters.' };
    var crowded = chapters.filter(function (c) { return c.sections.length > LIMITS.sections; })[0];
    if (crowded) return { ok: false, message: '"' + crowded.title + '" has more than ' + LIMITS.sections + ' sections.' };
    var fallback = String(fileName || '').replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim();
    var a = normalize({ title: line(title || fallback || 'Imported adventure', LIMITS.title), description: desc.slice(0, LIMITS.description), status: 'draft', content: { chapters: chapters } });
    var errs = validate(a);
    if (errs.length) return { ok: false, message: errs[0] };
    return { ok: true, adventure: a, droppedImages: 0 };
  }

  global.FogAdventureModel = {
    toFile: toFile,
    fromFile: fromFile,
    fromText: fromText,
    fileName: fileName,
    FILE_FORMAT: FILE_FORMAT,
    LIMITS: LIMITS,
    STATUSES: STATUSES,
    STATUS_LABEL: STATUS_LABEL,
    GENRES: GENRES,
    KINDS: KINDS,
    KIND_ORDER: KIND_ORDER,
    newAdventure: newAdventure,
    newChapter: newChapter,
    newSection: newSection,
    newEncounter: newEncounter,
    ENCOUNTER_MODES: ENCOUNTER_MODES,
    normalize: normalize,
    normalizeChapter: normalizeChapter,
    normalizeFoggie: normalizeFoggie,
    FOGGIE_LIMITS: FOGGIE_LIMITS,
    validate: validate,
    stats: stats,
    duplicate: duplicate,
    move: move,
    levelLabel: levelLabel,
    words: words,
    newImage: newImage,
    imagePaths: imagePaths,
    ASSET_TYPES: ASSET_TYPES,
    ASSET_ORDER: ASSET_ORDER,
    REF_SOURCES: REF_SOURCES,
    PAGE_SIZES: PAGE_SIZES,
    newAsset: newAsset,
    normalizeAsset: normalizeAsset,
    assetsFor: assetsFor,
    IMAGE_PATH: IMAGE_PATH,
  };
})(typeof window !== 'undefined' ? window : globalThis);
