/**
 * Feed: the campaign's message board. Messages live in public.campaign_messages; only the DM and active members can
 * read or write them (Row Level Security). New messages from other members arrive through Supabase Realtime when it is
 * enabled for the project; otherwise the page says so and offers a Refresh button. Nothing here is simulated.
 * At the top: the Meeting in the Fog card (JS/Campaign/meeting/meeting-card.js); the call itself lives in the shell.
 * Scheduler hints: under the signed-in person's OWN recent messages, simple phrase matching in this browser
 * (FogScheduleModel.parseAvailability: no AI, nothing sent anywhere) offers a one-tap change to their own usual times,
 * e.g. "You wrote you're away 20–27 Dec. Mark those days busy?". Nothing changes unless they accept; nobody else sees it.
 */
(function (global) {
  'use strict';

  var D = function () { return global.FogCampaignData; };
  var UI = function () { return global.FogCampaignUI; };
  var MAX = 2000;

  function esc(s) { return UI().esc(s); }

  function dayLabel(iso) {
    var d = new Date(iso);
    var today = new Date();
    var yesterday = new Date(Date.now() - 86400000);
    if (d.toDateString() === today.toDateString()) return 'Today';
    if (d.toDateString() === yesterday.toDateString()) return 'Yesterday';
    return d.toLocaleDateString(undefined, { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' });
  }
  function timeLabel(iso) { return new Date(iso).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' }); }

  function render(root, ctx) {
    var alive = true;
    var messages = []; // oldest first
    var hasMore = false;
    var loadingOlder = false;
    var campaignId = ctx.id;
    var archived = ctx.campaign.status === 'archived';
    // Scheduler hints (only for my own messages): my usual times, and the hints I dismissed on this device.
    var hints = { ready: false, times: null };
    var HINT_KEY = 'fod-schedule-hints:' + campaignId + ':' + ctx.me.id;
    var HINT_DAYS = 30;
    function dismissed() { try { return JSON.parse(localStorage.getItem(HINT_KEY) || '[]'); } catch (e) { return []; } }
    function dismiss(id) { var d = dismissed(); if (d.indexOf(id) < 0) d.push(id); try { localStorage.setItem(HINT_KEY, JSON.stringify(d.slice(-200))); } catch (e) { /* private mode */ } }

    root.innerHTML =
      '<div class="cw-page cw-feed"><header class="cw-page-head"><div><h2 class="cw-page-title">Feed</h2>' +
      '<p class="cw-page-sub">Messages between the Dungeon Master and the party. Only people in this campaign can read them.</p></div>' +
      '<p class="cw-live" id="fd-live" hidden></p></header>' +
      '<section class="cw-card mf-card" id="fd-fog" aria-labelledby="fd-fog-h" aria-live="polite"><p class="cw-loading">Loading Meeting in the Fog…</p></section>' +
      '<section class="cw-card cw-chat"><div class="cw-chat-scroll" id="fd-scroll" tabindex="0" aria-label="Messages" role="log" aria-live="polite"><div id="fd-list"></div></div>' +
      '<form class="cw-composer" id="fd-form" novalidate>' +
      '<label class="cw-visually-hidden" for="fd-input">Write a message</label>' +
      '<textarea id="fd-input" class="form-control" rows="2" maxlength="' + MAX + '" placeholder="' + (archived ? 'This campaign is archived: the feed is read-only.' : 'Write a message… (Enter sends, Shift+Enter adds a line)') + '"' + (archived ? ' disabled' : '') + '></textarea>' +
      '<div class="cw-composer-row"><span class="cw-muted" id="fd-count">0 / ' + MAX + '</span><button type="submit" class="btn btn-primary btn-sm" id="fd-send"' + (archived ? ' disabled' : '') + '>Send</button></div>' +
      '</form></section></div>';

    var scroll = root.querySelector('#fd-scroll');
    var list = root.querySelector('#fd-list');
    var form = root.querySelector('#fd-form');
    var input = root.querySelector('#fd-input');
    var send = root.querySelector('#fd-send');
    var live = root.querySelector('#fd-live');

    function author(id) {
      var m = ctx.campaign.roster.find(function (x) { return x.userId === id; });
      return m || { displayName: 'Former member', role: 'player', avatarUrl: null, userId: id };
    }

    function hintsFor(m) {
      var M = global.FogScheduleModel;
      if (!hints.ready || !M || archived || m.authorId !== ctx.me.id) return [];
      if (Date.now() - new Date(m.createdAt).getTime() > HINT_DAYS * 86400000) return [];
      var t = hints.times || { weekly: {}, busy: [] };
      var gone = dismissed();
      return M.parseAvailability(m.body, m.createdAt).map(function (h, i) { h.key = m.id + ':' + i; return h; }).filter(function (h) {
        if (gone.indexOf(h.key) >= 0) return false;
        if (h.kind === 'busy') return !(t.busy || []).some(function (b) { return b.from <= h.from && (b.to || b.from) >= h.to; });
        var blocks = h.block ? [h.block] : M.BLOCKS.map(function (b) { return b.id; });
        return blocks.some(function (bl) { return ((t.weekly[h.day] || {})[bl] || 'no') !== h.level; });
      });
    }
    function hintHtml(m) {
      return hintsFor(m).map(function (h) {
        return '<div class="cw-msg-hint" role="group" aria-label="Suggestion from the scheduler (only you see this)"><span class="cw-msg-hint-text">' + esc(h.text) + '</span>' +
          '<span class="cw-msg-hint-acts"><button type="button" class="btn btn-secondary btn-sm" data-fd="hint-yes" data-key="' + esc(h.key) + '">' + esc(h.action) + '</button>' +
          '<button type="button" class="cw-link-btn" data-fd="hint-no" data-key="' + esc(h.key) + '">Dismiss</button></span></div>';
      }).join('');
    }

    function draw(keepScroll) {
      var nearBottom = scroll.scrollHeight - scroll.scrollTop - scroll.clientHeight < 80;
      var prevHeight = scroll.scrollHeight;
      var html = '';
      if (hasMore) html += '<div class="cw-chat-more"><button type="button" class="btn btn-secondary btn-sm" data-fd="older"' + (loadingOlder ? ' disabled' : '') + '>' + (loadingOlder ? 'Loading…' : 'Load earlier messages') + '</button></div>';
      if (!messages.length) {
        html += '<div class="cw-empty cw-empty-lg">' + UI().emptyArt('letter') + '<h3>No messages yet</h3><p>Say hello to the party: the first message starts the campaign\'s feed.</p></div>';
      }
      var lastDay = '';
      var lastAuthor = null;
      var lastAt = 0;
      messages.forEach(function (m) {
        var day = new Date(m.createdAt).toDateString();
        if (day !== lastDay) {
          html += '<div class="cw-day" role="separator"><span>' + esc(dayLabel(m.createdAt)) + '</span></div>';
          lastDay = day;
          lastAuthor = null;
        }
        var a = author(m.authorId);
        var mine = m.authorId === ctx.me.id;
        var grouped = lastAuthor === m.authorId && new Date(m.createdAt).getTime() - lastAt < 5 * 60000;
        var canDelete = !archived && (mine || ctx.isDm);
        var clip = global.FogClipThat ? global.FogClipThat.parse(m.body) : null;
        html += '<article class="cw-msg' + (mine ? ' is-mine' : '') + (grouped ? ' is-grouped' : '') + (clip ? ' is-clip' : '') + '" data-id="' + esc(m.id) + '">' +
          (grouped ? '<span class="cw-msg-gutter"></span>' : global.FogCampaignParty.avatarHtml(a, 'cw-avatar')) +
          '<div class="cw-msg-main">' + (grouped ? '' : '<header class="cw-msg-head"><strong>' + esc(a.displayName) + (mine ? ' (you)' : '') + '</strong>' +
            (a.role === 'owner' ? '<span class="cw-pill cw-pill-role">DM</span>' : '') + '<time datetime="' + esc(m.createdAt) + '">' + esc(timeLabel(m.createdAt)) + '</time></header>') +
          (clip
            ? '<p class="cw-msg-body"><span class="cw-clip-tag">&#9986; Clip</span><span class="cw-clip-title">' + esc(clip.title) + '</span>' +
              (clip.text ? '<span class="cw-clip-text">' + esc(clip.kind === 'quote' ? '“' + clip.text + '”' : clip.text) + (clip.who ? ' — ' + esc(clip.who) : '') + '</span>' : clip.who ? '<span class="cw-clip-text">— ' + esc(clip.who) + '</span>' : '') +
              (clip.context ? '<span class="cw-clip-ctx">' + esc(clip.context) + '</span>' : '') + '</p></div>'
            : '<p class="cw-msg-body">' + esc(m.body) + '</p>' + hintHtml(m) + '</div>') +
          // Only the DM writes the Logbook (the database allows nothing else); players use Clip That, which the DM's Logbook picks up.
          (ctx.isDm && !archived ? '<button type="button" class="cw-icon-btn" data-fd="save-memory" data-mid="' + esc(m.id) + '" aria-label="Save to logbook" title="Save to the Logbook as a draft">&#128278;</button>' : '') +
          (canDelete ? '<button type="button" class="cw-icon-btn" data-fd="delete" data-id="' + esc(m.id) + '" aria-label="Delete this message" title="Delete">&#10005;</button>' : '') + '</article>';
        lastAuthor = m.authorId;
        lastAt = new Date(m.createdAt).getTime();
      });
      list.innerHTML = html;
      if (keepScroll === 'older') scroll.scrollTop = scroll.scrollHeight - prevHeight;
      else if (keepScroll === 'bottom' || nearBottom) scroll.scrollTop = scroll.scrollHeight;
    }

    function add(m) {
      if (messages.some(function (x) { return x.id === m.id; })) return;
      messages.push(m);
      messages.sort(function (a, b) { return new Date(a.createdAt) - new Date(b.createdAt); });
    }

    async function loadFirst() {
      list.innerHTML = '<p class="cw-loading" role="status">Loading messages…</p>';
      var res = await D().listMessages(campaignId);
      if (!alive) return;
      if (!res.ok) {
        list.innerHTML = '<div class="cw-empty"><p>' + esc(res.message) + '</p><button type="button" class="btn btn-secondary btn-sm" data-fd="retry">Try again</button></div>';
        return;
      }
      messages = res.messages;
      hasMore = res.hasMore;
      draw('bottom');
    }

    async function loadOlder() {
      if (loadingOlder || !messages.length) return;
      loadingOlder = true;
      draw();
      var res = await D().listMessages(campaignId, messages[0].createdAt);
      loadingOlder = false;
      if (!alive) return;
      if (!res.ok) { UI().notice(res.message, 'error'); draw(); return; }
      res.messages.forEach(add);
      hasMore = res.hasMore;
      draw('older');
    }

    function setLive(status) {
      if (status === 'SUBSCRIBED') { live.hidden = false; live.textContent = '● Live: new messages appear as they are sent.'; live.className = 'cw-live is-on'; }
      else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
        live.hidden = false;
        live.className = 'cw-live';
        live.innerHTML = 'Live updates are not connected. <button type="button" class="cw-link-btn" data-fd="retry">Refresh</button>';
      }
    }

    root.addEventListener('click', async function (e) {
      var b = e.target.closest('[data-fd]');
      if (!b) return;
      var a = b.getAttribute('data-fd');
      if (a === 'hint-yes' || a === 'hint-no') { onHint(a, b); return; }
      if (a === 'older') loadOlder();
      else if (a === 'retry') loadFirst();
      else if (a === 'save-memory') {
        var mid = b.getAttribute('data-mid');
        var msg = messages.find(function (m) { return m.id === mid; });
        if (!msg) return;
        var a2 = author(msg.authorId);
        var c2 = global.FogClipThat ? global.FogClipThat.parse(msg.body) : null;
        var quote = a2.displayName + ': "' + msg.body + '"';
        var res2 = c2
          ? await D().saveMemory(campaignId, { kind: c2.kind, title: c2.title, content: [c2.text, c2.context ? '— ' + c2.context : '', 'Clipped by ' + a2.displayName + '.'].filter(Boolean).join('\n\n'), occurredOn: (msg.createdAt || '').slice(0, 10) || null, subject: c2.who || a2.displayName, imagePath: null, visibility: 'players', status: 'draft' })
          : await D().saveMemory(campaignId, { kind: 'quote', title: quote.length > 80 ? quote.slice(0, 77) + '...' : quote, content: msg.body, occurredOn: (msg.createdAt || '').slice(0, 10) || null, subject: a2.displayName, imagePath: null, visibility: 'players', status: 'draft' });
        if (res2.ok) UI().notice('Saved to the Logbook as a draft.', 'ok');
        else UI().notice(res2.message || 'Could not save to logbook.', 'error');
        return;
      }
      else if (a === 'delete') {
        var ok = await UI().confirm({ title: 'Delete this message?', message: 'It disappears for everyone in the campaign.', confirmLabel: 'Delete', danger: true });
        if (!ok || !alive) return;
        var res = await D().deleteMessage(b.getAttribute('data-id'));
        if (!res.ok) { UI().notice(res.message, 'error'); return; }
        messages = messages.filter(function (m) { return m.id !== b.getAttribute('data-id'); });
        draw();
      }
    });

    function findHint(key) {
      var mid = key.slice(0, key.lastIndexOf(':'));
      var msg = messages.find(function (m) { return m.id === mid; });
      return msg ? hintsFor(msg).find(function (h) { return h.key === key; }) : null;
    }
    async function onHint(a, b) {
      var key = b.getAttribute('data-key');
      if (a === 'hint-no') { dismiss(key); draw(); return; }
      var h = findHint(key);
      if (!h) return;
      b.disabled = true;
      var res;
      if (h.kind === 'busy') {
        res = await D().addBusyDates(campaignId, h.from, h.to, 'From the Feed');
        if (res.ok) { hints.times = hints.times || { weekly: {}, busy: [] }; hints.times.busy = (hints.times.busy || []).concat([{ from: h.from, to: h.to }]); }
      } else {
        var t = hints.times || { weekly: {}, busy: [], timeZone: null };
        var weekly = JSON.parse(JSON.stringify(t.weekly || {}));
        weekly[h.day] = weekly[h.day] || {};
        (h.block ? [h.block] : global.FogScheduleModel.BLOCKS.map(function (x) { return x.id; })).forEach(function (bl) { weekly[h.day][bl] = h.level; });
        res = await D().saveScheduleTimes(campaignId, { weekly: weekly, busy: t.busy || [], timeZone: global.FogScheduleModel.browserZone() });
        if (res.ok) hints.times = Object.assign({}, t, { weekly: weekly, isSet: true });
      }
      if (!alive) return;
      if (!res.ok) { b.disabled = false; UI().notice(res.message, 'error'); return; }
      dismiss(key);
      UI().notice(h.kind === 'busy' ? 'Added to your busy dates. Only the scheduler sees them.' : 'Your usual times were updated. Only the scheduler sees them.');
      draw();
    }
    async function loadHints() {
      if (archived || !D().getScheduleTimes) return;
      try {
        if (!global.FogScheduleModel && global.FogCampaignRouter) await global.FogCampaignRouter.loadScripts(['Campaign/schedule-model.js']);
      } catch (e) { return; }
      if (!global.FogScheduleModel || !alive) return;
      var res = await D().getScheduleTimes(campaignId);
      if (!alive || !res.ok) return; // not set up on the server: no hints
      hints.times = res.times;
      hints.ready = true;
      draw();
    }

    input.addEventListener('input', function () { root.querySelector('#fd-count').textContent = input.value.length + ' / ' + MAX; });
    input.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); form.requestSubmit(); }
    });
    form.addEventListener('submit', async function (e) {
      e.preventDefault();
      var text = input.value.trim();
      if (!text || send.disabled) return;
      send.disabled = true;
      var res = await D().sendMessage(campaignId, text);
      send.disabled = archived;
      if (!alive) return;
      if (!res.ok) { UI().notice(res.message, 'error'); return; }
      input.value = '';
      root.querySelector('#fd-count').textContent = '0 / ' + MAX;
      add(res.message);
      draw('bottom');
      input.focus();
    });

    var offs = [
      ctx.on('message', function (m) { add(m); draw(); }),
      ctx.on('message-deleted', function (id) { messages = messages.filter(function (m) { return m.id !== id; }); draw(); }),
      ctx.on('realtime', setLive),
      ctx.on('campaign', function () { /* roster changes: names are looked up on draw */ draw(); }),
    ];
    if (ctx.realtime) setLive(ctx.realtime);
    var fogOff = global.FogMeetingCard ? global.FogMeetingCard.mount(root.querySelector('#fd-fog'), ctx) : function () {};
    if (!global.FogMeetingCard) root.querySelector('#fd-fog').hidden = true;

    return loadFirst().then(function () {
      loadHints();
      return function cleanup() {
        alive = false;
        offs.forEach(function (off) { off(); });
        fogOff();
      };
    });
  }

  global.FogCampaignPages = global.FogCampaignPages || {};
  global.FogCampaignPages.feed = { render: render };
})(window);
