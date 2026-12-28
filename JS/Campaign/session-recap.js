/**
 * The session's recap, drafted at "End session" (session-card.js on the Overview, logbook-sessions.js in the Logbook).
 *
 *   FogSessionRecap.draft(ctx, session)   -> { ok, made, message }
 *
 * Moved out of Clip That (removed 2026-12-22) so ending a session still turns its battles and Logbook entries into a
 * DRAFT recap the Dungeon Master reads, fixes and publishes.
 * Since 2026-12-22 the draft is also made for a session with nothing logged when the session card noted who was at the
 * table (session notes details.attendees, from the Yes answers): it starts with the date and "At the table: …".
 */
(function (global) {
  'use strict';

  function D() { return global.FogCampaignData; }
  function today() { var d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
  function short(t, n) { t = String(t || '').replace(/\s+/g, ' ').trim(); return t.length > n ? t.slice(0, n - 1).replace(/\s+\S*$/, '') + '…' : t; }

  /**
   * Gathers what the Logbook caught during the session (battles written at "End combat", clips, moments, discoveries,
   * decisions) into a DRAFT recap linked to it, unless it already has one. The DM rewrites and publishes it (or asks Foggie).
   * Returns { ok, made, message }.
   */
  /**
   * "End session" asks three short questions at once (owner, 2026-12-24): what happened, what stood out, what matters
   * next. Resolves null when the DM cancels (the session keeps running), else { happened, stood, next } (any may be '').
   * The answers lead the recap draft (What happened, Key moments, Unresolved threads), which players see once published
   * (their "Last recap" before the next session).
   */
  // What Foggie Listening understood this session (foggy-voice.js keepHeard): [{ at, text }] in this browser tab
  var HEARD_KEY = 'fod_heard_';
  function heardOf(campaignId) {
    try { var l = JSON.parse(global.sessionStorage.getItem(HEARD_KEY + campaignId) || '[]'); return Array.isArray(l) ? l.filter(function (x) { return x && x.text; }) : []; } catch (e) { return []; }
  }
  function forgetHeard(campaignId) { try { global.sessionStorage.removeItem(HEARD_KEY + campaignId); } catch (e) { /* storage blocked */ } }
  /** The DM's answers and what was heard, within the recap's 8,000-character notes (evenly spaced lines when too long). */
  function notesFor(cap, heard) {
    var head = [cap && cap.happened ? 'What happened: ' + cap.happened : '', cap && cap.stood ? 'What stood out: ' + cap.stood : '', cap && cap.next ? 'What matters next: ' + cap.next : ''].filter(Boolean).join('\n');
    var intro = (head ? head + '\n\n' : '') + 'What was heard at the table, as speech to text that may contain mistakes:\n';
    var budget = 7900 - intro.length;
    var lines = heard.map(function (l) { return l.text; });
    var all = lines.join('\n');
    if (all.length > budget) {
      var keep = Math.max(1, Math.floor(lines.length * budget / all.length) - 1), picked = [], used = 0;
      for (var i = 0; i < keep; i++) {
        var t = lines[Math.floor(i * lines.length / keep)];
        if (used + t.length + 1 > budget) break;
        picked.push(t); used += t.length + 1;
      }
      all = picked.join('\n');
    }
    return intro + all;
  }

  function capture(title, opts) {
    var UI = global.FogCampaignUI;
    var esc = UI.esc;
    opts = opts || {};
    var heard = opts.campaignId ? heardOf(opts.campaignId) : [];
    var minutes = Math.max(1, Math.round(heard.length * 8 / 60)); // one line per ~8-second chunk (foggy-voice.js chunkMs)
    return new Promise(function (resolve) {
      var answer = null;
      var box = function (name, label) { return '<label class="cw-field"><span>' + label + '</span><textarea class="form-control" name="' + name + '" rows="2" maxlength="1200"></textarea></label>'; };
      var d = UI.dialog('<form class="cw-dialog-body cw-endcap" novalidate><h2 class="cw-dialog-title">End ' + esc(title) + '</h2>' +
        box('happened', 'What happened?') + box('stood', 'What stood out?') + box('next', 'What matters next?') +
        // Foggie Listening was on this session (2026-12-28): one Foggie call drafts the recap from what it heard
        (heard.length ? '<label class="cw-check cw-endcap-foggie"><input type="checkbox" name="foggie" checked><span>Let Foggie write the recap from what it heard, about ' + minutes + ' minute' + (minutes === 1 ? '' : 's') + ' of table talk, using Gold Coins</span></label>' : '') +
        '<div class="cw-dialog-actions"><button type="button" class="btn btn-secondary btn-sm" data-dialog-close>Keep playing</button>' +
        '<button type="submit" class="btn btn-primary btn-sm">End session</button></div></form>', { label: 'End ' + title, onClose: function () { resolve(answer); } });
      var f = d.el.querySelector('form');
      // Typed answers are not lost to a stray click outside or Escape: then only "Keep playing" closes it.
      var typed = function () { return !!(f.happened.value.trim() || f.stood.value.trim() || f.next.value.trim()); };
      d.el.addEventListener('click', function (e) { if (e.target === d.el && typed()) e.stopImmediatePropagation(); }, true);
      d.el.addEventListener('cancel', function (e) { if (typed()) { e.preventDefault(); e.stopImmediatePropagation(); } }, true);
      f.addEventListener('submit', function (e) {
        e.preventDefault();
        answer = { happened: f.happened.value.trim(), stood: f.stood.value.trim(), next: f.next.value.trim(), foggie: !!(f.foggie && f.foggie.checked) };
        d.close();
      });
      f.happened.focus();
    });
  }

  async function draftRecap(c, s, cap) {
    if (!c || !c.isDm || !s || !D().listMemories) return { ok: false, made: false };
    var r = await D().listMemories(c.id);
    if (!r.ok) return { ok: false, made: false, message: r.message };
    var mine = r.memories.filter(function (m) { return m.sessionId === s.id; });
    var had = mine.find(function (m) { return m.kind === 'recap'; });
    if (had) {
      // A recap was already started (Logbook): the end-of-session answers are added on top of it, never dropped.
      if (!cap || !(cap.happened || cap.stood || cap.next)) return { ok: true, made: false };
      var rc0 = Object.assign({}, had.recap || {});
      var add = function (key, text) { if (text) rc0[key] = rc0[key] ? text + '\n' + rc0[key] : text; };
      add('happened', cap.happened); add('moments', cap.stood); add('threads', cap.next);
      var up = await D().saveMemory(c.id, Object.assign({}, had, { recap: rc0 }));
      return up.ok ? { ok: true, made: true, merged: true, memory: up.memory } : { ok: false, made: false, message: up.message };
    }
    var by = function (kinds) { return mine.filter(function (m) { return kinds.indexOf(m.kind) >= 0; }).sort(function (a, b) { return String(a.createdAt).localeCompare(String(b.createdAt)); }); };
    var firstPara = function (t) { return String(t || '').split(/\n\s*\n/)[0].trim(); };
    var line = function (m) { var p = firstPara(m.content); return '• ' + m.title + (p && p !== m.title ? ': ' + short(p, 400) : ''); };
    var rc = {};
    var happened = [];
    // Who was at the table (noted at "Start session" from the Yes answers to the meeting)
    var present = [];
    if (D().getSessionNotes) {
      var sn = await D().getSessionNotes(s.id);
      var ids = sn.ok && sn.notes.details && Array.isArray(sn.notes.details.attendees) ? sn.notes.details.attendees : [];
      present = ids.map(function (id) {
        var m = ((c.campaign && c.campaign.roster) || []).find(function (x) { return x.userId === id; });
        return m ? (m.characterName ? m.characterName + ' (' + m.displayName + ')' : m.displayName) : null;
      }).filter(Boolean);
    }
    if (present.length) happened.push('At the table: ' + present.join(', ') + '.');
    happened = happened.concat(by(['battle', 'event', 'milestone', 'location']).map(line));
    (s.results || []).forEach(function (x) {
      // a fight already written as a battle memory (End combat links them) isn't told twice
      if (!x || !x.title || mine.some(function (m) { return m.kind === 'battle' && (m.id === x.memoryId || m.title === x.title); })) return;
      happened.push('• ' + x.title + ': ' + x.rounds + ' round' + (x.rounds === 1 ? '' : 's') + (x.defeated && x.defeated.length ? '; ' + x.defeated.join(', ') + ' fell' : '') + '.');
    });
    if (cap && cap.happened) happened.unshift(cap.happened);
    if (happened.length) rc.happened = happened.join('\n');
    var moments = by(['quote', 'character']).map(function (m) {
      var words = firstPara(m.content) || m.title;
      return '• ' + (m.kind === 'quote' && !/^“/.test(words) ? '“' + words + '”' : words) + (m.subject ? ' — ' + m.subject : '');
    });
    if (cap && cap.stood) moments.unshift(cap.stood);
    if (moments.length) rc.moments = moments.join('\n');
    if (cap && cap.next) rc.threads = cap.next;
    var disc = by(['discovery', 'npc', 'map']).map(line);
    if (disc.length) rc.discoveries = disc.join('\n');
    var dec = by(['decision']).map(line);
    if (dec.length) rc.decisions = dec.join('\n');
    // Foggie Listening (2026-12-28): one Foggie call turns the DM's answers and what was heard into the recap. Its fields
    // replace the gathered ones it writes ("At the table" stays first); the DM-only summary, threads and hooks go into the
    // session's private notes, as with "Foggie's drafts" in the Logbook. A failure keeps the plain draft and says why.
    var heard = heardOf(c.id), foggie = null, foggieError = '';
    if (cap && cap.foggie && heard.length) {
      try {
        if (!global.FogFoggy && global.FogCampaignRouter) await global.FogCampaignRouter.loadScripts(['Dashboard/foggy/foggy-service.js']);
        var fr = await global.FogFoggy.sessionRecap({ campaignId: c.id, session: { title: s.title, number: s.number, notes: notesFor(cap, heard), details: {}, results: s.results || [] } });
        if (fr.ok && fr.result && fr.result.playerRecap) foggie = fr.result;
        else foggieError = fr.message || 'Foggie couldn\'t draft the recap.';
      } catch (e) { foggieError = 'Foggie couldn\'t draft the recap.'; }
    }
    forgetHeard(c.id); // the words leave the tab once the session is over, used or not
    if (foggie) {
      Object.keys(foggie.playerRecap).forEach(function (k) { rc[k] = foggie.playerRecap[k]; });
      if (present.length) rc.happened = 'At the table: ' + present.join(', ') + '.' + (rc.happened ? '\n' + rc.happened : '');
      if (D().getSessionNotes && D().saveSessionNotes && (foggie.dmSummary || (foggie.threads || []).length || (foggie.hooks || []).length)) {
        var cur = await D().getSessionNotes(s.id);
        if (cur.ok) {
          var det = Object.assign({}, cur.notes.details);
          if (foggie.dmSummary) det.dmSummary = foggie.dmSummary;
          if ((foggie.threads || []).length) det.mysteries = [det.mysteries, foggie.threads.join('\n')].filter(Boolean).join('\n');
          if ((foggie.hooks || []).length) det.hooks = [det.hooks, foggie.hooks.join('\n')].filter(Boolean).join('\n');
          await D().saveSessionNotes(c.id, s.id, cur.notes.notes, det);
        }
      }
    }
    if (!Object.keys(rc).length) return { ok: true, made: false, foggieError: foggieError };
    var res = await D().saveMemory(c.id, { kind: 'recap', title: 'Recap: Session ' + s.number + (s.title && s.title !== 'Session ' + s.number ? ' — ' + s.title : ''), content: '', occurredOn: (s.startedAt || '').slice(0, 10) || today(), meetingId: s.meetingId || null, subject: '', imagePath: null, recap: rc, visibility: 'players', status: 'draft', sessionId: s.id });
    return { ok: res.ok, made: res.ok, message: res.message, foggie: !!foggie && res.ok, foggieError: foggieError };
  }

  global.FogSessionRecap = { draft: draftRecap, capture: capture, heardOf: heardOf, forgetHeard: forgetHeard, notesFor: notesFor };
})(typeof window !== 'undefined' ? window : globalThis);
