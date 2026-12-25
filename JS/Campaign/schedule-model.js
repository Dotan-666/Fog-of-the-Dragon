/**
 * Availability scheduler model (no UI, no database): slot generation, answer analysis and the states shown to people.
 * The database is the authority (functions in migration 20261113120000_campaign_refinements.sql refuse a proposal that
 * isn't unanimous or isn't confirmed by everyone); this file only explains the situation and ranks alternatives.
 *
 * A request offers SLOTS: { id, start, end } (ISO strings). Each required person answers per slot:
 *   'available' | 'preferred' | 'maybe' | 'unavailable' (no answer = not available).
 * Unanimous = every required person said available or preferred. "Maybe" is deliberately not a yes.
 */
(function (global) {
  'use strict';

  var STATE_LABEL = {
    draft: 'Draft',
    waiting: 'Waiting for responses',
    consensus: 'Finding consensus',
    awaiting_confirmation: 'Awaiting final confirmation',
    confirmed: 'Confirmed',
    cancelled: 'Cancelled',
    expired: 'Expired',
  };
  var ANSWERS = ['available', 'preferred', 'maybe', 'unavailable'];
  var ANSWER_LABEL = { available: 'Available', preferred: 'Prefer this time', maybe: 'Possibly', unavailable: 'Unavailable' };

  function pad(n) { return String(n).padStart(2, '0'); }

  /** dates: ['2026-11-20', …] (local dates), ranges: [{ from: '18:00', to: '22:00' }, …] → slots with local times as ISO. */
  function buildSlots(dates, ranges) {
    var out = [];
    var n = 0;
    dates.slice().sort().forEach(function (d) {
      ranges.forEach(function (r) {
        var s = new Date(d + 'T' + r.from);
        var e = new Date(d + 'T' + r.to);
        if (isNaN(s) || isNaN(e) || e <= s) return;
        n += 1;
        out.push({ id: 's' + n, start: s.toISOString(), end: e.toISOString() });
      });
    });
    return out;
  }

  /** Every date from..to (inclusive, 'YYYY-MM-DD'), at most 60. */
  function datesBetween(from, to) {
    var out = [];
    var d = new Date(from + 'T12:00:00');
    var end = new Date(to + 'T12:00:00');
    if (isNaN(d) || isNaN(end)) return out;
    while (d <= end && out.length < 60) {
      out.push(d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()));
      d.setDate(d.getDate() + 1);
    }
    return out;
  }

  function answerOf(responses, userId, slotId) {
    var r = responses.find(function (x) { return x.userId === userId; });
    return r ? (r.availability[slotId] || null) : null;
  }

  /**
   * Per slot: who is available / preferred / maybe / unavailable / hasn't answered, whether it is unanimous, and a score
   * for ranking the closest alternatives. Never hides a member to make a slot look better.
   */
  function analyze(req, responses) {
    var required = req.required || [];
    var slots = req.slots.map(function (slot) {
      var by = { available: [], preferred: [], maybe: [], unavailable: [], none: [] };
      required.forEach(function (u) {
        var a = answerOf(responses, u, slot.id);
        var answered = responses.some(function (r) { return r.userId === u; });
        by[!answered ? 'none' : (a || 'unavailable')].push(u);
      });
      var yes = by.available.length + by.preferred.length;
      return {
        slot: slot, by: by, yes: yes, total: required.length,
        unanimous: required.length > 0 && yes === required.length,
        score: yes * 10 + by.preferred.length * 2 + by.maybe.length * 4 - by.unavailable.length,
      };
    });
    var ranked = slots.slice().sort(function (a, b) { return b.score - a.score || new Date(a.slot.start) - new Date(b.slot.start); });
    return {
      slots: slots,
      ranked: ranked,
      unanimous: ranked.filter(function (s) { return s.unanimous; }),
      closest: ranked.filter(function (s) { return !s.unanimous; }).slice(0, 3),
      answered: required.filter(function (u) { return responses.some(function (r) { return r.userId === u; }); }),
      waiting: required.filter(function (u) { return !responses.some(function (r) { return r.userId === u; }); }),
    };
  }

  /** People who can host in person and agreed to share their location (the DM can only propose these). */
  function eligibleHosts(responses, hosts) {
    return responses.filter(function (r) {
      return r.canHost && hosts.some(function (h) { return h.userId === r.userId; });
    }).map(function (r) { return r.userId; });
  }

  function isOpenForAnswers(req, now) {
    return (req.status === 'waiting' || req.status === 'consensus') && !req.answersClosed && !(req.due && new Date(req.due) < (now || new Date()));
  }

  /** The state to show: the stored one, except a request past its deadline reads as expired even before the database marks it. */
  // The deadline closes answers only (migration 20261117120100): the server moves the request on (suggestions or expiry).
  // Until it has, a waiting request past its deadline reads as "Answers closed", never as a proposal that expired.
  function effectiveStatus(req) {
    return req.status;
  }

  // ===================================================================================================================
  // Usual times and the rhythm (migration 20261204120000_schedule_usual_times.sql). The database plans; these mirror
  // its rules so the page can explain a state, preview a person's own grid and read their Feed messages.
  // ===================================================================================================================
  var DAYS = [
    { id: 'mon', label: 'Monday', short: 'Mon' }, { id: 'tue', label: 'Tuesday', short: 'Tue' }, { id: 'wed', label: 'Wednesday', short: 'Wed' },
    { id: 'thu', label: 'Thursday', short: 'Thu' }, { id: 'fri', label: 'Friday', short: 'Fri' }, { id: 'sat', label: 'Saturday', short: 'Sat' },
    { id: 'sun', label: 'Sunday', short: 'Sun' },
  ];
  // Same hours as private.schedule_cell: the hours after midnight belong to the night of the day before.
  var BLOCKS = [
    { id: 'morning', label: 'Morning', hours: '09–13' },
    { id: 'afternoon', label: 'Afternoon', hours: '13–18' },
    { id: 'evening', label: 'Evening', hours: '18–23' },
    { id: 'night', label: 'Night', hours: '23–03' },
  ];
  var LEVELS = [
    { id: 'free', label: 'Usually free', short: 'Free' },
    { id: 'sometimes', label: 'Sometimes', short: 'Some' },
    { id: 'no', label: 'No', short: 'No' },
  ];
  var DAY_IDS = DAYS.map(function (d) { return d.id; });
  var ISO_DAY = [null, 'mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];

  function browserZone() {
    try { return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'; } catch (e) { return 'UTC'; }
  }
  function dateKey(d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  function keyToDate(k) { var p = String(k).split('-'); return new Date(Number(p[0]), Number(p[1]) - 1, Number(p[2]), 12); }
  function addDaysKey(k, n) { var d = keyToDate(k); d.setDate(d.getDate() + n); return dateKey(d); }

  var fmtCache = {};
  /** Wall-clock parts of an instant in a time zone: { key: 'YYYY-MM-DD', hour, isoDow (1 = Monday) }. */
  function zoneParts(instant, tz) {
    var f = fmtCache[tz];
    if (!f) {
      try { f = new Intl.DateTimeFormat('en-GB', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23', weekday: 'short' }); }
      catch (e) { f = new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23', weekday: 'short' }); }
      fmtCache[tz] = f;
    }
    var o = {};
    f.formatToParts(new Date(instant)).forEach(function (p) { o[p.type] = p.value; });
    var dow = { Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6, Sun: 7 }[o.weekday];
    return { key: o.year + '-' + o.month + '-' + o.day, hour: Number(o.hour) % 24, isoDow: dow };
  }
  /** The instant of a wall-clock hour on a date in a time zone. */
  function zonedTime(key, hour, tz) {
    var p = String(key).split('-').map(Number);
    var want = Date.UTC(p[0], p[1] - 1, p[2], hour);
    var guess = want;
    for (var i = 0; i < 3; i++) {
      var z = zoneParts(guess, tz);
      var zp = z.key.split('-').map(Number);
      var seen = Date.UTC(zp[0], zp[1] - 1, zp[2], z.hour);
      if (seen === want) break;
      guess += want - seen;
    }
    return new Date(guess);
  }
  /** The grid cell of a moment for someone in tz: { day, block } or null (03:00–09:00). Mirrors private.schedule_cell. */
  function cellAt(instant, tz) {
    var z = zoneParts(instant, tz);
    var h = z.hour;
    if (h >= 9 && h <= 12) return { day: ISO_DAY[z.isoDow], block: 'morning', key: z.key };
    if (h >= 13 && h <= 17) return { day: ISO_DAY[z.isoDow], block: 'afternoon', key: z.key };
    if (h >= 18 && h <= 22) return { day: ISO_DAY[z.isoDow], block: 'evening', key: z.key };
    if (h === 23) return { day: ISO_DAY[z.isoDow], block: 'night', key: z.key };
    if (h < 3) return { day: ISO_DAY[z.isoDow === 1 ? 7 : z.isoDow - 1], block: 'night', key: z.key };
    return null;
  }
  function isBusyOn(busy, key) {
    return (busy || []).some(function (b) { return key >= b.from && key <= (b.to || b.from); });
  }
  /**
   * How a person's usual times fit [start, end): 'free' | 'sometimes' | 'no' | 'unknown'. Mirrors private.schedule_person_fit.
   * person: { weekly, busy, timeZone, isSet }
   */
  function personFit(person, start, end, fallbackTz) {
    if (!person || !person.isSet) return 'unknown';
    var tz = person.timeZone || fallbackTz || 'UTC';
    var worst = 0;
    for (var t = new Date(start).getTime(); t < new Date(end).getTime(); t += 3600000) {
      var c = cellAt(t, tz);
      if (!c) return 'no';
      var v = person.weekly && person.weekly[c.day] ? person.weekly[c.day][c.block] : null;
      if (v === 'sometimes') worst = 1;
      else if (v !== 'free') return 'no';
      if (isBusyOn(person.busy, c.key)) return 'no';
    }
    return worst ? 'sometimes' : 'free';
  }
  /**
   * Candidate times, ranked like private.schedule_rhythm_plan: every hour 09:00–22:00 (in tz) of each day between from
   * and to; fewest people who can't (or haven't set times), then fewest "sometimes", then closest to the usual day and
   * hour, then earliest. people: [{ userId, weekly, busy, timeZone, isSet }]; o: { from, to, minutes, tz, usualDow, usualHour }.
   */
  function planCandidates(people, o) {
    var from = new Date(o.from).getTime();
    var to = new Date(o.to).getTime();
    var out = [];
    var day = zoneParts(from, o.tz).key;
    var lastDay = zoneParts(to, o.tz).key;
    while (day <= lastDay) {
      var dow = zoneParts(zonedTime(day, 12, o.tz), o.tz).isoDow;
      for (var h = 9; h <= 22; h++) {
        var s = zonedTime(day, h, o.tz);
        if (s.getTime() < from || s.getTime() > to) continue;
        var e = new Date(s.getTime() + o.minutes * 60000);
        var blockers = [];
        var sometimes = 0;
        var fits = {};
        people.forEach(function (p) {
          var f = personFit(p, s, e, o.tz);
          fits[p.userId] = f;
          if (f === 'no' || f === 'unknown') blockers.push(p.userId);
          else if (f === 'sometimes') sometimes += 1;
        });
        var dist = o.usualDow == null ? 0 : Math.min(Math.abs(dow - o.usualDow), 7 - Math.abs(dow - o.usualDow)) * 24 + Math.abs(h - (o.usualHour == null ? h : o.usualHour));
        out.push({ start: s.toISOString(), end: e.toISOString(), day: day, blockers: blockers, sometimes: sometimes, dist: dist, fits: fits });
      }
      day = addDaysKey(day, 1);
    }
    out.sort(function (a, b) { return a.blockers.length - b.blockers.length || a.sometimes - b.sometimes || a.dist - b.dist || (a.start < b.start ? -1 : a.start > b.start ? 1 : 0); });
    return out;
  }
  /** Picks the plan from ranked candidates: 'fits' (up to 4 days that suit everyone) or 'ask' (the best 2–3 days). */
  function pickPlan(ranked) {
    var mode = null;
    var best = 0;
    var days = {};
    var chosen = [];
    for (var i = 0; i < ranked.length; i++) {
      var c = ranked[i];
      if (mode === null) { mode = c.blockers.length ? 'ask' : 'fits'; best = c.blockers.length; }
      if (mode === 'fits' && c.blockers.length) break;
      if (mode === 'ask' && c.blockers.length > best + 1) break;
      if (days[c.day]) continue;
      days[c.day] = true;
      chosen.push(c);
      if (chosen.length >= (mode === 'fits' ? 4 : 3)) break;
    }
    return { mode: mode, chosen: chosen };
  }

  /** "Usually free: Fri evening, Sat afternoon and evening. Sometimes: Sun evening." (or '' when nothing is set). */
  function summarizeWeekly(weekly) {
    // grouped by time of day: "every evening", "weekend afternoons", "Mon, Wed morning"
    function list(level) {
      return BLOCKS.map(function (b) {
        var days = DAYS.filter(function (d) { return weekly && weekly[d.id] && weekly[d.id][b.id] === level; });
        if (!days.length) return null;
        var name = b.label.toLowerCase();
        var ids = days.map(function (d) { return d.id; }).join(',');
        if (days.length === 7) return 'every ' + name;
        if (ids === 'mon,tue,wed,thu,fri') return 'weekday ' + name + 's';
        if (ids === 'sat,sun') return 'weekend ' + name + 's';
        return days.map(function (d) { return d.short; }).join(', ') + ' ' + name;
      }).filter(Boolean);
    }
    var free = list('free');
    var some = list('sometimes');
    var parts = [];
    if (free.length) parts.push('Usually free: ' + free.join(', ') + '.');
    if (some.length) parts.push('Sometimes: ' + some.join(', ') + '.');
    return parts.join(' ');
  }
  function monthShort(d) { return d.toLocaleDateString(undefined, { month: 'short' }); }
  function weekdayShort(d) { return d.toLocaleDateString(undefined, { weekday: 'short' }); }
  function dayMonth(d) { return d.getDate() + ' ' + monthShort(d); }
  function shortDate(key) { var d = keyToDate(key); return weekdayShort(d) + ' ' + d.getDate() + ' ' + monthShort(d); }
  /** "Sat 20 Dec", "20–27 Dec" or "30 Dec – 3 Jan" for a busy period. */
  function busyLabel(b) {
    if (!b.to || b.to === b.from) return shortDate(b.from);
    var a = keyToDate(b.from);
    var z = keyToDate(b.to);
    if (a.getMonth() === z.getMonth() && a.getFullYear() === z.getFullYear()) return a.getDate() + '–' + z.getDate() + ' ' + monthShort(z);
    return a.getDate() + ' ' + monthShort(a) + ' – ' + z.getDate() + ' ' + monthShort(z);
  }
  /** "Fri 12 Dec, 19:00–23:00" in this device's time zone. */
  function whenLabel(startIso, endIso) {
    var s = new Date(startIso);
    var t = weekdayShort(s) + ' ' + s.getDate() + ' ' + monthShort(s) + ', ' + s.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
    if (endIso) t += '–' + new Date(endIso).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
    return t;
  }
  var EVERY_LABEL = { 1: 'Every week', 2: 'Every 2 weeks', 4: 'Every 4 weeks' };
  var WHERE_LABEL = { link: 'Our own link', in_person: 'In person' };
  /** The rhythm in effect: nothing stored = the default rhythm, which is on (FogCampaignData.effectiveScheduleRhythm). */
  function effectiveRhythm(rh) {
    var D = global.FogCampaignData;
    return D && typeof D.effectiveScheduleRhythm === 'function' ? D.effectiveScheduleRhythm(rh) : rh;
  }
  function rhythmOn(rh) { rh = effectiveRhythm(rh); return !!rh && Number(rh.every) > 0; }
  function rhythmSummary(rh) {
    rh = effectiveRhythm(rh);
    if (!rhythmOn(rh)) return 'Off';
    // 'fog' (Meeting in the Fog, removed 2026-12-22) is still the database default: it isn't named.
    var where = rh.where || 'fog';
    return EVERY_LABEL[rh.every] + ' · ' + (Number(rh.length) / 60) + ' h' + (where === 'fog' || !WHERE_LABEL[where] ? '' : ' · ' + WHERE_LABEL[where]);
  }
  /** "Plan the next session as soon as one is booked" (rhythm.early; off unless the DM switched it on). */
  function rhythmEarly(rh) { rh = effectiveRhythm(rh); return rhythmOn(rh) && rh.early === true; }
  var EARLY_NOTE = 'plans the next session early';

  /** How far a booked session is settled, in words: "Confirmed.", "Waiting for answers." or "Not everyone can make it."
   *  members: the user ids expected to answer (the roster); without them only the scheduler's own booking counts. */
  function bookedState(m, schedules, members) {
    if ((schedules || []).some(function (r) { return r.status === 'confirmed' && r.meetingId && r.meetingId === m.id; })) return 'Confirmed.';
    if (!Array.isArray(members) || !members.length) return 'Waiting for answers.';
    var said = {};
    (m.rsvps || []).forEach(function (r) { said[r.userId] = r.response; });
    if (members.some(function (id) { return !said[id]; })) return 'Waiting for answers.';
    return members.every(function (id) { return said[id] === 'yes'; }) ? 'Confirmed.' : 'Not everyone can make it.';
  }

  /**
   * The current state of automatic scheduling, in words (outcomes only: never who can't make a time).
   * o: { rhythm, schedules (as listSchedules returns them), meetings (listMeetings), meId, isDm, times (my own row), now,
   *      members (optional: the user ids expected to answer a booked session) }
   * → { kind, text, request?, meeting?, ask?, needsMyConfirmation? }
   * ask: { request, slots, onlyMe, one, last? } (one = one time at a time; last = no other time left to ask about),
   *   or { request, slots: [], one: true, waiting: true, nextAt } between a "no" and the next question.
   */
  function autoState(o) {
    var now = o.now ? new Date(o.now) : new Date();
    var schedules = o.schedules || [];
    // Only the scheduler's own requests: availability polls by hand were removed (2026-12-11).
    var open = schedules.filter(function (r) { return r.rhythm && ['waiting', 'consensus', 'awaiting_confirmation'].indexOf(r.status) >= 0; })
      .sort(function (a, b) { return a.createdAt < b.createdAt ? 1 : -1; })[0] || null;
    var upcoming = (o.meetings || []).filter(function (m) {
      var end = m.endsAt ? new Date(m.endsAt) : new Date(new Date(m.startsAt).getTime() + 3 * 3600000);
      return m.status === 'scheduled' && end > now;
    }).sort(function (a, b) { return new Date(a.startsAt) - new Date(b.startsAt); })[0] || null;
    var rh = effectiveRhythm(o.rhythm || null);
    var ask = null;
    var mine = o.times && o.times.ask;
    if (open && open.rhythm && mine && mine.request_id === open.id && !mine.answered_at && open.required.indexOf(o.meId) >= 0 &&
        ['waiting', 'consensus'].indexOf(open.status) >= 0 && !open.answersClosed && !(open.due && new Date(open.due) < now) &&
        !open.responses.some(function (x) { return x.userId === o.meId; })) {
      // One time at a time (20261206120000): asks with a "queue" ask about one time; after a "no" they wait (slots [],
      // next_at) for the next question. Waiting is not answered. Asks without a queue are the older several-times kind.
      var one = Object.prototype.hasOwnProperty.call(mine, 'queue');
      var slots = open.slots.filter(function (s) { return (mine.slots || []).indexOf(s.id) >= 0; });
      if (!one || slots.length) ask = { request: open, slots: one ? slots.slice(0, 1) : slots, onlyMe: !!mine.only_me, one: one, last: one && !(mine.queue || []).length };
      else if (mine.next_at) ask = { request: open, slots: [], onlyMe: false, one: true, waiting: true, nextAt: mine.next_at };
    }
    // The card's heading already says "Next session", so the line starts with the time. "Confirmed" only when it truly is:
    // the scheduler booked it after everyone confirmed (a confirmed request points at it), or every member answered Yes.
    var booked = upcoming ? whenLabel(upcoming.startsAt) + '. ' + bookedState(upcoming, schedules, o.members) : '';
    var early = rhythmEarly(rh);
    if (upcoming && !(early && open)) {
      // Planning early: the session after the booked one is planned once it is inside the plan-ahead window.
      var after = !early ? '' : (rh.status === 'later' || rh.status === 'paused') && rh.plan_from
        ? ' The scheduler starts planning the session after it on ' + shortDate(dateKey(new Date(rh.plan_from))) + '.'
        : ' The scheduler ' + EARLY_NOTE + '.';
      return { kind: 'upcoming', meeting: upcoming, text: booked + after, ask: ask };
    }
    // With a session booked (planning early), what is running is about the session after it.
    var lead = function (t) { return upcoming ? booked + ' The session after it: ' + t.charAt(0).toLowerCase() + t.slice(1) : t; };
    if (open) {
      if (open.status === 'awaiting_confirmation' && open.proposal) {
        var slot = open.slots.find(function (s) { return s.id === open.proposal.slot_id; });
        var end = slot && open.durationMinutes ? new Date(new Date(slot.start).getTime() + open.durationMinutes * 60000).toISOString() : slot && slot.end;
        var confirmed = open.confirmations.filter(function (c) { return c.version === open.proposal.version && open.required.indexOf(c.userId) >= 0; }).length;
        var left = open.required.length - confirmed;
        var mineDone = open.confirmations.some(function (c) { return c.userId === o.meId && c.version === open.proposal.version; });
        return {
          kind: 'proposed', request: open, ask: ask, needsMyConfirmation: open.required.indexOf(o.meId) >= 0 && !mineDone,
          text: (upcoming ? booked + ' The session after it: proposed for ' : 'Proposed for ') + (slot ? whenLabel(slot.start, end) : 'a time') + ', waiting for ' + left + ' confirmation' + (left === 1 ? '' : 's') + '.',
        };
      }
      var info = open.rhythmInfo || {};
      if (open.status === 'waiting' && info.kind === 'ask') {
        var n = Number(info.asked) || 0;
        var range = info.from && info.to ? ' between ' + dayMonth(new Date(info.from)) + ' and ' + dayMonth(new Date(info.to)) : '';
        // Follow-up rounds (20261216120000): nothing suited everyone, so the next best times that most of the party can make are asked, one at a time.
        var again = Number(info.attempt) || 0;
        if (again > 0) return { kind: 'asking', request: open, ask: ask, text: lead('No time has suited everyone yet, so the scheduler is asking about the next best times that most of the party can make' + range + ' in round ' + (again + 1) + ', one time at a time: ' + (n === 1 ? '1 person' : n + ' people') + ' asked.') };
        return { kind: 'asking', request: open, ask: ask, text: lead('Nothing fits everyone' + range + ', so the scheduler asked the ' + (n === 1 ? 'person' : n + ' people') + ' who could unlock a time.') };
      }
      var tried = Number((open.rhythmInfo || {}).attempt) || 0;
      return { kind: 'stuck', request: open, ask: ask, text: lead((tried > 0 ? 'Nothing fits everyone, even after asking about the next best times, so ' : 'Nothing fits everyone yet, so ') + (o.isDm ? 'ask the party to update their usual times or set the session yourself with "Schedule a meeting".' : 'the DM decides what happens next.')) };
    }
    if (!rhythmOn(rh)) return { kind: 'off', ask: null, text: o.isDm ? 'Automatic scheduling is off: switch it on in the scheduling settings to find the next session from everyone\'s usual times.' : 'Automatic scheduling is off, but the DM can switch it on and your usual times still count.' };
    if ((rh.status === 'later' || rh.status === 'paused') && rh.plan_from) return { kind: 'later', ask: null, text: 'The scheduler starts looking for the next session on ' + shortDate(dateKey(new Date(rh.plan_from))) + '.' };
    if (rh.status === 'alone') return { kind: 'alone', ask: null, text: 'Automatic scheduling starts once someone else has joined.' };
    return { kind: 'pending', ask: null, text: 'The scheduler is looking for the next session and checks every few minutes.' };
  }

  // ---- Feed phrases ----------------------------------------------------------------------------------------------
  // Simple, local phrase matching (no AI, nothing leaves the browser). English, and Hebrew weekday names.
  var EN_DAYS = { sunday: 0, monday: 1, tuesday: 2, wednesday: 3, thursday: 4, friday: 5, saturday: 6 };
  var EN_ABBR = { sun: 0, mon: 1, tue: 2, tues: 2, wed: 3, thu: 4, thur: 4, thurs: 4, fri: 5, sat: 6 };
  var HE_DAYS = { 'ראשון': 0, 'שני': 1, 'שלישי': 2, 'רביעי': 3, 'חמישי': 4, 'שישי': 5, 'שבת': 6 };
  var JS_DAY_ID = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
  var MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
  var NEG_EN = /\b(can'?t|cannot|can not|won'?t|unable|not available|unavailable|busy|away|out of town|travell?ing|on (?:holiday|vacation)|not free|no good|doesn'?t work|does not work|i'?m out|not this|not next)\b/;
  var AWAY_EN = /\b(away|out of town|travell?ing|holiday|vacation)\b/;
  var CANT_EN = /\b(can'?t|cannot|can not|won'?t|unable|not this|not next|doesn'?t work|does not work|no good)\b/;
  var POS_EN = /\b(free|available|can do|can make it|works for me|good for me)\b/;
  var NEG_HE = /(לא\s*(?:יכול|יכולה|אוכל|אוכלת|פנוי|פנויה|מגיע|מגיעה|אהיה|נוכל|מסתדר|מתאים)|עסוק|עסוקה|בחו"ל|בחופש)/;
  var AWAY_HE = /(בחו"ל|בחופש)/;
  var POS_HE = /(פנוי|פנויה|יכול|יכולה|מתאים לי)/;
  var BLOCK_EN = /\b(morning|afternoon|evening|night)s?\b/;
  var BLOCK_HE = [[/בוקר/, 'morning'], [/(צהריים|אחה"צ|אחר הצהריים)/, 'afternoon'], [/ערב/, 'evening'], [/לילה/, 'night']];

  function monthIndex(word) {
    var w = String(word || '').toLowerCase();
    if (w.length < 3) return -1;
    for (var i = 0; i < 12; i++) if (MONTHS[i].indexOf(w) === 0) return i;
    return -1;
  }
  function dayStart(d) { var x = new Date(d); x.setHours(12, 0, 0, 0); return x; }
  function explicitDate(day, month, sent, year) {
    var y = year ? (year < 100 ? 2000 + year : year) : sent.getFullYear();
    var d = new Date(y, month, day, 12);
    if (d.getMonth() !== month || d.getDate() !== day) return null;
    if (!year && d < new Date(sent.getTime() - 30 * 86400000)) d.setFullYear(y + 1);
    return d;
  }
  function weekIndex(d) { var x = dayStart(d); var dow = (x.getDay() + 6) % 7; x.setDate(x.getDate() - dow); return dateKey(x); }
  function nextWeekday(sent, wd, isNext) {
    var base = dayStart(sent);
    var days = (wd - base.getDay() + 7) % 7;
    var t = new Date(base); t.setDate(t.getDate() + days);
    if (isNext && (days === 0 || weekIndex(t) === weekIndex(base))) t.setDate(t.getDate() + 7);
    return t;
  }
  function weekRange(sent, offsetWeeks) {
    var x = dayStart(sent); var dow = (x.getDay() + 6) % 7; x.setDate(x.getDate() - dow + offsetWeeks * 7);
    var end = new Date(x); end.setDate(end.getDate() + 6);
    return [x, end];
  }

  /**
   * Availability phrases in one message: [{ kind: 'busy', from, to, text, action } | { kind: 'weekly', day, block, level, text, action }].
   * Only for the author's own messages; nothing changes until they accept.
   */
  function parseAvailability(body, sentAt, now) {
    var sent = sentAt ? new Date(sentAt) : new Date();
    var today = dateKey(now ? new Date(now) : new Date());
    var out = [];
    var seen = {};
    function busy(from, to, verb) {
      var a = dateKey(from), b = dateKey(to || from);
      if (b < a) { var t = a; a = b; b = t; }
      if (b < today || a > addDaysKey(today, 366)) return;
      if (a < today) a = today;
      var k = 'b' + a + b;
      if (seen[k]) return; seen[k] = 1;
      var label = busyLabel({ from: a, to: b });
      out.push({ kind: 'busy', from: a, to: b, label: label,
        text: 'You wrote you' + (verb === 'away' ? '\'re away ' : verb === 'cant' ? ' can\'t make ' : '\'re busy ') + label + ': mark ' + (a === b ? 'that day' : 'those days') + ' busy?',
        action: a === b ? 'Mark that day busy' : 'Mark those days busy' });
    }
    function weekly(day, block, level) {
      var k = 'w' + day + (block || '') + level;
      if (seen[k]) return; seen[k] = 1;
      var dl = DAYS.find(function (d) { return d.id === day; }).label;
      var what = block ? dl + ' ' + block : dl + 's';
      out.push({ kind: 'weekly', day: day, block: block || null, level: level,
        text: level === 'free' ? 'You wrote you\'re free ' + what + ': mark ' + what + ' as usually free?' : 'You wrote you can\'t do ' + what + ': mark ' + what + ' as No in your usual times?',
        action: level === 'free' ? 'Mark as usually free' : 'Mark as No' });
    }
    String(body || '').split(/[.!?;\n]+|,\s*but\s+|\s+but\s+|\s+אבל\s+/i).forEach(function (raw) {
      var c = raw.toLowerCase().replace(/[’‘]/g, '\'').replace(/[–—]/g, '-').trim();
      if (!c) return;
      var neg = NEG_EN.test(c) || NEG_HE.test(c);
      var pos = !neg && (POS_EN.test(c) || POS_HE.test(c));
      if (!neg && !pos) return;
      var verb = AWAY_EN.test(c) || AWAY_HE.test(c) ? 'away' : CANT_EN.test(c) || /לא/.test(c) ? 'cant' : 'busy';
      var m;
      var found = false;
      if (neg) {
        // ranges: "20-27 dec", "20 dec - 3 jan", "dec 20-27", "20/12-27/12", "20-27/12"; then single dates: "12 dec", "dec 12", "12/12"
        var tries = [
          [/(\d{1,2})(?:st|nd|rd|th)?\s+(?:of\s+)?([a-z]{3,9})\s*(?:-|to|until|till|through)\s*(\d{1,2})(?:st|nd|rd|th)?\s+(?:of\s+)?([a-z]{3,9})/g,
            function (x) { return monthIndex(x[2]) >= 0 && monthIndex(x[4]) >= 0 && [explicitDate(+x[1], monthIndex(x[2]), sent), explicitDate(+x[3], monthIndex(x[4]), sent)]; }],
          [/(\d{1,2})(?:st|nd|rd|th)?\s*(?:-|to|until|till|through)\s*(\d{1,2})(?:st|nd|rd|th)?\s+(?:of\s+)?([a-z]{3,9})/g,
            function (x) { return monthIndex(x[3]) >= 0 && [explicitDate(+x[1], monthIndex(x[3]), sent), explicitDate(+x[2], monthIndex(x[3]), sent)]; }],
          [/\b([a-z]{3,9})\s+(\d{1,2})(?:st|nd|rd|th)?\s*(?:-|to|until|till|through)\s*(?:([a-z]{3,9})\s+)?(\d{1,2})\b/g,
            function (x) { return monthIndex(x[1]) >= 0 && (!x[3] || monthIndex(x[3]) >= 0) && [explicitDate(+x[2], monthIndex(x[1]), sent), explicitDate(+x[4], x[3] ? monthIndex(x[3]) : monthIndex(x[1]), sent)]; }],
          [/(\d{1,2})[./](\d{1,2})(?:[./](\d{2,4}))?\s*-\s*(\d{1,2})[./](\d{1,2})(?:[./](\d{2,4}))?/g,
            function (x) { return [explicitDate(+x[1], +x[2] - 1, sent, x[3] ? +x[3] : null), explicitDate(+x[4], +x[5] - 1, sent, x[6] ? +x[6] : null)]; }],
          [/(\d{1,2})\s*-\s*(\d{1,2})[./](\d{1,2})(?![./]?\d)/g,
            function (x) { return [explicitDate(+x[1], +x[3] - 1, sent), explicitDate(+x[2], +x[3] - 1, sent)]; }],
          [/(\d{1,2})(?:st|nd|rd|th)?\s+(?:of\s+)?([a-z]{3,9})\b/g,
            function (x) { var d = monthIndex(x[2]) >= 0 && explicitDate(+x[1], monthIndex(x[2]), sent); return d && [d, d]; }],
          [/\b([a-z]{3,9})\s+(\d{1,2})(?:st|nd|rd|th)?\b/g,
            function (x) { var d = monthIndex(x[1]) >= 0 && explicitDate(+x[2], monthIndex(x[1]), sent); return d && [d, d]; }],
          [/(?:^|[^\d/.])(\d{1,2})[./](\d{1,2})(?![./]?\d)/g,
            function (x) { var d = explicitDate(+x[1], +x[2] - 1, sent); return d && [d, d]; }],
        ];
        for (var ti = 0; ti < tries.length && !found; ti++) {
          var re = tries[ti][0];
          re.lastIndex = 0;
          while (!found && (m = re.exec(c))) {
            var pair = tries[ti][1](m);
            if (pair && pair[0] && pair[1]) {
              if (pair[1] < pair[0]) pair[1].setFullYear(pair[1].getFullYear() + 1);
              busy(pair[0], pair[1], verb);
              found = true;
            }
          }
        }
        // relative: next week, this week, (next) weekend, tomorrow, today / tonight
        if (!found && /\bnext week\b|שבוע הבא/.test(c)) { var w1 = weekRange(sent, 1); busy(w1[0], w1[1], verb); found = true; }
        else if (!found && /\bthis week\b|השבוע/.test(c)) { var w0 = weekRange(sent, 0); busy(sent, w0[1], verb); found = true; }
        else if (!found && /\bweekend\b|סופ"ש|סוף השבוע/.test(c)) { var we = weekRange(sent, /\bnext weekend\b/.test(c) ? 1 : 0); var sa = new Date(we[0]); sa.setDate(sa.getDate() + 5); busy(sa, we[1], verb); found = true; }
        else if (!found && /\btomorrow\b|מחר/.test(c)) { var tm = dayStart(sent); tm.setDate(tm.getDate() + 1); busy(tm, tm, verb); found = true; }
        else if (!found && /\b(today|tonight)\b|היום|הערב/.test(c)) { busy(dayStart(sent), dayStart(sent), verb); found = true; }
      }
      if (found) return;
      // weekdays: "can't make friday", "not this saturday", "free sunday evening", "can't do fridays", "בשישי", "ביום שישי"
      var block = (c.match(BLOCK_EN) || [])[1] || null;
      if (!block) BLOCK_HE.forEach(function (bh) { if (!block && bh[0].test(c)) block = bh[1]; });
      var wd = null, plural = false, isNext = false;
      if ((m = c.match(/\b(?:(this|next|on|coming|every)\s+)?(sunday|monday|tuesday|wednesday|thursday|friday|saturday)(s)?\b/))) {
        wd = EN_DAYS[m[2]]; plural = !!m[3] || m[1] === 'every'; isNext = m[1] === 'next';
      } else if ((m = c.match(/\b(this|next|on|every)\s+(sun|mon|tues?|wed|thu(?:rs?)?|fri|sat)\b/)) || (m = c.match(/\b()(sun|mon|tues?|wed|thu(?:rs?)?|fri|sat)\s+(?:morning|afternoon|evening|night)/))) {
        wd = EN_ABBR[m[2]]; plural = m[1] === 'every'; isNext = m[1] === 'next';
      } else if ((m = c.match(/בימי\s+(ראשון|שני|שלישי|רביעי|חמישי|שישי|שבת)/))) {
        wd = HE_DAYS[m[1]]; plural = true;
      } else if ((m = c.match(/(?:ביום\s+|יום\s+|(?:^|\s)ב)(ראשון|שני|שלישי|רביעי|חמישי|שישי|שבת)/))) {
        wd = HE_DAYS[m[1]]; isNext = /(הבא|הבאה)/.test(c);
      }
      if (wd == null) return;
      if (neg && !plural) { var t1 = nextWeekday(sent, wd, isNext); busy(t1, t1, verb); }
      else if (neg && plural) weekly(JS_DAY_ID[wd], block, 'no');
      else if (pos && block) weekly(JS_DAY_ID[wd], block, 'free');
    });
    return out.slice(0, 2);
  }

  global.FogScheduleModel = {
    STATE_LABEL: STATE_LABEL, ANSWERS: ANSWERS, ANSWER_LABEL: ANSWER_LABEL,
    buildSlots: buildSlots, datesBetween: datesBetween, analyze: analyze, eligibleHosts: eligibleHosts,
    isOpenForAnswers: isOpenForAnswers, effectiveStatus: effectiveStatus,
    DAYS: DAYS, BLOCKS: BLOCKS, LEVELS: LEVELS, DAY_IDS: DAY_IDS, EVERY_LABEL: EVERY_LABEL, WHERE_LABEL: WHERE_LABEL,
    browserZone: browserZone, dateKey: dateKey, addDaysKey: addDaysKey, zoneParts: zoneParts, zonedTime: zonedTime, cellAt: cellAt,
    personFit: personFit, planCandidates: planCandidates, pickPlan: pickPlan, isBusyOn: isBusyOn,
    summarizeWeekly: summarizeWeekly, busyLabel: busyLabel, shortDate: shortDate, whenLabel: whenLabel, effectiveRhythm: effectiveRhythm, rhythmOn: rhythmOn, rhythmSummary: rhythmSummary,
    rhythmEarly: rhythmEarly, EARLY_NOTE: EARLY_NOTE, autoState: autoState, parseAvailability: parseAvailability,
  };
})(typeof window !== 'undefined' ? window : globalThis);
