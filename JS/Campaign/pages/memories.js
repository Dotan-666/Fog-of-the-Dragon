/**
 * Logbook (formerly Memories & Recaps): the campaign's long-term archive, meeting recaps, the history log and the campaign book.
 *
 * Writing: the database decides whether the Logbook can be written for this campaign (campaign_feature_access.memories)
 * and refuses writes otherwise (and says so here). Reading what was published for players is always allowed.
 * Layout (owner, 2026-12-22, "simplify for beginners"): Recaps first (newest session on top, key moments then the story),
 * the Campaign book second; Sessions & notes, All memories and History sit behind "More". Writing a recap is one short
 * form (title, story, key moments, publish); the rarer settings are under "More options" in the same form.
 * Visibility: each memory is "players" or "DM only"; players only ever receive published player-visible ones.
 * Recaps are written by the DM (optionally starting from the meeting's own summary). No AI writes or publishes anything.
 * Content: rich text with text boxes, pictures (stored in the private campaign-memories bucket, in the folder of the memory's
 * audience, referenced by path and shown through signed URLs) and YouTube / Vimeo videos (played online, a link in print).
 * The book (owner 2026-12-11; migration 20261212150000_paddle_payments.sql): ONE optional purchase per campaign unlocks
 * it for the whole group, for good. The server sets the price (campaign_feature_access.book_price_cents) and charges it
 * (Paddle checkout or the demo checkout); this page only shows it, without plan names (owner, 2026-12-22: free core). Per-person bindings ($9.99 / $34.99) are no longer sold; copies bought before keep working.
 * When the DM archives the campaign, the server offers the book to every member once (a notification), and the Logbook
 * shows the offer until someone buys it or each person chooses "Not now" (my_campaign_book / dismiss_campaign_book_offer).
 * Reading on the site: everyone, once the book is unlocked for the group, plus anyone with an older copy of their own.
 * That on-site book is watermarked with the reader's name and protected (FogBookRender.protect):
 * no print, save or copy; it hides when the window loses focus. It can't stop a determined person (screenshots can't be
 * fully blocked in a browser). The digital copy, a clean print-ready version with the buyer's name in the footer, opens
 * only after the server confirms that person's copy (openCopy).
 */
(function (global) {
  'use strict';

  var D = function () { return global.FogCampaignData; };
  var UI = function () { return global.FogCampaignUI; };
  var P = function () { return global.FogCampaignParty; };
  var B = function () { return global.FogBookRender; };
  var LE = function () { return global.FogLogbookEditor; };

  var KINDS = [
    ['recap', 'Meeting recap'], ['event', 'Important event'], ['character', 'Character moment'], ['npc', 'Important NPC'], ['quote', 'Quote'],
    ['location', 'Location'], ['discovery', 'Discovery'], ['decision', 'Important decision'], ['battle', 'Major battle'], ['milestone', 'Campaign milestone'],
    ['map', 'Map'], ['image', 'Image'], ['note', 'DM note'],
  ];
  // The campaign book for the whole group, by the campaign owner's plan (cents; display only: the server charges).
  var BOOK_PRICES = { book_free_owner: 2499, book_adventurer_owner: 1999, book_dm_owner: 1499 };
  function money(c) { return '$' + (c / 100).toFixed(2); }

  // This person's copy of the book and the end-of-campaign offer (public.my_campaign_book / dismiss_campaign_book_offer).
  // Asked through FogCampaignData when it has these calls, otherwise straight from the database.
  function copyFromRow(a) {
    a = a || {};
    var list = (a.copies || []).map(function (x) { return { format: x.format, cover: x.cover || 'leather', at: x.at, giftFrom: x.gift_from || null }; });
    return { hasCopy: !!a.has_copy, legacy: !!a.legacy_purchase, copies: list, cover: list.length ? list[list.length - 1].cover : 'leather',
      hasPrinted: list.some(function (x) { return x.format === 'printed'; }), name: a.name || '', archived: !!a.archived, dismissed: !!a.dismissed,
      offerOpen: !!a.offer_open, othersWithoutCopy: Number(a.others_without_copy) || 0 };
  }
  function bookRpc(fn, args, fallback) {
    var c = global.FogSupabase && global.FogSupabase.client;
    if (!c || typeof c.rpc !== 'function') return Promise.resolve({ ok: false, message: 'Not connected to the server.' });
    return Promise.resolve(c.rpc(fn, args)).then(function (r) {
      if (!r.error) return { ok: true, data: r.data };
      var msg = r.error.message || '';
      return { ok: false, notSetUp: msg.indexOf(fn) >= 0 && /does not exist|Could not find|schema cache/i.test(msg), message: fallback };
    }, function () { return { ok: false, message: fallback }; });
  }
  var Copies = {
    mine: function (cid) {
      var p = D().myBookCopy ? D().myBookCopy(cid) : bookRpc('my_campaign_book', { target_campaign: cid }, 'Could not check your copy of the book.');
      return Promise.resolve(p).then(function (r) { return r.ok ? { ok: true, copy: copyFromRow(r.data) } : r; });
    },
    dismiss: function (cid) {
      return Promise.resolve(D().dismissBookOffer ? D().dismissBookOffer(cid) : bookRpc('dismiss_campaign_book_offer', { target_campaign: cid }, 'Could not save that.'));
    },
  };

  function esc(s) { return UI().esc(s); }
  function kindLabel(k) { var f = KINDS.find(function (x) { return x[0] === k; }); return f ? f[1] : 'Memory'; }
  function para(t) { return String(t || '').split(/\n{2,}/).filter(Boolean).map(function (p) { return '<p>' + esc(p).replace(/\n/g, '<br>') + '</p>'; }).join(''); }

  async function render(host, ctx, params) {
    var alive = true;
    var isDm = ctx.isDm;
    var archived = ctx.campaign.status === 'archived';
    var TABS = ['recaps', 'book', 'sessions', 'archive', 'history'];
    var MORE_TABS = ['sessions', 'archive', 'history'];
    var tab = TABS.indexOf(params.rest[0]) >= 0 ? params.rest[0] : 'recaps';
    var moreTabs = MORE_TABS.indexOf(tab) >= 0;   // the "More" tabs are showing
    var sessions = [];                              // campaign sessions (numbers and dates for the recaps)
    var sessionsView = null;
    var access = null;
    var memories = [];
    var meetings = [];
    var urls = {};
    var filter = { q: '', kind: '', vis: '' };
    var loadError = null;
    var bookEditorInst = null;
    var confirming = false;
    var watchTimer = null;
    var copy = null;         // this person's copy and offer, as the server reports it (Copies.mine)
    var demoPay = false;      // the owner switched demo payments on (FogPayments.demo)
    var chooserOpen = false;  // the binding chooser opened above the book
    var guard = null;         // protection of the on-site book (FogBookRender.protect)
    var copyEl = null;        // the digital copy view, while open

    host.innerHTML = '<div class="cw-page cw-memories compendium-page"><header class="cw-page-head"><div><h2 class="cw-page-title">Logbook</h2>' +
      '<p class="cw-page-sub">What happened last session, and every session before it.</p></div>' +
      (isDm ? '<div class="cw-head-actions" id="mm-actions"></div>' : '') + '</header>' +
      '<div class="lb-tabbar"><div class="cw-tabs lb-tabs" role="tablist" aria-label="Logbook"><button type="button" role="tab" class="cw-tab" data-mm-tab="recaps">Recaps</button>' +
      '<button type="button" role="tab" class="cw-tab" data-mm-tab="book">Campaign book</button>' +
      '<span class="lb-more-tabs" id="mm-more-tabs"' + (moreTabs ? '' : ' hidden') + '><button type="button" role="tab" class="cw-tab" data-mm-tab="sessions">Sessions &amp; notes</button>' +
      '<button type="button" role="tab" class="cw-tab" data-mm-tab="archive">All memories</button><button type="button" role="tab" class="cw-tab" data-mm-tab="history">History</button></span></div>' +
      '<button type="button" class="lb-more-btn" data-mm-more aria-expanded="' + moreTabs + '" aria-controls="mm-more-tabs">' + (moreTabs ? 'Less' : 'More') + '</button></div>' +
      '<div id="mm-lock"></div><div id="mm-binding"></div><div id="mm-body" role="tabpanel"></div></div>';
    var body = host.querySelector('#mm-body');

    function canWrite() { return isDm && !!access && !archived; }
    function fullLogbook() { return !!(access && access.memories); } // the full Logbook on every plan; pictures count toward the DM's storage

    // The DM's picture storage (their whole account: every campaign they run). Text is never limited.
    var storage = null;
    function loadStorage() {
      if (!isDm || !D().myStorage) return;
      D().myStorage().then(function (st) { if (!alive) return; storage = st && st.ok ? st : null; drawLock(); });
    }
    function drawLock() {
      var el = host.querySelector('#mm-lock');
      if (!el) return;
      if (!isDm || !storage || !storage.allowed) { el.innerHTML = ''; return; }
      var pct = Math.min(100, Math.round(storage.used / storage.allowed * 100));
      var near = pct >= 80;
      if (!near && tab !== 'archive') { el.innerHTML = ''; return; }
      el.innerHTML = '<div class="cw-storage' + (near ? ' is-near' : '') + '"><div class="cw-bar" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="' + pct + '" aria-label="Picture storage used"><span style="width:' + pct + '%"></span></div>' +
        '<p>Pictures: ' + esc(D().sizeText(storage.used)) + ' of ' + esc(D().sizeText(storage.allowed)) + ' used across your campaigns. Text is unlimited.' +
        (near ? ' When it is full, remove pictures you no longer need to make room.' : '') + '</p></div>';
    }

    // ---- Pictures in the content ----------------------------------------------------------------------------------
    function inlinePaths(content) { return LE() ? LE().imagePaths(content) : []; }
    function allPaths(list) {
      var out = [];
      list.forEach(function (m) { [m.imagePath].concat(inlinePaths(m.content)).forEach(function (p) { if (p && out.indexOf(p) < 0) out.push(p); }); });
      return out;
    }
    // Pictures still used by another memory (copied between memories) are never deleted.
    function removeImages(paths, exceptId) {
      var used = {};
      memories.forEach(function (x) { if (x.id !== exceptId) allPaths([x]).forEach(function (p) { used[p] = true; }); });
      paths.filter(function (p, i) { return p && !used[p] && paths.indexOf(p) === i; }).forEach(function (p) { D().removeMemoryImage(p); });
    }
    function contentHtml(m, skipPath) {
      if (!m.content) return '';
      var rich = LE() && LE().isHtml(m.content);
      var inner = LE() ? LE().renderContent(m.content, { urls: urls, skipPath: skipPath }) : para(m.content);
      if (m.kind === 'quote') inner = '<blockquote class="cw-quote-block">' + inner + '</blockquote>';
      return '<div class="cw-prose' + (rich ? ' cw-rich-content' : '') + '">' + inner + '</div>';
    }

    // ---- Archive ------------------------------------------------------------------------------------------------
    var expanded = {};
    function memoryCard(m) {
      // Cover: the main picture, otherwise the first picture in the content (then left out of the text below).
      var coverUrl = m.imagePath && urls[m.imagePath] ? urls[m.imagePath] : null, skipPath = null;
      if (!coverUrl) { skipPath = inlinePaths(m.content).find(function (p) { return urls[p]; }) || null; coverUrl = skipPath ? urls[skipPath] : null; }
      var cover = coverUrl ? '<figure class="cw-mem-cover' + (m.kind === 'map' ? ' is-map' : '') + '"><img src="' + esc(coverUrl) + '" alt="' + esc(m.title) + '" loading="lazy"></figure>' : '';
      var recap = m.recap ? B().RECAP_SECTIONS.map(function (s) { return m.recap[s[0]] ? '<h4 class="cv-subheading">' + s[1] + '</h4><div class="cw-prose">' + para(m.recap[s[0]]) + '</div>' : ''; }).join('') : '';
      var meeting = m.meetingId ? meetings.find(function (x) { return x.id === m.meetingId; }) : null;
      var actions = canWrite() ? '<div class="cw-actions"><button type="button" class="btn btn-secondary btn-sm" data-mm="edit" data-id="' + esc(m.id) + '">Edit</button>' +
        '<button type="button" class="btn btn-secondary btn-sm" data-mm="toggle" data-id="' + esc(m.id) + '">' + (m.status === 'published' ? 'Unpublish' : 'Publish') + '</button>' +
        '<button type="button" class="cv-link-btn cv-danger" data-mm="delete" data-id="' + esc(m.id) + '">Delete</button></div>'
        : (isDm && !archived ? '<div class="cw-actions"><button type="button" class="cv-link-btn cv-danger" data-mm="delete" data-id="' + esc(m.id) + '">Delete</button></div>' : '');
      var when = m.occurredOn ? new Date(m.occurredOn + 'T12:00:00') : null;
      var sub = [m.subject, meeting ? meeting.title : ''].filter(Boolean).map(esc).join(' · ');
      var inner = contentHtml(m, skipPath) + recap;
      return '<article class="cw-card cw-memory" data-id="' + esc(m.id) + '" data-kind="' + esc(m.kind) + '">' + cover +
        '<header class="cw-mem-head"><div class="cw-mem-titles"><p class="cw-mem-meta"><span class="cw-mem-kind">' + esc(kindLabel(m.kind)) + '</span>' +
        (when && !isNaN(when) ? '<time datetime="' + esc(m.occurredOn) + '">' + esc(when.toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' })) + '</time>' : '') + '</p>' +
        '<h3>' + esc(m.title) + '</h3>' + (sub ? '<p class="cw-mem-sub">' + sub + '</p>' : '') + '</div>' +
        (isDm ? '<div class="cw-pills"><span class="cw-pill ' + (m.visibility === 'dm' ? 'cw-pill-warn' : 'cw-pill-role') + '">' + (m.visibility === 'dm' ? 'DM only' : 'Visible to players') + '</span>' +
          '<span class="cw-pill ' + (m.status === 'published' ? 'cw-pill-done' : 'cw-pill-none') + '">' + (m.status === 'published' ? 'Published' : 'Draft') + '</span></div>' : '') + '</header>' +
        (inner ? '<div class="cw-mem-body" id="mm-body-' + esc(m.id) + '">' + inner + '</div><button type="button" class="cw-mem-more" data-mm="more" data-id="' + esc(m.id) + '" aria-controls="mm-body-' + esc(m.id) + '" aria-expanded="false" hidden>Read more</button>' : '') +
        actions + '</article>';
    }

    // Long memories start folded; "Read more" opens them (and stays open while filtering).
    function fitCard(card) {
      var b = card.querySelector('.cw-mem-body'), more = card.querySelector('.cw-mem-more');
      if (!b || !more) return;
      var open = !!expanded[card.getAttribute('data-id')];
      b.classList.add('is-collapsed');
      var long = b.scrollHeight > b.clientHeight + 40;
      b.classList.toggle('is-collapsed', long && !open);
      more.hidden = !long;
      more.textContent = open ? 'Show less' : 'Read more';
      more.setAttribute('aria-expanded', String(open));
    }
    function fitCards() {
      body.querySelectorAll('.cw-memory').forEach(function (card) {
        fitCard(card);
        card.querySelectorAll('.cw-mem-body img').forEach(function (img) { if (!img.complete) img.addEventListener('load', function () { fitCard(card); }, { once: true }); });
      });
    }

    function emptyArchive() {
      if (memories.length) return '<div class="cw-card cw-empty cw-empty-lg">' + UI().emptyArt('lantern') + '<h3>Nothing matches</h3><p>Try another search, kind or visibility.</p></div>';
      if (!isDm) return '<div class="cw-card cw-empty cw-empty-lg">' + UI().emptyArt('tome') + '<h3>Nothing in the Logbook yet</h3><p>Your Dungeon Master hasn\'t published any memories yet. Recaps, quotes and the moments worth keeping will appear here.</p></div>';
      if (!canWrite()) return '<div class="cw-card cw-empty cw-empty-lg">' + UI().emptyArt('tome') + '<h3>No memories yet</h3><p>' + (archived ? 'This campaign is archived, so its Logbook can\'t change.' : 'The Logbook is locked for this campaign.') + '</p></div>';
      return '<div class="cw-card cw-empty cw-empty-lg cw-mem-empty">' + UI().emptyArt('tome') + '<h3>Start the campaign\'s Logbook</h3>' +
        '<p>Keep what happened at the table: a recap of each meeting, the people and places, the words nobody will forget. Add text boxes, pictures and videos, and publish what the players may read.</p>' +
        '<div class="cw-mem-empty-actions"><button type="button" class="btn btn-primary btn-sm" data-mm="new">Write the first memory</button>' +
        '<button type="button" class="btn btn-secondary btn-sm" data-mm-tab="recaps">Write a meeting recap</button></div></div>';
    }

    function drawArchive() {
      var q = filter.q.trim().toLowerCase();
      var items = memories.filter(function (m) {
        if (filter.kind && m.kind !== filter.kind) return false;
        if (filter.vis && (filter.vis === 'dm' ? m.visibility !== 'dm' : m.status !== 'draft' ? m.visibility !== 'players' : true)) return false;
        if (q && (m.title + ' ' + m.content + ' ' + m.subject).toLowerCase().indexOf(q) < 0) return false;
        return true;
      });
      body.innerHTML = (canWrite() && memories.length ? '<div class="lb-archive-actions"><p class="cw-muted">Recaps, quotes, people, places and pictures: everything in the Logbook.</p><button type="button" class="btn btn-secondary btn-sm" data-mm="new">New memory</button></div>' : '') +
        (memories.length ? '<div class="cw-filters cw-mem-filters"><input class="form-control" type="search" data-mm-f="q" value="' + esc(filter.q) + '" placeholder="Search memories…" aria-label="Search memories">' +
        '<select class="form-control" data-mm-f="kind" aria-label="Kind"><option value="">All kinds</option>' + KINDS.map(function (k) { return '<option value="' + k[0] + '"' + (filter.kind === k[0] ? ' selected' : '') + '>' + esc(k[1]) + '</option>'; }).join('') + '</select>' +
        (isDm ? '<select class="form-control" data-mm-f="vis" aria-label="Visibility"><option value="">Everything</option><option value="players"' + (filter.vis === 'players' ? ' selected' : '') + '>Visible to players</option><option value="dm"' + (filter.vis === 'dm' ? ' selected' : '') + '>DM only</option></select>' : '') +
        '<p class="cw-mem-count" aria-live="polite">' + (items.length === memories.length ? memories.length + (memories.length === 1 ? ' memory' : ' memories') : items.length + ' of ' + memories.length) + '</p></div>' : '') +
        (items.length ? '<div class="cw-stack cw-mem-list">' + items.map(memoryCard).join('') + '</div>' : emptyArchive());
      fitCards();
    }

    // ---- Recaps: newest session first, key moments then the story -------------------------------------------------
    function sessionOf(m) { return m.sessionId ? sessions.find(function (x) { return x.id === m.sessionId; }) : null; }
    function meetingOfMem(m) { return m.meetingId ? meetings.find(function (x) { return x.id === m.meetingId; }) : null; }
    function recapDate(m) {
      var s = sessionOf(m), mt = meetingOfMem(m);
      return m.occurredOn || (s && s.startedAt && s.startedAt.slice(0, 10)) || (mt && mt.startsAt && mt.startsAt.slice(0, 10)) || (m.createdAt || '').slice(0, 10);
    }
    function longDate(iso) {
      var d = iso ? new Date(iso.length === 10 ? iso + 'T12:00:00' : iso) : null;
      return d && !isNaN(d) ? d.toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' }) : '';
    }
    function momentsOf(m) {
      var t = m.recap && m.recap.moments;
      return t ? String(t).split(/\n+/).map(function (x) { return x.replace(/^\s*[-•*]\s*/, '').trim(); }).filter(Boolean) : [];
    }
    function recapCard(m) {
      var s = sessionOf(m), mt = meetingOfMem(m);
      var date = longDate(recapDate(m));
      var label = s ? 'Session ' + s.number : mt ? mt.title : '';
      var moments = momentsOf(m);
      // the story: the written text, then any other recap sections (older recaps and Foggie drafts use those)
      var other = m.recap ? B().RECAP_SECTIONS.map(function (x) { return x[0] !== 'moments' && m.recap[x[0]] ? '<h4 class="cv-subheading">' + x[1] + '</h4><div class="cw-prose">' + para(m.recap[x[0]]) + '</div>' : ''; }).join('') : '';
      var story = contentHtml(m, null) + other;
      var battles = s && s.results && s.results.length ? '<p class="lb-battles"><strong>Battles:</strong> ' + s.results.map(function (r) {
        return esc(r.title) + (r.defeated && r.defeated.length ? ' (defeated ' + esc(r.defeated.join(', ')) + ')' : '');
      }).join('; ') + '</p>' : '';
      var actions = canWrite() ? '<div class="cw-actions"><button type="button" class="btn btn-secondary btn-sm" data-mm="edit" data-id="' + esc(m.id) + '">Edit</button>' +
        (m.status === 'published' ? '<button type="button" class="cv-link-btn" data-mm="toggle" data-id="' + esc(m.id) + '">Unpublish</button>'
          : '<button type="button" class="btn btn-primary btn-sm" data-mm="toggle" data-id="' + esc(m.id) + '">' + (m.visibility === 'dm' ? 'Publish (DM only)' : 'Publish to party') + '</button>') +
        '<button type="button" class="cv-link-btn cv-danger" data-mm="delete" data-id="' + esc(m.id) + '">Delete</button></div>' : '';
      return '<article class="cw-card cw-memory lb-recap' + (m.status !== 'published' ? ' is-draft' : '') + '" data-id="' + esc(m.id) + '" data-kind="recap">' +
        '<header class="lb-recap-head"><p class="lb-recap-meta">' + (label ? '<span class="lb-recap-session">' + esc(label) + '</span>' : '') +
          (date ? '<time datetime="' + esc(recapDate(m)) + '">' + esc(date) + '</time>' : '') + '</p>' +
          '<h3 class="lb-recap-title">' + esc(m.title) + '</h3>' +
          (isDm && (m.status !== 'published' || m.visibility === 'dm') ? '<div class="cw-pills">' + (m.status !== 'published' ? '<span class="cw-pill cw-pill-none">Draft: players can\'t see it yet</span>' : '') +
            (m.visibility === 'dm' ? '<span class="cw-pill cw-pill-warn">DM only</span>' : '') + '</div>' : '') + '</header>' +
        (moments.length ? '<div class="lb-moments"><h4 class="lb-moments-title">Key moments</h4><ul>' + moments.map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul></div>' : '') +
        battles +
        (story ? '<div class="cw-mem-body" id="mm-body-' + esc(m.id) + '">' + story + '</div><button type="button" class="cw-mem-more" data-mm="more" data-id="' + esc(m.id) + '" aria-controls="mm-body-' + esc(m.id) + '" aria-expanded="false" hidden>Read more</button>' : '') +
        actions + '</article>';
    }
    // Sessions that ended (and completed meetings) with no recap yet: one tap to write it (DM).
    function waitingForRecap() {
      var recaps = memories.filter(function (x) { return x.kind === 'recap'; });
      var out = [];
      sessions.filter(function (x) { return x.status !== 'active'; }).forEach(function (x) {
        if (!recaps.some(function (r) { return r.sessionId === x.id || (x.meetingId && r.meetingId === x.meetingId); })) out.push({ session: x, at: x.startedAt });
      });
      meetings.filter(function (x) { return x.status === 'completed'; }).forEach(function (x) {
        if (sessions.some(function (y) { return y.meetingId === x.id; })) return; // listed with its session
        if (!recaps.some(function (r) { return r.meetingId === x.id; })) out.push({ meeting: x, at: x.startsAt });
      });
      return out.sort(function (a, b) { return String(b.at || '').localeCompare(String(a.at || '')); }).slice(0, 4);
    }
    function recapPreset(w) {
      if (w && w.session) { var x = w.session; return { kind: 'recap', title: 'Session ' + x.number + (x.title && x.title !== 'Session ' + x.number ? ': ' + x.title : ''), sessionId: x.id, meetingId: x.meetingId || '', occurredOn: (x.startedAt || '').slice(0, 10), visibility: 'players' }; }
      if (w && w.meeting) { var mt = w.meeting; return { kind: 'recap', title: mt.title, meetingId: mt.id, occurredOn: (mt.startsAt || '').slice(0, 10), visibility: 'players' }; }
      return { kind: 'recap', title: '', occurredOn: new Date().toISOString().slice(0, 10), visibility: 'players' };
    }
    var waiting = [];
    function drawRecaps() {
      var recaps = memories.filter(function (x) { return x.kind === 'recap'; })
        .sort(function (a, b) { return String(recapDate(b)).localeCompare(String(recapDate(a))) || String(b.createdAt || '').localeCompare(String(a.createdAt || '')); });
      waiting = canWrite() ? waitingForRecap() : [];
      var todo = waiting.length ? '<div class="lb-waiting" role="region" aria-label="Sessions waiting for a recap"><p class="lb-waiting-title">Waiting for a recap</p><ul>' + waiting.map(function (w, i) {
        var name = w.session ? 'Session ' + w.session.number + (w.session.title && w.session.title !== 'Session ' + w.session.number ? ': ' + w.session.title : '') : w.meeting.title;
        return '<li><span><strong>' + esc(name) + '</strong> <span class="cw-muted">' + esc(longDate(w.at)) + '</span></span><button type="button" class="btn btn-secondary btn-sm" data-mm="recap-for" data-i="' + i + '">Write recap</button></li>';
      }).join('') + '</ul></div>' : '';
      if (!recaps.length) {
        body.innerHTML = todo + '<div class="cw-card cw-empty cw-empty-lg">' + UI().emptyArt('tome') + '<h3>No recaps yet</h3><p>' +
          (isDm ? (canWrite() ? 'After each game, write what happened in a few lines. Players read it here before the next session.' : archived ? 'This campaign is archived, so its Logbook can\'t change.' : 'The Logbook can\'t be written for this campaign right now.')
            : 'Your Dungeon Master hasn\'t shared a recap yet. When they do, it appears here.') + '</p>' +
'</div>'; // the "Write a recap" button is in the page header
        return;
      }
      body.innerHTML = todo + '<div class="cw-stack cw-mem-list lb-recaps">' + recaps.map(recapCard).join('') + '</div>';
      fitCards();
    }

    // ---- History ------------------------------------------------------------------------------------------------
    async function drawHistory() {
      body.innerHTML = '<p class="cw-loading" role="status">Loading…</p>';
      var res = await D().listHistory(ctx.id);
      if (!alive || tab !== 'history') return;
      if (!res.ok) { body.innerHTML = '<div class="cw-empty"><p>' + esc(res.message) + '</p></div>'; return; }
      body.innerHTML = '<div class="cw-card"><h3 class="cw-card-title">Campaign history</h3><p class="cw-muted">Automatic record of changes that matter: the start, level-ups and any DM correction of locked settings.</p>' +
        (res.history.length ? '<ol class="cw-history">' + res.history.map(function (h) { return '<li class="cw-hist-' + esc(h.kind) + '"><time datetime="' + esc(h.at) + '">' + esc(new Date(h.at).toLocaleString(undefined, { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })) + '</time><span>' + esc(h.summary) + '</span></li>'; }).join('') + '</ol>' : '<p class="cw-muted">Nothing yet.</p>') + '</div>';
    }

    // Back from the payment page: poll the database for this person's copy (never assume it from the redirect).
    function watchCheckout() {
      if (watchTimer) return;
      confirming = true;
      var tries = 0;
      watchTimer = global.setInterval(async function () {
        tries += 1;
        var r = await Copies.mine(ctx.id);
        if (!alive) { global.clearInterval(watchTimer); return; }
        if (r.ok && r.copy.hasCopy) {
          global.clearInterval(watchTimer); watchTimer = null; confirming = false;
          copy = r.copy;
          var fa = await D().featureAccess(ctx.id);
          if (fa.ok) access = fa.access;
          UI().notice('Payment confirmed: your copy of the book is ready.');
          draw();
        } else if (tries >= 20) {
          global.clearInterval(watchTimer); watchTimer = null; confirming = false;
          UI().notice('The payment hasn\'t been confirmed yet. It can take a minute: reload this page shortly. If your copy never appears, contact support with your receipt.', 'error');
          if (tab === 'book') draw();
        }
      }, 3000);
      var bb = host.querySelector('[data-mm="buy-book"]');
      if (bb) bb.disabled = true;
    }

    // ---- Choose your binding ------------------------------------------------------------------------------------
    function readerName() {
      var meRow = (ctx.campaign.roster || []).find(function (m) { return m.isMe; });
      var acc = global.FogAccount && global.FogAccount.getAccount && global.FogAccount.getAccount();
      return (meRow && meRow.displayName) || (acc && acc.profile && acc.profile.displayName) || (copy && copy.name) || 'Reader';
    }
    function bookPrice() {
      if (!access) return null;
      if (access.bookPriceCents != null) return access.bookPriceCents;
      return access.bookPriceKey ? BOOK_PRICES[access.bookPriceKey] || null : null;
    }
    // Whether checkout can open, and the one honest sentence that says why (or why not).
    function buyState() {
      var live = !!(global.FogPayments && global.FogPayments.enabled());
      var reason = null;
      if (!access) reason = 'The book\'s price couldn\'t be checked. Reload the page.';
      else if (!(access.bookPricing >= 4)) reason = 'Checkout for the campaign book isn\'t open on the server yet. Nothing can be bought from this page until it is.';
      else if (access.bookGroupUnlocked) reason = 'The book is already unlocked for everyone in the campaign.';
      else if (bookPrice() == null) reason = 'The book is already included for this campaign.';
      else if (!live && !demoPay) reason = 'Payments aren\'t switched on for this site yet, so nothing can be bought, and no purchase is ever recorded from this page.';
      var can = !reason && !confirming;
      return { canBuy: can, live: live, note: reason || (live ? 'Secure checkout by Paddle. The book unlocks for everyone as soon as Paddle confirms the payment.'
        : 'Demo payments are on: checkout simulates the payment with a test card (no money moves). The book unlocks once the server records the payment.') };
    }
    var bookFreeRead = false; // set by drawBook: the server lets everyone read the book here for free (free core)
    function bindingPanel(mode) {
      var name = ctx.campaign.name;
      var st = buyState();
      var price = bookPrice();
      var dismiss = copy && copy.offerOpen ? '<button type="button" class="btn btn-secondary btn-sm" data-mm="not-now">Not now</button>'
        : mode === 'panel' ? '<button type="button" class="btn btn-secondary btn-sm" data-mm="close-binding">Close</button>' : '';
      var includes = [
        bookFreeRead ? 'Reading it here stays free for everyone, with or without the purchase.' : 'Everyone in the campaign reads it here, now and after the campaign ends.',
        'Each member can export a clean copy to print or save as a PDF.',
        isDm ? 'You can still correct its text, for good.' : 'The Dungeon Master can still correct its text, for good.',
      ].map(function (t) { return '<li>' + esc(t) + '</li>'; }).join('');
      return '<section class="cw-card bo-offer" id="bo-offer" aria-labelledby="bo-title">' +
        '<div class="bo-intro"><div class="bo-intro-text"><p class="bo-eyebrow">' + (archived ? 'The campaign has ended' : 'The campaign book') + '</p>' +
          '<h3 class="bo-title" id="bo-title">' + (bookFreeRead ? 'Export the book, for the whole group' : 'Read and export the book, for the whole group') + '</h3>' +
          '<p>Every recap, battle, quote, map and moment of <strong>' + esc(name) + '</strong>, in one chronicle. ' + (bookFreeRead ? 'One optional, one-time purchase lets everyone in the campaign export a clean copy to print or save as a PDF.' : 'One optional, one-time purchase opens it for everyone in the campaign, for good.') + '</p></div>' +
          (dismiss ? '<div class="bo-intro-actions">' + dismiss + '</div>' : '') + '</div>' +
        '<div class="bo-body"><div class="bo-choose">' +
          '<ul class="bo-includes">' + includes + '</ul>' +
        '</div>' +
        '<aside class="bo-total" aria-label="The book"><div class="bo-preview">' + B().coverHtml('leather', name, 'md', 'A chronicle of the campaign') + '</div>' +
          '<p class="bo-total-label">Whole group, one time</p><strong class="bo-total-sum">' + (price != null ? money(price) : 'Included') + '</strong>' +
          (confirming ? '<p class="cw-banner" role="status"><strong>Confirming your payment…</strong> This usually takes a few seconds; the book opens for everyone as soon as the payment provider confirms it.</p>' : '') +
          '<button type="button" class="btn btn-primary" data-mm="buy-book"' + (st.canBuy ? '' : ' disabled') + '>' + esc(price != null ? 'Unlock the book · ' + money(price) : 'Unlock the book') + '</button>' +
          '<p class="cw-muted cw-fine">' + esc(st.note) + '</p>' +
          '<p class="cw-muted cw-fine bo-honest">The book on this site is watermarked with the reader\'s name and can\'t be printed, saved or copied here. Screenshots can\'t be fully blocked in a browser. The exported copy is the clean version to keep.</p>' +
        '</aside></div></section>';
    }
    // Other tabs: a short reminder while the end-of-campaign offer is open.
    function drawBindingNote() {
      var el = host.querySelector('#mm-binding');
      if (!el) return;
      if (!copy || !copy.offerOpen || tab === 'book') { el.innerHTML = ''; return; }
      var price = bookPrice();
      el.innerHTML = '<div class="cw-banner bo-ended" role="status"><p><strong>The campaign has ended.</strong> Keep its book: one optional purchase' + (price != null ? ' (' + money(price) + ')' : '') + ' unlocks it for everyone in the campaign, for good.</p>' +
        '<div class="bo-ended-actions"><button type="button" class="btn btn-primary btn-sm" data-mm-tab="book">See the book</button><button type="button" class="btn btn-secondary btn-sm" data-mm="not-now">Not now</button></div></div>';
    }
    function drawBinding() {
      var slot = body.querySelector('#mm-binding-slot');
      if (!slot) return;
      slot.innerHTML = chooserOpen || (copy && copy.offerOpen) ? bindingPanel('panel') : '';
      var bar = body.querySelector('[data-mm="open-copy"]');
      // one crimson button at a time: the copy button steps back while the offer (with its own button) is open
      if (bar) { bar.classList.toggle('btn-primary', !slot.innerHTML); bar.classList.toggle('btn-secondary', !!slot.innerHTML); }
    }
    var lastBlocked = 0;
    function onBlocked() {
      if (Date.now() - lastBlocked < 4000) return;
      lastBlocked = Date.now();
      UI().notice('Printing, saving and copying are turned off for the book on the site. ' + (copy && copy.hasCopy ? 'Open the digital copy to print it or save it as a PDF.' : 'Once the book is unlocked for the group, each member can open a clean digital copy to print or save.'));
    }

    // ---- Book ---------------------------------------------------------------------------------------------------
    function dropGuard() { if (guard) { guard.destroy(); guard = null; } }
    async function drawBook() {
      dropGuard();
      // Free core (2026-12-22): reading the book here is free for everyone in the campaign; only the export is bought.
      // The server allows that once supabase/migrations/20261222120000_free_core.sql is applied. Until then it refuses
      // an unpaid book, and the page shows the offer as before.
      var freeRead = false;
      if (!access.bookUnlocked) {
        // Back from the payment page: start waiting for the server's confirmation before drawing, so the banner is there at once.
        if (location.search.indexOf('checkout=success') >= 0) watchCheckout();
        if (!alive || tab !== 'book') return;
        body.innerHTML = '<p class="cw-loading" role="status">Opening the book…</p>';
        var probe = await D().getBook(ctx.id);
        if (!alive || tab !== 'book') return;
        if (!probe.ok) { body.innerHTML = '<div id="mm-binding-slot">' + bindingPanel('page') + '</div>'; return; }
        freeRead = true;
      }
      bookFreeRead = freeRead;
      body.innerHTML = '<p class="cw-loading" role="status">Opening the book…</p>';
      // The book and the DM's designed version of it (shared with the whole campaign) load together.
      var pair = await Promise.all([D().getBook(ctx.id), D().getBookDesign ? D().getBookDesign(ctx.id) : Promise.resolve({ ok: false, notSetUp: true })]);
      var res = pair[0];
      var designRes = pair[1];
      if (!alive || tab !== 'book') return;
      if (!res.ok) { body.innerHTML = '<div class="cw-card cw-empty"><p>' + esc(res.message) + '</p></div>'; return; }
      var imgUrls = await D().memoryImageUrls(B().imagePaths(res.book));
      if (!alive || tab !== 'book') return;
      var bookHtml = B().render(res.book, imgUrls);
      // Correcting the book's text is rare: it sits behind "More options" (DM only).
      // (Correcting the text is part of the bought book: save_campaign_book_design still needs the unlock.)
      var editBtns = isDm && !archived && !freeRead ? '<details class="lb-book-more"><summary>More options</summary><div class="lb-book-more-body">' +
        '<button type="button" class="btn btn-secondary btn-sm" data-mm="edit-book">Correct the book\'s text</button>' +
        '<button type="button" class="btn btn-secondary btn-sm" data-mm="reset-book" style="display:none">Undo all corrections</button></div></details>' : '';
      var mine = !!(copy && copy.hasCopy);
      var latest = mine && copy.copies.length ? copy.copies[copy.copies.length - 1] : null;
      var gift = latest && latest.giftFrom ? ', a gift from ' + esc(latest.giftFrom) : '';
      var readLine = freeRead ? 'Free to read here for everyone in the campaign. A clean copy to print or save as a PDF is an optional one-time purchase.'
        : access.bookForever ? 'Kept for good: everyone in the campaign can read the book here.'
        : access.bookPurchased ? 'Open for the whole campaign, for good' + (access.bookPurchasedBy ? ', thanks to ' + esc(access.bookPurchasedBy) : '') + '.'
          : access.bookIncludedByPlan ? 'Included for this campaign: everyone in it can read the book here.'
            : 'You can read it here because you have your own copy.';
      var copyLine = latest ? ' Your copy' + (copy.hasPrinted ? ' (printed, digital included)' : '') + gift + ' is ready to export.' : '';
      // Your own older copy, without the group unlock: the group can still be given the book.
      var more = !access.bookGroupUnlocked && bookPrice() != null ? '<button type="button" class="btn ' + (freeRead && !mine ? 'btn-primary' : 'btn-secondary') + ' btn-sm" data-mm="choose-binding" aria-expanded="' + chooserOpen + '">' + (freeRead && !mine ? 'Export (print or PDF)' : 'Unlock for everyone') + '</button>' : '';
      // Two actions: read it here, or export the clean copy (print or save as PDF).
      body.innerHTML = '<div id="mm-binding-slot"></div>' +
        '<div class="cw-book-bar lb-book-bar"><div class="lb-book-bar-text"><p>' + readLine + copyLine + '</p></div>' +
        '<div class="cw-book-bar-actions"><button type="button" class="btn btn-secondary btn-sm" data-mm="read-book">Read the book</button>' + more +
          (mine ? '<button type="button" class="btn btn-primary btn-sm" data-mm="open-copy">Export (print or PDF)</button>' : '') + '</div></div>' +
        editBtns +
        '<p class="cw-muted cw-fine bo-guard-note">The book on this page carries your name and can\'t be printed or copied here. ' + (mine ? 'Use Export for the clean version.' : 'The clean, printable version comes with your own copy.') + '</p>' +
        '<div class="bo-reader" id="mm-reader" tabindex="-1">' + bookHtml + '</div>';
      drawBinding();
      var reader = body.querySelector('#mm-reader');
      if (global.FogBookEditor) {
        var bookArticle = body.querySelector('.cw-book');
        if (bookArticle) {
          // Everyone sees the designed book; only the DM edits it. Without the server table (not set up yet) the DM keeps
          // a design in this browser, as before.
          bookEditorInst = global.FogBookEditor.attach(bookArticle, ctx.id, function () { drawBook(); }, {
            canEdit: isDm && !archived && !freeRead,
            design: designRes.ok ? designRes.design : null,
            store: designRes.ok ? {
              save: function (html, source, version) { return D().saveBookDesign(ctx.id, html, source, version); },
              remove: function () { return D().deleteBookDesign(ctx.id); },
            } : null,
            uploadImage: function (file) { return D().uploadMemoryImage(ctx.id, 'players', file); },
            resolveImages: function (paths) { return D().memoryImageUrls(paths); },
            readerName: readerName(),
            onBlocked: onBlocked,
          });
          if (!designRes.ok && !designRes.notSetUp) UI().notice(designRes.message, 'error');
          var resetBtn = body.querySelector('[data-mm="reset-book"]');
          if (resetBtn && bookEditorInst.hasSaved()) resetBtn.style.display = '';
          // A saved (edited) book keeps its pictures as storage references: give them fresh signed URLs.
          if (bookEditorInst.hasSaved() && LE()) {
            var saved = Array.from(bookArticle.querySelectorAll('img[data-mem-path]')).map(function (i) { return i.getAttribute('data-mem-path'); });
            if (saved.length) D().memoryImageUrls(saved).then(function (u) { if (alive) LE().refreshImages(bookArticle, u); });
          }
        }
      }
      guard = B().protect(reader, { name: readerName(), onBlocked: onBlocked });
    }

    // ---- The digital copy (only for people the server says have one) ---------------------------------------------
    function closeCopy() {
      if (!copyEl) return;
      if (copyEl.parentNode) copyEl.parentNode.removeChild(copyEl);
      copyEl = null;
      document.body.classList.remove('bo-copy-open');
      document.removeEventListener('keydown', copyKeys, true);
      var b = host.querySelector('[data-mm="open-copy"]');
      if (b) b.focus();
    }
    function copyKeys(e) { if (e.key === 'Escape') { e.preventDefault(); closeCopy(); } }
    async function openCopy(btn) {
      if (copyEl) return;
      btn.disabled = true;
      var fresh = await Copies.mine(ctx.id);   // ask the server again: the copy is never opened on the page's word alone
      if (!alive) return;
      if (!fresh.ok || !fresh.copy.hasCopy) { btn.disabled = false; UI().notice(fresh.ok ? 'The server has no copy of the book for you.' : fresh.message, 'error'); return; }
      copy = fresh.copy;
      var pair = await Promise.all([D().getBook(ctx.id), D().getBookDesign ? D().getBookDesign(ctx.id) : Promise.resolve({ ok: false })]);
      if (!alive) return;
      btn.disabled = false;
      if (!pair[0].ok) { UI().notice(pair[0].message, 'error'); return; }
      var book = pair[0].book;
      var urls = await D().memoryImageUrls(B().imagePaths(book));
      if (!alive) return;
      var name = copy.name || readerName();
      var cov = B().coverOf(copy.cover);
      var title = (book.campaign && book.campaign.name) || ctx.campaign.name;
      var el = document.createElement('div');
      el.className = 'bo-copy';
      el.setAttribute('role', 'dialog');
      el.setAttribute('aria-modal', 'true');
      el.setAttribute('aria-labelledby', 'bo-copy-title');
      el.innerHTML = '<header class="bo-copy-top"><div class="bo-copy-head"><p class="bo-eyebrow">Export · your copy</p><h2 id="bo-copy-title">' + esc(title) + '</h2></div>' +
        '<p class="bo-copy-hint">Print it, or choose “Save as PDF” as the printer. Every page carries your name.</p>' +
        '<div class="bo-copy-actions"><button type="button" class="btn btn-primary btn-sm" data-bo="print">Print or save as PDF</button><button type="button" class="btn btn-secondary btn-sm" data-bo="close">Close</button></div></header>' +
        '<div class="bo-copy-desk"><div class="bo-copy-sheet"><section class="bo-copy-cover">' + B().coverHtml(cov.id, title, 'lg', 'A chronicle of the campaign') + '</section>' +
        B().render(book, urls) + '<p class="bo-copy-end">Digital copy for ' + esc(name) + ' · Fog of the Dragon</p></div></div>' +
        '<div class="bo-copy-runfoot" aria-hidden="true">Digital copy for ' + esc(name) + '</div>';
      var article = el.querySelector('.cw-book');
      var design = pair[1] && pair[1].ok && pair[1].design;
      if (article && design && design.html && global.FogBookEditor && global.FogBookEditor.sanitize) {
        article.innerHTML = global.FogBookEditor.sanitize(design.html);
        var paths = Array.from(article.querySelectorAll('img[data-mem-path]')).map(function (i) { return i.getAttribute('data-mem-path'); });
        if (paths.length && LE()) D().memoryImageUrls(paths).then(function (u) { if (alive && copyEl === el) LE().refreshImages(article, u); });
      }
      el.addEventListener('click', function (e) {
        var b = e.target.closest('[data-bo]');
        if (!b) return;
        if (b.getAttribute('data-bo') === 'close') closeCopy();
        else global.print();
      });
      copyEl = el;
      document.body.appendChild(el);
      document.body.classList.add('bo-copy-open');
      document.addEventListener('keydown', copyKeys, true);
      el.querySelector('[data-bo="close"]').focus();
    }

    function draw() {
      if (!alive) return;
      host.querySelectorAll('.lb-tabs [data-mm-tab]').forEach(function (b) { var on = b.getAttribute('data-mm-tab') === tab; b.classList.toggle('is-active', on); b.setAttribute('aria-selected', String(on)); });
      if (MORE_TABS.indexOf(tab) >= 0) moreTabs = true;
      drawMoreTabs();
      var act = host.querySelector('#mm-actions');
      if (act) act.innerHTML = canWrite() ? '<button type="button" class="btn btn-primary btn-sm" data-mm="recap-new">Write a recap</button>' : '';
      drawLock();
      drawBindingNote();
      if (tab !== 'book') { dropGuard(); chooserOpen = false; }
      if (loadError) { body.innerHTML = '<div class="cw-card cw-empty"><p>' + esc(loadError) + '</p><button type="button" class="btn btn-secondary btn-sm" data-mm="reload">Try again</button></div>'; return; }
      if (tab !== 'sessions' && sessionsView) { sessionsView.cleanup(); sessionsView = null; }
      if (tab === 'archive') drawArchive(); else if (tab === 'sessions') drawSessions(); else if (tab === 'recaps') drawRecaps(); else if (tab === 'history') drawHistory(); else drawBook();
    }
    function drawMoreTabs() {
      var box = host.querySelector('#mm-more-tabs'), btn = host.querySelector('[data-mm-more]');
      if (!box || !btn) return;
      box.hidden = !moreTabs;
      btn.setAttribute('aria-expanded', String(moreTabs));
      btn.textContent = moreTabs ? 'Less' : 'More';
    }
    function drawSessions() {
      if (!global.FogLogbookSessions) { body.innerHTML = '<p class="cw-muted">Sessions couldn\'t be loaded.</p>'; return; }
      if (sessionsView && body.contains(sessionsView.host)) { sessionsView.refresh(memories, meetings); return; }
      if (sessionsView) sessionsView.cleanup();
      body.innerHTML = '<div id="mm-sessions"></div>';
      var sh = body.querySelector('#mm-sessions');
      sessionsView = global.FogLogbookSessions.mount(sh, ctx, { memories: memories, meetings: meetings, canWrite: canWrite, imageUrls: function () { return urls; }, openEditor: function (m, preset) { editor(m, preset); }, reload: load });
      sessionsView.host = sh;
    }

    // ---- Editor -------------------------------------------------------------------------------------------------
    var PICTURE_ICON = '<svg viewBox="0 0 24 24" width="28" height="28" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="m21 15-5-5L5 21"/></svg>';
    var MAX_CONTENT = 20000;
    var OTHER_AUDIENCE = 'This image was uploaded for the other audience. Remove it and add it again after choosing who can read the memory.';
    var editorSeq = 0;
    function editorTitle(kind, editing) { return kind === 'recap' ? (editing ? 'Edit recap' : 'Write a recap') : (editing ? 'Edit memory' : 'New memory'); }

    function editor(existing, preset) {
      var m = Object.assign({ kind: 'event', title: '', content: '', occurredOn: '', meetingId: '', subject: '', imagePath: null, recap: null, visibility: 'players', status: 'draft', sessionId: undefined }, existing || preset || {});
      var recap = m.recap || {};
      var pendingImage = { path: m.imagePath, uploaded: null, removed: false };
      var uploadedHere = [];   // every picture uploaded while this dialog is open (removed again unless the saved memory uses it)
      var saved = false;
      var done = meetings.filter(function (x) { return x.status === 'completed'; });
      var fileId = 'mm-file-' + (++editorSeq);
      var isRecap = m.kind === 'recap';
      var OTHER_SECTIONS = B().RECAP_SECTIONS.filter(function (x) { return x[0] !== 'moments'; });
      var sessionList = sessions.slice().sort(function (x, y) { return y.number - x.number; });
      // "More options" opens by itself when something in it is already set, so nothing is ever hidden by surprise.
      var moreOpen = !!(existing && (m.visibility === 'dm' || m.imagePath || m.subject || (m.kind !== 'recap' && m.kind !== 'event') ||
        OTHER_SECTIONS.some(function (x) { return recap[x[0]]; })));
      var d = UI().dialog('<form class="cw-dialog-body cw-editor cw-mem-editor lb-editor" novalidate><h2 class="cw-dialog-title" data-mm-heading>' + editorTitle(m.kind, !!existing) + '</h2>' +
        '<label class="cw-field"><span>Title</span><input class="form-control" name="title" maxlength="160" required value="' + esc(m.title) + '" placeholder="' + (isRecap ? 'Session 4: The ambush at the bridge' : '') + '"></label>' +
        '<section class="cw-mem-sec lb-story" aria-labelledby="mm-content-label"><h3 class="cw-mem-sec-title" id="mm-content-label">' + (m.kind === 'quote' ? 'The words, exactly as said at the table' : 'The story') + '</h3>' +
          '<p class="cw-mem-sec-hint" data-story-hint>' + (isRecap ? 'What happened, in a few lines. Write it for the players: they read it before the next game.' : 'Write it like a page of the chronicle.') + '</p><div id="mm-rich-editor"></div></section>' +
        '<label class="cw-field lb-key" data-recap-key' + (isRecap ? '' : ' hidden') + '><span>Key moments <span class="cw-mem-opt">optional, one per line</span></span>' +
          '<textarea class="form-control" name="r_moments" rows="4" maxlength="6000" placeholder="For example:&#10;The party spared the goblin chief&#10;Mira found the silver key">' + esc(recap.moments || '') + '</textarea></label>' +
        '<details class="lb-more-opts"' + (moreOpen ? ' open' : '') + '><summary>More options <span class="cw-muted">date, type, picture, who can read it</span></summary>' +
          '<div class="cw-field-row"><label class="cw-field"><span>Type</span><select class="form-control" name="kind">' + KINDS.map(function (k) { return '<option value="' + k[0] + '"' + (m.kind === k[0] ? ' selected' : '') + '>' + esc(k[1]) + '</option>'; }).join('') + '</select></label>' +
          '<label class="cw-field"><span>Date it happened</span><input class="form-control" type="date" name="occurredOn" value="' + esc(m.occurredOn || '') + '"></label></div>' +
          '<div class="cw-field-row">' + (sessionList.length ? '<label class="cw-field"><span>Session</span><select class="form-control" name="sessionId"><option value="">Not tied to a session</option>' +
            sessionList.map(function (x) { return '<option value="' + esc(x.id) + '"' + (m.sessionId === x.id ? ' selected' : '') + '>Session ' + x.number + (x.title && x.title !== 'Session ' + x.number ? ': ' + esc(x.title) : '') + '</option>'; }).join('') + '</select></label>' : '') +
          '<label class="cw-field"><span>Meeting</span><select class="form-control" name="meetingId"><option value="">Not tied to a meeting</option>' + done.map(function (x) { return '<option value="' + esc(x.id) + '"' + (m.meetingId === x.id ? ' selected' : '') + '>' + esc(x.title) + '</option>'; }).join('') + '</select></label></div>' +
          '<label class="cw-field"><span>Character, NPC or place</span><input class="form-control" name="subject" maxlength="120" value="' + esc(m.subject) + '"></label>' +
          '<section class="cw-mem-sec" data-recap' + (isRecap ? '' : ' hidden') + '><h3 class="cw-mem-sec-title">More recap sections</h3><p class="cw-muted">Fill in what applies. <button type="button" class="cv-link-btn" data-mm="from-summary">Start from the meeting\'s own summary</button> (copies the summary the DM wrote when completing the meeting; nothing is invented).</p>' +
            OTHER_SECTIONS.map(function (x) { return '<label class="cw-field"><span>' + x[1] + '</span><textarea class="form-control" name="r_' + x[0] + '" rows="3" maxlength="6000">' + esc(recap[x[0]] || '') + '</textarea></label>'; }).join('') + '</section>' +
          (fullLogbook() || m.imagePath
            ? '<section class="cw-mem-sec cw-mem-picture" aria-labelledby="mm-sec-pic"><h3 class="cw-mem-sec-title" id="mm-sec-pic">Main picture or map <span class="cw-mem-opt">optional</span></h3>' +
              '<div class="cw-mem-drop" id="mm-img"></div><input class="cw-mem-file" id="' + fileId + '" type="file" accept="image/png,image/jpeg,image/webp,image/gif" name="image" aria-label="Main picture or map"></section>'
            : '<section class="cw-mem-sec cw-mem-picture is-locked"><h3 class="cw-mem-sec-title">Main picture or map</h3>' +
              '<p class="cw-muted">Pictures can\'t be added to this campaign\'s Logbook right now.</p><div id="mm-img" hidden></div></section>') +
          '<fieldset class="cw-fieldset cw-mem-vis"><legend>Who can read it</legend>' +
          '<label class="cw-mem-vis-opt"><input type="radio" name="visibility" value="players"' + (m.visibility === 'players' ? ' checked' : '') + '><span><strong>The party</strong><small>Once published, in the Logbook and the campaign book.</small></span></label>' +
          '<label class="cw-mem-vis-opt"><input type="radio" name="visibility" value="dm"' + (m.visibility === 'dm' ? ' checked' : '') + '><span><strong>DM only</strong><small>Private notes: never shown to players or in the book.</small></span></label></fieldset>' +
        '</details>' +
        '<p class="cw-form-error" role="alert" hidden></p><div class="cw-dialog-actions"><button type="button" class="btn btn-secondary btn-sm" data-dialog-close>Cancel</button><button type="submit" class="btn btn-secondary btn-sm" data-mm-save="draft">Save draft</button>' +
        '<button type="submit" class="btn btn-primary btn-sm" data-mm-save="published">' + (m.visibility === 'dm' ? 'Save as DM note' : 'Publish to party') + '</button></div></form>', { label: isRecap ? 'Recap' : 'Memory', onClose: onClose });
      var f = d.el.querySelector('form');
      var err = f.querySelector('.cw-form-error');
      var mode = 'draft';
      var richEd = null;
      var richContainer = f.querySelector('#mm-rich-editor');
      function showError(text) { err.textContent = text; err.hidden = false; err.scrollIntoView({ block: 'nearest' }); }
      function visibility() { return f.querySelector('input[name=visibility]:checked').value; }

      // Closing without saving removes the pictures uploaded in this dialog, and the editor's page listeners.
      function onClose() {
        global.removeEventListener('click', keepOpen, true);
        if (richEd) richEd.destroy();
        if (!saved && uploadedHere.length) removeImages(uploadedHere, existing && existing.id);
      }
      // A text selection dragged out of the dialog ends with a click on the backdrop: that must not close it.
      var pressInside = false;
      d.el.addEventListener('mousedown', function (e) { pressInside = e.target !== d.el; });
      function keepOpen(e) { if (e.target === d.el && pressInside) e.stopPropagation(); pressInside = false; }
      global.addEventListener('click', keepOpen, true);

      if (richContainer && LE()) {
        richEd = LE().create(richContainer, {
          value: m.content, maxLength: MAX_CONTENT, simple: true,
          placeholder: m.kind === 'quote' ? 'The words, exactly as said at the table' : m.kind === 'recap' ? 'The party reached the ruined chapel at dusk…' : 'Write your content here...',
          // Pictures go to the folder of the audience chosen right now (players / DM); saving checks they still match.
          allowVideo: fullLogbook(),
          uploadImage: !fullLogbook() ? null : async function (file) {
            var up = await D().uploadMemoryImage(ctx.id, visibility(), file);
            if (!up.ok) return up;
            uploadedHere.push(up.path);
            loadStorage();
            var u = await D().memoryImageUrls([up.path]);
            return { ok: true, path: up.path, url: u[up.path] || null };
          },
          resolveImages: function (paths) { return D().memoryImageUrls(paths); },
        });
      }
      f.querySelectorAll('[data-mm-save]').forEach(function (b) { b.addEventListener('click', function () { mode = b.getAttribute('data-mm-save'); }); });

      async function showImage(uploading) {
        var el = f.querySelector('#mm-img');
        var path = pendingImage.removed ? null : (pendingImage.uploaded || pendingImage.path);
        if (uploading) { el.className = 'cw-mem-drop is-busy'; el.innerHTML = '<p class="cw-mem-drop-busy" role="status">Uploading the picture…</p>'; return; }
        if (!path) {
          el.className = 'cw-mem-drop is-empty';
          el.innerHTML = '<label class="cw-mem-drop-target" for="' + fileId + '">' + PICTURE_ICON + '<strong>Drop a picture here or choose a file</strong><small>JPEG, PNG or WebP. Shown at the top of the memory and in the book.</small></label>';
          return;
        }
        var u = await D().memoryImageUrls([path]);
        el.className = 'cw-mem-drop has-image';
        el.innerHTML = (u[path] ? '<img class="cw-mem-drop-img" src="' + esc(u[path]) + '" alt="Main picture">' : '<p class="cw-muted">Picture attached.</p>') +
          '<div class="cw-mem-drop-actions"><label class="btn btn-secondary btn-sm" for="' + fileId + '">Replace</label><button type="button" class="cv-link-btn cv-danger" data-mm="drop-image">Remove picture</button></div>';
      }
      showImage();

      async function uploadMain(file) {
        err.hidden = true;
        if (!file || !/^image\//.test(file.type || '')) { showError('That file isn\'t a picture. Use a JPEG, PNG or WebP image.'); return; }
        var vis = visibility();
        showImage(true);
        var up = await D().uploadMemoryImage(ctx.id, vis, file);
        if (!up.ok) { showError(up.message); showImage(); return; }
        uploadedHere.push(up.path);
        loadStorage();
        pendingImage.uploaded = up.path; pendingImage.removed = false; pendingImage.visibilityAtUpload = vis;
        showImage();
      }
      var drop = f.querySelector('#mm-img');
      drop.addEventListener('dragover', function (e) { if (e.dataTransfer && Array.from(e.dataTransfer.types || []).indexOf('Files') >= 0) { e.preventDefault(); drop.classList.add('is-over'); } });
      drop.addEventListener('dragleave', function () { drop.classList.remove('is-over'); });
      drop.addEventListener('drop', function (e) {
        e.preventDefault();
        drop.classList.remove('is-over');
        var file = e.dataTransfer && e.dataTransfer.files[0];
        if (file) uploadMain(file);
      });

      f.addEventListener('change', function (e) {
        if (e.target.name === 'kind') {
          var rk = e.target.value === 'recap';
          f.querySelector('[data-recap]').hidden = !rk;
          f.querySelector('[data-recap-key]').hidden = !rk;
          f.querySelector('[data-mm-heading]').textContent = editorTitle(e.target.value, !!existing);
          f.querySelector('#mm-content-label').textContent = e.target.value === 'quote' ? 'The words, exactly as said at the table' : 'The story';
        } else if (e.target.name === 'visibility') {
          f.querySelector('[data-mm-save="published"]').textContent = visibility() === 'dm' ? 'Save as DM note' : 'Publish to party';
        } else if (e.target.name === 'image' && e.target.files[0]) {
          uploadMain(e.target.files[0]);
          e.target.value = '';
        }
      });
      f.addEventListener('click', function (e) {
        var b = e.target.closest('[data-mm]');
        if (!b) return;
        if (b.getAttribute('data-mm') === 'drop-image') { pendingImage.removed = true; showImage(); }
        else if (b.getAttribute('data-mm') === 'from-summary') {
          var t = meetings.find(function (x) { return x.id === f.meetingId.value; });
          if (!t || !t.summary) { showError('Choose a meeting that has a summary first.'); return; }
          err.hidden = true;
          if (!f.r_happened.value.trim()) f.r_happened.value = t.summary;
          else UI().confirm({ title: 'Replace "What happened"?', message: 'The text you wrote is replaced with the meeting summary.', confirmLabel: 'Replace' }).then(function (ok) { if (ok) f.r_happened.value = t.summary; });
        }
      });
      f.addEventListener('submit', async function (e) {
        e.preventDefault();
        var vis = visibility();
        var folder = vis === 'players' ? 'players' : 'dm';
        var imagePath = pendingImage.removed ? null : (pendingImage.uploaded || pendingImage.path);
        // The image lives in the folder that matches who may see it; moving a memory between audiences needs a fresh upload.
        if (imagePath && imagePath.split('/')[1] !== folder) { showError(OTHER_AUDIENCE); return; }
        var content = richEd ? richEd.getValue() : (f.content ? f.content.value : '');
        if (content.length > MAX_CONTENT) { showError('This memory is too long to save (' + content.length.toLocaleString() + ' of ' + MAX_CONTENT.toLocaleString() + ' characters, formatting included). Shorten it or split it into two memories.'); return; }
        var inline = inlinePaths(content);
        if (inline.some(function (p) { return p.split('/')[0] !== ctx.id; })) { showError('A picture in the content belongs to another campaign. Remove it and add it again here.'); return; }
        if (inline.some(function (p) { return p.split('/')[1] !== folder; })) { showError('A picture in the content was uploaded for the other audience. Remove it and add it again after choosing who can read the memory.'); return; }
        var kind = f.kind.value;
        var rc = null;
        if (kind === 'recap') { rc = {}; B().RECAP_SECTIONS.forEach(function (s) { if (f['r_' + s[0]] && f['r_' + s[0]].value.trim()) rc[s[0]] = f['r_' + s[0]].value.trim(); }); }
        var res = await D().saveMemory(ctx.id, {
          id: existing && existing.id, kind: kind, title: f.title.value, content: content, occurredOn: f.occurredOn.value || null, meetingId: f.meetingId.value || null,
          subject: f.subject.value, imagePath: imagePath, recap: rc, visibility: vis, status: mode, sessionId: f.sessionId ? (f.sessionId.value || null) : m.sessionId,
        });
        if (!res.ok) { showError(res.message); return; }
        // Tidy storage: pictures uploaded here but not used, and pictures this memory no longer shows.
        var keep = {};
        inline.concat(imagePath ? [imagePath] : []).forEach(function (p) { keep[p] = true; });
        var dropped = uploadedHere.concat(existing ? [existing.imagePath].concat(inlinePaths(existing.content)) : []).filter(function (p) { return p && !keep[p]; });
        saved = true;
        removeImages(dropped, (existing && existing.id) || (res.memory && res.memory.id));
        d.close();
        UI().notice(mode === 'published' ? (vis === 'players' ? 'Published: the party can read it in the Logbook.' : 'Saved as a DM-only note.') : 'Draft saved. Players can\'t see it until you publish it.');
        load();
      });
      f.title.focus();
    }

    // ---- Events -------------------------------------------------------------------------------------------------
    host.addEventListener('click', async function (e) {
      var t = e.target.closest('[data-mm-tab]');
      if (t) { tab = t.getAttribute('data-mm-tab'); history.replaceState(null, '', '#logbook' + (tab === 'recaps' ? '' : '/' + tab)); draw(); return; }
      if (e.target.closest('[data-mm-more]')) {
        // "Less" while one of the extra tabs is open goes back to the recaps
        moreTabs = !moreTabs;
        if (!moreTabs && MORE_TABS.indexOf(tab) >= 0) { tab = 'recaps'; history.replaceState(null, '', '#logbook'); draw(); } else drawMoreTabs();
        return;
      }
      var b = e.target.closest('[data-mm]');
      if (!b) return;
      var a = b.getAttribute('data-mm');
      var m = memories.find(function (x) { return x.id === b.getAttribute('data-id'); });
      if (a === 'new') editor(null);
      else if (a === 'recap-new') editor(null, recapPreset(waiting[0]));
      else if (a === 'recap-for') editor(null, recapPreset(waiting[Number(b.getAttribute('data-i'))]));
      else if (a === 'reload') load();
      else if (a === 'more') {
        var id = b.getAttribute('data-id');
        expanded[id] = !expanded[id];
        var card = b.closest('.cw-memory');
        fitCard(card);
        if (!expanded[id]) card.scrollIntoView({ block: 'nearest' });
      }
      else if (a === 'choose-binding') {
        chooserOpen = !chooserOpen;
        b.setAttribute('aria-expanded', String(chooserOpen));
        drawBinding();
        var panel = body.querySelector('#bo-offer');
        if (panel) panel.scrollIntoView({ block: 'nearest' });
      }
      else if (a === 'close-binding') { chooserOpen = false; drawBinding(); var cb = body.querySelector('[data-mm="choose-binding"]'); if (cb) { cb.setAttribute('aria-expanded', 'false'); cb.focus(); } }
      else if (a === 'not-now') {
        b.disabled = true;
        var nn = await Copies.dismiss(ctx.id);
        if (!alive) return;
        if (!nn.ok) { b.disabled = false; UI().notice(nn.message, 'error'); return; }
        if (copy) { copy.offerOpen = false; copy.dismissed = true; }
        chooserOpen = false;
        UI().notice('Not now. The book stays available in Logbook → Campaign book whenever you want it.');
        drawBindingNote();
        if (tab === 'book') { if (access.bookUnlocked) drawBinding(); else draw(); }
      }
      else if (a === 'buy-book') {
        if (!buyState().canBuy) return; // the button is disabled too; the reason is shown under it
        b.disabled = true;
        var st = buyState();
        if (st.live) {
          // Paddle: the server picks the price from the campaign owner's plan; the webhook unlocks the book.
          var pr = await global.FogPayments.buy('campaign_book', ctx.id, location.pathname + location.search + '#logbook/book');
          if (!alive) return;
          b.disabled = false;
          if (!pr.ok) UI().notice(pr.message, 'error');
          return;
        }
        // Demo checkout: the server prices the order again (create_order).
        var dm = global.FogPayments.buyWithDemoCheckout({ type: 'campaign_book', ref: ctx.id, title: 'Campaign book (whole group): ' + ctx.campaign.name, unitCents: bookPrice(), kindLabel: 'Campaign book' }, 'dashboard.html');
        if (!dm.ok) { b.disabled = false; UI().notice(dm.message, 'error'); }
      }
      else if (a === 'open-copy') openCopy(b);
      else if (a === 'read-book') { var rd = body.querySelector('#mm-reader'); if (rd) { rd.scrollIntoView({ behavior: 'smooth', block: 'start' }); rd.focus({ preventScroll: true }); } }
      else if (a === 'edit-book') { if (bookEditorInst) bookEditorInst.enterEdit(); }
      else if (a === 'reset-book') { if (bookEditorInst) bookEditorInst.resetToDefault(); }
      else if (a === 'edit' && m) editor(m);
      else if (a === 'recap') {
        var mt = meetings.find(function (x) { return x.id === b.getAttribute('data-meeting'); });
        editor(null, { kind: 'recap', title: 'Recap: ' + (mt ? mt.title : ''), meetingId: mt ? mt.id : '', occurredOn: mt ? mt.startsAt.slice(0, 10) : '', visibility: 'players' });
      } else if (a === 'toggle' && m) {
        var publish = m.status !== 'published';
        if (publish && m.visibility === 'dm' && !(await UI().confirm({ title: 'Publish a DM-only note?', message: 'It stays hidden from players and from the book. Only the DM sees it as "published".', confirmLabel: 'Publish' }))) return;
        var res = await D().saveMemory(ctx.id, Object.assign({}, m, { status: publish ? 'published' : 'draft' }));
        if (!res.ok) UI().notice(res.message, 'error'); else { UI().notice(publish ? 'Published.' : 'Back to draft: players no longer see it.'); load(); }
      } else if (a === 'delete' && m) {
        if (!(await UI().confirm({ title: 'Delete "' + m.title + '"?', message: 'It is removed from the archive and from the book. This can\'t be undone.', confirmLabel: 'Delete', danger: true }))) return;
        var res2 = await D().deleteMemory(m.id);
        if (!res2.ok) { UI().notice(res2.message, 'error'); return; }
        removeImages([m.imagePath].concat(inlinePaths(m.content)), m.id);
        UI().notice('Memory deleted.');
        load();
      }
    });
    host.addEventListener('input', function (e) {
      var f = e.target.getAttribute && e.target.getAttribute('data-mm-f');
      if (f && e.target.tagName === 'INPUT') { filter[f] = e.target.value; var pos = e.target.selectionStart; drawArchive(); var el = host.querySelector('[data-mm-f="q"]'); if (el) { el.focus(); el.setSelectionRange(pos, pos); } }
    });
    host.addEventListener('change', function (e) {
      var f = e.target.getAttribute && e.target.getAttribute('data-mm-f');
      if (f && e.target.tagName === 'SELECT') { filter[f] = e.target.value; drawArchive(); }
    });

    async function load() {
      var res = await Promise.all([D().featureAccess(ctx.id), D().listMemories(ctx.id), D().listMeetings(ctx.id)]);
      // Session numbers and dates for the recaps; without them the recaps still show (by their own dates).
      var ss = D().listSessions ? await D().listSessions(ctx.id) : null;
      sessions = ss && ss.ok ? ss.sessions : [];
      // Your copy and the payment switch: never block the Logbook (without them the offer just can't be bought).
      var extra = await Promise.all([Copies.mine(ctx.id), global.FogPayments && global.FogPayments.demo ? global.FogPayments.demo() : Promise.resolve({})]);
      if (!alive) return;
      var bad = res.find(function (r) { return !r.ok; });
      if (bad) { loadError = bad.message; draw(); return; }
      loadError = null;
      access = res[0].access; memories = res[1].memories; meetings = res[2].meetings;
      copy = extra[0].ok ? extra[0].copy : null;
      demoPay = !!(extra[1] && extra[1].demoPayments);
      urls = await D().memoryImageUrls(allPaths(memories));
      if (!alive) return;
      draw();
    }

    await load();
    loadStorage();
    var offs = [ctx.on('memory', load), ctx.on('session', load)];
    return function cleanup() { alive = false; closeCopy(); dropGuard(); if (bookEditorInst) bookEditorInst.destroy(); if (sessionsView) sessionsView.cleanup(); if (watchTimer) global.clearInterval(watchTimer); offs.forEach(function (off) { off(); }); };
  }

  global.FogCampaignPages = global.FogCampaignPages || {};
  global.FogCampaignPages.memories = { render: render };
})(window);
