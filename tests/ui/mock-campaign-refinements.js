/**
 * Test-only stand-ins for the second workspace migration (scheduling, homebrew sharing, memories, plans and purchases,
 * history, level-ups and DM corrections). Loaded after mock-campaign-workspace.js by tests/ui/campaign-harness.html.
 * It follows the same rules as supabase/migrations/20261113120000_campaign_refinements.sql (those rules are tested for real
 * in tests/db/rls.test.mjs); this file exists so the real interface code can be driven in a browser without a server.
 *
 * ?dmplan=warlord|dungeon-master|fogger-of-the-dragons  sets the campaign DM's plan (default dungeon-master)
 * ?bookpricing=3  the server before the campaign-wide book (20261212150000_paddle_payments.sql not applied)
 * ?printready=on  a printing and shipping partner is connected (app_flags 'book_print_partner')
 * The campaign book (20261212150000_paddle_payments.sql): one purchase per campaign for the whole group, priced by the
 *   owner's plan (Free 2499, Adventurer 1999, Dungeon Master 1499, Guildmaster included; kept for good when archived on
 *   Guildmaster). Older per-person copies (bookCopies) still let their owner read it.
 * ?storage=<MB>   the signed-in person's picture storage used (default 12); the allowance follows their plan
 *   (20261212140000_logbook_storage.sql: Free 200 MB, Adventurer 1 GB, Dungeon Master 3 GB, Guildmaster 6 GB)
 * Test hooks: __mock.markBookPaid() (an earlier campaign-wide purchase), __mock.setDmPlan(id),
 *   __mock.runScheduler() (the background job, also the next one-time questions), __mock.passTime(ms) (moves pending
 *   "next question" times earlier), __mock.oldStyleAsk(userKey) (turns an ask into the pre-20261206120000 shape),
 *   __mock.completeBookCheckout('success' | 'decline') (what create_order + pay_order_demo do with the item the Logbook
 *   sent to the demo checkout), __mock.bookCopies().
 */
(function (global) {
  'use strict';

  var q = new URLSearchParams(location.search);
  var I = global.__mockInternals;
  var DENIED = 'You don’t have permission to do that in this campaign.';
  var DAY = 86400000;
  var pixel = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';

  global.__mockInit = (global.__mockInit || []).concat(function (S) {
    ['schedules', 'campaignHomebrew', 'memories', 'history', 'notifs', 'memberTimes'].forEach(function (k) { S[k] = S[k] || []; });
    S.rhythms = S.rhythms || {};
    S.plans = S.plans || {};
    if (!S.plansSet) { S.plans[I.USERS.dm.id] = q.get('dmplan') || 'dungeon-master'; S.plansSet = true; }
    if (q.get('dmplan')) S.plans[I.USERS.dm.id] = q.get('dmplan');
    // the seeded campaign was started a while ago: its history says so (a real start writes this row in the database)
    if (!S.history.some(function (h) { return h.kind === 'started'; })) S.history.push({ id: I.uid(), campaignId: I.CAMP_A, kind: 'started', summary: 'The campaign started. Its adventure, party and starting setup are now locked.', details: {}, at: I.camp(I.CAMP_A).startedAt });
    S.bookPaid = S.bookPaid || null;
    S.bookCopies = S.bookCopies || [];   // campaign_book_copies: { campaignId, user, format, cover, by, at }
    S.bookOffers = S.bookOffers || {};   // campaign_book_offers: 'cid:user' → { notifiedAt, dismissedAt }
    S.bookOrders = S.bookOrders || [];
    S.personal = S.personal || [];
    // the DM's own homebrew library (what Homebrew would hold)
    if (!S.personal.length) {
      var M = global.FogHomebrewModel;
      var mon = M ? M.newEntry('monster', 'Ash Wraith') : null;
      var spl = M ? M.newEntry('spell', 'Ember Ward') : null;
      if (mon) { mon.id = 'hb-aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa'; mon.owner = I.USERS.dm.id; S.personal.push(mon); }
      if (spl) { spl.id = 'hb-bbbbbbbb-2222-4222-8222-bbbbbbbbbbbb'; spl.owner = I.USERS.dm.id; S.personal.push(spl); }
      var pm = M ? M.newEntry('monster', 'Riley Pet Rat') : null;
      if (pm) { pm.id = 'hb-cccccccc-3333-4333-8333-cccccccccccc'; pm.owner = I.USERS.p1.id; S.personal.push(pm); }
    }
    // deliver this user's pending notifications to the bell once (what FogCampaignNotifications.sync does)
    S.notifs.filter(function (n) { return n.user === I.me && !n.delivered; }).forEach(function (n) {
      global.FogNotifications.add({ id: 'srv_' + n.id, kind: 'campaign', title: n.title, message: n.body, link: n.link, createdAt: n.at });
      n.delivered = true;
    });
  });

  var S = function () { return I.S; };
  // The signed-in person's own plan follows the same map (?dmplan for the DM; everyone else Free unless set).
  var PLAN_NAMES = { warlord: 'Warlord', 'dungeon-master': 'Dungeon Master', 'fogger-of-the-dragons': 'Fogger of the Dragons', guildmaster: 'Guildmaster' };
  global.FogAccount.getPlan = function () { var id = (I.S && I.S.plans && I.S.plans[I.me]) || 'warlord'; return { id: id, name: PLAN_NAMES[id] || id, activeCampaigns: 1, maxPeople: 5 }; };
  function ownerPlan(cid) { var c = I.camp(cid); return (S().plans[c.ownerId]) || 'warlord'; }
  // The full Logbook on every plan since 20261212140000_logbook_storage.sql (pictures count toward storage instead).
  function hasMemories(cid) { return !!I.camp(cid); }
  function copiesOf(cid, u) { return S().bookCopies.filter(function (k) { return k.campaignId === cid && k.user === u; }); }
  var BOOK_PRICE = { book_free_owner: 2499, book_adventurer_owner: 1999, book_dm_owner: 1499 };
  function bookKey(cid) { var p = ownerPlan(cid); return p === 'guildmaster' ? null : p === 'fogger-of-the-dragons' ? 'book_dm_owner' : p === 'dungeon-master' ? 'book_adventurer_owner' : 'book_free_owner'; }
  function groupUnlocked(cid) { return !!S().bookPaid || ownerPlan(cid) === 'guildmaster'; }
  function bookUnlocked(cid) { return groupUnlocked(cid) || copiesOf(cid, I.me).length > 0; }
  function activeMembers(cid) { return S().members.filter(function (m) { return m.c === cid; }).map(function (m) { return m.u; }); }
  function notify(cid, title, body, hash, skip, only) {
    (only ? [only] : activeMembers(cid)).forEach(function (u) { if (u !== skip) S().notifs.push({ id: I.uid(), user: u, title: title, body: body, link: 'campaign.html?c=' + cid + '#' + hash, at: new Date().toISOString(), delivered: false }); });
  }
  function history(cid, kind, summary, details) { S().history.push({ id: I.uid(), campaignId: cid, kind: kind, summary: summary, details: details || {}, at: new Date().toISOString() }); }
  function nameOf(uid) { return I.userOf(uid).name; }

  // ---------------------------------------------------------------------------- scheduling (mirrors the SQL functions)
  function sch(id) { return S().schedules.find(function (r) { return r.id === id; }); }
  function resps(r) { return r.responses.filter(function (x) { return x.round === r.round; }); }
  function unanimous(r, slot) {
    return r.required.every(function (u) { var x = resps(r).find(function (y) { return y.userId === u; }); return x && ['available', 'preferred'].indexOf(x.availability[slot]) >= 0; });
  }
  function expired(r) { return r.due && new Date(r.due) < new Date(); }
  function openSchedule(r) { r.status = 'waiting'; r.required = activeMembers(r.campaignId); notify(r.campaignId, 'Availability needed: ' + r.title, 'Tell the party when you can play.', 'meetings', I.me); }
  // Automatic proposal (mirrors private.schedule_best_slot / schedule_try_auto_propose).
  function bestSlot(r) {
    var declined = r.declinedSlots || [];
    var cands = r.slots.filter(function (sl) { return declined.indexOf(sl.id) < 0 && unanimous(r, sl.id); });
    cands.sort(function (a, b) {
      var pa = resps(r).filter(function (x) { return x.availability[a.id] === 'preferred'; }).length;
      var pb = resps(r).filter(function (x) { return x.availability[b.id] === 'preferred'; }).length;
      return pb - pa || (a.start < b.start ? -1 : 1);
    });
    return cands[0] ? cands[0].id : null;
  }
  // Suggestions (mirrors private.schedule_suggestions): ranked by who can come, then length fit, prefer, possibly, earliest.
  function suggestions(r) {
    var hostsAll = r.hosts.filter(function (h) { return h.round === r.round && h.share && resps(r).some(function (x) { return x.userId === h.userId && x.canHost; }); }).map(function (h) { return h.userId; });
    var list = r.slots.filter(function (sl) { return (r.declinedSlots || []).indexOf(sl.id) < 0 && new Date(sl.start) > new Date(); }).map(function (sl) {
      var yes = 0, pref = 0, maybe = 0, missing = [], wantIn = 0, wantOn = 0;
      r.required.forEach(function (u) {
        var x = resps(r).find(function (y) { return y.userId === u; });
        var a = x ? x.availability[sl.id] : null;
        if (a === 'available' || a === 'preferred') yes++; else missing.push(u);
        if (a === 'preferred') pref++;
        if (a === 'maybe') maybe++;
        if (x && x.suggestFormat === 'in_person') wantIn++;
        if (x && (x.suggestFormat === 'online' || x.suggestFormat === 'google_meet')) wantOn++;
      });
      var hosts = hostsAll.filter(function (h) { var x = resps(r).find(function (y) { return y.userId === h; }); return x && ['available', 'preferred'].indexOf(x.availability[sl.id]) >= 0; });
      var fits = !r.durationMinutes || (new Date(sl.end) - new Date(sl.start)) >= r.durationMinutes * 60000;
      return { slotId: sl.id, start: sl.start, end: sl.end, yes: yes, total: r.required.length, preferred: pref, maybe: maybe, everyone: yes === r.required.length, missing: missing, hosts: hosts, fits: fits,
        format: r.format !== 'either' ? r.format : hosts.length && wantIn >= wantOn ? 'in_person' : 'online' };
    });
    list.sort(function (a, b) { return (b.yes - a.yes) || (b.preferred - a.preferred) || (b.maybe - a.maybe) || (a.start < b.start ? -1 : 1); });
    list = list.slice(0, 5);
    list.sort(function (a, b) { return (Number(b.fits) - Number(a.fits)) || (b.yes - a.yes) || (b.preferred - a.preferred) || (b.maybe - a.maybe) || (a.start < b.start ? -1 : 1); });
    return list;
  }
  function finishCollection(r, reason) {
    r.status = 'consensus'; r.suggestions = suggestions(r); r.answersClosed = r.answersClosed || reason === 'deadline';
    if (!r.dmNotified) {
      var best = r.suggestions[0];
      var body = !best ? 'No offered time is still possible. Start another round with new times.' : best.everyone ? 'Best time: everyone can come.' : 'Closest option: ' + best.yes + ' of ' + best.total + ' can come. No time works for everyone.';
      notify(r.campaignId, (reason === 'deadline' ? 'Answers closed: ' : 'Everyone answered: ') + r.title, body, 'meetings/' + r.id, null, r.createdBy);
      r.dmNotified = true;
    }
    tryAutoPropose(r);
  }
  function tryAutoPropose(r) {
    if (!r.autoPropose || r.status !== 'consensus') return false;
    var slot = r.rhythm
      ? ((r.rhythmInfo && r.rhythmInfo.order) || []).find(function (id) { var sl = r.slots.find(function (x) { return x.id === id; }); return sl && (r.declinedSlots || []).indexOf(id) < 0 && new Date(sl.start) > new Date() && unanimous(r, id); }) || null
      : bestSlot(r);
    if (!slot) return false;
    var hosts = r.hosts.filter(function (h) { return h.round === r.round && h.share && resps(r).some(function (x) { return x.userId === h.userId && x.canHost; }); });
    var fmt = null, host = null;
    if (r.rhythm && r.format === 'in_person' && hosts.some(function (h) { return h.userId === r.createdBy; })) { fmt = 'in_person'; host = r.createdBy; }
    else if (r.format !== 'online' && hosts.length === 1) { fmt = 'in_person'; host = hosts[0].userId; }
    else if (r.format !== 'in_person') fmt = 'online'; // Meeting in the Fog needs no link
    if (!fmt) return false;
    var version = (r.proposal ? r.proposal.version : 0) + 1;
    r.confirmations = r.confirmations.filter(function (x) { return x.round !== r.round; });
    r.proposal = { version: version, slot_id: slot, format: fmt, host_id: host, link: fmt === 'online' ? r.defaultLink || null : null, link_kind: fmt === 'online' ? (r.defaultLink ? 'manual' : 'fog') : null, auto: true };
    r.status = 'awaiting_confirmation';
    if (r.rhythm) rhythmNotify(r, slot, true);
    else notify(r.campaignId, 'Everyone agrees: please confirm ' + r.title, 'The best time for everyone was proposed automatically. Check it and confirm.', 'meetings/' + r.id);
    return true;
  }

  // ---------------------------------------------------------------------------- usual times and the rhythm
  // (mirrors supabase/migrations/20261204120000_schedule_usual_times.sql; the ranking is FogScheduleModel's, which mirrors SQL)
  function timesRow(cid, u, create) {
    var row = S().memberTimes.find(function (t) { return t.c === cid && t.u === u; });
    if (!row && create) { row = { c: cid, u: u, weekly: {}, busy: [], timeZone: null, setAt: null, nudgedAt: null, ask: null, updatedAt: new Date().toISOString() }; S().memberTimes.push(row); }
    return row || null;
  }
  function timesOut(row) { return row ? { weekly: I.clone(row.weekly), busy: I.clone(row.busy), timeZone: row.timeZone, setAt: row.setAt, isSet: !!row.setAt, ask: row.ask ? I.clone(row.ask) : null, updatedAt: row.updatedAt } : null; }
  function whenText(start, end, tz) {
    var d = new Intl.DateTimeFormat('en-GB', { timeZone: tz, weekday: 'short', day: 'numeric', month: 'short' });
    var t = new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
    return d.format(new Date(start)).replace(',', '') + ', ' + t.format(new Date(start)) + '–' + t.format(new Date(end)) + (tz === 'UTC' ? ' UTC' : '');
  }
  function addBusy(cid, u, from, to, note, source) {
    var row = timesRow(cid, u, true);
    to = to && to > from ? to : from;
    if (row.busy.some(function (b) { return b.from <= from && (b.to || b.from) >= to; })) return false;
    var yesterday = new Date(Date.now() - DAY).toISOString().slice(0, 10);
    row.busy = row.busy.filter(function (b) { return (b.to || b.from) >= yesterday; });
    var e = { from: from, to: to }; if (note) e.note = note; if (source) e.source = source;
    row.busy.push(e);
    row.busy.sort(function (a, b) { return a.from < b.from ? -1 : 1; });
    if (row.busy.length > 60) row.busy = row.busy.slice(-60);
    row.updatedAt = new Date().toISOString();
    return true;
  }
  function rhythmNotify(r, slotId, auto) {
    var sl = r.slots.find(function (x) { return x.id === slotId; });
    var end = r.durationMinutes ? new Date(new Date(sl.start).getTime() + r.durationMinutes * 60000).toISOString() : sl.end;
    var dmTz = (timesRow(r.campaignId, r.createdBy) || {}).timeZone || 'UTC';
    r.required.forEach(function (u) {
      if (!auto && u === I.me) return;
      var row = timesRow(r.campaignId, u);
      var w = whenText(sl.start, end, (row && row.timeZone) || dmTz);
      var asked = !!(row && row.ask && row.ask.request_id === r.id);
      notify(r.campaignId, 'Please confirm: ' + r.title, !auto ? 'The DM proposed ' + w + '. Confirm or say you can’t.' : asked ? w + ' works for the whole party. Confirm or say you can’t.' : w + ' fits your usual times. Confirm or say you can’t.', 'meetings/' + r.id, null, u);
    });
  }
  // The rhythm in effect: never chosen = the default rhythm, on (20261205120000_schedule_rhythm_default_on.sql).
  function effectiveRhythm(cid) { return I.real.effectiveScheduleRhythm(S().rhythms[cid] || null); }
  function rhythmPlan(cid, force) {
    var M = global.FogScheduleModel;
    if (!M) return { status: 'busy' };
    var c = I.camp(cid);
    var rh = effectiveRhythm(cid);
    var every = rh ? Number(rh.every) || 0 : 0;
    if (!c || c.status !== 'active' || every <= 0) return { status: 'off' };
    var now = Date.now();
    S().schedules.forEach(function (r) { if (r.campaignId === cid && r.rhythm && ['waiting', 'consensus'].indexOf(r.status) >= 0 && !r.slots.some(function (x) { return new Date(x.start) > now; })) r.status = 'expired'; });
    // planning early (20261205150000_schedule_plan_early.sql): one booked session doesn't block planning the one after it
    var early = rh.early === true;
    var booked = S().meetings.filter(function (m) { return m.campaignId === cid && m.status === 'scheduled' && (m.endsAt ? new Date(m.endsAt) : new Date(new Date(m.startsAt).getTime() + 3 * 3600000)) > now; }).length;
    if (booked > (early ? 1 : 0)) return { status: 'upcoming' };
    if (S().schedules.some(function (r) { return r.campaignId === cid && ['waiting', 'consensus', 'awaiting_confirmation'].indexOf(r.status) >= 0; })) return { status: 'running' };
    var paused = 0;
    S().schedules.filter(function (r) { return r.campaignId === cid && r.rhythm; }).forEach(function (r) {
      var t = new Date(r.createdAt).getTime() + DAY;
      if (r.status === 'cancelled' && r.cancelledAt) t = Math.max(t, new Date(r.cancelledAt).getTime() + every * 7 * DAY);
      paused = Math.max(paused, t);
    });
    if (!force && paused > now) return { status: 'paused', plan_from: new Date(paused).toISOString() };
    var members = activeMembers(cid);
    if (members.length < 2) return { status: 'alone' };
    var tzRow = timesRow(cid, c.ownerId);
    var tz = (tzRow && tzRow.timeZone) || ((S().memberTimes.filter(function (t) { return t.c === cid && t.timeZone; }).sort(function (a, b) { return a.updatedAt < b.updatedAt ? 1 : -1; })[0] || {}).timeZone) || 'UTC';
    var past = S().meetings.filter(function (m) { return m.campaignId === cid && ['scheduled', 'completed'].indexOf(m.status) >= 0 && new Date(m.startsAt) <= now; }).sort(function (a, b) { return a.startsAt < b.startsAt ? 1 : -1; });
    // planning early, the booked session counts too (the earliest time is always after it)
    var last = early ? S().meetings.filter(function (m) { return m.campaignId === cid && ['scheduled', 'completed'].indexOf(m.status) >= 0; }).sort(function (a, b) { return a.startsAt < b.startsAt ? 1 : -1; })[0] : past[0];
    var len = Number(rh.length) || 240, ahead = Number(rh.ahead) || 14, notice = Number(rh.notice) || 3;
    var earliest = Math.max(now + notice * DAY, last ? new Date(last.startsAt).getTime() + (every * 7 - 2) * DAY : now);
    if (earliest > now + ahead * DAY) return { status: 'later', plan_from: new Date(earliest - ahead * DAY).toISOString() };
    var latest = earliest + Math.min(every * 7, 14) * DAY;
    var counts = {};
    past.slice(0, 6).forEach(function (m) { var z = M.zoneParts(m.startsAt, tz); var k = z.isoDow + ':' + z.hour; counts[k] = counts[k] || { n: 0, at: m.startsAt, dow: z.isoDow, hour: z.hour }; counts[k].n += 1; });
    var usual = Object.keys(counts).map(function (k) { return counts[k]; }).sort(function (a, b) { return b.n - a.n || (a.at < b.at ? 1 : -1); })[0];
    var people = members.map(function (u) { var t = timesRow(cid, u); return { userId: u, weekly: t ? t.weekly : {}, busy: t ? t.busy : [], timeZone: t && t.timeZone ? t.timeZone : tz, isSet: !!(t && t.setAt) }; });
    var plan = M.pickPlan(M.planCandidates(people, { from: earliest, to: latest, minutes: len, tz: tz, usualDow: usual ? usual.dow : null, usualHour: usual ? usual.hour : null }));
    if (!plan.chosen.length) return { status: 'nothing' };
    var slots = plan.chosen.map(function (x, i) { return { id: 's' + (i + 1), start: x.start, end: x.end }; });
    var first = slots.reduce(function (a, x) { return Math.min(a, new Date(x.start).getTime()); }, Infinity);
    var due = Math.max(now + 6 * 3600000, Math.min(now + 2 * DAY, first - 12 * 3600000));
    var title = rh.title || 'Next session';
    var r = { id: I.uid(), campaignId: cid, createdBy: c.ownerId, title: title, notes: 'Planned automatically from everyone’s usual times.', format: rh.where === 'in_person' ? 'in_person' : 'online', durationMinutes: len, slots: slots, due: plan.mode === 'ask' ? new Date(due).toISOString() : null, status: 'waiting', round: 1, required: members.slice(), proposal: null, meetingId: null, createdAt: new Date().toISOString(), responses: [], hosts: [], confirmations: [], autoPropose: true, defaultLink: rh.where === 'link' ? rh.link : null, declinedSlots: [], remindedAt: null, suggestions: null, answersClosed: false, excludedUsers: [],
      rhythm: true, rhythmInfo: { kind: plan.mode, order: slots.map(function (x) { return x.id; }), asked: 0, from: new Date(earliest).toISOString(), to: new Date(latest).toISOString() }, dmNotified: plan.mode === 'fits' };
    S().schedules.push(r);
    var asked = 0;
    members.forEach(function (u) {
      var block = [], fit = [];
      plan.chosen.forEach(function (x, i) { (x.blockers.indexOf(u) >= 0 ? block : fit).push('s' + (i + 1)); });
      if (!block.length) {
        var av = {}; fit.forEach(function (id) { av[id] = 'available'; });
        r.responses.push({ round: 1, userId: u, availability: av, canHost: rh.where === 'in_person' && u === c.ownerId, hostNote: '', suggestFormat: null, suggestion: '', updatedAt: new Date().toISOString() });
        return;
      }
      // One time at a time (20261206120000_schedule_one_time_ask.sql): the best time they block now; the rest wait in
      // the queue (best first) and come one by one, an hour after each "no". alone = the times only this person blocks.
      var alone = plan.chosen.map(function (x, i) { return block.indexOf('s' + (i + 1)) >= 0 && x.blockers.length === 1 ? 's' + (i + 1) : null; }).filter(Boolean);
      var onlyMe = alone.indexOf(block[0]) >= 0;
      var row = timesRow(cid, u, true);
      row.ask = { request_id: r.id, round: 1, slots: [block[0]], queue: block.slice(1), declined: [], alone: alone, fits: fit, only_me: onlyMe, asked_at: new Date().toISOString() };
      asked += 1;
      var s1 = slots.find(function (x) { return x.id === block[0]; });
      var when = whenText(s1.start, s1.end, row.timeZone || tz);
      if (!row.setAt && !row.nudgedAt) { notify(cid, 'Set your usual times', 'Tell the scheduler once when you can usually play. Nobody else sees them; they only help find times that suit everyone.', 'meetings', null, u); row.nudgedAt = new Date().toISOString(); }
      notify(cid, 'Could you make it? ' + title, when + (onlyMe ? ' works for everyone else.' : ' works for most of the party.') + ' Could you make it?', 'meetings/' + r.id, null, u);
    });
    if (rh.where === 'in_person') r.hosts.push({ round: 1, userId: c.ownerId, location: rh.place || 'The usual place', share: true });
    r.rhythmInfo.asked = asked;
    if (plan.mode === 'fits') {
      r.status = 'consensus'; r.suggestions = suggestions(r);
      return tryAutoPropose(r) ? { status: 'proposed', request_id: r.id } : { status: 'planned', request_id: r.id };
    }
    return { status: 'asked', request_id: r.id, asked: asked };
  }
  function rhythmTick(cid, force) {
    var res = rhythmPlan(cid, force);
    // like private.schedule_rhythm_tick: the outcome is recorded even with no stored rhythm (status fields only)
    if (res.status !== 'busy') { var rh = S().rhythms[cid] = S().rhythms[cid] || {}; rh.status = res.status; rh.plan_from = res.plan_from || null; rh.checked_at = new Date().toISOString(); }
    return res;
  }

  var data = I.data;
  data.listSchedules = function (cid) {
    if (!I.isMember(cid)) return I.ok({ schedules: [] });
    S().schedules.forEach(function (r) {
      if (['waiting', 'consensus'].indexOf(r.status) >= 0 && !r.answersClosed && expired(r)) {
        if (resps(r).some(function (x) { return r.required.indexOf(x.userId) >= 0; })) finishCollection(r, 'deadline');
        else { r.status = 'expired'; notify(r.campaignId, 'No answers: ' + r.title, 'Nobody answered before the deadline.', 'meetings/' + r.id, null, r.createdBy); }
      } else if (r.status === 'awaiting_confirmation' && r.proposal && new Date(r.slots.find(function (x) { return x.id === r.proposal.slot_id; }).start) <= new Date()) r.status = 'expired';
      else if (r.campaignId === cid && r.status === 'waiting' && r.due && !r.remindedAt && new Date(r.due) - new Date() < 86400000) {
        r.remindedAt = new Date().toISOString();
        r.required.filter(function (u) { return !resps(r).some(function (x) { return x.userId === u; }); }).forEach(function (u) {
          notify(r.campaignId, 'Reminder: ' + r.title, 'Answers are due soon. Tell the party when you can play.', 'meetings/' + r.id, null, u);
        });
      }
    });
    rhythmTick(cid, false);
    I.save();
    var out = S().schedules.filter(function (r) { return r.campaignId === cid && (r.status !== 'draft' || I.isOwner(cid)); }).sort(function (a, b) { return a.createdAt < b.createdAt ? 1 : -1; }).map(function (r) {
      var c = I.clone(r);
      c.responses = I.clone(resps(r));
      c.confirmations = r.confirmations.filter(function (x) { return x.round === r.round; }).map(function (x) { return { userId: x.userId, version: x.version }; });
      c.hosts = r.hosts.filter(function (h) {
        if (h.round !== r.round) return false;
        var proposed = (r.status === 'awaiting_confirmation' || r.status === 'confirmed') && r.proposal && r.proposal.host_id === h.userId;
        return h.userId === I.me || (h.share && proposed);
      }).map(function (h) { return { userId: h.userId, location: h.location, share: h.share }; });
      delete c.hostsAll;
      return c;
    });
    return I.ok({ schedules: out });
  };
  data.createSchedule = function (cid, o, publish) {
    if (!I.isOwner(cid) || !I.active(cid)) return I.no('Only the Dungeon Master can ask for availability.');
    if (!o.slots || !o.slots.length) return I.no('Offer between 1 and 60 possible time slots.');
    if (o.due && new Date(o.due) <= new Date()) return I.no('The deadline must be in the future.');
    var r = { id: I.uid(), campaignId: cid, createdBy: I.me, title: o.title.trim(), notes: o.notes || '', format: o.format, durationMinutes: o.durationMinutes || null, slots: I.clone(o.slots), due: o.due || null, status: 'draft', round: 1, required: [], proposal: null, meetingId: null, createdAt: new Date().toISOString(), responses: [], hosts: [], confirmations: [], autoPropose: false, defaultLink: null, declinedSlots: [], remindedAt: null, suggestions: null, answersClosed: false, excludedUsers: [] };
    S().schedules.push(r);
    if (publish) openSchedule(r);
    I.save();
    return I.ok({ id: r.id });
  };
  data.setScheduleAutomation = function (id, auto, link) {
    var r = sch(id);
    if (!r || !I.isOwner(r.campaignId)) return I.no('Only the Dungeon Master can change the automatic proposal.');
    if (['draft', 'waiting', 'consensus'].indexOf(r.status) < 0) return I.no('The automatic proposal can only be changed before a time is proposed.');
    link = (link || '').trim();
    if (link && !/^https:\/\/\S{4,180}$/.test(link)) return I.no('The meeting link must start with https://.');
    r.autoPropose = !!auto; r.defaultLink = link || null;
    tryAutoPropose(r);
    I.save();
    return I.ok();
  };
  data.publishSchedule = function (id) { var r = sch(id); if (!r || !I.isOwner(r.campaignId)) return I.no('Only the Dungeon Master can do that.'); if (r.status !== 'draft') return I.no('This request was already sent.'); openSchedule(r); I.save(); return I.ok(); };
  data.submitAvailability = function (id, o) {
    var r = sch(id);
    if (!r || r.required.indexOf(I.me) < 0) return I.no('This request isn’t waiting for your answer.');
    if (['waiting', 'consensus'].indexOf(r.status) < 0 || r.answersClosed) return I.no('This request is no longer collecting answers.');
    if (expired(r)) return I.no('The deadline for answers has passed.');
    var ids = r.slots.map(function (s) { return s.id; });
    for (var k in o.availability) if (ids.indexOf(k) < 0 || ['available', 'preferred', 'maybe', 'unavailable'].indexOf(o.availability[k]) < 0) return I.no('That answer doesn’t match this request.');
    r.responses = r.responses.filter(function (x) { return !(x.round === r.round && x.userId === I.me); });
    r.responses.push({ round: r.round, userId: I.me, availability: o.availability, canHost: !!o.canHost, hostNote: o.hostNote || '', suggestFormat: o.suggestFormat || null, suggestion: o.suggestion || '', updatedAt: new Date().toISOString() });
    r.hosts = r.hosts.filter(function (h) { return !(h.round === r.round && h.userId === I.me); });
    if (o.canHost && (o.hostLocation || '').trim()) r.hosts.push({ round: r.round, userId: I.me, location: o.hostLocation.trim(), share: !!o.shareLocation });
    var all = r.required.every(function (u) { return resps(r).some(function (x) { return x.userId === u; }); });
    var next = all ? 'consensus' : 'waiting';
    if (all) { finishCollection(r, 'all_answered'); r.suggestions = suggestions(r); next = r.status; }
    else r.status = next;
    I.save();
    return I.ok({ data: next });
  };
  data.proposeSchedule = function (id, o) {
    var r = sch(id);
    if (!r || !I.isOwner(r.campaignId)) return I.no('Only the Dungeon Master can propose the final time.');
    if (['consensus', 'awaiting_confirmation'].indexOf(r.status) < 0) return I.no('Wait until everyone has answered.');
    if (!r.slots.some(function (s) { return s.id === o.slotId; })) return I.no('That time slot isn’t part of this request.');
    if (!unanimous(r, o.slotId)) return I.no('Not everyone is available at that time. Choose a time that works for all ' + r.required.length + ' people, or start another round.');
    if (['in_person', 'online'].indexOf(o.format) < 0 || (r.format !== 'either' && r.format !== o.format)) return I.no('Choose a format that matches this request.');
    var link = (o.link || '').trim();
    if (o.format === 'in_person') {
      var rs = resps(r).find(function (x) { return x.userId === o.hostId; });
      var h = r.hosts.find(function (x) { return x.round === r.round && x.userId === o.hostId; });
      if (!o.hostId || !rs || !rs.canHost || !h || !h.share) return I.no('An in-person meeting needs a host who can host and agreed to share the location with the party.');
      link = '';
    } else if (link && !/^https:\/\/\S{4,180}$/.test(link)) {
      return I.no('A meeting link must start with https:// (or leave it empty to meet in the Fog).');
    }
    var version = (r.proposal ? r.proposal.version : 0) + 1;
    r.confirmations = r.confirmations.filter(function (x) { return x.round !== r.round; });
    r.proposal = { version: version, slot_id: o.slotId, format: o.format, host_id: o.format === 'in_person' ? o.hostId : null, link: link || null, link_kind: o.format === 'online' ? (link ? 'manual' : 'fog') : null };
    r.status = 'awaiting_confirmation';
    if (r.rhythm) rhythmNotify(r, o.slotId, false);
    else notify(r.campaignId, 'Please confirm: ' + r.title, 'The DM proposed a final time. Check it and confirm.', 'meetings/' + r.id, I.me);
    I.save();
    return I.ok({ data: version });
  };
  data.proposeScheduleOption = function (id, o) {
    var r = sch(id);
    if (!r || !I.isOwner(r.campaignId)) return I.no('Only the Dungeon Master can propose the final time.');
    var without = o.without || [];
    if (without.indexOf(r.createdBy) >= 0) return I.no('The Dungeon Master can’t be left out of the meeting.');
    // proposing a time counts as the DM's own yes for it
    var mine = resps(r).find(function (x) { return x.userId === r.createdBy; });
    if (!mine) { mine = { round: r.round, userId: r.createdBy, availability: {}, canHost: false, hostNote: '', suggestFormat: null, suggestion: '', updatedAt: new Date().toISOString() }; r.responses.push(mine); }
    if (mine.availability[o.slotId] !== 'preferred') mine.availability[o.slotId] = 'available';
    if (without.length) {
      if (r.required.length - without.length < 2) return I.no('At least two people must be left to meet.');
      r.required = r.required.filter(function (u) { return without.indexOf(u) < 0; });
      r.excludedUsers = (r.excludedUsers || []).concat(without);
      without.forEach(function (u) { notify(r.campaignId, 'Not this time: ' + r.title, 'The DM picked a time you said you can’t make.', 'meetings/' + r.id, null, u); });
    }
    return data.proposeSchedule(id, o);
  };
  data.confirmSchedule = function (id, version, slot) {
    var r = sch(id);
    if (!r || r.required.indexOf(I.me) < 0) return I.no('This request isn’t waiting for your confirmation.');
    if (r.status !== 'awaiting_confirmation' || !r.proposal) return I.no('There is nothing to confirm right now.');
    if (r.proposal.version !== version || r.proposal.slot_id !== slot) return I.no('The proposal changed. Look at the new proposal before confirming.');
    if (!unanimous(r, slot)) return I.no('Availability changed, so this time no longer works for everyone.');
    r.confirmations = r.confirmations.filter(function (x) { return !(x.round === r.round && x.userId === I.me); });
    r.confirmations.push({ round: r.round, userId: I.me, version: version });
    var done = r.required.filter(function (u) { return r.confirmations.some(function (x) { return x.round === r.round && x.userId === u && x.version === version; }); }).length;
    if (done < r.required.length) { I.save(); return I.ok({ data: null }); }
    var sl = r.slots.find(function (s) { return s.id === slot; });
    var starts = sl.start;
    var ends = r.durationMinutes ? new Date(new Date(starts).getTime() + r.durationMinutes * 60000).toISOString() : sl.end;
    var loc = r.proposal.format === 'in_person' ? r.hosts.find(function (h) { return h.round === r.round && h.userId === r.proposal.host_id; }).location : r.proposal.link;
    var m = { id: I.uid(), campaignId: r.campaignId, createdBy: r.createdBy, title: r.title, startsAt: starts, endsAt: ends, location: loc, description: (r.proposal.format === 'in_person' ? 'In person.' : 'Online. Meeting link ' + (r.proposal.link_kind === 'generated' ? 'generated automatically' : 'entered by hand by the DM (not generated)') + '.') + ' Agreed by everyone through the availability poll.', status: 'scheduled', summary: '', completedAt: null, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() };
    S().meetings.push(m);
    r.required.forEach(function (u) { S().rsvps.push({ meetingId: m.id, userId: u, response: 'yes' }); });
    r.status = 'confirmed'; r.meetingId = m.id;
    notify(r.campaignId, 'Meeting confirmed: ' + r.title, 'Everyone agreed. It is now in Meetings.', 'meetings/' + m.id);
    I.save();
    return I.ok({ data: m.id });
  };
  data.declineSchedule = function (id) {
    var r = sch(id);
    if (!r || r.required.indexOf(I.me) < 0 || r.status !== 'awaiting_confirmation') return I.no('There is nothing for you to decline.');
    var declined = r.proposal ? r.proposal.slot_id : null;
    r.declinedSlots = (r.declinedSlots || []).concat(declined ? [declined] : []);
    r.confirmations = r.confirmations.filter(function (x) { return x.round !== r.round; }); r.proposal = null; r.status = 'consensus';
    if (r.rhythm && declined && activeMembers(r.campaignId).indexOf(I.me) >= 0) {
      // that day goes into the person's busy dates; the other offered times that day are declined too (never who)
      var tz = (timesRow(r.campaignId, I.me) || {}).timeZone || 'UTC';
      var dayOf = function (iso) { return global.FogScheduleModel.zoneParts(iso, tz).key; };
      var sl = r.slots.find(function (x) { return x.id === declined; });
      var day = dayOf(sl.start);
      addBusy(r.campaignId, I.me, day, day, null, 'declined');
      r.slots.forEach(function (x) { if ((dayOf(x.start) === day || dayOf(x.end) === day) && r.declinedSlots.indexOf(x.id) < 0) r.declinedSlots.push(x.id); });
    }
    notify(r.campaignId, 'A time was declined: ' + r.title, 'Someone can’t make the proposed time.', 'meetings/' + r.id, null, r.createdBy);
    if (!tryAutoPropose(r) && r.rhythm) {
      if (r.status === 'consensus') r.status = 'expired';
      rhythmTick(r.campaignId, true);
    }
    I.save();
    return I.ok();
  };
  data.cancelSchedule = function (id) {
    var r = sch(id);
    if (!r || !I.isOwner(r.campaignId)) return I.no('Only the Dungeon Master can do that.');
    if (['confirmed', 'cancelled'].indexOf(r.status) >= 0) return I.no('This request can’t be cancelled (a confirmed one is a meeting now: cancel the meeting instead).');
    r.status = 'cancelled'; r.cancelledAt = new Date().toISOString(); I.save(); return I.ok();
  };

  data.getScheduleTimes = function (cid) {
    if (!I.isMember(cid)) return I.no(DENIED);
    return I.ok({ times: timesOut(timesRow(cid, I.me)) }); // only your own row (RLS)
  };
  data.saveScheduleTimes = function (cid, o) {
    if (!I.isMember(cid)) return I.no('Only people in this campaign can save usual times here.');
    var days = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'], blocks = ['morning', 'afternoon', 'evening', 'night'];
    var w = o.weekly || {};
    for (var d in w) {
      if (days.indexOf(d) < 0 || typeof w[d] !== 'object') return I.no('The weekly grid isn’t valid.');
      for (var b in w[d]) if (blocks.indexOf(b) < 0 || ['free', 'sometimes', 'no'].indexOf(w[d][b]) < 0) return I.no('The weekly grid isn’t valid.');
    }
    var busy = o.busy || [];
    if (busy.length > 60) return I.no('Keep at most 60 busy dates.');
    for (var i = 0; i < busy.length; i++) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(busy[i].from) || !/^\d{4}-\d{2}-\d{2}$/.test(busy[i].to || busy[i].from)) return I.no('A busy date isn’t a valid date.');
      if ((busy[i].to || busy[i].from) < busy[i].from) return I.no('A busy period must end after it starts and last at most a year.');
    }
    var row = timesRow(cid, I.me, true);
    row.weekly = I.clone(w); row.busy = busy.map(function (x) { var e = { from: x.from, to: x.to || x.from }; if (x.note) e.note = String(x.note).slice(0, 80); if (x.source === 'feed' || x.source === 'declined') e.source = x.source; return e; });
    if (o.timeZone) row.timeZone = o.timeZone;
    row.setAt = row.updatedAt = new Date().toISOString();
    I.save();
    return I.ok({ savedAt: row.setAt });
  };
  data.addBusyDates = function (cid, from, to, note) {
    if (!I.isMember(cid)) return I.no('Only people in this campaign can add busy dates here.');
    if (!from || (to && to < from)) return I.no('A busy period must end after it starts and last at most a year.');
    var added = addBusy(cid, I.me, from, to || from, note, 'feed');
    I.save();
    return I.ok({ added: added });
  };
  data.getScheduleRhythm = function (cid) {
    if (!I.isMember(cid)) return I.no(DENIED);
    var rh = S().rhythms[cid];
    return I.ok({ rhythm: I.real.effectiveScheduleRhythm(rh ? I.clone(rh) : null) });
  };
  data.setScheduleRhythm = function (cid, o) {
    if (!I.isOwner(cid)) return I.no('Only the Dungeon Master can set the rhythm.');
    if (!I.active(cid)) return I.no('Restore the campaign before scheduling.');
    var every = Number(o.every), len = Number(o.length || 240), ahead = Number(o.ahead || 14), notice = Number(o.notice || 3), where = o.where || 'fog';
    if ([0, 1, 2, 4].indexOf(every) < 0) return I.no('Choose every week, every 2 weeks, every 4 weeks, or off.');
    if (!(len >= 60 && len <= 480 && len % 30 === 0)) return I.no('Choose a session length between 1 and 8 hours.');
    if ([7, 14, 21].indexOf(ahead) < 0) return I.no('Plan 1, 2 or 3 weeks ahead.');
    if ([1, 2, 3, 5, 7].indexOf(notice) < 0) return I.no('Choose 1, 2, 3, 5 or 7 days of notice.');
    if (['fog', 'link', 'in_person'].indexOf(where) < 0) return I.no('Choose where you meet.');
    if (where === 'link' && !/^https:\/\/\S{4,180}$/.test(o.link || '')) return I.no('The meeting link must start with https://.');
    if (o.early != null && typeof o.early !== 'boolean') return I.no('Planning the next session early is either on or off.');
    S().rhythms[cid] = { every: every, length: len, ahead: ahead, notice: notice, where: where, link: where === 'link' ? o.link : null, place: where === 'in_person' ? String(o.place || '').slice(0, 200) : null, title: String(o.title || 'Next session').slice(0, 120), early: o.early === true, changed_at: new Date().toISOString(), status: every === 0 ? 'off' : null };
    var res = every === 0 ? { status: 'off' } : rhythmTick(cid, true);
    I.save();
    return I.ok({ result: res });
  };
  data.answerScheduleAsk = function (id, slotIds) {
    var r = sch(id);
    if (!r || !r.rhythm || r.required.indexOf(I.me) < 0) return I.no('This question isn’t waiting for your answer.');
    if (['waiting', 'consensus'].indexOf(r.status) < 0 || r.answersClosed || expired(r)) return I.no('This question has closed.');
    var ids = r.slots.map(function (x) { return x.id; });
    var av = {};
    for (var i = 0; i < (slotIds || []).length; i++) { if (ids.indexOf(slotIds[i]) < 0) return I.no('That time isn’t part of this question.'); av[slotIds[i]] = 'available'; }
    var row = timesRow(r.campaignId, I.me);
    var mine = !!(row && row.ask && row.ask.request_id === r.id);
    // One time at a time (20261206120000): "no" while times are left records nothing yet; the next question comes an
    // hour later (askNext, the background job). Asked again while waiting: nothing changes.
    if (mine && 'queue' in row.ask && !row.ask.answered_at && !(slotIds || []).length && (row.ask.queue || []).length) {
      if ((row.ask.slots || []).length) {
        row.ask.declined = (row.ask.declined || []).concat(row.ask.slots);
        row.ask.slots = [];
        row.ask.next_at = new Date(Date.now() + 3600000).toISOString();
        I.save();
      }
      return I.ok({ status: r.status });
    }
    if (mine) (row.ask.fits || []).forEach(function (sid) { if (ids.indexOf(sid) >= 0) av[sid] = 'available'; });
    recordAnswer(r, I.me, av);
    if (mine) {
      delete row.ask.next_at;
      row.ask.answered_at = new Date().toISOString(); row.ask.answer = (slotIds || []).slice();
      if ('queue' in row.ask) row.ask.queue = [];
    }
    afterAnswer(r);
    I.save();
    return I.ok({ status: r.status });
  };
  function recordAnswer(r, u, av) {
    var cur = resps(r).find(function (x) { return x.userId === u; });
    r.responses = r.responses.filter(function (x) { return !(x.round === r.round && x.userId === u); });
    r.responses.push({ round: r.round, userId: u, availability: av, canHost: (cur && cur.canHost) || (r.format === 'in_person' && u === r.createdBy), hostNote: '', suggestFormat: null, suggestion: '', updatedAt: new Date().toISOString() });
  }
  function afterAnswer(r) {
    if (r.required.every(function (u) { return resps(r).some(function (x) { return x.userId === u; }); })) { finishCollection(r, 'all_answered'); if (r.status === 'consensus') r.suggestions = suggestions(r); }
  }
  // private.schedule_ask_next (20261206120000): for everyone who said "no" and whose next_at has passed, ask the next
  // time still ahead (alone again), or make the "no" final when none is left. Run by the background job.
  function askNext() {
    var n = 0;
    S().memberTimes.forEach(function (row) {
      var a = row.ask;
      if (!a || !('queue' in a) || !a.next_at || a.answered_at || new Date(a.next_at) > new Date()) return;
      var r = sch(a.request_id);
      if (!r || !r.rhythm || r.status !== 'waiting' || r.answersClosed || expired(r) || r.required.indexOf(row.u) < 0 || !I.active(r.campaignId)) return;
      var q = (a.queue || []).slice(), next = null;
      while (q.length) { var id = q.shift(); var sl = r.slots.find(function (x) { return x.id === id; }); if (sl && new Date(sl.start) > new Date()) { next = sl; break; } }
      if (!next) {
        var av = {}; (a.fits || []).forEach(function (sid) { if (r.slots.some(function (x) { return x.id === sid; })) av[sid] = 'available'; });
        if (!resps(r).some(function (x) { return x.userId === row.u; })) recordAnswer(r, row.u, av);
        delete a.next_at; a.queue = []; a.answered_at = new Date().toISOString(); a.answer = [];
        afterAnswer(r);
        return;
      }
      var onlyMe = (a.alone || []).indexOf(next.id) >= 0;
      delete a.next_at;
      a.slots = [next.id]; a.queue = q; a.only_me = onlyMe; a.asked_at = new Date().toISOString();
      var tz = row.timeZone || (timesRow(r.campaignId, r.createdBy) || {}).timeZone || 'UTC';
      notify(r.campaignId, 'Could you make it? ' + r.title, whenText(next.start, next.end, tz) + (onlyMe ? ' works for everyone else.' : ' is the next best time for the party.') + ' Could you make it?', 'meetings/' + r.id, null, row.u);
      n += 1;
    });
    return n;
  }
  data.reopenSchedule = function (id) {
    var r = sch(id);
    if (!r || !I.isOwner(r.campaignId)) return I.no('Only the Dungeon Master can do that.');
    if (['confirmed', 'draft', 'waiting'].indexOf(r.status) >= 0) return I.no('This request can’t be reopened.');
    r.round += 1; r.proposal = null; r.due = null; r.declinedSlots = []; r.remindedAt = null; r.suggestions = null; r.answersClosed = false; r.dmNotified = false; r.excludedUsers = []; openSchedule(r); I.save(); return I.ok();
  };

  // ---------------------------------------------------------------------------- campaign homebrew
  data.listCampaignHomebrew = function (cid) {
    if (!I.isMember(cid)) return I.ok({ entries: [] });
    return I.ok({ entries: I.clone(S().campaignHomebrew.filter(function (e) { return e.campaignId === cid; })) });
  };
  data.shareHomebrew = function (cid, entry) {
    var src = S().personal.find(function (e) { return e.id === entry.id; });
    if (!I.isOwner(cid) || !I.active(cid) || !src || src.owner !== I.me) return I.no(DENIED);
    S().campaignHomebrew = S().campaignHomebrew.filter(function (e) { return !(e.campaignId === cid && e.sourceId === entry.id); });
    S().campaignHomebrew.push({ id: I.uid(), campaignId: cid, sourceId: entry.id, kind: src.kind, name: src.name, data: I.clone(src.data), sharedBy: I.me, createdAt: new Date().toISOString() });
    I.save();
    return I.ok();
  };
  data.unshareHomebrew = function (id) {
    var e = S().campaignHomebrew.find(function (x) { return x.id === id; });
    if (!e || !I.isOwner(e.campaignId)) return I.no(DENIED);
    S().campaignHomebrew = S().campaignHomebrew.filter(function (x) { return x.id !== id; }); I.save(); return I.ok();
  };
  global.__mockHomebrewStore = {
    list: function (kinds) {
      var rows = S().personal.filter(function (e) { return e.owner === I.me && (!kinds || kinds.indexOf(e.kind) >= 0); });
      return I.ok({ entries: I.clone(rows) });
    },
  };

  // ---------------------------------------------------------------------------- memories, plans, book, history
  data.featureAccess = function (cid) {
    if (!I.isMember(cid)) return I.no('Campaign not found.');
    var plan = ownerPlan(cid);
    var paid = S().bookPaid, k = bookKey(cid);
    return I.ok({ access: { ownerPlan: plan, memories: hasMemories(cid), bookUnlocked: bookUnlocked(cid), bookIncludedByPlan: plan === 'guildmaster',
      bookPurchased: !!(paid && !paid.forever), bookPurchasedBy: paid && !paid.forever ? nameOf(paid.by) : null, bookForever: !!(paid && paid.forever),
      bookGroupUnlocked: groupUnlocked(cid), bookPriceKey: k, bookPriceCents: k ? BOOK_PRICE[k] : null,
      bookPricing: q.get('bookpricing') ? Number(q.get('bookpricing')) : 4, bookPrintReady: q.get('printready') === 'on' } });
  };
  // The book (same rules as 20261212150000_paddle_payments.sql: my_campaign_book, dismiss_campaign_book_offer, the archive
  // trigger, create_order's 'campaign_book' branch and private.unlock_campaign_book). Answers in the server's shape.
  data.myBookCopy = function (cid) {
    if (!I.isMember(cid)) return I.no('Campaign not found.');
    var c = I.camp(cid);
    var mine = copiesOf(cid, I.me);
    var legacy = !!(S().bookPaid && !S().bookPaid.forever && S().bookPaid.by === I.me);
    var off = S().bookOffers[cid + ':' + I.me] || {};
    var grp = groupUnlocked(cid);
    return I.ok({ data: {
      has_copy: grp || legacy || mine.length > 0, group_unlocked: grp, legacy_purchase: legacy, name: nameOf(I.me), archived: c.status === 'archived', dismissed: !!off.dismissedAt,
      copies: mine.map(function (k) { return { format: k.format, cover: k.cover, at: k.at, gift_from: k.by !== I.me ? nameOf(k.by) : null }; }),
      offer_open: c.status === 'archived' && !off.dismissedAt && !bookUnlocked(cid),
      others_without_copy: 0,
    } });
  };
  data.dismissBookOffer = function (cid) {
    if (!I.isMember(cid)) return I.no('Campaign not found.');
    var key = cid + ':' + I.me;
    S().bookOffers[key] = Object.assign({}, S().bookOffers[key] || {}, { dismissedAt: (S().bookOffers[key] || {}).dismissedAt || new Date().toISOString() });
    I.save();
    return I.ok();
  };
  function offerOnArchive(cid) {
    var camp = I.camp(cid);
    if (ownerPlan(cid) === 'guildmaster') {   // kept for good: a zero-price entitlement (provider 'plan')
      if (!S().bookPaid) {
        S().bookPaid = { by: camp.ownerId, at: new Date().toISOString(), forever: true, amount: 0 };
        notify(cid, 'The campaign book is yours to keep', '“' + camp.name + '” ended while its Dungeon Master had the Guildmaster plan, so its book stays unlocked for everyone in the campaign, for good.', 'logbook/book');
      }
      return;
    }
    var hasContent = S().memories.some(function (m) { return m.campaignId === cid && m.status === 'published' && m.visibility === 'players'; }) ||
      S().meetings.some(function (m) { return m.campaignId === cid && m.status === 'completed'; });
    if (groupUnlocked(cid) || !hasContent) return;
    activeMembers(cid).forEach(function (u) {
      var key = cid + ':' + u;
      if (S().bookOffers[key]) return;   // once per person per campaign
      S().bookOffers[key] = { notifiedAt: new Date().toISOString(), dismissedAt: null };
      notify(cid, 'The campaign has ended: keep its book', '“' + camp.name + '” is complete. One purchase unlocks its book for the whole group, for good: everyone reads it, the Dungeon Master keeps editing it, and each member gets a digital copy.', 'logbook/book', null, u);
    });
  }
  var baseArchive = I.store.archive;
  I.store.archive = function (id) {
    var was = I.camp(id) && I.camp(id).status;
    return baseArchive(id).then(function (r) { if (r.ok && was !== 'archived') { offerOnArchive(id); I.save(); } return r; });
  };
  // What create_order + pay_order_demo do with the campaign book the Logbook sent to the demo checkout.
  global.__mock.completeBookCheckout = function (outcome) {
    var item = global.__demoCheckout && global.__demoCheckout.item;
    if (!item || item.type !== 'campaign_book') return { ok: false, message: 'Nothing was sent to the checkout.' };
    var cid = item.ref;
    if (!I.isMember(cid)) return { ok: false, message: 'Only members of a campaign can buy its book.' };
    if (groupUnlocked(cid)) return { ok: false, message: 'The campaign book is already unlocked for everyone in this campaign.' };
    var k = bookKey(cid);
    if (!k) return { ok: false, message: 'The campaign book is included with this campaign’s plan.' };
    var order = { id: I.uid(), buyer: I.me, campaignId: cid, total: BOOK_PRICE[k], unit: BOOK_PRICE[k], quantity: 1, status: 'pending' };
    S().bookOrders.push(order);
    if (outcome === 'decline') { order.status = 'declined'; I.save(); return { ok: true, order: I.clone(order) }; }
    order.status = 'paid';
    S().bookPaid = { by: I.me, at: new Date().toISOString(), amount: order.total };
    history(cid, 'book_unlocked', nameOf(I.me) + ' bought the campaign book for everyone in the campaign.');
    notify(cid, 'The campaign book is unlocked', nameOf(I.me) + ' bought it for the whole campaign. Everyone can read it in the Logbook.', 'logbook/book');
    I.save();
    return { ok: true, order: I.clone(order) };
  };
  global.__mock.bookCopies = function () { return I.clone(S().bookCopies); };
  data.listMemories = function (cid) {
    if (!I.isMember(cid)) return I.ok({ memories: [] });
    var rows = S().memories.filter(function (m) { return m.campaignId === cid && (I.isOwner(cid) || (m.visibility === 'players' && m.status === 'published')); });
    return I.ok({ memories: I.clone(rows).sort(function (a, b) { return String(b.occurredOn || '') < String(a.occurredOn || '') ? -1 : 1; }) });
  };
  data.saveMemory = function (cid, m) {
    if (!String(m.title || '').trim()) return I.no('Give the memory a title.');
    // the basic Logbook (text) works on every plan; pictures and video blocks need the plan (20261201130000_logbook_basic_free.sql)
    var textOnly = !m.imagePath && !/data-mem-path|data-video|<img|<iframe|<video/i.test(m.content || '');
    if (!I.isOwner(cid) || !I.active(cid) || (!hasMemories(cid) && !textOnly)) return I.no('Only the Dungeon Master can change memories, only while the campaign is active, and pictures and videos need the Adventurer or Dungeon Master plan.');
    var now = new Date().toISOString();
    var row = S().memories.find(function (x) { return x.id === m.id; });
    if (!row) { row = { id: I.uid(), campaignId: cid, createdAt: now }; S().memories.push(row); }
    Object.assign(row, { kind: m.kind, title: m.title.trim(), content: m.content || '', occurredOn: m.occurredOn || null, meetingId: m.meetingId || null, subject: m.subject || '', imagePath: m.imagePath || null, recap: m.recap || null, visibility: m.visibility, status: m.status, updatedAt: now, publishedAt: m.status === 'published' ? (row.publishedAt || now) : null });
    I.save();
    return I.ok({ memory: I.clone(row) });
  };
  data.deleteMemory = function (id) {
    var m = S().memories.find(function (x) { return x.id === id; });
    if (!m || !I.isOwner(m.campaignId)) return I.no('Only the Dungeon Master can delete memories.');
    S().memories = S().memories.filter(function (x) { return x.id !== id; }); I.save(); return I.ok();
  };
  var STORAGE_MB = { warlord: 200, 'dungeon-master': 1024, 'fogger-of-the-dragons': 3072, guildmaster: 6144 };
  data.myStorage = function () {
    var plan = S().plans[I.me] || 'warlord';
    var titles = { warlord: 'Free', 'dungeon-master': 'Adventurer', 'fogger-of-the-dragons': 'Dungeon Master', guildmaster: 'Guildmaster' };
    var MB = 1024 * 1024;
    return Promise.resolve({ ok: true, used: Number(q.get('storage') || 12) * MB, allowed: (STORAGE_MB[plan] || 200) * MB, title: titles[plan] || 'Free', maxPicture: 3 * MB });
  };
  data.uploadMemoryImage = function (cid, vis) { return I.ok({ path: cid + '/' + (vis === 'players' ? 'players' : 'dm') + '/' + I.uid().replace(/[^A-Za-z0-9]/g, '') + '.jpg' }); };
  data.removeMemoryImage = function () { return I.ok(); };
  data.memoryImageUrls = function (paths) { var o = {}; (paths || []).filter(Boolean).forEach(function (p) { o[p] = pixel; }); return Promise.resolve(o); };
  // The DM's designed book, shared with the campaign (same rules as 20261201120000_campaign_book_designs.sql)
  data.getBookDesign = function (cid) {
    if (!I.isMember(cid)) return I.no('Campaign not found.');
    if (!bookUnlocked(cid)) return I.no('The campaign book isn’t unlocked for this campaign.');
    var d = (S().bookDesigns || {})[cid];
    return I.ok({ design: d ? I.clone(d) : null });
  };
  data.saveBookDesign = function (cid, html, source, version) {
    if (!I.isOwner(cid)) return I.no('Only the campaign’s Dungeon Master can design the book.');
    if (!bookUnlocked(cid)) return I.no('The campaign book isn’t unlocked for this campaign.');
    if (/<\s*(script|object|embed|style)\b|\son[a-z]+\s*=|javascript\s*:/i.test(html)) return I.no('The book contains content that isn’t allowed.');
    S().bookDesigns = S().bookDesigns || {};
    var cur = S().bookDesigns[cid];
    if ((cur ? cur.version : 0) !== (version || 0)) return Promise.resolve({ ok: false, conflict: true, message: 'The book was changed on another device since you opened it. Reload the page to get the latest design.' });
    S().bookDesigns[cid] = { html: html, source: source || null, version: (cur ? cur.version : 0) + 1, updated_at: new Date().toISOString(), updated_by_name: nameOf(I.me) };
    I.save();
    return I.ok({ version: S().bookDesigns[cid].version });
  };
  data.deleteBookDesign = function (cid) {
    if (!I.isOwner(cid)) return I.no('Only the campaign’s Dungeon Master can change the book.');
    if (S().bookDesigns) delete S().bookDesigns[cid];
    I.save();
    return I.ok();
  };
  data.getBook = function (cid) {
    if (!I.isMember(cid)) return I.no('Campaign not found.');
    if (!bookUnlocked(cid)) return I.no('The campaign book isn’t unlocked for this campaign.');
    var c = I.camp(cid);
    return I.ok({ book: I.clone({
      campaign: { name: c.name, description: c.description, cover_url: null, started_at: c.startedAt, created_at: c.createdAt }, dm: nameOf(c.ownerId),
      party: S().members.filter(function (m) { return m.c === cid && m.role === 'player'; }).map(function (m) { return { player: nameOf(m.u), character: m.char ? S().snaps[m.char].narrative.name : null }; }),
      meetings: S().meetings.filter(function (m) { return m.campaignId === cid && m.status === 'completed'; }).map(function (m) { return { id: m.id, title: m.title, starts_at: m.startsAt, summary: m.summary }; }),
      memories: S().memories.filter(function (m) { return m.campaignId === cid && m.status === 'published' && m.visibility === 'players'; }).map(function (m) { return { id: m.id, kind: m.kind, title: m.title, content: m.content, occurred_on: m.occurredOn, meeting_id: m.meetingId, subject: m.subject, image_path: m.imagePath, recap: m.recap }; }),
      history: S().history.filter(function (h) { return h.campaignId === cid && ['started', 'level_up'].indexOf(h.kind) >= 0; }).map(function (h) { return { kind: h.kind, summary: h.summary, at: h.at }; }),
    }) });
  };
  data.listHistory = function (cid) {
    if (!I.isMember(cid)) return I.ok({ history: [] });
    return I.ok({ history: I.clone(S().history.filter(function (h) { return h.campaignId === cid; })).reverse().map(function (h) { return { id: h.id, kind: h.kind, summary: h.summary, details: h.details, at: h.at }; }) });
  };

  // ---------------------------------------------------------------------------- level-ups and corrections after the start
  var store = I.store;
  store.levelUp = function (id, doc) {
    var c = I.camp(id);
    var m = I.memberRow(id, I.me);
    if (!c || c.status !== 'active' || c.phase !== 'started') return I.no('Level-ups are recorded once the campaign has started.');
    if (!m || m.role !== 'player' || !m.char) return I.no('You don’t have a character in this campaign.');
    var old = S().snaps[m.char];
    var snap = store.snapshot(doc);
    var from = Number(old.choices.level);
    var to = Number(snap.choices.level);
    if (to !== from + 1 || to > 20) return I.no('A character can only gain one level at a time (from level ' + from + ' to ' + (from + 1) + ').');
    if (snap.sourceCharacterId !== old.sourceCharacterId || snap.choices.classId !== old.choices.classId || snap.choices.speciesId !== old.choices.speciesId || snap.choices.backgroundId !== old.choices.backgroundId) return I.no('A level-up must be the same character (same class, species and background), not a replacement.');
    S().snaps[m.char] = JSON.parse(JSON.stringify(snap));
    history(id, 'level_up', old.narrative.name + ' reached level ' + to + '.', { from: from, to: to });
    I.save();
    return I.ok({ level: to });
  };
  store.overrideLock = function (id, action, payload, reason) {
    var c = I.camp(id);
    if (!c || c.ownerId !== I.me) return I.no('Only the Dungeon Master can override a locked setting.');
    if (c.phase !== 'started') return I.no('Nothing is locked yet: change it normally.');
    if (String(reason || '').trim().length < 10) return I.no('Write a reason (at least 10 characters). It is saved in the campaign history.');
    if (action === 'set_adventure') c.adventureId = payload.adventure_id;
    else if (action === 'set_starting_level') c.startingLevel = payload.level;
    else if (action === 'replace_character') {
      var m = I.memberRow(id, payload.user_id);
      if (!m || m.role !== 'player') return I.no('That player isn’t in this campaign.');
      var key = 'repl-' + I.uid(); S().snaps[key] = I.clone(payload.character); S().snaps[key].narrative.name = payload.name; m.char = key;
    } else if (action === 'remove_member') {
      S().members = S().members.filter(function (x) { return !(x.c === id && x.u === payload.user_id && x.role !== 'owner'); });
    } else return I.no('Unknown override.');
    history(id, 'override', 'The DM corrected a locked setting (' + action + '). Reason: ' + reason.trim(), { action: action, reason: reason.trim() });
    I.save();
    return I.ok();
  };

  // Payments: ?pay=on pretends the site has payments switched on. buy() only records what was asked; it never unlocks anything
  // (in the real system only the payment provider's signed webhook does: __mock.markBookPaid() plays that part).
  var payments = {
    enabled: function () { return q.get('pay') === 'on'; },
    checkout: function (p, c) { global.__bought = { p: p, c: c || null }; return Promise.resolve({ ok: true, transactionId: 'txn_test0000000000' }); },
    buy: function (p, c, back) { global.__bought = { p: p, c: c || null, back: back || null }; return Promise.resolve({ ok: true, opened: true }); },
    manage: function () { global.__managed = true; return Promise.resolve({ ok: true }); },
    // ?demopay=on: the owner switched demo payments on (Marketplace checkout with test cards)
    demo: function () { return Promise.resolve({ demoPayments: q.get('demopay') === 'on', testOwner: false }); },
    buyWithDemoCheckout: function (item, base) { global.__demoCheckout = { item: item, base: base }; return { ok: true }; },
  };
  Object.defineProperty(global, 'FogPayments', { get: function () { return payments; }, set: function () {}, configurable: true });

  // Campaign Settings (2026-12-06): the content source and the rules edition are edited there too, with the rules of
  // FogCampaignStore.update and the database (the edition is locked once a character has joined; the source once started).
  var baseUpdate = I.store.update;
  I.store.update = function (id, patch) {
    var c = I.camp(id);
    var E = global.FogEditions;
    var ed = c && patch.rulesEdition !== undefined && E ? E.normalize(patch.rulesEdition) : null;
    if (c && I.isOwner(id)) {
      if (ed && ed !== (c.rulesEdition || '5e-2024') && S().members.some(function (m) { return m.c === id && m.char; })) return I.no('The rules edition can’t change after characters have joined the campaign.');
      if (patch.source && c.phase === 'started' && (patch.source === 'existing' ? 'existing' : 'homebrew') !== c.source) return I.no('The starting setup is locked once the campaign has started.');
    }
    return baseUpdate(id, patch).then(function (res) {
      if (res.ok && c) {
        if (patch.source) c.source = patch.source === 'existing' ? 'existing' : 'homebrew';
        if (ed) c.rulesEdition = ed;
        I.save();
      }
      return res;
    });
  };

  // Scheduler hooks: other people's usual times (what they would save themselves) and the background job (pg_cron).
  global.__mock.setTimes = function (userKey, o, cid) {
    var row = timesRow(cid || I.CAMP_A, I.USERS[userKey].id, true);
    row.weekly = I.clone(o.weekly || {}); row.busy = I.clone(o.busy || []); row.timeZone = o.timeZone || 'UTC'; row.setAt = row.updatedAt = new Date().toISOString();
    I.save();
  };
  global.__mock.runScheduler = function () {
    var out = {};
    // like private.process_all_schedule_requests: every active campaign whose rhythm in effect is on
    S().campaigns.forEach(function (c) { if (c.status === 'active' && Number(effectiveRhythm(c.id).every) > 0) out[c.id] = rhythmTick(c.id, false).status; });
    out.askedNext = askNext(); // the next one-time questions (20261206120000)
    I.save();
    return out;
  };
  // The mock has no clock of its own: passTime(ms) moves every pending "next question" time (ask.next_at) ms earlier,
  // as if that much time had passed. Then runScheduler() asks the next question once it is due.
  global.__mock.passTime = function (ms) {
    S().memberTimes.forEach(function (row) { if (row.ask && row.ask.next_at) row.ask.next_at = new Date(new Date(row.ask.next_at).getTime() - ms).toISOString(); });
    I.save();
  };
  // An ask in the pre-20261206120000 shape (several times at once, no queue), made from someone's current one-time ask.
  global.__mock.oldStyleAsk = function (userKey, cid) {
    var row = timesRow(cid || I.CAMP_A, I.USERS[userKey].id);
    if (!row || !row.ask) return false;
    var a = row.ask;
    row.ask = { request_id: a.request_id, round: a.round, slots: (a.slots || []).concat(a.queue || []), fits: a.fits || [], only_me: !!a.only_me, asked_at: a.asked_at };
    I.save();
    return true;
  };
  global.__mock.notifsFor = function (userKey) { return I.clone(S().notifs.filter(function (n) { return n.user === I.USERS[userKey].id; })); };
  global.__mock.setDmPlan = function (plan) { S().plans[I.USERS.dm.id] = plan; I.save(); };
  global.__mock.markBookPaid = function () { S().bookPaid = { by: I.USERS.p2.id, at: new Date().toISOString() }; I.save(); };
  global.__mock.homebrewStore = global.__mockHomebrewStore;
})(window);
