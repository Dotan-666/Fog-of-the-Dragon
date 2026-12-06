/** Browser test (see lib.mjs for setup): the automatic scheduler (usual times, the scheduling settings in Campaign
 *  Settings, on by default, personal proposals, asking only the people who block, Feed suggestions to the author).
 *  Prints PASS/FAIL lines and a summary; exits non-zero on any failure. */
import { open, go, A, text, SHOTS } from './lib.mjs';
const results = [];
const check = (name, cond, extra = '') => { results.push([cond ? 'PASS' : 'FAIL', name, cond ? '' : String(extra).slice(0, 300)]); };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const q = (as, extra = '') => `as=${as}&c=${A}${extra}`;
const { browser, page, errors } = await open({ w: 1440, h: 900 });
await page.emulateTimezone('UTC'); // everyone's usual times below are in UTC, like the browser's
const exists = sel => page.$(sel).then(x => !!x);
const click = async (sel, ms = 400) => { await page.click(sel); await sleep(ms); };
const run = async (name, fn) => { try { await fn(); } catch (e) { check(name + ' (crashed)', false, e.message + ' :: ' + page.url() + ' :: ' + (await page.evaluate(() => document.body.innerText).catch(() => '')).slice(0, 300)); } };
const state = () => page.evaluate(() => __mock.state());
const autoText = () => text(page, '#mt-auto');
const stateKind = () => page.$eval('[data-sa-state]', e => e.getAttribute('data-sa-state'));
const EVENINGS = { mon: { evening: 'free' }, tue: { evening: 'free' }, wed: { evening: 'free' }, thu: { evening: 'free' }, fri: { evening: 'free' }, sat: { evening: 'free' }, sun: { evening: 'free' } };
const MORNINGS = { mon: { morning: 'free' }, tue: { morning: 'free' }, wed: { morning: 'free' }, thu: { morning: 'free' }, fri: { morning: 'free' }, sat: { morning: 'free' }, sun: { morning: 'free' } };
const openMeetings = async (as, extra = '') => { await go(page, q(as, extra), 'meetings'); await page.waitForSelector('[data-sa-state]', { timeout: 8000 }); await sleep(300); };
// The scheduling settings live in Campaign Settings → Scheduling (#settings/scheduling). every 0 = switched off.
const openScheduling = async (as, extra = '') => { await go(page, q(as, extra), 'settings/scheduling'); await page.waitForSelector('#cs-scheduling .cs-sch-state, #cs-scheduling [data-cs-sch="retry"]', { timeout: 8000 }); await sleep(300); };
const saveRhythm = async (every, length = '180') => {
  if (!(await exists('#cs-sch-form'))) await openScheduling('dm');
  await page.waitForSelector('#cs-sch-form', { timeout: 8000 });
  const on = await page.$eval('#cs-sch-form [name=on]', e => e.checked);
  if (on !== (every > 0)) await page.click('#cs-sch-form [name=on]');
  if (every > 0) await page.select('#cs-sch-form [name=every]', String(every));
  await page.select('#cs-sch-form [name=length]', length);
  await click('#cs-sch-form [type=submit]', 1000);
};
// Everyone's usual times before anything opens the Schedule page (which runs the scheduler, on by default).
const setAllTimes = (who, w) => page.evaluate((who, w) => who.forEach(k => __mock.setTimes(k, { weekly: w, timeZone: 'UTC' })), who, w);
const overflow = () => page.evaluate(() => ({ doc: document.documentElement.scrollWidth - document.documentElement.clientWidth, auto: (() => { const e = document.querySelector('#mt-auto'); return e ? e.scrollWidth - e.clientWidth : 0; })() }));

// ================= Usual times: grid autosave, private =================
await run('times', async () => {
  // Default ON (owner, 2026-12-05): nothing stored → every 2 weeks, 4 h, plan 3 weeks ahead, 3 days' notice, Meeting in the Fog
  await openScheduling('dm', '&reset=1');
  const def = await page.evaluate(() => { const f = document.querySelector('#cs-sch-form'); return f && [f.on.checked, f.every.value, f.length.value, f.ahead.value, f.notice.value, f.where.value].join(); });
  check('Settings → Scheduling: on by default with every 2 weeks, 4 h, 3 weeks ahead, 3 days notice, Meeting in the Fog', def === 'true,2,240,21,3,fog' && /On · Every 2 weeks · 4 h · Meeting in the Fog \(the default\)/.test(await text(page, '#cs-scheduling')), def + ' | ' + await text(page, '#cs-scheduling'));
  check('Settings → Scheduling: #settings/scheduling scrolls to the section and focuses its heading', await page.evaluate(() => document.activeElement && document.activeElement.id === 'cs-sch-h'));
  check('Never set = on: the background step plans for a campaign with no stored rhythm', (await page.evaluate(() => __mock.runScheduler()))[A] !== 'off' && (await page.evaluate(() => __mock.runScheduler()))[A] !== undefined, JSON.stringify(await page.evaluate(() => __mock.runScheduler())));
  await page.setViewport({ width: 390, height: 844 });
  await openScheduling('dm');
  await page.screenshot({ path: SHOTS + '/auto-settings-dm-390-dark.png', fullPage: true });
  check('Layout (Settings → Scheduling, 390): no horizontal overflow', (await overflow()).doc <= 0, JSON.stringify(await overflow()));
  await page.setViewport({ width: 1440, height: 900 });
  await openScheduling('dm', '&theme=light');
  await page.screenshot({ path: SHOTS + '/auto-settings-dm-1440-light.png', fullPage: false });
  await openScheduling('p1');
  check('Settings → Scheduling (player): what it is set to, read-only (no form)', /On · Every 2 weeks/.test(await text(page, '#cs-scheduling')) && !(await exists('#cs-sch-form')) && /The Dungeon Master sets this/.test(await text(page, '#cs-scheduling')));
  await openMeetings('dm', '&reset=1');
  check('Auto: the Next session card is on the Schedule page, on by default', /Next session/.test(await autoText()) && /Every 2 weeks · 4 h · Meeting in the Fog/.test(await text(page, '#mt-auto .cw-pill')) && (await stateKind()) !== 'off', await autoText());
  check('Auto: usual times open by themselves while not set, with the privacy line', await page.$eval('[data-sa-part="times"]', d => d.open) && /Only the scheduler sees these/.test(await autoText()));
  check('Auto: the grid is 7 days × 4 times of day; the settings are no longer on the Schedule page, the DM has a link to them', (await page.$$('[data-sa="cell"]')).length === 28 && !(await exists('[data-sa-part="rhythm"]')) && await exists('#mt-auto a[data-sa="settings"]'));
  await click('#mt-auto a[data-sa="settings"]', 1200);
  check('Auto: “Scheduling settings” opens Campaign Settings with the Scheduling section focused', /#settings\/scheduling/.test(page.url()) && await page.evaluate(() => document.activeElement && document.activeElement.id === 'cs-sch-h'), page.url());
  await openMeetings('dm');
  for (const d of ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun']) await page.click(`[data-sa="cell"][data-day="${d}"][data-block="evening"]`);
  await click('[data-sa="paint"][data-level="sometimes"]', 100);
  await page.click('[data-sa="cell"][data-day="sat"][data-block="afternoon"]');
  await sleep(1200);
  const row = (await state()).memberTimes.find(t => t.u === 'u-dm');
  check('Auto: painted cells save by themselves (600 ms after the last tap), in the browser time zone', row && row.weekly.fri.evening === 'free' && row.weekly.sat.afternoon === 'sometimes' && row.timeZone === 'UTC' && !!row.setAt, JSON.stringify(row));
  check('Auto: the saved state is shown', /Saved\./.test(await text(page, '.cw-auto-saved')));
  check('Auto: the cells show their level', await page.$eval('[data-sa="cell"][data-day="sat"][data-block="afternoon"]', b => b.classList.contains('is-sometimes')) && await page.$eval('[data-sa="cell"][data-day="mon"][data-block="evening"]', b => b.classList.contains('is-free')));
  await page.$eval('[name="sa-from"]', e => { e.value = '2026-12-24'; });
  await page.$eval('[name="sa-to"]', e => { e.value = '2026-12-26'; });
  await click('[data-sa="busy-add"]', 800);
  const row2 = (await state()).memberTimes.find(t => t.u === 'u-dm');
  check('Auto: busy dates are added and saved', row2.busy.some(b => b.from === '2026-12-24' && b.to === '2026-12-26') && (await page.$$('.cw-busy-list li')).length === 1, JSON.stringify(row2.busy));
  await click('[data-sa="busy-del"]', 800);
  check('Auto: busy dates can be removed', (await state()).memberTimes.find(t => t.u === 'u-dm').busy.length === 0);
  await openMeetings('dm');
  check('Auto: after a reload the grid comes back, folded, with a summary', !(await page.$eval('[data-sa-part="times"]', d => d.open)) && /evening/i.test(await text(page, '[data-sa-part="times"] .cw-auto-part-sum')) && await page.$eval('[data-sa="cell"][data-day="fri"][data-block="evening"]', b => b.classList.contains('is-free')));
  // privacy: another person sees only their own (empty) grid
  await openMeetings('p1');
  const p1Times = await page.evaluate(async () => (await FogCampaignData.getScheduleTimes(FogCampaign.id)).times);
  check('Auto (player): sees their own grid only, never the DM’s, and no settings link', !(p1Times && p1Times.isSet) && (await page.$$('[data-sa="cell"].is-free')).length === 0 && !(await exists('#mt-auto a[data-sa="settings"]')), JSON.stringify(p1Times));
  check('Auto (player): the pill says automatic scheduling is on', /Every 2 weeks/.test(await text(page, '#mt-auto .cw-pill')));
});

// ================= Rhythm on: a time that fits everyone, one notification per person =================
let firstSlot = null, reqId = null;
await run('fits', async () => {
  // a fresh campaign; everyone's usual times are set before anything runs the scheduler
  await openScheduling('dm', '&reset=1');
  await setAllTimes(['dm', 'p1', 'p2'], EVENINGS);
  const before = (await state()).notifs.length;
  await saveRhythm(1);
  await openMeetings('dm');
  const s = await state();
  const r = s.schedules.find(x => x.rhythm);
  reqId = r && r.id;
  check('Rhythm: saving “every week” plans a session straight away from everyone’s usual times', r && r.status === 'awaiting_confirmation' && r.rhythmInfo.kind === 'fits' && r.durationMinutes === 180, JSON.stringify(r && [r.status, r.rhythmInfo]));
  firstSlot = r && r.slots.find(x => x.id === r.proposal.slot_id);
  const h = firstSlot && new Date(firstSlot.start).getUTCHours();
  check('Rhythm: the proposed time is inside everyone’s usual evening and at least 3 days ahead', firstSlot && h >= 18 && h <= 20 && new Date(firstSlot.start) - Date.now() >= 3 * 86400000 - 60000, firstSlot && firstSlot.start);
  check('Rhythm: up to 4 different days are kept in order as fallbacks', r && r.slots.length >= 2 && r.slots.length <= 4 && new Set(r.slots.map(x => x.start.slice(0, 10))).size === r.slots.length, r && JSON.stringify(r.slots));
  const fresh = s.notifs.slice(before);
  const per = ['u-dm', 'u-p1', 'u-p2'].map(u => fresh.filter(n => n.user === u && /Please confirm: Next session/.test(n.title)));
  check('Rhythm: each person gets exactly one personal notification', per.every(x => x.length === 1), JSON.stringify(fresh.map(n => [n.user, n.title])));
  check('Rhythm: the notification says it fits their usual times, with the time in their zone', per.every(x => /fits your usual times/.test(x[0].body) && /\d\d:\d\d–\d\d:\d\d UTC/.test(x[0].body)), JSON.stringify(per.map(x => x[0] && x[0].body)));
  check('Rhythm: no campaign-wide broadcast for an automatic plan', !fresh.some(n => !n.user));
  check('Rhythm: answers were filled in for everyone (Usually free = available), nobody had to vote', r.responses.length === 3 && r.responses.every(x => Object.values(x.availability).every(v => v === 'available')));
  check('Rhythm: the pill and the state describe it in words', /Every week/.test(await text(page, '#mt-auto .cw-pill')) && (await stateKind()) === 'proposed', await autoText());
  check('Rhythm (DM): Confirm is secondary for the DM', await exists('[data-sa="confirm"].btn-secondary') && await exists('[data-sa="decline"]'));
  await click('[data-mt-tab="scheduling"]', 600);
  const sched = await text(page, '#campaign-content');
  check('Rhythm: the request card shows outcomes, never who is free when (only who has confirmed)', !(await exists('.cw-matrix')) && /Only outcomes are shown/.test(sched) && !/Riley Brook (Available|Maybe|No)\b/.test(sched), sched.slice(0, 400));
  // screenshots: DM, desktop, dark and light
  await openMeetings('dm');
  await page.screenshot({ path: SHOTS + '/auto-dm-1440-dark.png', fullPage: true });
  check('Layout (DM 1440 dark): no horizontal overflow', (await overflow()).doc <= 0 && (await overflow()).auto <= 0, JSON.stringify(await overflow()));
  await openMeetings('dm', '&theme=light');
  await page.screenshot({ path: SHOTS + '/auto-dm-1440-light.png', fullPage: true });
  check('Layout (DM 1440 light): no horizontal overflow', (await overflow()).doc <= 0, JSON.stringify(await overflow()));
});

// ================= Player: confirm or “I can't make it” → busy date and the next time =================
await run('decline', async () => {
  await openMeetings('p1');
  check('Rhythm (player): the proposal is in words with Confirm as the primary action', (await stateKind()) === 'proposed' && await exists('[data-sa="confirm"].btn-primary'), await autoText());
  await click('#notificationTrigger', 300);
  check('Rhythm (player): the personal notification is in the bell', /Please confirm: Next session/.test(await text(page, '#notificationList')));
  await page.keyboard.press('Escape');
  await page.setViewport({ width: 390, height: 844 });
  await openMeetings('p1');
  await page.screenshot({ path: SHOTS + '/auto-p1-390-dark.png', fullPage: true });
  check('Layout (player 390 dark): no horizontal overflow', (await overflow()).doc <= 0 && (await overflow()).auto <= 0, JSON.stringify(await overflow()));
  await openMeetings('p1', '&theme=light');
  await page.screenshot({ path: SHOTS + '/auto-p1-390-light.png', fullPage: true });
  check('Layout (player 390 light): no horizontal overflow', (await overflow()).doc <= 0, JSON.stringify(await overflow()));
  const cell = await page.$eval('[data-sa="cell"]', b => b.getBoundingClientRect().height);
  check('Layout (390): grid cells stay tappable (at least 32px high)', cell >= 32, String(cell));
  await page.setViewport({ width: 1440, height: 900 });
  await openMeetings('p1');
  const before = (await state()).notifs.length;
  await click('[data-sa="decline"]', 300);
  if (await exists('[data-confirm-ok]')) await click('[data-confirm-ok]', 1000);
  const s = await state();
  const r = s.schedules.find(x => x.id === reqId);
  const day = firstSlot.start.slice(0, 10);
  const p1 = s.memberTimes.find(t => t.u === 'u-p1');
  check('Can’t make it: that day is added to the person’s busy dates', p1.busy.some(b => b.from <= day && (b.to || b.from) >= day), JSON.stringify(p1.busy));
  check('Can’t make it: the next time (another day) is proposed by itself', r.status === 'awaiting_confirmation' && r.proposal && r.proposal.slot_id !== firstSlot.id && r.slots.find(x => x.id === r.proposal.slot_id).start.slice(0, 10) !== day, JSON.stringify([r.status, r.proposal, r.declinedSlots]));
  const fresh = s.notifs.slice(before);
  check('Can’t make it: everyone is told personally about the new time, nobody is told why', ['u-dm', 'u-p1', 'u-p2'].every(u => fresh.filter(n => n.user === u && /Please confirm/.test(n.title)).length === 1) && !fresh.some(n => /Riley/.test(n.title + n.body)), JSON.stringify(fresh.map(n => [n.user, n.title, n.body])));
  // everyone confirms: the meeting is created and the state says so
  await openMeetings('p1');
  await click('[data-sa="confirm"]', 800);
  for (const who of ['p2', 'dm']) { await openMeetings(who); await click('[data-sa="confirm"]', 800); }
  const s2 = await state();
  check('Confirmed by everyone: one meeting is created', s2.meetings.filter(m => m.campaignId === A && m.status === 'scheduled').length === 1 && s2.schedules.find(x => x.id === reqId).status === 'confirmed');
  await openMeetings('p1');
  check('Confirmed: the card says the next session is confirmed', (await stateKind()) === 'upcoming' && /Confirmed/.test(await autoText()), await autoText());
  check('Rhythm: with a session coming up, the scheduler does not plan another one', (await page.evaluate(() => __mock.runScheduler()))[A] === 'upcoming');
});

// ================= Nothing fits: ask only the people who block, ONE time at a time (20261206120000) =================
const askOf = async (u = 'u-p2') => ((await state()).memberTimes.find(t => t.u === u) || {}).ask || null;
const askNotifs = async (u = 'u-p2') => (await state()).notifs.filter(n => n.user === u && /^Could you make/.test(n.title));
const focusedIs = sel => page.evaluate(sel => !!document.activeElement && document.activeElement.matches(sel), sel);
// The DM and p1 are free every evening; p2 has no usual times, so p2 alone blocks every offered time.
const planAsk = async () => {
  await openScheduling('dm', '&reset=1');
  await page.evaluate(async w => { await FogCampaignData.saveScheduleTimes(FogCampaign.id, { weekly: w, busy: [], timeZone: 'UTC' }); __mock.setTimes('p1', { weekly: w, timeZone: 'UTC' }); }, EVENINGS);
  await saveRhythm(2);
  await page.waitForFunction(() => __mock.state().schedules.some(x => x.rhythm), { timeout: 8000 });
  return (await state()).schedules.find(x => x.rhythm);
};
const shootAsk = async (name) => {
  for (const [w, h] of [[1440, 900], [390, 844]]) for (const [theme, extra] of [['dark', ''], ['light', '&theme=light']]) {
    await page.setViewport({ width: w, height: h });
    await openMeetings('p2', extra);
    await page.screenshot({ path: `${SHOTS}/ask-${name}-${w}-${theme}.png`, fullPage: w === 390 });
    check(`Layout (${name} ${w} ${theme}): no horizontal overflow`, (await overflow()).doc <= 0 && (await overflow()).auto <= 0, JSON.stringify(await overflow()));
  }
  await page.setViewport({ width: 1440, height: 900 });
};

await run('ask', async () => {
  const r = await planAsk();
  await openMeetings('dm');
  const s = await state();
  check('Nothing fits: the plan asks instead of proposing', r && r.status === 'waiting' && r.rhythmInfo.kind === 'ask' && r.rhythmInfo.asked === 1 && r.slots.length <= 3, JSON.stringify(r && [r.status, r.rhythmInfo]));
  const asks = s.notifs.filter(n => /^Could you make/.test(n.title));
  check('Nothing fits: only the blocking person is asked, individually, about ONE time', asks.length === 1 && asks[0].user === 'u-p2' && asks[0].title === 'Could you make it? Next session' &&
    /^\w{3} \d{1,2} \w{3}, \d\d:\d\d–\d\d:\d\d UTC works for everyone else\. Could you make it\?$/.test(asks[0].body), JSON.stringify(asks.map(n => [n.user, n.title, n.body])));
  const a = await askOf();
  check('Nothing fits: the ask holds one time now and the rest in the queue, best first', a && a.slots.length === 1 && a.slots[0] === r.slots[0].id && JSON.stringify(a.queue) === JSON.stringify(r.slots.slice(1).map(x => x.id)) && Array.isArray(a.declined) && a.only_me === true, JSON.stringify(a));
  check('Nothing fits: someone with no usual times gets one nudge to set them', s.notifs.filter(n => n.user === 'u-p2' && /Set your usual times/.test(n.title)).length === 1);
  check('Nothing fits: the others did not have to answer anything', r.responses.length === 2 && r.responses.every(x => x.userId !== 'u-p2'));
  check('Nothing fits (DM): the state explains who was asked, in numbers only', (await stateKind()) === 'asking' && /asked the person who could unlock a time/.test(await autoText()) && !/Sam Okafor/.test(await autoText()), await autoText());
  check('Nothing fits (DM): no question block for the DM', !(await exists('[data-sa="ask"]')));
  await openMeetings('p1');
  check('Nothing fits (other player): nothing to answer', !(await exists('[data-sa="ask"]')));
  await openMeetings('p2');
  const q = await text(page, '.cw-auto-ask');
  check('One time (asked player): “Could you make <time>?” and “Everyone else can.”', /^Could you make \w{3} \d{1,2} \w{3}, [^?]+\? Everyone else can\./.test(q), q);
  check('One time: exactly two buttons, “Yes, I can” (primary) and “No, I can’t” (secondary); no list of times, no “None of these”',
    (await page.$$('.cw-auto-ask button')).length === 2 && (await text(page, '[data-sa="ask"].btn-primary')) === 'Yes, I can' && (await text(page, '[data-sa="ask-none"].btn-secondary')) === "No, I can't", q);
  check('One time: a labelled group for screen readers (role=group, labelled by the question, described by who it suits)', await page.$eval('.cw-auto-ask', e => e.getAttribute('role') === 'group' && /Could you make/.test(document.getElementById(e.getAttribute('aria-labelledby')).textContent) && /Everyone else can/.test(document.getElementById(e.getAttribute('aria-describedby')).textContent)));
  await shootAsk('question');
  // "Yes" is final: recorded, proposed, never asked about the others
  await openMeetings('p2');
  const before = (await state()).notifs.length;
  await click('[data-sa="ask"]', 1200);
  const s2 = await state();
  const r2 = s2.schedules.find(x => x.id === r.id);
  check('Yes: the time is proposed for everyone', r2.status === 'awaiting_confirmation' && r2.proposal && r2.proposal.slot_id === r.slots[0].id, JSON.stringify([r2.status, r2.proposal]));
  const fresh = s2.notifs.slice(before);
  check('Yes: one personal notification each; the asked person hears it works for the whole party', ['u-dm', 'u-p1', 'u-p2'].every(u => fresh.filter(n => n.user === u && /Please confirm/.test(n.title)).length === 1) && /works for the whole party/.test(fresh.find(n => n.user === 'u-p2').body), JSON.stringify(fresh.map(n => [n.user, n.body])));
  const a2 = s2.memberTimes.find(t => t.u === 'u-p2').ask;
  check('Yes: the ask is answered and the queue is emptied', !!a2.answered_at && JSON.stringify(a2.answer) === JSON.stringify([r.slots[0].id]) && a2.queue.length === 0 && !a2.next_at, JSON.stringify(a2));
  check('Yes: the question is gone and the focus stays on the card (the state line), not the page', !(await exists('.cw-auto-ask')) && await focusedIs('#mt-auto .cw-auto-state'), await page.evaluate(() => document.activeElement && document.activeElement.outerHTML.slice(0, 80)));
  await page.evaluate(() => __mock.passTime(2 * 3600000));
  const job = await page.evaluate(() => __mock.runScheduler());
  check('Yes stops asking: the background job asks nothing more, even hours later', job.askedNext === 0 && (await askNotifs()).length === 1, JSON.stringify([job, (await askNotifs()).map(n => n.body)]));
});

await run('ask-no', async () => {
  const r = await planAsk();
  await openMeetings('p2');
  const first = await askOf();
  // keyboard: Tab to "No, I can't" and press Enter
  await page.focus('[data-sa="ask"]');
  await page.keyboard.press('Tab');
  check('Keyboard: Tab moves from “Yes, I can” to “No, I can’t”', await focusedIs('[data-sa="ask-none"]'));
  await page.keyboard.press('Enter');
  await sleep(1200);
  const a = await askOf();
  const r1 = (await state()).schedules.find(x => x.id === r.id);
  const wait = a && a.next_at ? new Date(a.next_at) - Date.now() : 0;
  check('No (times left): nothing is recorded yet; slots empty, the time declined, next_at about an hour later, not answered',
    a.slots.length === 0 && a.declined.includes(first.slots[0]) && !a.answered_at && wait > 55 * 60000 && wait <= 60 * 60000 && !r1.responses.some(x => x.userId === 'u-p2') && r1.status === 'waiting', JSON.stringify([a, r1.status]));
  const line = await text(page, '[data-sa-wait]');
  check('Waiting: a quiet line with the local time of the next question, and no buttons', /^Thanks\. The scheduler will ask about another time around .+\.$/.test(line) && !(await exists('#mt-auto .cw-auto-ask')) && !(await exists('[data-sa="ask"], [data-sa="ask-none"]')), line);
  check('Waiting: the focus moved to the waiting line (not lost to the page)', await focusedIs('[data-sa-wait]'));
  await shootAsk('waiting');
  await openMeetings('dm');
  check('Waiting (DM): still “asking”, the waiting member is not counted as answered', (await stateKind()) === 'asking' && /asked the person who could unlock a time/.test(await autoText()), await autoText());
  // the background job before the hour has passed: nothing
  const early = await page.evaluate(() => __mock.runScheduler());
  check('Before the hour: the background job does not ask yet', early.askedNext === 0 && (await askOf()).slots.length === 0 && (await askNotifs()).length === 1, JSON.stringify(early));
  // an hour later: the next question
  await page.evaluate(() => __mock.passTime(3600000));
  const job = await page.evaluate(() => __mock.runScheduler());
  const a2 = await askOf();
  const n2 = await askNotifs();
  check('After the hour: the next question, about the next time in the queue, alone', job.askedNext === 1 && a2.slots.length === 1 && a2.slots[0] === first.queue[0] && JSON.stringify(a2.queue) === JSON.stringify(first.queue.slice(1)) && !a2.next_at && !a2.answered_at, JSON.stringify([job, a2]));
  check('After the hour: a second notification with the same title; the wording matches who the time suits', n2.length === 2 && n2[1].title === 'Could you make it? Next session' &&
    (a2.only_me ? /works for everyone else\. Could you make it\?$/ : /is the next best time for the party\. Could you make it\?$/).test(n2[1].body), JSON.stringify(n2.map(n => n.body)));
  await openMeetings('p2');
  const q2 = await text(page, '.cw-auto-ask');
  const slot2 = (await state()).schedules.find(x => x.id === r.id).slots.find(x => x.id === a2.slots[0]);
  check('Next question (UI): asks about the new time with Yes / No again', !(await exists('[data-sa-wait]')) && (await page.$eval('[data-sa="ask"]', b => b.getAttribute('data-slot'))) === slot2.id && /^Could you make /.test(q2) && (await page.$$('.cw-auto-ask button')).length === 2, q2);
  await shootAsk('next');
  // "no" to every remaining time; the last "no" is final
  let guard = 0;
  while ((await askOf()).queue.length && guard++ < 5) {
    await openMeetings('p2'); await click('[data-sa="ask-none"]', 1000);
    await page.evaluate(() => __mock.passTime(3600000)); await page.evaluate(() => __mock.runScheduler());
  }
  await openMeetings('p2');
  check('Last time: its “No” is marked as the last one', await exists('[data-sa="ask-none"][data-last="1"]'));
  await click('[data-sa="ask-none"]', 1200);
  const s3 = await state();
  const a3 = s3.memberTimes.find(t => t.u === 'u-p2').ask;
  const r3 = s3.schedules.find(x => x.id === r.id);
  const resp = r3.responses.find(x => x.userId === 'u-p2');
  check('Final no: answered, queue empty, the response holds only their usual-time fits (none here)', !!a3.answered_at && a3.queue.length === 0 && !a3.next_at && resp && Object.keys(resp.availability).length === 0, JSON.stringify([a3, resp]));
  check('Final no: no question and no waiting line; the request moves on without them', !(await exists('#mt-auto .cw-auto-ask')) && !(await exists('[data-sa-wait]')) && r3.status !== 'waiting', JSON.stringify([r3.status, await autoText()]));
  await page.evaluate(() => __mock.passTime(3600000));
  check('Final no: nothing more is asked', (await page.evaluate(() => __mock.runScheduler())).askedNext === 0 && (await askNotifs()).length === r.slots.length, JSON.stringify((await askNotifs()).map(n => n.body)));
});

await run('ask-old', async () => {
  // An ask made before 20261206120000 (no queue): several times at once, as before
  const r = await planAsk();
  await page.evaluate(() => __mock.oldStyleAsk('p2'));
  await openMeetings('p2');
  check('Old-style ask: still one button per time, plus None of these', (await page.$$('[data-sa="ask"]')).length === r.slots.length && await exists('[data-sa="ask-none"]') && /Could you make one of these\?/.test(await autoText()) && /Everyone else can/.test(await autoText()), await autoText());
  await page.screenshot({ path: SHOTS + '/ask-old-1440-dark.png', fullPage: false });
  await click('[data-sa="ask-none"]', 1200);
  const s2 = await state();
  const a = s2.memberTimes.find(t => t.u === 'u-p2').ask;
  check('Old-style ask: “None of these” is final at once (no waiting, no queue added)', !!a.answered_at && !('queue' in a) && !a.next_at && s2.schedules.find(x => x.id === r.id).responses.some(x => x.userId === 'u-p2') && !(await exists('[data-sa-wait]')), JSON.stringify(a));
});

// ================= Rhythm off; the manual request flow keeps working =================
await run('off-manual', async () => {
  await openScheduling('dm', '&reset=1');
  await page.evaluate(async w => { await FogCampaignData.saveScheduleTimes(FogCampaign.id, { weekly: w, busy: [], timeZone: 'UTC' }); __mock.setTimes('p1', { weekly: w, timeZone: 'UTC' }); __mock.setTimes('p2', { weekly: w, timeZone: 'UTC' }); }, EVENINGS);
  // a manual request is running: the rhythm waits for it and does not touch it
  const id = await page.evaluate(async () => { const d = n => new Date(Date.now() + n * 86400000).toISOString(); const r = await FogCampaignData.createSchedule(FogCampaign.id, { title: 'Session 12 by hand', format: 'online', slots: [{ id: 's1', start: d(5), end: d(5.1) }, { id: 's2', start: d(6), end: d(6.1) }], due: d(2) }, false); await FogCampaignData.publishSchedule(r.id); return r.id; });
  await saveRhythm(1);
  await openMeetings('dm');
  let s = await state();
  check('Manual flow: while a DM request runs, the rhythm waits (no automatic plan)', !s.schedules.some(x => x.rhythm) && s.rhythms[A].status === 'running', JSON.stringify(s.rhythms[A]));
  check('Manual flow: the card points at the running poll', (await stateKind()) === 'poll' && /Session 12 by hand/.test(await autoText()));
  await click('[data-sa="show"]', 800);
  check('Manual flow: Details opens the request on the Scheduling tab, names and the matrix as before', /Session 12 by hand/.test(await text(page, '#campaign-content')) && /Waiting for/.test(await text(page, '#campaign-content')) && (await page.$$('.cw-resp-list li')).length === 3);
  await openMeetings('p1'); await click('[data-mt-tab="scheduling"]', 600);
  check('Manual flow (player): the usual answer form is there', await exists('.cw-answer-form'));
  // rhythm off: nothing happens by itself
  await page.evaluate(async id => FogCampaignData.cancelSchedule(id), id).catch(() => {});
  await openScheduling('dm');
  await saveRhythm(0);
  s = await state();
  await openScheduling('dm');
  check('Switched off: Settings keeps the DM’s explicit Off (switch unchecked, “Off”)', !(await page.$eval('#cs-sch-form [name=on]', e => e.checked)) && /Off · nothing is planned by itself/.test(await text(page, '#cs-scheduling')) && s.rhythms[A].every === 0);
  await openMeetings('dm');
  check('Rhythm off: the pill says automatic scheduling is off', /Automatic scheduling off/.test(await text(page, '#mt-auto .cw-pill')), await autoText());
  // like the background job: a campaign switched off is skipped (or answers "off")
  const job = await page.evaluate(() => __mock.runScheduler());
  check('Rhythm off: the background step plans nothing', (job[A] === undefined || job[A] === 'off') && !(await state()).schedules.some(x => x.rhythm && x.campaignId === A), JSON.stringify(job));
});

// ================= Plan the next session as soon as one is booked (rhythm.early, 20261205150000) =================
const shoot = async (name, w, open) => {
  for (const [theme, extra] of [['dark', ''], ['light', '&theme=light']]) {
    await page.setViewport(w === 390 ? { width: 390, height: 844 } : { width: 1440, height: 900 });
    await open(extra);
    await page.screenshot({ path: `${SHOTS}/early-${name}-${w}-${theme}.png`, fullPage: true });
    check(`Layout (${name} ${w} ${theme}): no horizontal overflow`, (await overflow()).doc <= 0, JSON.stringify(await overflow()));
  }
  await page.setViewport({ width: 1440, height: 900 });
};
await run('early', async () => {
  await openScheduling('dm', '&reset=1');
  await setAllTimes(['dm', 'p1', 'p2'], EVENINGS);
  check('Early: the switch is in Settings → Scheduling, off by default, with its explanation', await exists('#cs-sch-form [name=early]') && !(await page.$eval('#cs-sch-form [name=early]', e => e.checked)) &&
    /Plan the next session as soon as one is booked/.test(await text(page, '#cs-scheduling')) && /plan-ahead window/.test(await text(page, '#cs-scheduling')) && !/plans the next session early/.test(await text(page, '.cs-sch-state')), await text(page, '#cs-scheduling'));
  // one session booked 5 days ahead (before anything runs the scheduler)
  const booked = await page.evaluate(async () => { const s = new Date(Date.now() + 5 * 86400000); s.setUTCHours(19, 0, 0, 0); const r = await FogCampaignData.createMeeting(FogCampaign.id, { title: 'Session 7', startsAt: s.toISOString(), endsAt: new Date(s.getTime() + 4 * 3600000).toISOString() }); return r.meeting; });
  await saveRhythm(2, '240');
  let s = await state();
  check('Early off (default): a booked session ahead blocks planning, as before', !s.schedules.some(x => x.rhythm && x.campaignId === A) && s.rhythms[A].status === 'upcoming' && s.rhythms[A].early === false, JSON.stringify(s.rhythms[A]));
  await openMeetings('dm');
  check('Early off: the Schedule page says the next session is confirmed, nothing about planning early', (await stateKind()) === 'upcoming' && !/early|after it/.test(await text(page, '[data-sa-state]')), await text(page, '[data-sa-state]'));
  // switch it on
  await openScheduling('dm');
  await page.click('#cs-sch-form [name=early]');
  await click('#cs-sch-form [type=submit]', 1000);
  s = await state();
  const r = s.schedules.find(x => x.rhythm && x.campaignId === A);
  const from = r && new Date(r.rhythmInfo.from).getTime();
  check('Early on: saved as early = true', s.rhythms[A].early === true, JSON.stringify(s.rhythms[A]));
  check('Early on: the session after the booked one is planned straight away', r && ['awaiting_confirmation', 'consensus', 'waiting'].includes(r.status), JSON.stringify(r && [r.status, r.rhythmInfo]));
  check('Early on: it starts at the booked session + every × 7 − 2 days; every offered time is after the booked one', r && Math.abs(from - (new Date(booked.startsAt).getTime() + 12 * 86400000)) < 1000 && r.slots.every(x => new Date(x.start) > new Date(booked.startsAt)), JSON.stringify(r && [r.rhythmInfo.from, booked.startsAt]));
  await openScheduling('dm');
  check('Early on (DM): the switch stays on and the summary mentions it', await page.$eval('#cs-sch-form [name=early]', e => e.checked) && /On · Every 2 weeks · 4 h · Meeting in the Fog · plans the next session early/.test(await text(page, '.cs-sch-state')), await text(page, '.cs-sch-state'));
  await shoot('settings-dm', 1440, extra => openScheduling('dm', extra));
  await shoot('settings-dm', 390, extra => openScheduling('dm', extra));
  await openScheduling('p1');
  check('Early on (player): the read-only summary mentions it, no switch', /plans the next session early/.test(await text(page, '.cs-sch-state')) && !(await exists('[name=early]')), await text(page, '#cs-scheduling'));
  await shoot('settings-p1', 1440, extra => openScheduling('p1', extra));
  await shoot('settings-p1', 390, extra => openScheduling('p1', extra));
  // the Schedule page: the booked session, then the plan for the one after it, with Confirm
  await openMeetings('p1');
  const t1 = await text(page, '[data-sa-state]');
  check('Early on (Schedule page): the booked session is confirmed and the session after it is proposed', (await stateKind()) === 'proposed' && /^Next session: .+\. Confirmed\. The session after it: proposed for /.test(t1), t1);
  check('Early on (Schedule page): the player can confirm the session after it from the card', await exists('[data-sa="confirm"].btn-primary'));
  const job1 = await page.evaluate(() => __mock.runScheduler());
  check('Early on: never two requests at once (the next step says running)', job1[A] === 'running' && (await state()).schedules.filter(x => x.rhythm && x.campaignId === A).length === 1, JSON.stringify([job1, (await state()).schedules.filter(x => x.rhythm && x.campaignId === A).map(x => x.status)]));
  await shoot('schedule-p1', 1440, extra => openMeetings('p1', extra));
  await shoot('schedule-p1', 390, extra => openMeetings('p1', extra));
  // everyone confirms: two sessions booked → no further plan (no loop)
  for (const who of ['p1', 'p2', 'dm']) { await openMeetings(who); if (await exists('[data-sa="confirm"]')) await click('[data-sa="confirm"]', 800); }
  s = await state();
  check('Early on: everyone confirms → the session after it is booked too', s.meetings.filter(m => m.campaignId === A && m.status === 'scheduled').length === 2 && s.schedules.find(x => x.id === r.id).status === 'confirmed', JSON.stringify(s.schedules.find(x => x.id === r.id).status));
  const job2 = await page.evaluate(() => __mock.runScheduler());
  check('Early on: with two sessions booked, nothing more is planned (no loop)', job2[A] === 'upcoming' && (await state()).schedules.filter(x => x.rhythm && x.campaignId === A).length === 1, JSON.stringify([job2, (await state()).schedules.filter(x => x.rhythm && x.campaignId === A).map(x => x.status)]));
  await openMeetings('p1');
  const t2 = await text(page, '[data-sa-state]');
  check('Early on (Schedule page): the next session is confirmed and the line says the scheduler plans early', (await stateKind()) === 'upcoming' && /Confirmed\. The scheduler plans the next session early\./.test(t2), t2);
  // the first booked session has been played: the next plan waits until the one after the new booking is within reach
  await openScheduling('dm');
  const moved = await page.evaluate(async id => { const p = new Date(Date.now() - 2 * 86400000); return FogCampaignData.updateMeeting(id, { title: 'Session 7', startsAt: p.toISOString(), endsAt: new Date(p.getTime() + 4 * 3600000).toISOString() }); }, booked.id);
  check('Early (setup): the first booked session is moved into the past by the DM', moved && moved.ok, JSON.stringify(moved));
  await openScheduling('dm');
  await click('#cs-sch-form [type=submit]', 1000);
  s = await state();
  const second = s.meetings.filter(m => m.campaignId === A && m.status === 'scheduled').sort((a, b) => a.startsAt < b.startsAt ? 1 : -1)[0];
  check('No loop: after booking, the next earliest time moves past the new session (later, plan_from = it + 12 days − plan ahead)', s.rhythms[A].status === 'later' && Math.abs(new Date(s.rhythms[A].plan_from) - (new Date(second.startsAt).getTime() + (12 - 21) * 86400000)) < 1000 && s.schedules.filter(x => x.rhythm && x.campaignId === A).length === 1, JSON.stringify([s.rhythms[A], second.startsAt]));
  await openMeetings('dm');
  const t3 = await text(page, '[data-sa-state]');
  check('Early on (Schedule page): the line says when planning the session after it starts', (await stateKind()) === 'upcoming' && /The scheduler starts planning the session after it on \w{3} \d{1,2} \w{3}\./.test(t3), t3);
  // switched back off: as before
  await openScheduling('dm');
  await page.click('#cs-sch-form [name=early]');
  await click('#cs-sch-form [type=submit]', 1000);
  check('Early switched off: saved false; a booked session blocks planning again', (await state()).rhythms[A].early === false && (await state()).rhythms[A].status === 'upcoming', JSON.stringify((await state()).rhythms[A]));
  // validation and permissions in the harness data layer
  check('Early: only true or false is accepted', /either on or off/.test((await page.evaluate(async () => FogCampaignData.setScheduleRhythm(FogCampaign.id, { every: 2, length: 240, ahead: 21, notice: 3, where: 'fog', early: 'yes' }))).message || ''));
  await openScheduling('p1');
  check('Early: a player cannot set it', /Only the Dungeon Master/.test((await page.evaluate(async () => FogCampaignData.setScheduleRhythm(FogCampaign.id, { every: 2, length: 240, ahead: 21, notice: 3, where: 'fog', early: true }))).message || '') && (await state()).rhythms[A].early === false);
});

// ================= Feed: a suggestion to the author only =================
await run('feed', async () => {
  await go(page, q('p1', '&reset=1'), 'feed');
  await page.evaluate(() => __mock.pushMessage('p1', 'Heads up, I’m away 20–27 Dec for the holidays'));
  await page.evaluate(() => __mock.pushMessage('p2', 'I can’t make Friday'));
  await go(page, q('p1'), 'feed'); await sleep(1500);
  const hints = await page.$$eval('.cw-msg-hint', h => h.map(x => x.innerText));
  check('Feed: the author gets one suggestion under their own message', hints.length === 1 && /20.27 Dec/.test(hints[0]) && /busy/i.test(hints[0]), JSON.stringify(hints));
  check('Feed: the suggestion is marked as private to the author', await page.$eval('.cw-msg-hint', e => /only you see this/.test(e.getAttribute('aria-label'))));
  await page.screenshot({ path: SHOTS + '/auto-feed-p1-1440-dark.png', fullPage: false });
  await click('[data-fd="hint-yes"]', 1000);
  const row = (await state()).memberTimes.find(t => t.u === 'u-p1');
  check('Feed: one tap adds the busy dates, and the suggestion goes away', row && row.busy.some(b => b.from === '2026-12-20' && b.to === '2026-12-27') && !(await exists('.cw-msg-hint')), JSON.stringify(row && row.busy));
  await go(page, q('p1'), 'feed'); await sleep(1500);
  check('Feed: a covered suggestion does not come back', !(await exists('.cw-msg-hint')));
  await go(page, q('dm'), 'feed'); await sleep(1500);
  check('Feed (someone else): sees no suggestions under other people’s messages', !(await exists('.cw-msg-hint')) && /away 20–27 Dec/.test(await text(page, '#campaign-content')));
  await go(page, q('p2'), 'feed'); await sleep(1500);
  const h2 = await page.$$eval('.cw-msg-hint', h => h.map(x => x.innerText));
  check('Feed (author of the second message): gets their own suggestion, Dismiss hides it for good', h2.length === 1 && /Fri/.test(h2[0]), JSON.stringify(h2));
  await click('[data-fd="hint-no"]', 400);
  await go(page, q('p2'), 'feed'); await sleep(1500);
  check('Feed: a dismissed suggestion stays dismissed and changes nothing', !(await exists('.cw-msg-hint')) && !(await state()).memberTimes.some(t => t.u === 'u-p2'));
});

await browser.close();
for (const [s, n, x] of results) console.log(s, n, x);
const fails = results.filter(r => r[0] === 'FAIL').length;
console.log(`\nFAILS: ${fails} / ${results.length}`);
const js = errors.filter(e => !e.startsWith('404') && !/Failed to load resource: the server responded with a status of 404/.test(e)); // missing art assets in the test server
console.log('JS ERRORS:', js);
process.exit(fails || js.length ? 1 : 0);
