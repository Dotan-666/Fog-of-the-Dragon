/**
 * Automatic scheduling: the "Next session" card at the top of Schedule (Meetings). The DM's settings live in Campaign
 * Settings → Scheduling. Availability polls (a DM asking the party by hand) were removed on 2026-12-11; the database
 * tables stay, and only the scheduler's own requests are shown.
 */
(function (global) {
  'use strict';

  var D = function () { return global.FogCampaignData; };
  var UI = function () { return global.FogCampaignUI; };
  var M = function () { return global.FogScheduleModel; };
  var P = function () { return global.FogCampaignParty; };

  function esc(s) { return UI().esc(s); }

  // =================================================================================================================
  // Automatic scheduling (top of the Schedule page): the state in words, the person's own question or confirmation and
  // "Your usual times" (only the scheduler sees them). The DM's scheduling settings (how often, length, plan ahead,
  // notice, where) live in Campaign Settings → Scheduling (pages/settings.js); here the DM gets a link to them.
  // Migrations 20261204120000_schedule_usual_times.sql and 20261205120000_schedule_rhythm_default_on.sql do the
  // planning (on by default); this only presents it and saves people's input.
  // =================================================================================================================
  var LEVEL_OF = { free: 'Usually free', sometimes: 'Sometimes', no: 'No' };
  // One-tap presets (2026-12-24) for "Your usual times": each marks its cells Usually free; tapping a preset that is on
  // marks them No again. The grid stays under "Fine-tune" for anything the presets don't cover.
  var WEEKDAYS = ['mon', 'tue', 'wed', 'thu', 'fri'], WEEKEND = ['sat', 'sun'], ALLDAYS = WEEKDAYS.concat(WEEKEND);
  var PRESETS = [
    { id: 'weeknights', label: 'Weeknight evenings', days: WEEKDAYS, blocks: ['evening'] },
    { id: 'friday', label: 'Friday night', days: ['fri'], blocks: ['evening', 'night'] },
    { id: 'weekend-day', label: 'Weekend afternoons', days: WEEKEND, blocks: ['afternoon'] },
    { id: 'weekend-eve', label: 'Weekend evenings', days: WEEKEND, blocks: ['evening'] },
    { id: 'any-evening', label: 'Any evening', days: ALLDAYS, blocks: ['evening'] },
  ];
  // The answer buttons say what they mean (owner, 2026-12-24), in the same words as the meeting cards on Schedule
  // (meetings.js ANSWERS, 2026-12-25). The stored values stay yes / maybe / no.
  // Since 2026-12-28 the question is answered Yes or No ("Can you come on Thu 31 Dec?"), and Maybe is the quiet third.
  var RSVP = [['yes', 'Yes'], ['no', 'No'], ['maybe', 'Not sure yet']];
  var LEVEL_SHORT = { free: 'Free', sometimes: 'Some', no: 'No' };

  function mountAuto(host, ctx, hooks) {
    var alive = true;
    var campaignId = ctx.id;
    var isDm = ctx.isDm;
    var archived = ctx.campaign.status === 'archived';
    var st = { loading: true, rhythm: null, times: null, schedules: [], meetings: [], error: null, notSetUp: false };
    var weekly = {};
    var busy = [];
    var paint = 'free';
    var saveTimer = null;
    var saving = false;
    var savedText = '';
    var open = { times: null };
    var fine = false; // "Fine-tune": the day-by-day grid and busy dates
    var refocus = false;
    var zone = M().browserZone();
    function changed() { if (hooks && typeof hooks.onChanged === 'function') hooks.onChanged(); }

    function levelOf(day, block) { return (weekly[day] && weekly[day][block]) || 'no'; }

    function gridHtml() {
      var head = '<thead><tr><th scope="col"><span class="cw-visually-hidden">Day</span></th>' + M().BLOCKS.map(function (b) {
        return '<th scope="col">' + esc(b.label) + '<span>' + esc(b.hours) + '</span></th>';
      }).join('') + '</tr></thead>';
      var rows = M().DAYS.map(function (d) {
        return '<tr><th scope="row"><abbr title="' + esc(d.label) + '">' + esc(d.short) + '</abbr></th>' + M().BLOCKS.map(function (b) {
          var v = levelOf(d.id, b.id);
          return '<td><button type="button" class="cw-wk-cell is-' + v + '" data-sa="cell" data-day="' + d.id + '" data-block="' + b.id + '" aria-label="' + esc(d.label + ' ' + b.label.toLowerCase() + ' (' + b.hours + '): ' + LEVEL_OF[v]) + '"' + (archived ? ' disabled' : '') + '>' + esc(LEVEL_SHORT[v]) + '</button></td>';
        }).join('') + '</tr>';
      }).join('');
      return '<table class="cw-week"><caption class="cw-visually-hidden">Your usual week: for each day and time of day, Usually free, Sometimes or No</caption>' + head + '<tbody>' + rows + '</tbody></table>';
    }

    function presetOn(pr) { return pr.days.every(function (d) { return pr.blocks.every(function (b) { return levelOf(d, b) === 'free'; }); }); }
    function presetsHtml() {
      return '<div class="cw-presets" role="group" aria-label="Quick picks">' + PRESETS.map(function (pr) {
        var on = presetOn(pr);
        return '<button type="button" class="cw-chip' + (on ? ' is-on' : '') + '" data-sa="preset" data-preset="' + pr.id + '" aria-pressed="' + on + '"' + (archived ? ' disabled' : '') + '>' + esc(pr.label) + '</button>';
      }).join('') + '</div>';
    }
    /** The next scheduled session and your one-tap answer (I can make it / Maybe / I can't), with the party's count. */
    function nextMeeting() {
      return (st.meetings || []).filter(function (m) { return m.status === 'scheduled' && !D().meetingIsPast(m); })
        .sort(function (a, b) { return new Date(a.startsAt) - new Date(b.startsAt); })[0] || null;
    }
    function rsvpHtml() {
      var m = nextMeeting();
      if (!m || archived) return '';
      var mine = (m.rsvps.find(function (r) { return r.userId === ctx.me.id; }) || {}).response;
      var yes = m.rsvps.filter(function (r) { return r.response === 'yes'; }).length;
      var waiting = Math.max(0, ctx.campaign.roster.length - m.rsvps.length);
      // The question names its day, and each button names the full time for screen readers: the card can also hold the
      // scheduler's question about another date.
      var day = M().shortDate(M().dateKey(new Date(m.startsAt)));
      var when = M().whenLabel(m.startsAt);
      var q = !mine ? 'Can you come on ' + day + '?' : mine === 'yes' ? 'You\'re coming on ' + day + '.' : mine === 'maybe' ? 'You\'re a maybe for ' + day + '.' : 'You can\'t come on ' + day + '.';
      var count = !m.rsvps.length ? 'Nobody has answered yet.' : waiting ? yes + ' coming, ' + waiting + ' still to answer.' : 'Everyone has answered: ' + yes + ' coming.';
      return '<div class="cw-auto-rsvp" role="group" aria-labelledby="sa-rsvp-h"><p class="cw-auto-rsvp-q"><strong id="sa-rsvp-h">' + esc(q) + '</strong> ' +
        '<span>' + esc(count) + '</span></p>' +
        '<div class="cw-auto-rsvp-opts">' + RSVP.map(function (a) {
          // Nothing looks chosen until the person answers; their answer is the filled one, with a check mark.
          var on = mine === a[0];
          return '<button type="button" class="btn btn-sm ' + 'btn-secondary' + (on ? ' is-on' : '') + '" data-sa="rsvp" data-id="' + esc(m.id) + '" data-answer="' + a[0] + '" aria-pressed="' + on + '" aria-label="' + esc(a[1] + ', ' + when) + '">' + (on ? '&#10003; ' : '') + esc(a[1]) + '</button>';
        }).join('') + '</div></div>';
    }

    function timesHtml() {
      var t = st.times;
      var today = M().dateKey(new Date());
      var upcomingBusy = busy.filter(function (b) { return (b.to || b.from) >= today; });
      var summary = t && t.isSet ? (M().summarizeWeekly(weekly) || 'No usual free times yet') : 'Not set yet';
      var openIt = open.times === null ? !(t && t.isSet) : open.times;
      return '<details class="cw-auto-part" data-sa-part="times"' + (openIt ? ' open' : '') + '><summary><span class="cw-auto-part-title">Your usual times</span><span class="cw-auto-part-sum">' + esc(summary) + '</span></summary>' +
        '<div class="cw-auto-body">' +
        presetsHtml() +
        '<button type="button" class="cv-link-btn cw-fine-toggle" data-sa="fine" aria-expanded="' + fine + '">' + (fine ? 'Hide fine-tuning' : 'Fine-tune by day, or add busy dates') + '</button>' +
        (fine ? '<div class="cw-fine-body">' : '<div class="cw-fine-body" hidden>') +
        '<div class="cw-auto-toolbar"><span class="cw-visually-hidden" id="sa-paint-l">Mark cells as</span><div class="cw-seg" role="group" aria-labelledby="sa-paint-l">' + M().LEVELS.map(function (l) {
          return '<button type="button" data-sa="paint" data-level="' + l.id + '" aria-pressed="' + (paint === l.id) + '"' + (archived ? ' disabled' : '') + '><span class="cw-seg-swatch is-' + l.id + '" aria-hidden="true"></span>' + esc(l.label) + '</button>';
        }).join('') + '</div></div>' +
        gridHtml() +
        '<h4 class="cw-auto-sub">Busy dates</h4>' +
        (upcomingBusy.length ? '<ul class="cw-busy-list">' + upcomingBusy.map(function (b) {
          var i = busy.indexOf(b);
          return '<li><span>' + esc(M().busyLabel(b)) + (b.note ? ' <span class="cw-muted">· ' + esc(b.note) + '</span>' : '') + '</span>' +
            (archived ? '' : '<button type="button" class="cw-icon-btn" data-sa="busy-del" data-i="' + i + '" aria-label="Remove busy dates ' + esc(M().busyLabel(b)) + '">&#10005;</button>') + '</li>';
        }).join('') + '</ul>' : '') +
        (archived ? '' : '<div class="cw-busy-add"><label class="cw-field"><span>From</span><input class="form-control" type="date" name="sa-from" min="' + today + '"></label>' +
          '<label class="cw-field"><span>To</span><input class="form-control" type="date" name="sa-to" min="' + today + '"></label>' +
          '<button type="button" class="btn btn-secondary btn-sm" data-sa="busy-add">Add busy dates</button></div>') +
        '</div><p class="cw-auto-saved" role="status" aria-live="polite">' + esc(savedText) + '</p></div></details>';
    }

    /** "around 20:15" today, "around Sat 13 Dec, 09:00" on another day; "shortly" once that time has passed. */
    function nextAtText(iso) {
      var t = new Date(iso);
      if (!(t > new Date())) return 'shortly';
      var hm = t.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
      return 'around ' + (M().dateKey(t) === M().dateKey(new Date()) ? hm : M().whenLabel(t.toISOString()));
    }

    function askHtml(ask) {
      if (!ask || archived) return '';
      var dur = ask.request.durationMinutes;
      var label = function (s) { return M().whenLabel(s.start, dur ? new Date(new Date(s.start).getTime() + dur * 60000).toISOString() : s.end); };
      // One time at a time (20261206120000): after a "no", a quiet line until the next question (about an hour later).
      if (ask.waiting) {
        return '<p class="cw-auto-wait" data-sa-wait tabindex="-1">Thanks, the scheduler will ask about another time ' + esc(nextAtText(ask.nextAt)) + '.</p>';
      }
      if (ask.one) {
        var s1 = ask.slots[0];
        var rid = esc(ask.request.id);
        // A Yes / No question (2026-12-28): the question names the day, and each button's label says the whole answer.
        var day1 = M().shortDate(M().dateKey(new Date(s1.start)));
        return '<div class="cw-auto-ask is-one" role="group" aria-labelledby="sa-ask-h" aria-describedby="sa-ask-d"><p><strong id="sa-ask-h">Could you make ' + esc(label(s1)) + '</strong>' +
          '<span id="sa-ask-d">' + (ask.onlyMe ? ', when everyone else can?' : ', which works for most of the party?') + '</span></p><div class="cw-auto-ask-opts">' +
          '<button type="button" class="btn btn-primary btn-sm" data-sa="ask" data-one="1" data-id="' + rid + '" data-slot="' + esc(s1.id) + '" aria-label="' + esc('I can make ' + label(s1)) + '">Yes</button>' +
          '<button type="button" class="btn btn-secondary btn-sm" data-sa="ask-none" data-one="1"' + (ask.last ? ' data-last="1"' : '') + ' data-id="' + rid + '" aria-label="' + esc('I can\'t make ' + label(s1)) + '">No</button></div></div>';
      }
      return '<div class="cw-auto-ask" role="group" aria-labelledby="sa-ask-h"><p id="sa-ask-h"><strong>Could you make one of these</strong>' +
        (ask.onlyMe ? ', when everyone else can?' : ', which work for most of the party?') + '</p><div class="cw-auto-ask-opts">' +
        ask.slots.map(function (s) { return '<button type="button" class="btn btn-secondary btn-sm" data-sa="ask" data-id="' + esc(ask.request.id) + '" data-slot="' + esc(s.id) + '">I can make ' + esc(label(s)) + '</button>'; }).join('') +
        '<button type="button" class="btn btn-secondary btn-sm" data-sa="ask-none" data-id="' + esc(ask.request.id) + '">None of these</button></div></div>';
    }

    /** DM: add a time in one row (a date-time and a button). It is a real meeting (FogCampaignData.createMeeting), so the
     *  party answers it with "I can make it" right here; the full form stays on Meetings for details. */
    function addTimeHtml() {
      if (!isDm || archived) return '';
      var min = new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16);
      return '<form class="cw-auto-add" data-sa-add><label class="cw-visually-hidden" for="sa-add-at">Date and time</label>' +
        '<input class="form-control" type="datetime-local" id="sa-add-at" name="sa-add-at" min="' + min + '" required>' +
        '<button type="submit" class="btn btn-secondary btn-sm">Add a time</button></form>';
    }

    function draw() {
      if (!alive) return;
      if (st.loading) { host.innerHTML = '<section class="cw-card cw-auto"><p class="cw-loading" role="status">Loading the next session…</p></section>'; return; }
      if (st.notSetUp) {
        host.innerHTML = isDm ? '<section class="cw-card cw-auto"><p class="cw-muted">' + esc(st.error) + '</p></section>' : '';
        return;
      }
      if (st.error) { host.innerHTML = '<section class="cw-card cw-auto"><p>' + esc(st.error) + '</p><button type="button" class="btn btn-secondary btn-sm" data-sa="retry">Try again</button></section>'; return; }
      var state = M().autoState({ rhythm: st.rhythm, schedules: st.schedules, meetings: st.meetings, meId: ctx.me.id, isDm: isDm, times: st.times,
        members: (ctx.campaign.roster || []).map(function (p) { return p.userId; }) });
      var on = M().rhythmOn(st.rhythm);
      var confirm = '';
      if (state.kind === 'proposed' && state.needsMyConfirmation && !archived) {
        var p = state.request.proposal;
        confirm = '<div class="cw-actions cw-auto-confirm"><button type="button" class="btn ' + (isDm ? 'btn-secondary' : 'btn-primary') + ' btn-sm" data-sa="confirm" data-id="' + esc(state.request.id) + '" data-version="' + p.version + '" data-slot="' + esc(p.slot_id) + '">Confirm</button>' +
          '<button type="button" class="btn btn-secondary btn-sm" data-sa="decline" data-id="' + esc(state.request.id) + '">I can\'t make it</button></div>';
      }
      var link = state.meeting ? ' <a class="cv-link-btn" href="#meetings/' + esc(state.meeting.id) + '" data-sa="meeting">Details</a>' : '';
      var settingsHref = ctx.refLink ? ctx.refLink('settings', ['scheduling'], 'Schedule') : '#settings/scheduling';
      // A redraw (after an answer, or a refresh from the page) keeps the focus on the same control and keeps what was
      // typed into the date fields.
      var act = document.activeElement;
      var focusSel = act && host.contains(act) ? focusKey(act) : null;
      var typed = {};
      host.querySelectorAll('input[name]').forEach(function (i) { if (i.value) typed[i.name] = i.value; });
      host.innerHTML = '<section class="cw-card cw-auto" aria-labelledby="sa-h"><header class="cw-auto-head"><h3 class="cw-auto-title" id="sa-h">Next session</h3>' +
        '<span class="cw-pill ' + (on ? 'cw-pill-role' : 'cw-pill-none') + '">' + (on ? esc(M().rhythmSummary(st.rhythm)) : 'Automatic scheduling off') + '</span>' +
        (isDm ? '<a class="cv-link-btn cw-auto-settings" href="' + esc(settingsHref) + '" data-sa="settings">Scheduling settings</a>' : '') + '</header>' +
        '<p class="cw-auto-state" data-sa-state="' + esc(state.kind) + '" tabindex="-1">' + esc(state.text) + link + '</p>' + confirm + rsvpHtml() + askHtml(state.ask) + addTimeHtml() +
        '<div class="cw-auto-parts">' + timesHtml() + '</div></section>';
      Object.keys(typed).forEach(function (n) { var i = host.querySelector('input[name="' + n + '"]'); if (i && !i.value) i.value = typed[n]; });
      // After answering a question the card is redrawn: keep the focus in place (the waiting line, or the state line),
      // also through later refreshes of the card. Any other control keeps the focus when it is still there.
      var same = !refocus && focusSel ? host.querySelector(focusSel) : null;
      if (same) same.focus({ preventScroll: true });
      else if (refocus || focusSel) {
        refocus = false;
        var f = host.querySelector('[data-sa-wait]') || host.querySelector('.cw-auto-state');
        if (f) f.focus({ preventScroll: true });
      }
    }
    /** A selector that finds the same control again after a redraw (null when there is none to find). */
    function focusKey(el) {
      if (el.matches('[data-sa-wait]')) return '[data-sa-wait]';
      if (el.matches('.cw-auto-state')) return '.cw-auto-state';
      if (el.id) return '#' + el.id;
      if (el.name) return '[name="' + el.name + '"]';
      if (el.matches('[data-sa-add] button')) return '[data-sa-add] button';
      var a = el.getAttribute('data-sa');
      if (!a) return null;
      return '[data-sa="' + a + '"]' + ['data-answer', 'data-preset', 'data-slot', 'data-day', 'data-block', 'data-level'].map(function (k) {
        var v = el.getAttribute(k); return v ? '[' + k + '="' + v.replace(/"/g, '') + '"]' : '';
      }).join('');
    }

    async function load() {
      var sres = await D().listSchedules(campaignId); // also runs the server's processing for this campaign
      if (!alive) return;
      var res = await Promise.all([D().getScheduleRhythm(campaignId), D().getScheduleTimes(campaignId), D().listMeetings(campaignId)]);
      if (!alive) return;
      st.loading = false;
      var bad = [sres].concat(res).find(function (x) { return !x.ok; });
      st.notSetUp = res.some(function (x) { return x.notSetUp; });
      st.error = bad ? bad.message : null;
      if (bad) { draw(); return; }
      st.schedules = sres.schedules; st.rhythm = res[0].rhythm; st.times = res[1].times; st.meetings = res[2].meetings;
      if (!saving && !saveTimer) {
        weekly = JSON.parse(JSON.stringify((st.times && st.times.weekly) || {}));
        busy = ((st.times && st.times.busy) || []).slice();
      }
      draw();
    }

    function setSaved(text) { savedText = text; var el = host.querySelector('.cw-auto-saved'); if (el) el.textContent = text; }
    async function saveNow() {
      saveTimer = null;
      saving = true;
      setSaved('Saving…');
      var res = await D().saveScheduleTimes(campaignId, { weekly: weekly, busy: busy, timeZone: zone });
      saving = false;
      if (!alive) return;
      if (!res.ok) { setSaved('Not saved.'); UI().notice(res.message, 'error'); return; }
      st.times = Object.assign({}, st.times || {}, { weekly: JSON.parse(JSON.stringify(weekly)), busy: busy.slice(), timeZone: zone, isSet: true, setAt: new Date().toISOString() });
      setSaved('Saved.');
      var sum = host.querySelector('[data-sa-part="times"] .cw-auto-part-sum');
      if (sum) sum.textContent = M().summarizeWeekly(weekly) || 'No usual free times yet';
    }
    function saveSoon() { if (saveTimer) clearTimeout(saveTimer); setSaved('Saving…'); saveTimer = setTimeout(saveNow, 600); }

    function redrawTimes() {
      var el = host.querySelector('[data-sa-part="times"]');
      if (!el) return;
      var tmp = document.createElement('div');
      tmp.innerHTML = timesHtml();
      el.replaceWith(tmp.firstChild);
    }

    host.addEventListener('toggle', function (e) {
      var part = e.target.getAttribute && e.target.getAttribute('data-sa-part');
      if (part) open[part] = e.target.open;
    }, true);

    host.addEventListener('submit', async function (e) {
      var f = e.target.closest('[data-sa-add]');
      if (!f) return;
      e.preventDefault();
      var at = f.querySelector('input'), go = f.querySelector('button');
      if (!at.value) { at.focus(); return; }
      var startsAt = new Date(at.value);
      if (!(startsAt > new Date())) { UI().notice('Pick a time in the future.', 'error'); at.focus(); return; }
      go.disabled = true;
      // The same minute twice is refused (a fresh list, so a time added on another page or tab counts too).
      var cur = await D().listMeetings(campaignId);
      if (!alive) return;
      var minute = Math.floor(startsAt.getTime() / 60000);
      var taken = ((cur && cur.ok ? cur.meetings : st.meetings) || []).some(function (m) { return m.status === 'scheduled' && Math.floor(new Date(m.startsAt).getTime() / 60000) === minute; });
      if (taken) { go.disabled = false; UI().notice('That time is already on the list.', 'error'); at.focus(); return; }
      if (cur && cur.ok) st.meetings = cur.meetings;
      var res = await D().createMeeting(campaignId, { title: 'Session', startsAt: startsAt.toISOString(), endsAt: null, location: '', description: '' });
      if (!alive) return;
      go.disabled = false;
      if (!res.ok) { UI().notice(res.message, 'error'); return; }
      UI().notice('Added ' + M().whenLabel(res.meeting.startsAt) + ', and the party can answer it now.', 'success');
      st.meetings = (st.meetings || []).concat([Object.assign({ rsvps: [] }, res.meeting)]);
      at.value = '';
      draw();
      var again = host.querySelector('[data-sa-add] button');
      if (again) again.focus({ preventScroll: true });
      changed();
    });

    host.addEventListener('click', async function (e) {
      var b = e.target.closest('[data-sa]');
      if (!b || !host.contains(b)) return;
      var a = b.getAttribute('data-sa');
      if (a === 'retry') { st.loading = true; draw(); load(); }
      else if (a === 'fine') { fine = !fine; redrawTimes(); }
      else if (a === 'preset') {
        var pr = PRESETS.find(function (x) { return x.id === b.getAttribute('data-preset'); });
        if (!pr) return;
        var lvl = presetOn(pr) ? 'no' : 'free';
        pr.days.forEach(function (d) { weekly[d] = weekly[d] || {}; pr.blocks.forEach(function (bl) { weekly[d][bl] = lvl; }); });
        open.times = true;
        redrawTimes();
        var again = host.querySelector('[data-sa="preset"][data-preset="' + pr.id + '"]');
        if (again) again.focus();
        saveSoon();
      } else if (a === 'rsvp') {
        var mid = b.getAttribute('data-id'), ans = b.getAttribute('data-answer');
        var grp = b.closest('.cw-auto-rsvp');
        var all = grp ? Array.prototype.slice.call(grp.querySelectorAll('button')) : [b];
        all.forEach(function (x) { x.disabled = true; });
        var rr = await D().setRsvp(mid, ans);
        if (!alive) return;
        if (!rr.ok) { all.forEach(function (x) { x.disabled = false; }); UI().notice(rr.message, 'error'); return; }
        var mm = (st.meetings || []).find(function (x) { return x.id === mid; });
        if (mm) {
          var mineR = mm.rsvps.find(function (r) { return r.userId === ctx.me.id; });
          if (mineR) mineR.response = ans; else mm.rsvps.push({ userId: ctx.me.id, response: ans });
        }
        draw();
        var back = host.querySelector('[data-sa="rsvp"][data-answer="' + ans + '"]');
        if (back) back.focus();
        changed();
      }
      else if (a === 'paint') {
        paint = b.getAttribute('data-level');
        host.querySelectorAll('[data-sa="paint"]').forEach(function (x) { x.setAttribute('aria-pressed', String(x === b)); });
      } else if (a === 'cell') {
        var day = b.getAttribute('data-day'), block = b.getAttribute('data-block');
        weekly[day] = weekly[day] || {};
        weekly[day][block] = paint;
        b.className = 'cw-wk-cell is-' + paint;
        b.textContent = LEVEL_SHORT[paint];
        var bl = M().BLOCKS.find(function (x) { return x.id === block; });
        b.setAttribute('aria-label', M().DAYS.find(function (x) { return x.id === day; }).label + ' ' + bl.label.toLowerCase() + ' (' + bl.hours + '): ' + LEVEL_OF[paint]);
        saveSoon();
      } else if (a === 'busy-add') {
        var from = host.querySelector('[name="sa-from"]').value;
        var to = host.querySelector('[name="sa-to"]').value || from;
        if (!from) { UI().notice('Choose the first busy day.', 'error'); return; }
        if (to < from) { UI().notice('The last busy day must be on or after the first.', 'error'); return; }
        busy.push({ from: from, to: to });
        busy.sort(function (x, y) { return x.from < y.from ? -1 : 1; });
        redrawTimes();
        await saveNow();
      } else if (a === 'busy-del') {
        busy.splice(Number(b.getAttribute('data-i')), 1);
        redrawTimes();
        await saveNow();
      } else if (a === 'ask' || a === 'ask-none') {
        var group = b.closest('.cw-auto-ask');
        var btns = group ? Array.prototype.slice.call(group.querySelectorAll('button')) : [b];
        btns.forEach(function (x) { x.disabled = true; });
        var res = await D().answerScheduleAsk(b.getAttribute('data-id'), a === 'ask' ? [b.getAttribute('data-slot')] : []);
        if (!res.ok) { btns.forEach(function (x) { x.disabled = false; }); b.focus(); UI().notice(res.message, 'error'); return; }
        var one = b.getAttribute('data-one') === '1';
        UI().notice(a === 'ask' ? 'Thanks: the scheduler will use it.'
          : !one ? 'Thanks: the scheduler knows these don\'t work for you.'
          : b.getAttribute('data-last') === '1' ? 'Thanks: the scheduler knows this time doesn\'t work for you.'
          : 'Thanks, the scheduler will ask about another time in about an hour.');
        refocus = true; // the question is replaced by the answer: focus stays on that spot instead of falling to the page
        load(); changed();
      } else if (a === 'confirm') {
        var rc = await D().confirmSchedule(b.getAttribute('data-id'), Number(b.getAttribute('data-version')), b.getAttribute('data-slot'));
        if (!rc.ok) { UI().notice(rc.message, 'error'); return; }
        UI().notice(rc.data ? 'Confirmed by everyone: the session is in Upcoming.' : 'Thanks: your confirmation is saved.');
        load(); changed();
      } else if (a === 'decline') {
        if (!(await UI().confirm({ title: 'You can\'t make this time?', message: 'The proposal is withdrawn for everyone and the next best time is proposed, with this day added to your busy dates and nobody told why.', confirmLabel: 'I can\'t make it' }))) return;
        var rd = await D().declineSchedule(b.getAttribute('data-id'));
        if (!rd.ok) { UI().notice(rd.message, 'error'); return; }
        UI().notice('Done: the scheduler is looking for the next best time.');
        load(); changed();
      }
    });

    draw();
    load();
    return {
      refresh: function () { if (alive && !saveTimer && !saving) load(); },
      cleanup: function () { alive = false; if (saveTimer) { clearTimeout(saveTimer); saveNow(); } },
    };
  }

  /**
   * One primary button per view (2026-12-26). The scheduler card sits on pages that have their own main step (Start
   * session, Schedule a meeting), so the page names its steps in time order and only the first one present keeps the
   * crimson fill; every other primary in root shows as secondary. Cards redraw on their own, so this runs again after
   * each change (a MutationObserver on the page). order() → CSS selectors, most time-relevant first.
   * Returns a function that stops it.
   */
  function onePrimary(root, order) {
    function apply() {
      var all = [].slice.call(root.querySelectorAll('.btn-primary, .btn[data-quiet-primary]'));
      if (!all.length) return;
      var steps = order() || [];
      var shown = all.filter(function (el) { return el.getClientRects().length > 0; }); // a copy hidden by CSS doesn't count
      var pick = null;
      for (var i = 0; i < steps.length && !pick; i++) {
        if (!steps[i]) continue;
        for (var j = 0; j < shown.length && !pick; j++) if (shown[j].matches(steps[i])) pick = shown[j];
      }
      pick = pick || shown[0] || null;
      all.forEach(function (el) {
        var keep = el === pick;
        el.classList.toggle('btn-primary', keep);
        el.classList.toggle('btn-secondary', !keep);
        if (keep) el.removeAttribute('data-quiet-primary'); else el.setAttribute('data-quiet-primary', '');
      });
    }
    apply();
    if (typeof global.MutationObserver !== 'function') return function () {};
    var mo = new global.MutationObserver(apply); // class changes are attributes, not watched: no loop
    mo.observe(root, { childList: true, subtree: true });
    return function () { mo.disconnect(); };
  }

  global.FogCampaignScheduler = { mountAuto: mountAuto, onePrimary: onePrimary };
})(window);
