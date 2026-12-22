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

  global.FogSessionRecap = { draft: draftRecap };
})(typeof window !== 'undefined' ? window : globalThis);
