/**
 * Clip That: keep a moment of the game in the Logbook with one tap, from any page of the campaign (at the table or in a call).
 *
 *   FogClipThat.mount(ctx)      the dock (bottom right): "Clip that" (also Alt+C)
 *   FogClipThat.clip(source, { trigger })   make a clip now (trigger: the button pressed, for focus on Escape)
 *
 * A clip is what is said in the next 30 seconds after the press (owner decision D3: the microphone turns on only when
 * Clip That is pressed and off again after 30 seconds or "Done"; FogSpeechCapture asks the browser's speech recognition to turn speech into text (in Chrome and Edge the browser maker's service does that, so the audio goes to it, never to us),
 * FOD records and receives no audio), or what the person types, plus where the game stood: the session that is running and,
 * during a fight, the encounter, round and whose turn it was (from the players' view of the combat, so nothing hidden leaks).
 * Pressing Clip That (or Alt+C) again while it listens is "Done".
 *
 *   Dungeon Master  the clip is saved at once as a DRAFT Logbook memory (a quote, or a moment), linked to the session; a small
 *                   card lets them fix the words, say who said it, publish it to the party or delete it.
 *   Players         the database lets only the DM write the Logbook, so a player's clip goes to the campaign Feed (everyone
 *                   sees it); the DM's Logbook picks it up as a draft by itself, the moment it arrives or the next time the
 *                   DM opens the campaign. The DM still decides what is published. A clip with words heard is sent at
 *                   once (the card offers Undo); otherwise the card asks for the words.
 *
 * Every press answers at once: the card opens straight away ("Clipping…") and then says what happened. It sits above the
 * Meeting in the Fog panel too (the panel has its own Clip That button; the dock hides while the panel is open).
 *
 * The rest of the automatic Logbook: "End combat" writes the battle as a draft (pages/combat.js), and "End session" calls
 * FogClipThat.draftRecap(ctx, session), which gathers the session's battles, clips and moments into a draft recap.
 */
(function (global) {
  'use strict';

  var PREFIX = '✂ Clip: ';
  var LISTEN_SECONDS = 30;
  var KINDS = [['quote', 'Quote'], ['event', 'Moment'], ['battle', 'Battle'], ['discovery', 'Discovery'], ['character', 'Character moment']];
  var SCISSORS = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="6" cy="6" r="3"/><circle cx="6" cy="18" r="3"/><path d="M20 4 8.1 15.9M14.5 14.5 20 20M8.1 8.1 12 12"/></svg>';
  var MIC = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 15a3 3 0 0 0 3-3V6a3 3 0 0 0-6 0v6a3 3 0 0 0 3 3z"/><path d="M19 11a7 7 0 0 1-14 0M12 18v3"/></svg>';

  function D() { return global.FogCampaignData; }
  function UI() { return global.FogCampaignUI; }
  function S() { return global.FogSpeechCapture; }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function today() { return new Date().toISOString().slice(0, 10); }
  function short(t, n) { t = String(t || '').replace(/\s+/g, ' ').trim(); return t.length > n ? t.slice(0, n - 1).replace(/\s+\S*$/, '') + '…' : t; }

  /** "✂ Clip: <title>\n“words” — who\n(context)"  ⇄  { title, text, who, context, kind } */
  function format(c) {
    var lines = [PREFIX + short(c.title, 150)];
    if (c.text) lines.push((c.kind === 'quote' ? '“' + c.text + '”' : c.text) + (c.who ? ' — ' + c.who : ''));
    else if (c.who) lines.push('— ' + c.who);
    if (c.context) lines.push('(' + c.context + ')');
    return lines.join('\n').slice(0, 1990);
  }
  function parse(body) {
    if (typeof body !== 'string' || body.indexOf(PREFIX) !== 0) return null;
    var lines = body.slice(PREFIX.length).split('\n');
    var out = { title: lines[0].trim(), text: '', who: '', context: '', kind: 'event' };
    lines.slice(1).forEach(function (l) {
      var m;
      if ((m = /^\((.*)\)$/.exec(l.trim()))) { out.context = m[1]; return; }
      if ((m = /^(.*?)(?: — (.+))?$/.exec(l.trim()))) {
        var words = m[1].trim();
        if (/^“.*”$/.test(words)) { out.kind = 'quote'; words = words.slice(1, -1); }
        if (words === '' && /^— /.test(l.trim())) { out.who = l.trim().slice(2); return; }
        out.text = out.text ? out.text + '\n' + words : words;
        if (m[2]) out.who = m[2].trim();
      }
    });
    return out.title ? out : null;
  }
  function contentOf(c, by) {
    return [c.text, c.context ? '— ' + c.context : '', by ? 'Clipped by ' + by + '.' : ''].filter(Boolean).join('\n\n');
  }
  function autoTitle(text, context, kind) {
    if (text) { var first = text.split(/(?<=[.!?])\s/)[0]; return kind === 'quote' ? '“' + short(first, 90) + '”' : short(first, 100); }
    return context ? 'A moment: ' + short(context, 120) : 'A moment at the table';
  }

  var ctx = null, root = null, offs = [];
  var session = null;                 // the session that is running, if any
  var card = null;                    // the clip being shown { kind, title, text, who, context, memoryId, sentId, status, busy, clipping, dirty, heard }
  var returnTo = null;                // the button that made the clip (focus goes back to it when the card closes)
  var returnSel = '';                 // where that button is found again if it was redrawn meanwhile
  var importing = {};                 // feed message ids being imported (DM)

  // ---- the session and the fight ------------------------------------------------------------------------------------
  async function refreshSession() {
    if (!ctx || !D() || !D().listSessions) return;
    var r = await D().listSessions(ctx.id);
    session = r && r.ok ? (r.sessions || []).find(function (s) { return s.status === 'active'; }) || null : null;
  }
  /** Game context for a clip, but never waits long: a slow connection must not delay the clip. */
  function contextSoon() {
    return Promise.race([
      context().catch(function () { return ''; }),
      new Promise(function (resolve) { setTimeout(function () { resolve(''); }, 2500); }),
    ]);
  }
  async function context() {
    var parts = [];
    if (session) parts.push(session.title || 'Session ' + session.number);
    try {
      var cb = D().getCombat ? await D().getCombat(ctx.id, false) : null; // the players' view: nothing hidden goes into a clip
      var e = cb && cb.ok ? cb.encounter : null;
      if (e && e.status === 'active') {
        var cur = (e.combatants || []).find(function (c) { return c.id === e.turnId; });
        parts.push((e.name || 'Combat') + ', round ' + e.round + (cur ? ' (' + cur.name + '\'s turn)' : ''));
      }
    } catch (err) { /* no fight information: the clip still works */ }
    return parts.join(' · ');
  }

  // ---- the dock ---------------------------------------------------------------------------------------------------
  // The button is made once and only its state changes afterwards (rebuilding it swallowed a click halfway through).
  function drawDock() {
    if (!root) return;
    var dock = root.querySelector('.ct-dock');
    if (!dock.querySelector('.ct-clip')) {
      dock.innerHTML = '<button type="button" class="ct-clip" data-ct="clip" title="Clip this moment into the Logbook (Alt+C)" aria-keyshortcuts="Alt+C">' + SCISSORS + '<span>Clip that</span></button>';
    }
    var b = dock.querySelector('.ct-clip');
    var on = !!(card && card.listening);
    b.classList.toggle('is-listening', on);
    b.querySelector('span').textContent = on ? 'Done' : 'Clip that';
    b.title = on ? 'Stop listening and keep what was said' : 'Clip this moment into the Logbook (Alt+C)';
  }
  /** While listening: the seconds left and the words so far, updated in place (no redraw, so buttons keep working). */
  function drawListening() {
    if (!card || !card.listening || !root) return;
    var left = Math.max(0, Math.ceil((card.endsAt - Date.now()) / 1000));
    var n = root.querySelector('.ct-count'); if (n) n.textContent = left + ' s';
    var l = root.querySelector('.ct-live');
    if (l) { l.textContent = card.live || 'Nothing heard yet.'; l.classList.toggle('is-empty', !card.live); }
  }
  /** A short visible "pressed" on the dock button (the card is the real answer). */
  function flash() {
    var b = root && root.querySelector('.ct-clip');
    if (!b) return;
    b.classList.remove('is-flash'); void b.offsetWidth; b.classList.add('is-flash');
    setTimeout(function () { if (b) b.classList.remove('is-flash'); }, 700);
  }
  /** Another press while the card holds unsaved words: show the card again instead of throwing the words away. */
  function nudge() {
    var el = root.querySelector('.ct-card');
    el.classList.remove('is-nudge'); void el.offsetWidth; el.classList.add('is-nudge');
    var f = el.querySelector('textarea') || el.querySelector('button');
    if (f) f.focus({ preventScroll: true });
  }

  // ---- the card ---------------------------------------------------------------------------------------------------
  function drawCard() {
    var el = root.querySelector('.ct-card');
    if (!card) { el.hidden = true; el.innerHTML = ''; return; }
    var dm = ctx.isDm;
    var who = ctx.campaign.roster.filter(function (m) { return m.status === 'active'; }).map(function (m) { return [m.characterName, m.displayName]; });
    var status = card.listening ? 'Listening' : card.clipping ? 'Clipping…' : card.busy ? (dm ? 'Saving…' : 'Sending…') : dm ? (card.memoryId ? (card.status === 'published' ? 'Published to the party' : 'Saved as a draft in the Logbook') : 'Not saved yet: add the words') : (card.sentId ? 'Sent to the Feed' : 'Not sent yet');
    var head = '<header class="ct-head"><div><span class="ct-eyebrow">' + SCISSORS + ' Clip</span><span class="ct-status' + (card.memoryId || card.sentId ? ' is-saved' : '') + '" role="status" aria-live="polite">' + esc(status) + '</span></div>' +
      '<button type="button" class="ct-x" data-ct="close" aria-label="Close the clip">×</button></header>';
    el.hidden = false;
    el.setAttribute('aria-busy', String(!!(card.busy || card.clipping)));
    if (card.listening) {
      el.innerHTML = '<div class="ct-form ct-listening">' + head +
        '<p class="ct-listen-now"><span class="ct-mic" aria-hidden="true">' + MIC + '</span><span><strong>Say it now.</strong> The microphone is on for <span class="ct-count">30 s</span>.</span></p>' +
        '<p class="ct-live is-empty" aria-live="polite">Nothing heard yet.</p>' +
        '<p class="ct-fine">Your browser turns speech into text; in Chrome and Edge that is done by the browser maker\'s speech service, so what you say next is sent to it. Fog of the Dragon never records or receives the audio, and the microphone turns off by itself.</p>' +
        '<footer class="ct-actions"><button type="button" class="cv-link-btn" data-ct="type">Type instead</button><span class="ct-spacer"></span>' +
        '<button type="button" class="btn btn-primary btn-sm" data-ct="done">Done</button></footer></div>';
      drawListening();
      return;
    }
    if (card.sentId) {
      // A player's clip that was sent at once: what went to the Feed, with Undo.
      el.innerHTML = '<div class="ct-form">' + head + '<p class="ct-sent"><strong>' + esc(card.title) + '</strong>' + (card.text ? '<span>' + esc(card.text) + '</span>' : '') + '</p>' +
        (card.context ? '<p class="ct-context">' + esc(card.context) + '</p>' : '') +
        '<p class="ct-fine">In the Feed for the party; the DM\'s Logbook picks it up.</p><footer class="ct-actions"><span class="ct-spacer"></span>' +
        '<button type="button" class="btn btn-secondary btn-sm" data-ct="undo"' + (card.busy ? ' disabled' : '') + '>Undo</button>' +
        '<button type="button" class="btn btn-primary btn-sm" data-ct="close">Done</button></footer></div>';
      return;
    }
    el.innerHTML = '<form class="ct-form" novalidate>' + head +
      (card.heard === false && !card.clipping ? '<p class="ct-hint">' + (card.problem ? esc(card.problem) + ' Type it instead:' : card.typed || !(S() && S().isAvailable()) ? 'Type what was said or what happened:' : 'Nothing was heard. Type it instead:') + '</p>' : '') +
      '<div class="ct-kinds" role="group" aria-label="What kind of moment">' + KINDS.map(function (k) { return '<button type="button" class="ct-kind' + (card.kind === k[0] ? ' is-on' : '') + '" data-ct-kind="' + k[0] + '" aria-pressed="' + (card.kind === k[0]) + '">' + k[1] + '</button>'; }).join('') + '</div>' +
      '<label class="ct-field"><span>' + (card.kind === 'quote' ? 'What was said' : 'What happened') + '</span><textarea name="text" rows="3" maxlength="1200" placeholder="' + (card.kind === 'quote' ? 'The words, exactly as said' : 'One or two lines') + '">' + esc(card.text) + '</textarea></label>' +
      '<div class="ct-row"><label class="ct-field"><span>Title</span><input name="title" maxlength="150" value="' + (card.titleAuto ? '' : esc(card.title)) + '" placeholder="' + esc(card.titleAuto ? short(card.title, 60) : 'A title') + '"></label>' +
      '<label class="ct-field"><span>' + (card.kind === 'quote' ? 'Who said it' : 'Who (optional)') + '</span><input name="who" maxlength="80" list="ct-who" value="' + esc(card.who) + '"><datalist id="ct-who">' + who.map(function (w) { return (w[0] ? '<option value="' + esc(w[0]) + '">' : '') + '<option value="' + esc(w[1]) + '">'; }).join('') + '</datalist></label></div>' +
      (card.context ? '<p class="ct-context">' + esc(card.context) + '</p>' : '') +
      '<footer class="ct-actions">' + (dm
        ? (card.memoryId ? '<button type="button" class="cv-link-btn cv-danger" data-ct="delete">Delete</button>' : '') + '<span class="ct-spacer"></span>' +
          '<button type="submit" class="btn btn-secondary btn-sm" data-ct-save="draft"' + (card.busy || card.clipping ? ' disabled' : '') + '>Save</button>' +
          '<button type="submit" class="btn btn-primary btn-sm" data-ct-save="published"' + (card.busy || card.clipping ? ' disabled' : '') + '>' + (card.status === 'published' ? 'Save' : 'Publish to the party') + '</button>'
        : '<span class="ct-fine">Goes to the Feed; the DM adds it to the Logbook.</span><span class="ct-spacer"></span><button type="submit" class="btn btn-primary btn-sm" data-ct-save="send"' + (card.busy || card.clipping ? ' disabled' : '') + '>Send clip</button>') +
      '</footer></form>';
  }
  function readForm() {
    var f = root.querySelector('form.ct-form');
    if (!f || !card) return;
    var t = f.title.value.trim();
    card.titleAuto = !t;   // an empty title follows the words (shown as the placeholder); a typed one is kept
    card.text = f.text.value.trim();
    card.who = f.who.value.trim();
    card.title = t || autoTitle(card.text, card.context, card.kind);
  }

  // Saving never leaves the card stuck on "Saving…" (an error or a dropped connection gives the card back).
  async function saveDm(status) {
    readForm();
    if (!card.title) card.title = autoTitle(card.text, card.context, card.kind);
    var c0 = card;
    c0.busy = true; drawCard();
    var res;
    try {
      res = await D().saveMemory(ctx.id, { id: c0.memoryId || undefined, kind: c0.kind, title: c0.title, content: contentOf(c0), occurredOn: today(), subject: c0.who, imagePath: null, visibility: 'players', status: status, sessionId: session ? session.id : undefined });
    } catch (err) { res = { ok: false, message: 'The clip couldn\'t be saved. Check the connection and press Save again.' }; }
    c0.busy = false;
    if (card !== c0) return res;
    if (!res || !res.ok) { drawCard(); UI().notice((res && res.message) || 'The clip couldn\'t be saved.', 'error'); return res || { ok: false }; }
    card.memoryId = res.memory.id; card.status = status; card.dirty = false;
    return res;
  }
  async function sendPlayer() {
    var c0 = card;
    if (!c0.title) c0.title = autoTitle(c0.text, c0.context, c0.kind);
    c0.busy = true; drawCard();
    var res;
    try { res = await D().sendMessage(ctx.id, format(c0)); }
    catch (err) { res = { ok: false, message: 'The clip couldn\'t be sent. Check the connection and try again.' }; }
    c0.busy = false;
    if (card !== c0) return res;
    if (!res || !res.ok) { drawCard(); UI().notice((res && res.message) || 'The clip couldn\'t be sent.', 'error'); return res || { ok: false }; }
    card.sentId = res.message && res.message.id ? res.message.id : 'sent';
    card.dirty = false;
    return res;
  }

  async function clip(source, opts) {
    if (!ctx || !root) return;
    if (ctx.campaign.status === 'archived') { UI().notice('This campaign is archived, so nothing new can be clipped.', 'error'); return; }
    if (card && card.listening) { if (card.finish) card.finish(); return; }   // pressed again while listening: "Done"
    if (card) {
      readForm();
      // Words not saved yet (or a save under way) are never thrown away by another press: the card shows itself instead.
      if (card.busy || card.clipping || card.dirty || (!card.memoryId && !card.sentId && card.text)) { nudge(); return; }
    }
    var t = opts && opts.trigger;
    returnTo = t || (document.activeElement && document.activeElement !== document.body && !root.contains(document.activeElement) ? document.activeElement : null);
    if (!t && source !== 'keyboard') returnTo = root.querySelector('.ct-clip') || returnTo;
    returnSel = source === 'meeting' ? '#mf-controls [data-mf="clip-that"]' : source === 'dock' ? '.ct-root .ct-clip' : '';
    var canHear = !!(S() && S().isAvailable() && S().capture);
    // The card opens at once, so the press is answered before anything is loaded or saved.
    var c0 = card = { kind: 'event', title: '', titleAuto: true, text: '', who: '', context: '', memoryId: null, sentId: null, status: 'draft', busy: false, clipping: true, dirty: false, heard: null, source: source || 'dock',
      listening: canHear, live: '', endsAt: Date.now() + LISTEN_SECONDS * 1000, finish: null, typed: false, problem: '' };
    drawCard();
    drawDock();
    flash();
    var ctxSoon = contextSoon();
    var text = '';
    if (canHear) {
      var cap = S().capture(LISTEN_SECONDS, function (t) { if (card === c0) { c0.live = t; drawListening(); } });
      if (!cap.ok) c0.problem = cap.message;
      else {
        c0.finish = cap.finish;
        var tick = setInterval(drawListening, 500);
        var got = await cap.done;
        clearInterval(tick);
        text = c0.typed ? '' : got.text;
        if (c0.typed && got.text) c0.text = got.text;   // "Type instead": what was heard so far is kept as a start, not saved
        if (!text && got.problem) c0.problem = got.problem;
      }
      c0.listening = false; c0.finish = null;
      drawDock();
      if (card !== c0) return;
    }
    var kind = text ? 'quote' : 'event';
    c0.kind = kind; c0.text = text || c0.text; c0.heard = !!text;
    c0.title = autoTitle(c0.text, '', kind);
    drawCard();
    var ctxText = await ctxSoon;
    if (card !== c0) return;
    c0.clipping = false;
    c0.context = ctxText;
    if (c0.titleAuto) c0.title = autoTitle(c0.text, ctxText, kind);
    drawCard();
    // The DM's clip is kept at once, so one tap in the middle of the action is enough; the card is only for fixing it.
    if (c0.typed) { /* "Type instead": the card waits for the words */ }
    else if (ctx.isDm && (text || ctxText)) {
      var r = await saveDm('draft');
      if (r && r.ok && card === c0) { drawCard(); UI().notice('Clipped to the Logbook (draft).'); }
    } else if (!ctx.isDm && text) {
      var s = await sendPlayer();
      if (s && s.ok && card === c0) { drawCard(); UI().notice('Clip sent: it\'s in the Feed, and the DM\'s Logbook picks it up.'); }
    }
    if (card !== c0) return;
    var first = root.querySelector('.ct-form textarea');
    if (first && !c0.memoryId && !c0.sentId) first.focus({ preventScroll: true });
  }
  function closeCard(focusBack) {
    var c = card;
    card = null; drawCard();
    if (c && c.listening && c.finish) c.finish();   // closing the card turns the microphone off
    drawDock();
    var el = returnTo && document.contains(returnTo) ? returnTo : returnSel ? document.querySelector(returnSel) : null;
    returnTo = null; returnSel = '';
    if (focusBack && el && el.getClientRects().length) el.focus({ preventScroll: true });
  }

  // ---- players' clips, picked up by the DM ------------------------------------------------------------------------
  function importedKey() { return 'fog_clip_imported_' + ctx.id; }
  function imported() { try { return JSON.parse(global.localStorage.getItem(importedKey()) || '[]'); } catch (e) { return []; } }
  function markImported(id) { try { var l = imported(); l.push(id); global.localStorage.setItem(importedKey(), JSON.stringify(l.slice(-400))); } catch (e) { /* the memory check below still stops duplicates */ } }
  async function importClip(msg, memories) {
    if (!ctx || !ctx.isDm || !msg || msg.authorId === ctx.me.id || importing[msg.id] || imported().indexOf(msg.id) >= 0) return false;
    var c = parse(msg.body);
    if (!c) return false;
    importing[msg.id] = true;
    var author = ctx.campaign.roster.find(function (m) { return m.userId === msg.authorId; });
    var by = author ? (author.characterName ? author.characterName + ' (' + author.displayName + ')' : author.displayName) : 'a player';
    var content = contentOf(c, by);
    if ((memories || []).some(function (m) { return m.title === c.title && String(m.content || '').indexOf('Clipped by') >= 0; })) { markImported(msg.id); return false; }
    var res = await D().saveMemory(ctx.id, { kind: c.kind, title: c.title, content: content, occurredOn: String(msg.createdAt || '').slice(0, 10) || today(), subject: c.who, imagePath: null, visibility: 'players', status: 'draft', sessionId: session ? session.id : undefined });
    delete importing[msg.id];
    if (res.ok) markImported(msg.id);
    return res.ok;
  }
  async function catchUp() {
    if (!ctx || !ctx.isDm || !D().listMessages) return;
    var r = await Promise.all([D().listMessages(ctx.id), D().listMemories(ctx.id)]);
    if (!r[0].ok) return;
    var mems = r[1].ok ? r[1].memories : [];
    var n = 0;
    for (var i = 0; i < r[0].messages.length; i++) if (await importClip(r[0].messages[i], mems)) n++;
    if (n) UI().notice(n + ' clip' + (n === 1 ? '' : 's') + ' from the players ' + (n === 1 ? 'was' : 'were') + ' added to the Logbook as draft' + (n === 1 ? '' : 's') + '.');
  }

  // ---- the session's recap, drafted at "End session" ---------------------------------------------------------------
  /**
   * Gathers what the Logbook caught during the session (battles written at "End combat", clips, moments, discoveries,
   * decisions) into a DRAFT recap linked to it, unless it already has one. The DM rewrites and publishes it (or asks Foggy+).
   * Returns { ok, made, message }.
   */
  async function draftRecap(c, s) {
    if (!c || !c.isDm || !s || !D().listMemories) return { ok: false, made: false };
    var r = await D().listMemories(c.id);
    if (!r.ok) return { ok: false, made: false, message: r.message };
    var mine = r.memories.filter(function (m) { return m.sessionId === s.id; });
    if (mine.some(function (m) { return m.kind === 'recap'; })) return { ok: true, made: false };
    var by = function (kinds) { return mine.filter(function (m) { return kinds.indexOf(m.kind) >= 0; }).sort(function (a, b) { return String(a.createdAt).localeCompare(String(b.createdAt)); }); };
    var firstPara = function (t) { return String(t || '').split(/\n\s*\n/)[0].trim(); };
    var line = function (m) { var p = firstPara(m.content); return '• ' + m.title + (p && p !== m.title ? ': ' + short(p, 400) : ''); };
    var rc = {};
    var happened = by(['battle', 'event', 'milestone', 'location']).map(line);
    (s.results || []).forEach(function (x) {
      // a fight already written as a battle memory (End combat links them) isn't told twice
      if (!x || !x.title || mine.some(function (m) { return m.kind === 'battle' && (m.id === x.memoryId || m.title === x.title); })) return;
      happened.push('• ' + x.title + ': ' + x.rounds + ' round' + (x.rounds === 1 ? '' : 's') + (x.defeated && x.defeated.length ? '; ' + x.defeated.join(', ') + ' fell' : '') + '.');
    });
    if (happened.length) rc.happened = happened.join('\n');
    var moments = by(['quote', 'character']).map(function (m) {
      var words = firstPara(m.content) || m.title;
      return '• ' + (m.kind === 'quote' && !/^“/.test(words) ? '“' + words + '”' : words) + (m.subject ? ' — ' + m.subject : '');
    });
    if (moments.length) rc.moments = moments.join('\n');
    var disc = by(['discovery', 'npc', 'map']).map(line);
    if (disc.length) rc.discoveries = disc.join('\n');
    var dec = by(['decision']).map(line);
    if (dec.length) rc.decisions = dec.join('\n');
    if (!Object.keys(rc).length) return { ok: true, made: false };
    var res = await D().saveMemory(c.id, { kind: 'recap', title: 'Recap: Session ' + s.number + (s.title && s.title !== 'Session ' + s.number ? ' — ' + s.title : ''), content: '', occurredOn: (s.startedAt || '').slice(0, 10) || today(), meetingId: s.meetingId || null, subject: '', imagePath: null, recap: rc, visibility: 'players', status: 'draft', sessionId: s.id });
    return { ok: res.ok, made: res.ok, message: res.message };
  }

  // ---- events -----------------------------------------------------------------------------------------------------
  async function onClick(e) {
    var k = e.target.closest('[data-ct-kind]');
    if (k && card) { readForm(); card.kind = k.getAttribute('data-ct-kind'); if (card.titleAuto) card.title = autoTitle(card.text, card.context, card.kind); drawCard(); return; }
    var b = e.target.closest('[data-ct]');
    if (!b) return;
    var a = b.getAttribute('data-ct');
    if (a === 'clip') clip('dock');
    else if (a === 'done' && card && card.finish) card.finish();
    else if (a === 'type' && card && card.finish) { card.typed = true; card.finish(); }
    else if (a === 'close') closeCard(true);
    else if (a === 'delete' && card && card.memoryId) {
      var del = await D().deleteMemory(card.memoryId);
      if (!del.ok) { UI().notice(del.message, 'error'); return; }
      closeCard(true); UI().notice('Clip deleted.');
    } else if (a === 'undo' && card && card.sentId && D().deleteMessage) {
      var c0 = card;
      c0.busy = true; drawCard();
      var un = await D().deleteMessage(c0.sentId).catch(function () { return { ok: false, message: 'The clip couldn\'t be removed. Try again.' }; });
      c0.busy = false;
      if (card !== c0) return;
      if (!un.ok) { drawCard(); UI().notice(un.message, 'error'); return; }
      // Back to the form with the same words, so it can be fixed and sent again (or closed).
      c0.sentId = null; c0.dirty = true; drawCard();
      UI().notice('Clip removed from the Feed.');
    }
  }
  async function onSubmit(e) {
    if (!e.target.classList.contains('ct-form') || !card) return;
    e.preventDefault();
    var mode = (e.submitter && e.submitter.getAttribute('data-ct-save')) || (ctx.isDm ? 'draft' : 'send');
    readForm();
    if (!card.text && card.titleAuto) { UI().notice('Write what was said or what happened first.', 'error'); var ta = root.querySelector('.ct-form textarea'); if (ta) ta.focus(); return; }
    if (card.busy || card.clipping) return;
    if (ctx.isDm) {
      var r = await saveDm(mode === 'published' ? 'published' : 'draft');
      if (r && r.ok) { UI().notice(mode === 'published' ? 'Published to the party\'s Logbook.' : 'Clip saved in the Logbook.'); closeCard(true); }
      return;
    }
    var s = await sendPlayer();
    if (s && s.ok) { closeCard(true); UI().notice('Clip sent: it\'s in the Feed, and the DM\'s Logbook picks it up.'); }
  }
  // Alt+C anywhere (Option+C on a Mac types a letter, so e.code is checked too); Escape closes the card when focus is in
  // it. Listened for in the capture phase, so the card (the top layer) answers Escape before the call panel below it.
  function onKey(e) {
    if (e.altKey && !e.ctrlKey && !e.metaKey && (e.code === 'KeyC' || (e.key || '').toLowerCase() === 'c')) { e.preventDefault(); if (!e.repeat) clip('keyboard'); return; }
    if (e.key !== 'Escape' || !card || e.defaultPrevented || document.querySelector('dialog[open]')) return;
    // The card is the top layer: Escape closes it unless someone is typing in another field of the page.
    var a = document.activeElement;
    if (!root.contains(a) && a && a.matches && a.matches('input, textarea, select, [contenteditable="true"]')) return;
    e.preventDefault(); closeCard(true);
  }
  function onInput(e) { if (card && e.target.closest('.ct-form')) card.dirty = true; }

  function mount(c) {
    if (root) destroy();
    ctx = c;
    if (!ctx || ctx.campaign.status === 'archived') return;
    root = document.createElement('div');
    root.className = 'ct-root';
    root.innerHTML = '<div class="ct-dock" role="region" aria-label="Clip That"></div><section class="ct-card" aria-label="Clip" hidden></section>';
    document.body.appendChild(root);
    root.addEventListener('click', onClick);
    root.addEventListener('submit', onSubmit);
    root.addEventListener('input', onInput);
    document.addEventListener('keydown', onKey, true);
    offs.push(ctx.on('session', refreshSession));
    // Archived while the page is open: nothing new can be clipped, so the dock goes (as it does on the next load).
    offs.push(ctx.on('campaign', function (cc) { if (cc && cc.status === 'archived') destroy(); }));
    if (ctx.isDm) offs.push(ctx.on('message', function (m) { importClip(m, null).then(function (ok) { if (ok) UI().notice('A clip from the players was added to the Logbook (draft).'); }); }));
    drawDock();
    refreshSession().then(function () { if (ctx && ctx.isDm) catchUp(); });
  }
  function destroy() {
    if (card && card.finish) card.finish();
    offs.forEach(function (off) { try { off(); } catch (e) { /* already gone */ } });
    offs = [];
    document.removeEventListener('keydown', onKey, true);
    if (root) root.remove();
    root = null; card = null; ctx = null; session = null; returnTo = null;
  }

  global.FogClipThat = { mount: mount, clip: clip, destroy: destroy, draftRecap: draftRecap, parse: parse, format: format, PREFIX: PREFIX };
})(typeof window !== 'undefined' ? window : globalThis);
