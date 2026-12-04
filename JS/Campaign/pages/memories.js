/**
 * Logbook (formerly Memories & Recaps): the campaign's long-term archive, meeting recaps, the history log and the campaign book.
 *
 * Plan gate: writing needs the campaign DM's plan to include the Logbook (Dungeon Master or Dungeon Master);
 * the database refuses writes otherwise (and says so here). Reading what was published for players is always allowed.
 * Visibility: each memory is "players" or "DM only"; players only ever receive published player-visible ones.
 * Recaps are written by the DM (optionally starting from the meeting's own summary). No AI writes or publishes anything.
 * Content: rich text with text boxes, pictures (stored in the private campaign-memories bucket, in the folder of the memory's
 * audience, referenced by path and shown through signed URLs) and YouTube / Vimeo videos (played online, a link in print).
 * The book: unlocked by a purchase or the top plan (checked by the database, see campaign_book()). Prices per copy:
 * digital $19.99, printed $39.99; buying for the whole party at once (a copy for every active member) $14.99 / $34.99 each
 * (BOOK_PRICES). The server sets the real price: checkout opens only once campaign_feature_access reports
 * book_pricing >= 2 (per-copy pricing installed), and printed copies also need book_print_ready (a printing partner).
 * Until then the offer shows the prices with the button disabled, and says why, instead of pretending.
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
  // database plan ids → the names on the pricing page (dungeon-master = Adventurer, fogger-of-the-dragons = Dungeon Master)
  var PLAN_NAME = { free: 'Free', warlord: 'Free', adventurer: 'Adventurer', 'dungeon-master': 'Adventurer', 'fogger-of-the-dragons': 'Dungeon Master' };

  // The campaign book, per copy (cents). Buying for the whole party at once (a copy for every active member) costs less each.
  var BOOK_PRICES = { digital: { one: 1999, party: 1499 }, printed: { one: 3999, party: 3499 } };
  function money(c) { return '$' + (c / 100).toFixed(2); }
  function bookQuote(format, party, size) {
    var p = BOOK_PRICES[format] || BOOK_PRICES.digital;
    var copies = party && size >= 2 ? size : 1;
    var unit = copies > 1 ? p.party : p.one;
    return { copies: copies, unit: unit, total: unit * copies, saved: (p.one - unit) * copies };
  }

  function esc(s) { return UI().esc(s); }
  function kindLabel(k) { var f = KINDS.find(function (x) { return x[0] === k; }); return f ? f[1] : 'Memory'; }
  function para(t) { return String(t || '').split(/\n{2,}/).filter(Boolean).map(function (p) { return '<p>' + esc(p).replace(/\n/g, '<br>') + '</p>'; }).join(''); }

  async function render(host, ctx, params) {
    var alive = true;
    var isDm = ctx.isDm;
    var archived = ctx.campaign.status === 'archived';
    var tab = params.rest[0] === 'book' ? 'book' : params.rest[0] === 'history' ? 'history' : params.rest[0] === 'recaps' ? 'recaps' : params.rest[0] === 'sessions' ? 'sessions' : 'archive';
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
    var offer = { format: 'digital', party: false };   // the book offer's choice (digital | printed; just me | the whole party)
    function partySize() { return ctx.campaign.roster.filter(function (m) { return m.status === 'active'; }).length; }

    host.innerHTML = '<div class="cw-page cw-memories compendium-page"><header class="cw-page-head"><div><h2 class="cw-page-title">Logbook</h2>' +
      '<p class="cw-page-sub">The story of this campaign so far: recaps of each meeting, the moments worth keeping, and a book to read them in.</p></div>' +
      (isDm ? '<div class="cw-head-actions" id="mm-actions"></div>' : '') + '</header>' +
      '<div class="cw-tabs" role="tablist"><button type="button" role="tab" class="cw-tab" data-mm-tab="archive">Archive</button><button type="button" role="tab" class="cw-tab" data-mm-tab="sessions">Sessions</button><button type="button" role="tab" class="cw-tab" data-mm-tab="recaps">Recaps</button>' +
      '<button type="button" role="tab" class="cw-tab" data-mm-tab="book">Campaign book</button><button type="button" role="tab" class="cw-tab" data-mm-tab="history">History</button></div>' +
      '<div id="mm-lock"></div><div id="mm-body" role="tabpanel"></div></div>';
    var body = host.querySelector('#mm-body');

    function canWrite() { return isDm && !!access && !archived; }
    function fullLogbook() { return !!(access && access.memories); } // pictures, videos (and the book) need the Adventurer / Dungeon Master plan

    function drawLock() {
      var el = host.querySelector('#mm-lock');
      if (!access || access.memories) { el.innerHTML = ''; return; }
      el.innerHTML = '<div class="cw-banner"><strong>Basic Logbook.</strong> ' +
        (isDm ? 'You can write and publish text memories, quotes and recaps on every plan. Pictures, maps, videos, Foggy recap drafts and the campaign book come with the Adventurer and Dungeon Master plans (this campaign is on <strong>' + esc(PLAN_NAME[access.ownerPlan] || access.ownerPlan) + '</strong>). <a href="' + esc(ctx.dashboardUrl('#upgrade')) + '">See the plans</a>.'
          : 'Your Dungeon Master writes the campaign\'s memories here. Pictures, maps, videos and the campaign book come with the Adventurer and Dungeon Master plans.') + '</div>';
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
      if (memories.length) return '<div class="cw-card cw-empty"><h3>Nothing matches</h3><p>Try another search, kind or visibility.</p></div>';
      if (!isDm) return '<div class="cw-card cw-empty cw-empty-lg"><h3>Nothing in the Logbook yet</h3><p>Your Dungeon Master hasn\'t published any memories yet. Recaps, quotes and the moments worth keeping will appear here.</p></div>';
      if (!canWrite()) return '<div class="cw-card cw-empty cw-empty-lg"><h3>No memories yet</h3><p>' + (archived ? 'This campaign is archived, so its Logbook can\'t change.' : 'The Logbook is locked for this campaign.') + '</p></div>';
      return '<div class="cw-card cw-empty cw-empty-lg cw-mem-empty"><h3>Start the campaign\'s Logbook</h3>' +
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
      body.innerHTML = (memories.length ? '<div class="cw-filters cw-mem-filters"><input class="form-control" type="search" data-mm-f="q" value="' + esc(filter.q) + '" placeholder="Search memories…" aria-label="Search memories">' +
        '<select class="form-control" data-mm-f="kind" aria-label="Kind"><option value="">All kinds</option>' + KINDS.map(function (k) { return '<option value="' + k[0] + '"' + (filter.kind === k[0] ? ' selected' : '') + '>' + esc(k[1]) + '</option>'; }).join('') + '</select>' +
        (isDm ? '<select class="form-control" data-mm-f="vis" aria-label="Visibility"><option value="">Everything</option><option value="players"' + (filter.vis === 'players' ? ' selected' : '') + '>Visible to players</option><option value="dm"' + (filter.vis === 'dm' ? ' selected' : '') + '>DM only</option></select>' : '') +
        '<p class="cw-mem-count" aria-live="polite">' + (items.length === memories.length ? memories.length + (memories.length === 1 ? ' memory' : ' memories') : items.length + ' of ' + memories.length) + '</p></div>' : '') +
        (items.length ? '<div class="cw-stack cw-mem-list">' + items.map(memoryCard).join('') + '</div>' : emptyArchive());
      fitCards();
    }

    // ---- Recaps -------------------------------------------------------------------------------------------------
    function drawRecaps() {
      var done = meetings.filter(function (m) { return m.status === 'completed'; }).sort(function (a, b) { return new Date(b.startsAt) - new Date(a.startsAt); });
      if (!done.length) { body.innerHTML = '<div class="cw-card cw-empty cw-empty-lg"><h3>No completed meetings yet</h3><p>Recaps belong to meetings that happened. Mark a meeting as completed in <a href="#meetings">Meetings</a>.</p></div>'; return; }
      body.innerHTML = '<div class="cw-stack">' + done.map(function (m) {
        var recaps = memories.filter(function (x) { return x.kind === 'recap' && x.meetingId === m.id; });
        return '<article class="cw-card"><header class="cw-meeting-head"><div><h3>' + esc(m.title) + '</h3><p class="cw-muted">' + esc(new Date(m.startsAt).toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' })) + '</p></div>' +
          '<span class="cw-pill ' + (recaps.some(function (r) { return r.status === 'published'; }) ? 'cw-pill-done' : 'cw-pill-warn') + '">' + (recaps.some(function (r) { return r.status === 'published'; }) ? 'Recap published' : recaps.length ? 'Recap in draft' : 'No recap yet') + '</span></header>' +
          (m.summary ? '<div class="cw-summary"><h4>Meeting summary</h4><p>' + esc(m.summary) + '</p></div>' : '') +
          (isDm ? '<div class="cw-actions">' + (recaps.length ? recaps.map(function (r) { return '<button type="button" class="btn btn-secondary btn-sm" data-mm="edit" data-id="' + esc(r.id) + '">Edit recap' + (recaps.length > 1 ? ' "' + esc(r.title) + '"' : '') + '</button>'; }).join('') : '<button type="button" class="btn btn-primary btn-sm" data-mm="recap" data-meeting="' + esc(m.id) + '"' + (canWrite() ? '' : ' disabled') + '>Write a recap</button>') + '</div>' : '') + '</article>';
      }).join('') + '</div>';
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

    // Back from the payment page: poll the database for the unlock (never assume it from the redirect).
    function watchCheckout() {
      if (watchTimer) return;
      confirming = true;
      var tries = 0;
      watchTimer = global.setInterval(async function () {
        tries += 1;
        var r = await D().featureAccess(ctx.id);
        if (!alive) { global.clearInterval(watchTimer); return; }
        if (r.ok && r.access.bookUnlocked) {
          global.clearInterval(watchTimer); watchTimer = null; confirming = false;
          access = r.access;
          UI().notice('Payment confirmed: the book is unlocked for everyone in the campaign.');
          draw();
        } else if (tries >= 20) {
          global.clearInterval(watchTimer); watchTimer = null; confirming = false;
          UI().notice('The payment hasn\'t been confirmed yet. It can take a minute: reload this page shortly. If it never unlocks, contact support with your receipt.', 'error');
          if (tab === 'book') draw();
        }
      }, 3000);
      if (tab === 'book') host.querySelector('[data-mm="buy-book"]') && (host.querySelector('[data-mm="buy-book"]').disabled = true);
    }

    // ---- Book ---------------------------------------------------------------------------------------------------
    async function drawBook() {
      if (!access.bookUnlocked) {
        // Back from the payment page: start waiting for the server's confirmation before drawing, so the banner is there at once.
        if (location.search.indexOf('checkout=success') >= 0) watchCheckout();
        var live = global.FogPayments && global.FogPayments.enabled();
        var demoPay = !live && global.FogPayments && global.FogPayments.demo && (await global.FogPayments.demo()).demoPayments;
        if (!alive || tab !== 'book') return;
        var party = partySize();
        if (party < 2) offer.party = false;
        var q = bookQuote(offer.format, offer.party, party);
        // The server decides the price (create_order). Checkout opens only when it sells the book per copy at these
        // prices (access.bookPricing >= 2); printed copies also need a printing and shipping partner, which isn't connected.
        var serverReady = access.bookPricing >= 2;
        var printReady = !!access.bookPrintReady;
        var canBuy = (live || demoPay) && access.memories && serverReady && (offer.format === 'digital' || printReady) && !confirming;
        var seg = function (name, val, label, sub) {
          var on = offer[name] === val;
          return '<button type="button" class="bo-opt' + (on ? ' is-on' : '') + '" data-mm="offer" data-k="' + name + '" data-v="' + val + '" aria-pressed="' + on + '"><span>' + label + '</span>' + (sub ? '<small>' + sub + '</small>' : '') + '</button>';
        };
        var table = '<table class="bo-prices"><caption class="cw-visually-hidden">Prices per copy</caption><thead><tr><th scope="col"></th><th scope="col">One copy</th>' + (party >= 2 ? '<th scope="col">The whole party, at once</th>' : '') + '</tr></thead><tbody>' +
          ['digital', 'printed'].map(function (f) {
            var p = BOOK_PRICES[f];
            return '<tr' + (offer.format === f ? ' class="is-on"' : '') + '><th scope="row">' + (f === 'digital' ? 'Digital' : 'Printed') + '</th><td' + (offer.format === f && !offer.party ? ' class="is-on"' : '') + '>' + money(p.one) + '</td>' +
              (party >= 2 ? '<td' + (offer.format === f && offer.party ? ' class="is-on"' : '') + '>' + money(p.party) + ' <span class="cw-muted">each</span></td>' : '') + '</tr>';
          }).join('') + '</tbody></table>';
        body.innerHTML = '<section class="cw-card bo-offer" aria-labelledby="bo-title"><div class="bo-intro"><h3 class="bo-title" id="bo-title">The campaign book</h3>' +
          '<p>Every recap, battle, quote, map and moment of <strong>' + esc(ctx.campaign.name) + '</strong>, bound into one chronicle: on screen, or printed for the shelf. Clips and battles fill it as you play.</p></div>' +
          '<div class="bo-body"><div class="bo-choose">' +
          '<div class="bo-group" role="group" aria-label="Format">' + seg('format', 'digital', 'Digital', 'Read and print at home') + seg('format', 'printed', 'Printed', 'A bound book, delivered') + '</div>' +
          (party >= 2 ? '<div class="bo-group" role="group" aria-label="Who it is for">' + seg('party', false, 'Just me', '1 copy') + seg('party', true, 'The whole party', party + ' copies, ' + money(BOOK_PRICES[offer.format].party) + ' each') + '</div>' : '') +
          table + '</div>' +
          '<div class="bo-total"><span class="bo-total-label">' + esc(q.copies === 1 ? '1 ' + offer.format + ' copy' : q.copies + ' ' + offer.format + ' copies × ' + money(q.unit)) + '</span>' +
          '<strong class="bo-total-sum">' + money(q.total) + '</strong>' +
          (q.saved > 0 ? '<span class="bo-save">You save ' + money(q.saved) + ' by buying for everyone at once</span>' : party >= 2 ? '<span class="bo-save is-hint">For the whole party: ' + money(BOOK_PRICES[offer.format].party) + ' a copy</span>' : '') +
          (confirming ? '<p class="cw-banner" role="status"><strong>Confirming your payment…</strong> This usually takes a few seconds; the book unlocks as soon as the payment provider confirms it.</p>' : '') +
          '<button type="button" class="btn btn-primary" data-mm="buy-book"' + (canBuy ? '' : ' disabled') + '>' + (offer.format === 'printed' ? 'Order ' : 'Buy ') + (q.copies === 1 ? 'the book' : q.copies + ' copies') + ' · ' + money(q.total) + '</button>' +
          '<p class="cw-muted cw-fine">' +
          (!access.memories ? 'The book needs the Logbook\'s full version, which comes with the Adventurer and Dungeon Master plans.'
            : !serverReady ? 'Checkout for the book isn\'t open yet. Nothing can be bought from this page until it is.'
            : offer.format === 'printed' && !printReady ? 'Printed copies aren\'t available yet: no printing and shipping partner is connected. The digital book can be bought now.'
            : demoPay ? 'Demo payments are on: checkout simulates the payment with a test card (no money moves).'
            : live ? 'You pay on the payment provider\'s secure page (Lemon Squeezy, which also handles sales tax). Nothing unlocks until they confirm the payment to our server.'
              : 'Payments aren\'t switched on for this site yet, so nothing can be bought, and no purchase is ever recorded from this page.') +
          ' The digital book is included when the campaign\'s Dungeon Master is on the <em>Dungeon Master</em> plan.</p></div></div></section>';
        return;
      }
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
      var editBtns = isDm && !archived ? '<button type="button" class="btn btn-secondary btn-sm" data-mm="edit-book">Edit book</button>' +
        '<button type="button" class="btn btn-secondary btn-sm" data-mm="reset-book" style="display:none">Reset to default</button>' : '';
      body.innerHTML = '<div class="cw-book-bar"><p class="cw-muted">' + (access.bookIncludedByPlan ? 'Included with the Dungeon Master\'s plan.' : 'Unlocked for the whole campaign' + (access.bookPurchasedBy ? ' by ' + esc(access.bookPurchasedBy) : '') + '.') + ' Everyone in the campaign can read it.</p>' +
        '<div class="cw-book-bar-actions">' + editBtns + '<button type="button" class="btn btn-secondary btn-sm" data-mm="print">Print or save as PDF</button></div></div>' + bookHtml;
      if (global.FogBookEditor) {
        var bookArticle = body.querySelector('.cw-book');
        if (bookArticle) {
          // Everyone sees the designed book; only the DM edits it. Without the server table (not set up yet) the DM keeps
          // a design in this browser, as before.
          bookEditorInst = global.FogBookEditor.attach(bookArticle, ctx.id, function () { drawBook(); }, {
            canEdit: isDm && !archived,
            design: designRes.ok ? designRes.design : null,
            store: designRes.ok ? {
              save: function (html, source, version) { return D().saveBookDesign(ctx.id, html, source, version); },
              remove: function () { return D().deleteBookDesign(ctx.id); },
            } : null,
            uploadImage: function (file) { return D().uploadMemoryImage(ctx.id, 'players', file); },
            resolveImages: function (paths) { return D().memoryImageUrls(paths); },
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
    }

    function draw() {
      if (!alive) return;
      host.querySelectorAll('[data-mm-tab]').forEach(function (b) { var on = b.getAttribute('data-mm-tab') === tab; b.classList.toggle('is-active', on); b.setAttribute('aria-selected', String(on)); });
      var act = host.querySelector('#mm-actions');
      if (act) act.innerHTML = '<button type="button" class="btn btn-primary btn-sm" data-mm="new"' + (canWrite() ? '' : ' disabled title="The Logbook is locked for this campaign"') + '>New memory</button>';
      drawLock();
      if (loadError) { body.innerHTML = '<div class="cw-card cw-empty"><p>' + esc(loadError) + '</p><button type="button" class="btn btn-secondary btn-sm" data-mm="reload">Try again</button></div>'; return; }
      if (tab !== 'sessions' && sessionsView) { sessionsView.cleanup(); sessionsView = null; }
      if (tab === 'archive') drawArchive(); else if (tab === 'sessions') drawSessions(); else if (tab === 'recaps') drawRecaps(); else if (tab === 'history') drawHistory(); else drawBook();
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

    function editor(existing, preset) {
      var m = Object.assign({ kind: 'event', title: '', content: '', occurredOn: '', meetingId: '', subject: '', imagePath: null, recap: null, visibility: 'players', status: 'draft', sessionId: undefined }, existing || preset || {});
      var recap = m.recap || {};
      var pendingImage = { path: m.imagePath, uploaded: null, removed: false };
      var uploadedHere = [];   // every picture uploaded while this dialog is open (removed again unless the saved memory uses it)
      var saved = false;
      var done = meetings.filter(function (x) { return x.status === 'completed'; });
      var fileId = 'mm-file-' + (++editorSeq);
      var d = UI().dialog('<form class="cw-dialog-body cw-editor cw-mem-editor" novalidate><h2 class="cw-dialog-title">' + (existing ? 'Edit memory' : 'New memory') + '</h2>' +
        '<section class="cw-mem-sec" aria-labelledby="mm-sec-about"><h3 class="cw-mem-sec-title" id="mm-sec-about">About this memory</h3>' +
        '<div class="cw-field-row"><label class="cw-field"><span>Kind</span><select class="form-control" name="kind">' + KINDS.map(function (k) { return '<option value="' + k[0] + '"' + (m.kind === k[0] ? ' selected' : '') + '>' + esc(k[1]) + '</option>'; }).join('') + '</select></label>' +
        '<label class="cw-field"><span>Date it happened (in the story or at the table)</span><input class="form-control" type="date" name="occurredOn" value="' + esc(m.occurredOn || '') + '"></label></div>' +
        '<label class="cw-field"><span>Title</span><input class="form-control" name="title" maxlength="160" required value="' + esc(m.title) + '"></label>' +
        '<div class="cw-field-row"><label class="cw-field"><span>Meeting (optional)</span><select class="form-control" name="meetingId"><option value="">Not tied to a meeting</option>' + done.map(function (x) { return '<option value="' + esc(x.id) + '"' + (m.meetingId === x.id ? ' selected' : '') + '>' + esc(x.title) + '</option>'; }).join('') + '</select></label>' +
        '<label class="cw-field"><span>Character, NPC or place (optional)</span><input class="form-control" name="subject" maxlength="120" value="' + esc(m.subject) + '"></label></div></section>' +
        '<section class="cw-mem-sec" aria-labelledby="mm-content-label"><h3 class="cw-mem-sec-title" id="mm-content-label">' + (m.kind === 'quote' ? 'The words, exactly as said at the table' : 'The story') + '</h3>' +
        '<p class="cw-mem-sec-hint">Write it like a page of the chronicle. Use <strong>Insert</strong> for text boxes, ' + (fullLogbook() ? 'pictures, videos, ' : '') + 'columns and quotes.' +
          (fullLogbook() ? '' : ' <span class="cw-mem-locked">Pictures and videos come with the Adventurer and Dungeon Master plans.</span>') + '</p><div id="mm-rich-editor"></div></section>' +
        '<section class="cw-mem-sec" data-recap' + (m.kind === 'recap' ? '' : ' hidden') + '><h3 class="cw-mem-sec-title">Recap sections</h3><p class="cw-muted">Fill in what applies. <button type="button" class="cv-link-btn" data-mm="from-summary">Start from the meeting\'s own summary</button> (copies the summary the DM wrote when completing the meeting; nothing is invented).</p>' +
        B().RECAP_SECTIONS.map(function (s) { return '<label class="cw-field"><span>' + s[1] + '</span><textarea class="form-control" name="r_' + s[0] + '" rows="3" maxlength="6000">' + esc(recap[s[0]] || '') + '</textarea></label>'; }).join('') + '</section>' +
        (fullLogbook() || m.imagePath
          ? '<section class="cw-mem-sec cw-mem-picture" aria-labelledby="mm-sec-pic"><h3 class="cw-mem-sec-title" id="mm-sec-pic">Main picture or map <span class="cw-mem-opt">optional</span></h3>' +
            '<div class="cw-mem-drop" id="mm-img"></div><input class="cw-mem-file" id="' + fileId + '" type="file" accept="image/png,image/jpeg,image/webp,image/gif" name="image" aria-label="Main picture or map"></section>'
          : '<section class="cw-mem-sec cw-mem-picture is-locked"><h3 class="cw-mem-sec-title">Main picture or map <span class="cw-mem-opt">Adventurer and Dungeon Master plans</span></h3>' +
            '<p class="cw-muted">Add a picture or map to each memory with the Adventurer or Dungeon Master plan. <a href="' + esc(ctx.dashboardUrl('#upgrade')) + '">See the plans</a>.</p><div id="mm-img" hidden></div></section>') +
        '<fieldset class="cw-fieldset cw-mem-vis"><legend>Who can read it</legend>' +
        '<label class="cw-mem-vis-opt"><input type="radio" name="visibility" value="players"' + (m.visibility === 'players' ? ' checked' : '') + '><span><strong>Players</strong><small>Once published, in the archive and the campaign book.</small></span></label>' +
        '<label class="cw-mem-vis-opt"><input type="radio" name="visibility" value="dm"' + (m.visibility === 'dm' ? ' checked' : '') + '><span><strong>DM only</strong><small>Private notes: never shown to players or in the book.</small></span></label></fieldset>' +
        '<p class="cw-form-error" role="alert" hidden></p><div class="cw-dialog-actions"><button type="button" class="btn btn-secondary btn-sm" data-dialog-close>Cancel</button><button type="submit" class="btn btn-secondary btn-sm" data-mm-save="draft">Save draft</button>' +
        '<button type="submit" class="btn btn-primary btn-sm" data-mm-save="published">Save and publish</button></div></form>', { label: 'Memory', onClose: onClose });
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
          value: m.content, maxLength: MAX_CONTENT,
          placeholder: m.kind === 'quote' ? 'The words, exactly as said at the table' : 'Write your content here...',
          // Pictures go to the folder of the audience chosen right now (players / DM); saving checks they still match.
          allowVideo: fullLogbook(),
          uploadImage: !fullLogbook() ? null : async function (file) {
            var up = await D().uploadMemoryImage(ctx.id, visibility(), file);
            if (!up.ok) return up;
            uploadedHere.push(up.path);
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
          f.querySelector('[data-recap]').hidden = e.target.value !== 'recap';
          f.querySelector('#mm-content-label').textContent = e.target.value === 'quote' ? 'The words, exactly as said at the table' : 'The story';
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
        if (kind === 'recap') { rc = {}; B().RECAP_SECTIONS.forEach(function (s) { if (f['r_' + s[0]].value.trim()) rc[s[0]] = f['r_' + s[0]].value.trim(); }); }
        var res = await D().saveMemory(ctx.id, {
          id: existing && existing.id, kind: kind, title: f.title.value, content: content, occurredOn: f.occurredOn.value || null, meetingId: f.meetingId.value || null,
          subject: f.subject.value, imagePath: imagePath, recap: rc, visibility: vis, status: mode, sessionId: m.sessionId,
        });
        if (!res.ok) { showError(res.message); return; }
        // Tidy storage: pictures uploaded here but not used, and pictures this memory no longer shows.
        var keep = {};
        inline.concat(imagePath ? [imagePath] : []).forEach(function (p) { keep[p] = true; });
        var dropped = uploadedHere.concat(existing ? [existing.imagePath].concat(inlinePaths(existing.content)) : []).filter(function (p) { return p && !keep[p]; });
        saved = true;
        removeImages(dropped, (existing && existing.id) || (res.memory && res.memory.id));
        d.close();
        UI().notice(mode === 'published' ? (vis === 'players' ? 'Published to the archive.' : 'Saved as a DM-only note.') : 'Draft saved.');
        load();
      });
      f.title.focus();
    }

    // ---- Events -------------------------------------------------------------------------------------------------
    host.addEventListener('click', async function (e) {
      var t = e.target.closest('[data-mm-tab]');
      if (t) { tab = t.getAttribute('data-mm-tab'); history.replaceState(null, '', '#logbook' + (tab === 'archive' ? '' : '/' + tab)); draw(); return; }
      var b = e.target.closest('[data-mm]');
      if (!b) return;
      var a = b.getAttribute('data-mm');
      var m = memories.find(function (x) { return x.id === b.getAttribute('data-id'); });
      if (a === 'new') editor(null);
      else if (a === 'reload') load();
      else if (a === 'more') {
        var id = b.getAttribute('data-id');
        expanded[id] = !expanded[id];
        var card = b.closest('.cw-memory');
        fitCard(card);
        if (!expanded[id]) card.scrollIntoView({ block: 'nearest' });
      }
      else if (a === 'offer') {
        var k = b.getAttribute('data-k'), v = b.getAttribute('data-v');
        offer[k] = k === 'party' ? v === 'true' : v;
        drawBook();
      }
      else if (a === 'buy-book') {
        if (!(access && access.bookPricing >= 2)) return; // the server doesn't sell per copy yet (the button is disabled too)
        b.disabled = true;
        var bq = bookQuote(offer.format, offer.party, partySize());
        var label = (offer.format === 'printed' ? 'Printed' : 'Digital') + (bq.copies > 1 ? ', ' + bq.copies + ' copies (the whole party)' : ', 1 copy');
        if (!global.FogPayments.enabled() && global.FogPayments.demo && (await global.FogPayments.demo()).demoPayments) {
          var dm = global.FogPayments.buyWithDemoCheckout({ type: 'campaign_book', ref: ctx.id, title: 'Campaign Book (' + label + '): ' + ctx.campaign.name, unitCents: bq.total, kindLabel: label,
            options: { format: offer.format, party: bq.copies > 1, copies: bq.copies } }, 'dashboard.html');
          if (!dm.ok) { b.disabled = false; UI().notice(dm.message, 'error'); }
          return;
        }
        var bought = await global.FogPayments.buy('campaign_book_' + offer.format + (bq.copies > 1 ? '_party' : ''), ctx.id);
        if (!bought.ok) { b.disabled = false; UI().notice(bought.message, 'error'); }
      }
      else if (a === 'edit-book') { if (bookEditorInst) bookEditorInst.enterEdit(); }
      else if (a === 'reset-book') { if (bookEditorInst) bookEditorInst.resetToDefault(); }
      else if (a === 'print') { document.body.classList.add('cw-print-book'); global.print(); setTimeout(function () { document.body.classList.remove('cw-print-book'); }, 500); }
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
      if (!alive) return;
      var bad = res.find(function (r) { return !r.ok; });
      if (bad) { loadError = bad.message; draw(); return; }
      loadError = null;
      access = res[0].access; memories = res[1].memories; meetings = res[2].meetings;
      urls = await D().memoryImageUrls(allPaths(memories));
      if (!alive) return;
      draw();
    }

    await load();
    var offs = [ctx.on('memory', load)];
    return function cleanup() { alive = false; if (bookEditorInst) bookEditorInst.destroy(); if (sessionsView) sessionsView.cleanup(); if (watchTimer) global.clearInterval(watchTimer); offs.forEach(function (off) { off(); }); };
  }

  global.FogCampaignPages = global.FogCampaignPages || {};
  global.FogCampaignPages.memories = { render: render };
})(window);
