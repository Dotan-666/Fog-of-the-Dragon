/**
 * Browser test (Playwright) for Combat at the table, on the campaign harness:
 *   - the plan split: the tracker is free; Foggy Assist needs Adventurer (dungeon-master), Full Auto needs Dungeon Master
 *     (fogger-of-the-dragons); locked modes stay visible with their plan and a link to the plans; no PRO tag on Combat.
 *   - one bar with every control in sight (no "More" menu): Undo, Map, End combat, Next turn (no Previous or Pause); the
 *     Party / Monsters settings row; "Add creature" at the end of the turn order.
 *   - quick hit points (from a creature's panel), Undo, keyboard shortcuts, death saving throws, massive damage,
 *     concentration checks, condition durations and rules, Reactions, Legendary Action uses, recharges, creatures joining
 *     mid-fight, stat blocks.
 *   - the turn passes by itself (after the action, or the death save) with "Back to X's turn"; creatures that can't act
 *     are skipped and logged.
 *   - the automatic end: victory with XP from the monsters' CR and editable loot, "Not over yet", defeat without rewards,
 *     the players' read-only result.
 *   - at the table / online, the floating map with the speed limit (DM moves any token, a player only their own on their
 *     turn when the map allows it).
 *   - the empty page (DM and player), the setup checklist (Party toggles, grouped monsters with − / +, How you play,
 *     Initiative with who is missing, Map; states in words; the summary line; one Start that explains what blocks it).
 *   - the Map button: the DM with any map (not shown: "Show to players", "Add tokens", free placement in setup), a player
 *     only with a shown map; in setup, in the bar and the turn card during the fight, never on the result.
 *   - online, nobody plays someone else's turn: the DM waits on a player's turn ("Skip <Name>'s turn", confirmed; no
 *     "Act now" for player characters), players act only on their own turn; the Meeting in the Fog Combat drawer too.
 *   - the players' view, Encounters → Combat (2024 budgets, every monster's stat block), the Bestiary route, phone width,
 *     Dark and Light.
 *
 * Setup: serve the repository root over HTTP (python -m http.server 8123), then
 *   node tests/ui/browser/combat-table.mjs [screenshotDir]
 * Environment: BASE_URL (default http://localhost:8123), PLAYWRIGHT_MODULE (path to playwright's index.mjs if it isn't
 * installed where Node can find it).
 */
import os from 'node:os';
import { pathToFileURL } from 'node:url';

const mod = process.env.PLAYWRIGHT_MODULE ? pathToFileURL(process.env.PLAYWRIGHT_MODULE).href : 'playwright';
let chromium;
try { ({ chromium } = await import(mod)); } catch { console.error('This test needs Playwright: npm install --no-save playwright (or set PLAYWRIGHT_MODULE).'); process.exit(1); }

const BASE = process.env.BASE_URL || 'http://localhost:8123';
const SHOTS = process.argv[2] || os.tmpdir();
const A = '11111111-1111-4111-8111-111111111111';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const res = [];
// Each result is printed as it happens, so a long run that stalls still shows what passed.
const check = (name, cond, extra = '') => { const r = [cond ? 'PASS' : 'FAIL', name, cond ? '' : String(extra).slice(0, 300)]; res.push(r); console.log(r[0] + ' ' + r[1] + (r[2] ? '  → ' + r[2] : '')); };
const run = async (name, fn) => { try { await fn(); } catch (e) { check(name + ' (crashed)', false, e.stack || e.message); } };

const browser = await chromium.launch({ channel: process.env.PW_CHANNEL || 'chrome' }).catch(() => chromium.launch());
const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const page = await context.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
page.on('console', (m) => { if (m.type() === 'error' && !/404|Failed to load resource/.test(m.text())) errors.push('console: ' + m.text()); });

async function go(qs, hash = 'combat') {
  await page.goto('about:blank');
  await page.goto(`${BASE}/tests/ui/campaign-harness.html?as=${qs}&c=${A}#${hash}`);
  await page.waitForSelector('#campaign-content .cw-page', { timeout: 20000 });
  await sleep(1200);
}
const has = (sel) => page.$(sel).then((x) => !!x);
const text = (sel) => page.$eval(sel, (e) => e.innerText).catch(() => '');
const tap = async (sel, ms = 300) => { await page.click(sel); await sleep(ms); };
const enc = () => page.evaluate((A) => __mock.state().combats[A].state, A);
const who = async (name) => (await enc()).combatants.find((c) => c.name === name);
const nameOfTurn = async () => { const e = await enc(); const c = e.combatants.find((x) => x.id === e.turnId); return c ? c.name : null; };
const setInit = async (id, v) => { await page.fill(`#ini-${id}`, String(v)); await page.dispatchEvent(`#ini-${id}`, 'change'); await sleep(150); };
const setVal = async (sel, v) => { await page.fill(sel, String(v)); await page.dispatchEvent(sel, 'change'); await sleep(250); };
/** Set up: every character of the campaign joins the fight (step 1, one toggle each). */
const addParty = async () => { for (let i = 0; i < 8; i++) { const b = await page.$('[data-cb="party-toggle"][aria-pressed="false"]'); if (!b) break; await b.click(); await sleep(300); } };
const addMonster = async (q, n = 1) => {
  if (await has('details.cf-addmon:not([open])')) { await page.click('details.cf-addmon > summary'); await sleep(200); }
  await page.fill('#cb-search', q); await sleep(300);
  if (n > 1) await page.fill('[data-count]', String(n));
  await tap('[data-cb="addmonster"]');
};
/** Opens a creature's panel from the turn order (hit points, conditions, concentration…), unless it is already open. */
const openPanel = async (id) => { if (!(await has(`.cf-strip [data-cb="inspect"][data-id="${id}"][aria-pressed="true"]`))) await tap(`.cf-strip [data-cb="inspect"][data-id="${id}"]`); };
const quick = async (id, amount, kind = 'qdmg') => { await openPanel(id); await page.fill(`[data-qhp="${id}"]`, String(amount)); await tap(`#cf-inspect [data-cb="${kind}"][data-id="${id}"]`); };
const next = async (ms = 350) => tap('.cf-bar [data-cb="next"]', ms);
/** Picks a target in the turn card (a lone enemy is already picked for you: pressing it again would unpick it). */
const aim = async (id) => { if (!(await has(`#cf-turn [data-cb="pick-target"][data-target="${id}"][aria-pressed="true"]`))) await tap(`#cf-turn [data-cb="pick-target"][data-target="${id}"]`); };
const logText = async () => (await enc()).log.map((l) => l.text).join(' | ');
const confirmIfAsked = async () => { if (await has('dialog[open] [data-confirm-ok]')) { await page.click('dialog[open] [data-confirm-ok]'); await sleep(500); } };
const overflow = () => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
const shot = async (name, w, h) => { await page.setViewportSize({ width: w, height: h }); await page.goto(page.url().replace(/([?&])reset=1&?/, '$1')); // reload at this width (without starting the harness over)
   await page.waitForSelector('#campaign-content .cw-page', { timeout: 20000 }); await sleep(1200); const over = await overflow();
  if (over > 0) console.log(name, 'overflow by', over, await page.evaluate(() => { const W = document.documentElement.clientWidth; return [...document.querySelectorAll('body *')].filter((e) => e.getClientRects().length && e.getBoundingClientRect().right > W + 1).slice(0, 6).map((e) => e.tagName + '.' + String(e.className).slice(0, 40) + ' → ' + Math.round(e.getBoundingClientRect().right)); })); await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true }); return over; };
/** A fresh fight: the party plus monsters, initiative in the given order, where the party plays, then Start. */
async function freshFight({ plan = 'dungeon-master', monsters = [['goblin warrior', 1]], order = {}, mode = 'table' } = {}) {
  await go(`dm&reset=1&dmplan=${plan}`);
  await tap('[data-cb="new"]', 400); await addParty();
  for (const [q, n] of monsters) await addMonster(q, n);
  const ids = {};
  (await enc()).combatants.forEach((c) => { ids[c.name] = c.id; });
  for (const [n, v] of Object.entries(order)) await setInit(ids[n], v);
  await tap(`[data-cb="playmode"][data-mode="${mode}"]`);
  await tap('[data-cb="start"]', 600); await confirmIfAsked();
  return ids;
}
/** Shows a 12 × 8 map with a token for every combatant (characters on the left, monsters on the right). */
const shareMap = (playersMove) => page.evaluate(async ([A, pm]) => {
  const r = await FogCampaignData.getCombat(A, true); const e = r.encounter;
  const c = document.createElement('canvas'); c.width = 240; c.height = 160; const g = c.getContext('2d'); g.fillStyle = '#3a3026'; g.fillRect(0, 0, 240, 160);
  const blob = await new Promise((res) => c.toBlob(res, 'image/jpeg'));
  const up = await FogCampaignData.uploadMapImage(A, new File([blob], 'm.jpg', { type: 'image/jpeg' }));
  let pc = 0, mo = 0;
  const tokens = e.combatants.map((x) => ({ id: 't_' + x.id, kind: x.kind, label: x.name, userId: x.userId || null, combatantId: x.id, x: x.kind === 'pc' ? 1 : 10, y: x.kind === 'pc' ? 1 + 2 * pc++ : 3 + 2 * mo++, color: x.kind === 'pc' ? '#2f7fd8' : '#b3261e' }));
  const s = await FogCampaignData.saveMap(A, { key: 'test', title: 'The flooded crypt', imagePath: up.path, grid: { cols: 12, rows: 8 }, tokens, hidden: [], playersMove: pm }, null);
  await FogCampaignData.showMap(A, s.id);
}, [A, playersMove]);
const tokenAt = (tid) => page.evaluate((id) => { const s = __mock.state(); const m = s.maps[0]; const t = [...m.tokens, ...((s.mapHidden || {})[m.id] || [])].find((x) => x.id === id); return [t.x, t.y]; }, tid);
async function dragToken(tid, x, y) {
  const b = await page.$eval('#cf-board', (e) => { const r = e.getBoundingClientRect(); return [r.left, r.top, r.width, r.height]; });
  const t = await (await page.$(`.cf-mapdock [data-token="${tid}"]`)).boundingBox();
  await page.mouse.move(t.x + t.width / 2, t.y + t.height / 2); await page.mouse.down();
  await page.mouse.move(b[0] + (x + 0.5) * b[2] / 12, b[1] + (y + 0.5) * b[3] / 8, { steps: 6 }); await page.mouse.up(); await sleep(800);
}

// ---------------------------------------------------------------------------------------------------------------------
await run('free plan: modes', async () => {
  await go('dm&reset=1&dmplan=warlord');
  const nav = await page.$$eval('.fod-nav-label', (l) => l.map((x) => [x.innerText, !!x.parentElement.querySelector('.nav-pro-tag')]));
  check('Sidebar: Combat carries no PRO tag (the basic tracker is free); the Encounter Builder, if listed, neither', nav.some(([n, p]) => n === 'Combat' && !p) && !nav.some(([n, p]) => /Encounter/.test(n) && p), JSON.stringify(nav));
  await tap('[data-cb="new"]');
  const modes = await page.$$eval('[data-cb="mode"]', (l) => l.map((b) => [b.dataset.mode, b.classList.contains('is-locked'), b.getAttribute('aria-pressed'), b.innerText.replace(/\s+/g, ' ')]));
  check('Free: Manual is on; Foggy Assist and Full Auto are visible, locked and tagged with their plan', modes.length === 3 && modes[0][2] === 'true' && modes[1][1] && modes[2][1] && /Adventurer/i.test(modes[1][3]) && /Dungeon Master/i.test(modes[2][3]), JSON.stringify(modes));
  await tap('[data-cb="mode"][data-mode="auto"]');
  const note = await text('.cw-locknote');
  const href = await page.$eval('.cw-locknote a', (a) => a.getAttribute('href')).catch(() => '');
  check('Free: a locked mode explains the plan it needs and links to the plans (never a dead control)', /Full Auto.*Dungeon Master/.test(note) && /upgrade/.test(href) && (await enc()).autoMode === undefined, note + ' ' + href);
  await tap('[data-cb="lock-close"]');
  check('Set up: "How you play" offers At the table / Online; without a call it starts At the table', await has('.cf-checklist [data-cb="playmode"][data-mode="online"]') && await has('.cf-checklist [data-cb="playmode"][data-mode="table"][aria-pressed="true"]'));
});

let ids = {};
await run('free plan: a full fight', async () => {
  await addParty();
  await addMonster('goblin warrior', 2);
  await addMonster('red dragon wyrmling');
  const e0 = await enc();
  e0.combatants.forEach((c) => { ids[c.name] = c.id; });
  const order = [['Goblin Warrior 1', 20], ['Brienne Ashford', 17], ['Goblin Warrior 2', 15], ['Tobias Vell', 12], ['Red Dragon Wyrmling', 10]];
  for (const [n, v] of order) await setInit(ids[n], v);
  await tap('[data-cb="start"]', 500); await confirmIfAsked();
  const e1 = await enc();
  check('Start: the first goblin acts; the party plays at the table (no call connected)', e1.turnId === ids['Goblin Warrior 1'] && e1.playMode === 'table', JSON.stringify([e1.turnId, e1.playMode]));

  // one bar, no menu
  const bar = await page.$$eval('.cf-bar [data-cb]', (l) => l.map((b) => b.dataset.cb));
  check('No "More" menu: every control is in the bar (Undo, End combat, Next turn)', !(await has('.cf-menu')) && ['undo', 'end', 'next'].every((k) => bar.includes(k)), JSON.stringify(bar));
  check('No Previous or Pause button (owner, 2026-12-04)', !bar.includes('prev') && !bar.includes('pause') && !bar.includes('resume'), JSON.stringify(bar));
  check('The End combat button is marked destructive, with an icon and a word', /End combat/.test(await text('.cf-bar .btn-danger[data-cb="end"]')) && await has('.cf-bar .btn-danger[data-cb="end"] svg'));
  check('No shared map: no Map button', !(await has('[data-cb="map-toggle"]')));
  check('Settings row: where the party plays and who plays the monsters', await has('.cf-settings [data-cb="playmode"]') && await has('.cf-settings [data-cb="mode"]'));
  check('"Add creature" sits at the end of the turn order', await has('.cf-strip li:last-child [data-cb="add-open"]'));

  // quick hit points + undo
  await quick(ids['Goblin Warrior 2'], 4);
  check('Quick damage from the creature panel: 10 → 6', (await who('Goblin Warrior 2')).hp === 6);
  await quick(ids['Goblin Warrior 2'], 2, 'qheal');
  check('Quick heal: 6 → 8', (await who('Goblin Warrior 2')).hp === 8);
  await quick(ids['Goblin Warrior 2'], 5, 'qtemp');
  check('Temporary HP from the panel', (await who('Goblin Warrior 2')).tempHp === 5);
  await tap('.cf-bar [data-cb="undo"]');
  check('Undo reverts the last change (the temporary HP)', (await who('Goblin Warrior 2')).tempHp === 0 && (await who('Goblin Warrior 2')).hp === 8);
  await page.fill(`[data-qhp="${ids['Goblin Warrior 2']}"]`, '3'); await page.press(`[data-qhp="${ids['Goblin Warrior 2']}"]`, 'Enter'); await sleep(300);
  check('Enter in the quick box deals damage', (await who('Goblin Warrior 2')).hp === 5);

  // keyboard shortcuts (P no longer moves back: there is no Previous)
  await page.click('.cw-page-title'); await page.keyboard.press('n'); await sleep(400);
  check('N moves to the next turn', (await enc()).turnId === ids['Brienne Ashford']);
  await page.keyboard.press('p'); await sleep(400);
  check('P does nothing now', (await enc()).turnId === ids['Brienne Ashford']);
  await page.keyboard.press('u'); await sleep(400);
  check('U undoes (the Next turn)', (await enc()).turnId === ids['Goblin Warrior 1']);
  await page.keyboard.press('n'); await sleep(400);

  // condition with a duration, its rules text
  await openPanel(ids['Goblin Warrior 2']);
  await page.selectOption(`#cf-inspect [data-cb="addcond"][data-id="${ids['Goblin Warrior 2']}"]`, 'Prone'); await sleep(300);
  await tap(`#cf-inspect [data-cb="cond-info"][data-name="Prone"]`);
  const dlg = await text('dialog.cw-dialog');
  check('Condition chip opens its rules text and the duration choices', /Restricted Movement|Prone condition/.test(dlg) && /How long it lasts/.test(dlg), dlg.slice(0, 200));
  await page.click('dialog.cw-dialog [data-dur="1"]'); await sleep(300);
  check('Duration set: the chip counts the rounds left', (await who('Goblin Warrior 2')).condTimers.Prone === 1 && /Prone\s*1/.test(await text('#cf-inspect .cw-row-conds')));

  // Brienne drops to 0: Unconscious; her turn is the Death Saving Throw, then it passes by itself
  await quick(ids['Brienne Ashford'], 30);
  const b = await who('Brienne Ashford');
  check('A character at 0 HP falls Unconscious and starts Death Saving Throws (still in the order)', b.hp === 0 && b.conditions.includes('Unconscious') && b.deathSaves && !b.dead && (await enc()).turnId === ids['Brienne Ashford']);
  check('A dying character\'s turn shows only the death save (no action steps)', await has('#cf-turn [data-cb="death-roll"]') && !(await has('#cf-turn [data-cb="pick-act"]')));
  await setVal('#cf-turn [data-cb="death-d20"]', 12);
  check('Death save typed from the table: 12 is a success', (await who('Brienne Ashford')).deathSaves.s === 1 && /succeeds on a Death Saving Throw/.test(await logText()), JSON.stringify((await who('Brienne Ashford')).deathSaves));
  check('After the death save the turn passes by itself (logged, with "Back to Brienne\'s turn")', (await enc()).turnId === ids['Goblin Warrior 2'] && /Brienne Ashford's turn ends \(after the Death Saving Throw\)/.test(await logText()) && /Back to Brienne Ashford's turn/.test(await text('.cf-passed')), await logText());
  await quick(ids['Brienne Ashford'], 3);
  check('Damage at 0 HP is a failed death save', (await who('Brienne Ashford')).deathSaves.f === 1);
  await quick(ids['Brienne Ashford'], 5, 'qheal');
  const b2 = await who('Brienne Ashford');
  check('Healing brings her back: conscious, death saves cleared', b2.hp === 5 && !b2.conditions.includes('Unconscious') && !b2.deathSaves);

  // massive damage is flagged, never applied by itself
  await quick(ids['Tobias Vell'], 45);
  check('Massive damage is flagged for the DM to confirm', /massive damage/i.test(await text('.cw-checks-card')) && !(await who('Tobias Vell')).dead);
  await tap('.cw-checks-card [data-outcome="ignore"]');
  check('Keep at 0 HP: the flag goes away and Tobias rolls death saves', !(await has('.cw-checks-card')) && !(await who('Tobias Vell')).dead);

  // concentration
  await openPanel(ids['Goblin Warrior 1']);
  await page.fill('#cf-inspect .cw-concform input[name="what"]', 'Hold Person'); await page.click('#cf-inspect .cw-concform button[type="submit"]'); await sleep(300);
  await quick(ids['Goblin Warrior 1'], 4);
  const conc = await text('.cw-checks-card');
  check('Damage to a concentrating creature asks for a DC 10 Constitution save, with a roll button from its stat block', /DC 10/.test(conc) && /Hold Person/.test(conc) && await has('.cw-checks-card [data-cb="check-roll"]'), conc);
  await tap('.cw-checks-card [data-outcome="lost"]');
  check('Lost: concentration ends and is logged', !(await who('Goblin Warrior 1')).concentration && /loses Concentration on Hold Person/.test(await logText()));

  // reaction
  await openPanel(ids['Goblin Warrior 1']);
  await tap(`#cf-inspect .cw-react-btn[data-id="${ids['Goblin Warrior 1']}"]`);
  check('Reaction marked used shows in its panel', (await who('Goblin Warrior 1')).reactionUsed === true && /Reaction used/.test(await text('#cf-inspect')));
  await tap('#cf-inspect [data-cb="inspect-close"]');

  // the Prone with 1 round ends at the end of Goblin 2's turn
  check('Goblin 2 still Prone during its turn', (await enc()).turnId === ids['Goblin Warrior 2'] && (await who('Goblin Warrior 2')).conditions.includes('Prone'));
  await next();
  check('A 1-round condition ends at the end of that creature\'s turn', !(await who('Goblin Warrior 2')).conditions.includes('Prone') && /Prone condition ends/.test(await logText()));

  // recharge: at the table the dice boxes come first; the wyrmling breathes, its turn passes, "Back" brings it back
  for (let i = 0; i < 6 && (await enc()).turnId !== ids['Red Dragon Wyrmling']; i++) await next();
  await tap('#cf-turn [data-cb="pick-act"][data-action*="fire-breath"]');
  await aim(ids['Brienne Ashford']);
  check('At the table: the dice boxes open first (type the save and the damage rolled)', await has(`#cf-save-${ids['Brienne Ashford']}`) && await has('#cf-dmg') && await has('[data-cb="doit"].btn-secondary'));
  await setVal(`#cf-save-${ids['Brienne Ashford']}`, 5);
  await setVal('#cf-dmg', 2);
  await tap('#cf-turn [data-cb="apply"]', 500);
  const e2 = await enc();
  check('The action applied and, with no map, the turn passed by itself', (await who('Brienne Ashford')).hp === 3 && e2.turnId !== ids['Red Dragon Wyrmling'] && /Red Dragon Wyrmling's turn ends\./.test(await logText()) && await has('.cf-passed'), await logText());
  await tap('.cf-passed [data-cb="undo"]', 400);
  check('"Back to the wyrmling\'s turn" restores the turn (the damage stays)', (await enc()).turnId === ids['Red Dragon Wyrmling'] && (await who('Brienne Ashford')).hp === 3);
  check('A Recharge ability is marked Spent after use', /Spent/.test(await text('#cf-turn .cf-act.is-spent')) && !!(await enc()).recharge);
  await next();
  for (let i = 0; i < 7 && !((await enc()).turnId === ids['Red Dragon Wyrmling'] && (await enc()).round >= 2); i++) await next();
  check('At the start of its turn the recharge is rolled and logged', /Fire Breath.*(recharges|doesn.t recharge)/.test(await logText()));

  // reinforcements and stat blocks
  await tap('[data-cb="add-open"]');
  await addMonster('goblin warrior');
  const g3 = await who('Goblin Warrior 3');
  check('A creature added mid-fight ("Add creature") rolls initiative and joins the order', g3 && g3.initiative != null && /Goblin Warrior 3 joins the fight/.test(await logText()));
  await tap('[data-cb="add-close"]');
  await openPanel(ids['Goblin Warrior 1']);
  await tap(`#cf-inspect [data-cb="statblock"][data-id="${ids['Goblin Warrior 1']}"]`);
  check('A monster\'s stat block opens without leaving the fight', /Goblin Warrior/.test(await text('dialog.cw-dialog .cmp-head')) && await has('dialog.cw-dialog a[href^="#bestiary/monster/"]'));
  await page.click('dialog.cw-dialog [data-dialog-close]'); await sleep(200);
  check('Free plan: nothing was played automatically', !/🤖/.test(JSON.stringify((await enc()).log)));
  check('Free (dark) 1440: no sideways scroll', (await shot('table-free-1440-dark', 1440, 900)) <= 0);
  check('Free (dark) 390: no sideways scroll', (await shot('table-free-390-dark', 390, 860)) <= 0);
  await page.setViewportSize({ width: 1440, height: 900 });
});

await run('free plan: an encounter saved with Full Auto plays manually', async () => {
  await page.evaluate(async (A) => { const r = await FogCampaignData.getCombat(A, true); r.encounter.autoMode = 'auto'; await FogCampaignData.saveCombat(A, r.encounter, r.version); }, A);
  await go('dm&dmplan=warlord');
  const logLen = (await enc()).log.length;
  for (let i = 0; i < 6 && (await enc()).turnId !== ids['Red Dragon Wyrmling']; i++) await next();
  await sleep(2500);
  check('Free: the Full Auto choice is explained and monster turns stay manual', /needs the Dungeon Master plan/.test(await text('.cw-locknote')) && !(await has('.cw-autorun')) && !(await enc()).log.slice(logLen).some((l) => /🤖/.test(l.text)));
});

await run('Adventurer plan: Foggy Assist, not Full Auto', async () => {
  await go('dm&dmplan=dungeon-master');
  const locked = await page.$$eval('[data-cb="mode"]', (l) => l.filter((b) => b.classList.contains('is-locked')).map((b) => b.dataset.mode));
  check('Adventurer: only Full Auto is locked', JSON.stringify(locked) === '["auto"]', JSON.stringify(locked));
  await tap('[data-cb="mode"][data-mode="assist"]');
  check('Adventurer: Foggy Assist can be chosen', (await enc()).autoMode === 'assist' && /Monster turns: Foggy Assist/.test(JSON.stringify((await enc()).log)));
});

await run('Dungeon Master plan: Full Auto plays a monster turn', async () => {
  // the party is healed first, so Foggy's attacks can't end the fight by themselves
  await page.evaluate(async (A) => { const r = await FogCampaignData.getCombat(A, true); r.encounter.combatants.filter((c) => c.kind === 'pc').forEach((c) => FogCombatModel.heal(r.encounter, c.id, c.hpMax)); await FogCampaignData.saveCombat(A, r.encounter, r.version); }, A);
  await go('dm&dmplan=fogger-of-the-dragons');
  const locked = await page.$$eval('[data-cb="mode"].is-locked', (l) => l.length);
  check('Dungeon Master: no mode is locked', locked === 0);
  await tap('[data-cb="mode"][data-mode="auto"]');
  for (let i = 0; i < 8; i++) { const e = await enc(); const c = e.combatants.find((x) => x.id === e.turnId); if (c && c.kind !== 'pc') break; await next(); }
  await sleep(6000);
  check('Full Auto: Foggy played the monster\'s turn and it is logged as Foggy', /🤖/.test(JSON.stringify((await enc()).log)) && await has('.cf-log li.is-auto'));
  check('DM plan (light) 1440 renders without sideways scroll', (await (async () => { await go('dm&dmplan=fogger-of-the-dragons&theme=light'); return shot('table-dm-1440-light', 1440, 900); })()) <= 0);
  check('DM plan (light) 390 renders without sideways scroll', (await shot('table-dm-390-light', 390, 860)) <= 0);
  await page.setViewportSize({ width: 1440, height: 900 });
});

await run('legendary actions', async () => {
  await go('dm&dmplan=fogger-of-the-dragons');
  await tap('.cf-settings [data-cb="mode"][data-mode="manual"]', 600);
  await tap('[data-cb="add-open"]');
  await addMonster('adult red dragon');
  await tap('[data-cb="add-close"]');
  const d = await who('Adult Red Dragon');
  check('A legendary monster gets its Legendary Action uses from the stat block (3)', d && d.legendary && d.legendary.max === 3, JSON.stringify(d && d.legendary));
  await openPanel(d.id);
  check('Its panel shows the uses left', /Legendary[\s\S]*3\/3/.test(await text('#cf-inspect')));
  if ((await enc()).turnId !== d.id) await tap(`#cf-inspect [data-cb="act-as"][data-id="${d.id}"]`, 400);
  const btn = await page.$('#cf-turn .cf-act:has(.cf-tag:text-matches("Legendary")):not([disabled])');
  if (btn) {
    await btn.click(); await sleep(300);
    const target = await page.$eval('#cf-turn [data-cb="pick-target"]', (e) => e.dataset.target);
    await aim(target);
    if (!(await has('#cf-turn .cf-table'))) await tap('#cf-turn [data-cb="table"]');
    if (await has('#cf-d20')) await setVal('#cf-d20', 15);
    for (const s of await page.$$('#cf-turn [data-cb="save"]')) { await s.fill('5'); await s.dispatchEvent('change'); await sleep(200); }
    if (await has('#cf-turn [data-cb="hitset"][data-v="1"]')) await tap('#cf-turn [data-cb="hitset"][data-v="1"]');
    if (await has('#cf-dmg')) await setVal('#cf-dmg', 3);
    await tap('#cf-turn [data-cb="apply"]', 400);
  } else {
    await page.click('#cf-turn details.cf-more > summary'); await sleep(200);
    await tap('#cf-turn [data-cb="use-text"][data-action^="legendary:"]');
  }
  check('Using a Legendary Action spends a use and logs it', (await who('Adult Red Dragon')).legendary.left === 2 && /uses a Legendary Action/.test(await logText()), JSON.stringify((await who('Adult Red Dragon')).legendary));
});

await run('players', async () => {
  // put Brienne at 0 HP for the player view
  await page.evaluate(async (A) => { const r = await FogCampaignData.getCombat(A, true); const b = r.encounter.combatants.find((c) => c.name === 'Brienne Ashford'); FogCombatModel.damage(r.encounter, b.id, b.hp); FogCombatModel.toggleCondition(r.encounter, b.id, 'Prone'); await FogCampaignData.saveCombat(A, r.encounter, r.version); }, A);
  await go('p1');
  const mine = await text('.cf-turn');
  check('Player: sees their own character at 0 HP and how the death save works', /Brienne Ashford/.test(mine) && /Death Saving Throw/.test(mine), mine);
  check('Player: no DM controls (no quick HP, no modes, no undo, no End combat)', !(await has('[data-qhp]')) && !(await has('[data-cb="mode"]')) && !(await has('[data-cb="undo"]')) && !(await has('[data-cb="end"]')));
  await tap('.cf-turn [data-cb="cond-info"][data-name="Prone"]');
  const dlg = await text('dialog.cw-dialog');
  check('Player: a condition opens its rules text (read only)', /Prone/.test(dlg) && !/How long it lasts/.test(dlg));
  await page.click('dialog.cw-dialog [data-dialog-close]'); await sleep(200);
  check('Player (dark) 390: no sideways scroll', (await shot('table-player-390-dark', 390, 860)) <= 0);
  await go('p1&theme=light');
  check('Player (light) 1440: no sideways scroll', (await shot('table-player-1440-light', 1440, 900)) <= 0);
  await page.setViewportSize({ width: 1440, height: 900 });
});

// ---- the turn passes by itself, skipped turns, victory and rewards ---------------------------------------------------
await run('skips, automatic turn end, victory and rewards', async () => {
  const f = await freshFight({ monsters: [['goblin warrior', 2]], order: { 'Brienne Ashford': 20, 'Goblin Warrior 1': 15, 'Tobias Vell': 12, 'Goblin Warrior 2': 10 } });
  await openPanel(f['Goblin Warrior 1']);
  await page.selectOption(`#cf-inspect [data-cb="addcond"][data-id="${f['Goblin Warrior 1']}"]`, 'Stunned'); await sleep(300);
  await tap('#cf-inspect [data-cb="inspect-close"]');
  await next(500);
  check('A Stunned creature is skipped, with a log line', (await enc()).turnId === f['Tobias Vell'] && /Goblin Warrior 1 can't act \(Stunned\): turn skipped\./.test(await logText()), await logText());
  check('At the table: a character\'s turn is played by the DM from the typed dice', await has('#cf-turn [data-cb="pick-act"]:not([disabled])'));
  const act = await page.$eval('#cf-turn .cf-act.is-attack:not([disabled])', (b) => b.dataset.action);
  await tap(`#cf-turn [data-cb="pick-act"][data-action="${act}"]`);
  await aim(f['Goblin Warrior 2']);
  await setVal('#cf-d20', 20);
  await setVal('#cf-dmg', 30);
  await tap('#cf-turn [data-cb="apply"]', 500);
  check('Tobias\'s attack drops Goblin 2 and his turn passes by itself (the Stunned goblin is skipped again)', (await who('Goblin Warrior 2')).hp === 0 && /Tobias Vell's turn ends\./.test(await logText()) && (await enc()).status === 'active', await logText());
  await quick(f['Goblin Warrior 1'], 30);
  check('Victory: when every foe is down the fight ends by itself and the result opens', (await enc()).status === 'ended' && (await enc()).result.outcome === 'victory' && /Victory/.test(await text('.cf-final-title')));
  const rows = await page.$$eval('.cf-xp-table tbody tr', (l) => l.map((r) => r.innerText.replace(/\s+/g, ' ').trim()));
  check('XP from the defeated monsters\' CR: 2 × Goblin Warrior (CR 1/4, 50 XP) = 100, 50 each for the 2 characters', rows.length === 2 && rows.every((r) => /1\/4 50$/.test(r)) && (await page.inputValue('#cf-xp')) === '100' && /50 XP each for Brienne Ashford, Tobias Vell/.test(await text('#cf-xp-each')), JSON.stringify(rows));
  await page.fill('#cf-xp', '120'); await sleep(200);
  check('Changing the XP updates the share', /60 XP each/.test(await text('#cf-xp-each')));
  check('No adventure encounter: the loot box starts empty, for the DM to fill in', (await page.inputValue('#cf-items')) === '');
  await tap('[data-cb="not-over"]', 500);
  check('"Not over yet" puts the fight back where it stopped', (await enc()).status === 'active' && !(await has('.cf-final')) && /The fight goes on/.test(await logText()));
  await quick(f['Goblin Warrior 1'], 5, 'qheal');
  await quick(f['Goblin Warrior 1'], 30);
  check('Once the fight moved on, the same victory ends it again', (await enc()).status === 'ended' && (await enc()).result.outcome === 'victory');
  await page.fill('#cf-items', '12 gp and a bone dagger');
  await tap('[data-cb="result-save"]', 500);
  check('Save result: the rewards go into the combat log', /Rewards: 100 XP \(50 XP each for Brienne Ashford, Tobias Vell\)\./.test(await logText()) && /Loot: 12 gp and a bone dagger/.test(await logText()), await logText());
  check('Saved: the summary, then "Back to setup" and a destructive "Clear encounter" with an icon', /100 XP/.test(await text('.cf-rewards')) && await has('.cf-result-tools [data-cb="reopen"]') && await has('.cf-result-tools .btn-danger[data-cb="clear"] svg'));
  await go('p1');
  const pv = await text('.cf-final');
  check('Player: the result is read-only, with the saved rewards', /Victory/.test(pv) && /100 XP/.test(pv) && /12 gp and a bone dagger/.test(pv) && !(await has('#cf-xp')) && !(await has('[data-cb="result-save"]')), pv);
});

await run('defeat', async () => {
  const f = await freshFight({ monsters: [['goblin warrior', 1]], order: { 'Goblin Warrior': 20, 'Brienne Ashford': 15, 'Tobias Vell': 10 } });
  for (const n of ['Brienne Ashford', 'Tobias Vell']) { const c = await who(n); await quick(c.id, c.hp); }
  check('Defeat: when every character is down the fight ends by itself', (await enc()).status === 'ended' && (await enc()).result.outcome === 'defeat' && /Defeat/.test(await text('.cf-final-title')));
  check('Defeat shows no rewards (no XP table, no loot box)', !(await has('.cf-xp-table')) && !(await has('#cf-items')) && await has('[data-cb="not-over"]'));
  await tap('[data-cb="not-over"]', 500);
  check('"Not over yet" after a defeat: back to the fight', (await enc()).status === 'active');
  await quick(f['Brienne Ashford'], 1, 'qheal');
  await quick(f['Brienne Ashford'], 1);
  check('The defeat comes back once something changed', (await enc()).status === 'ended' && (await enc()).result.outcome === 'defeat');
  await go('p2');
  check('Player: sees the defeat, read-only', /Defeat/.test(await text('.cf-final')) && /The party fell/.test(await text('.cf-final')) && !(await has('[data-cb="not-over"]')));
  check('Result (dark) 390: no sideways scroll', (await shot('table-defeat-player-390', 390, 860)) <= 0);
  await page.setViewportSize({ width: 1440, height: 900 });
});

// ---- at the table / online ---------------------------------------------------------------------------------------------
await run('at the table or online', async () => {
  const f = await freshFight({ monsters: [['goblin warrior', 1]], order: { 'Brienne Ashford': 20, 'Goblin Warrior': 15, 'Tobias Vell': 10 } });
  await go('p1');
  check('Table, player: on their turn the screen follows (no action buttons to press)', /Tell the Dungeon Master what you do/.test(await text('.cf-turn')) && !(await has('.cf-turn [data-cb="pick-act"]')) && !(await has('[data-cb="end-my-turn"]')));
  await go('dm&dmplan=dungeon-master');
  await tap('.cf-settings [data-cb="playmode"][data-mode="online"]');
  check('The DM switches to Online during the fight (saved and logged)', (await enc()).playMode === 'online' && /The party plays online/.test(await logText()));
  // Online, a player's turn is played from that player's screen (owner, 2026-12-06: "don't let DM/players play other's turns").
  const turnTxt = await text('#cf-turn');
  check('Online, DM, a player\'s turn: a waiting state names the player, no action / target / roll steps', /Brienne Ashford is playing their turn from their own screen/.test(turnTxt) && !(await has('#cf-turn [data-cb="pick-act"]')) && !(await has('#cf-turn .cf-steps')) && !(await has('#cf-turn [data-cb="manual"]')), turnTxt);
  check('...and no "play it for them" note any more', !/play it for them/.test(turnTxt));
  check('...the turn card offers "Skip Brienne Ashford\'s turn" (secondary), not "End"', /Skip Brienne Ashford's turn/.test(await text('#cf-turn [data-cb="skip"]')) && await has('#cf-turn [data-cb="skip"].btn-secondary') && !(await has('#cf-turn [data-cb="next"]')));
  check('...the bar too: "Skip Brienne Ashford\'s turn" instead of "Next turn"', /Skip Brienne Ashford's turn/.test(await text('.cf-bar [data-cb="skip"]')) && !(await has('.cf-bar [data-cb="next"]')));
  await openPanel(f['Brienne Ashford']);
  check('...the DM keeps quick hit points and conditions for the player\'s character', await has(`#cf-inspect [data-cb="qdmg"][data-id="${f['Brienne Ashford']}"]`) && await has(`#cf-inspect [data-cb="addcond"][data-id="${f['Brienne Ashford']}"]`));
  await openPanel(f['Tobias Vell']);
  check('"Act now" is hidden for another player\'s character', !(await has(`#cf-inspect [data-cb="act-as"][data-id="${f['Tobias Vell']}"]`)) && await has(`#cf-inspect [data-cb="qdmg"][data-id="${f['Tobias Vell']}"]`));
  await openPanel(f['Goblin Warrior']);
  check('"Act now" stays for a monster', await has(`#cf-inspect [data-cb="act-as"][data-id="${f['Goblin Warrior']}"]`));
  await tap('#cf-inspect [data-cb="inspect-close"]');
  await page.screenshot({ path: `${SHOTS}/turns-dm-player-turn-1440-dark.png`, fullPage: true });
  check('DM on a player\'s turn 390: no sideways scroll', (await shot('turns-dm-player-turn-390-dark', 390, 860)) <= 0);
  await page.setViewportSize({ width: 1440, height: 900 });
  await go('p2');
  await page.waitForSelector('.cf-turn.is-waiting', { timeout: 8000 }).catch(() => {});
  check('Online, another player while it isn\'t their turn: no actions, no "End my turn"', !(await has('[data-cb="pick-act"]')) && !(await has('[data-cb="end-my-turn"]')) && !(await has('[data-cb="my-death-roll"]')) && /Your character/i.test(await text('.cf-turn')));
  await page.screenshot({ path: `${SHOTS}/turns-player-other-turn-1440-dark.png`, fullPage: true });
  check('Player, someone else\'s turn 390: no sideways scroll', (await shot('turns-player-other-turn-390-dark', 390, 860)) <= 0);
  await page.setViewportSize({ width: 1440, height: 900 });
  await go('p1');
  await page.waitForSelector('[data-cb="end-my-turn"]', { timeout: 8000 }).catch(() => {}); // the turn card can draw a moment after the page
  check('Online, player: their own actions and "End my turn"', await has('.cf-turn [data-cb="pick-act"]:not([disabled])') && await has('[data-cb="end-my-turn"]'));
  await page.screenshot({ path: `${SHOTS}/turns-player-own-turn-1440-dark.png`, fullPage: true });
  check('Player, own turn 390: no sideways scroll', (await shot('turns-player-own-turn-390-dark', 390, 860)) <= 0);
  await page.setViewportSize({ width: 1440, height: 900 });
  await go('p1');
  await tap('[data-cb="end-my-turn"]', 600);
  await go('dm&dmplan=dungeon-master');
  await sleep(600);
  check('"End my turn" is applied by the DM\'s screen', (await enc()).turnId === f['Goblin Warrior'] && /Brienne Ashford's turn ends/.test(await logText()), await logText());
  // A monster's turn: the DM plays it as before.
  check('Online, DM, a monster\'s turn: the action steps and "Next turn" are back', await has('#cf-turn [data-cb="pick-act"]:not([disabled])') && await has('.cf-bar [data-cb="next"].btn-primary') && !(await has('[data-cb="skip"]')));
  const act = await page.$eval('#cf-turn .cf-act.is-attack:not([disabled])', (b) => b.dataset.action);
  await tap(`#cf-turn [data-cb="pick-act"][data-action="${act}"]`);
  await aim(f['Brienne Ashford']);
  check('Online, DM: digital dice come first ("Roll & apply"), the dice boxes are one click away', await has('#cf-turn [data-cb="doit"].btn-primary') && !(await has('#cf-d20')));
  await page.screenshot({ path: `${SHOTS}/turns-dm-monster-turn-1440-dark.png`, fullPage: true });
  await tap('#cf-turn [data-cb="flow-cancel"]').catch(() => {});
  check('DM on a monster\'s turn 390: no sideways scroll', (await shot('turns-dm-monster-turn-390-dark', 390, 860)) <= 0);
  await page.setViewportSize({ width: 1440, height: 900 });
  await go('dm&dmplan=dungeon-master');
  await next(500);
  check('Next turn: Tobias Vell (another player) is up', (await enc()).turnId === f['Tobias Vell']);
  // Skipping a stalled player's turn asks first; N asks too.
  await page.mouse.click(5, 5).catch(() => {});
  await page.keyboard.press('n'); await sleep(400);
  check('N on a player\'s turn asks "Skip Tobias Vell\'s turn?" instead of ending it', /Skip Tobias Vell's turn\?/.test(await text('dialog[open]')) && (await enc()).turnId === f['Tobias Vell'], await text('dialog[open]'));
  await page.keyboard.press('Escape'); await sleep(400);
  check('Cancel (Escape) keeps the turn', !(await has('dialog[open]')) && (await enc()).turnId === f['Tobias Vell']);
  await tap('#cf-turn [data-cb="skip"]', 400);
  check('"Skip" asks first', /Skip Tobias Vell's turn\?/.test(await text('dialog[open]')));
  await confirmIfAsked();
  check('Confirmed: the turn passes on and the log says the DM skipped it', (await enc()).turnId === f['Brienne Ashford'] && /The Dungeon Master skips Tobias Vell's turn/.test(await logText()), await logText());
  // Light theme: the DM on a player's turn, and that player on their own turn.
  await go('dm&dmplan=dungeon-master&theme=light');
  await page.screenshot({ path: `${SHOTS}/turns-dm-player-turn-1440-light.png`, fullPage: true });
  check('DM on a player\'s turn (light) 390: no sideways scroll', (await shot('turns-dm-player-turn-390-light', 390, 860)) <= 0);
  await page.setViewportSize({ width: 1440, height: 900 });
  await go('p1&theme=light');
  await page.screenshot({ path: `${SHOTS}/turns-player-own-turn-1440-light.png`, fullPage: true });
  check('Player, own turn (light) 390: no sideways scroll', (await shot('turns-player-own-turn-390-light', 390, 860)) <= 0);
  await page.setViewportSize({ width: 1440, height: 900 });
  await go('p2&theme=light');
  await page.screenshot({ path: `${SHOTS}/turns-player-other-turn-1440-light.png`, fullPage: true });
  check('Player, someone else\'s turn (light) 390: no sideways scroll', (await shot('turns-player-other-turn-390-light', 390, 860)) <= 0);
  await page.setViewportSize({ width: 1440, height: 900 });
  // Table mode is unchanged: the DM types in what the player rolled.
  await go('dm&dmplan=dungeon-master');
  await tap('.cf-settings [data-cb="playmode"][data-mode="table"]');
  check('At the table, a player\'s turn shows the action steps to the DM again, with "Next turn"', await has('#cf-turn [data-cb="pick-act"]:not([disabled])') && await has('.cf-bar [data-cb="next"]') && !(await has('[data-cb="skip"]')));
  await tap('.cf-settings [data-cb="playmode"][data-mode="online"]');
});

// ---- Meeting in the Fog: the Combat drawer follows the same rule ---------------------------------------------------------
await run('meeting combat drawer (online turns)', async () => {
  // Brienne's turn, online (left so by the block above).
  await go('dm&media=test&dmplan=dungeon-master', 'feed');
  await page.waitForSelector('[data-fog="start"]:not([disabled])', { timeout: 8000 });
  await page.click('[data-fog="start"]');
  await page.waitForFunction(() => window.FogCampaign.meeting.state().status === 'connected', { timeout: 8000 });
  await sleep(400);
  await page.evaluate(() => { location.hash = '#combat'; }); await sleep(1200);
  if (await has('[data-mf="minimize"]')) { await page.click('[data-mf="minimize"]').catch(() => {}); await sleep(200); }
  await page.click('.mp-bar-btn[data-mp="combat"]'); await sleep(1200);
  const b = await enc();
  const cur = b.combatants.find((c) => c.id === b.turnId);
  check('Drawer: on a player\'s online turn the DM sees "Skip <Name>\'s turn" (no "Next turn") and the waiting line', cur && cur.kind === 'pc' && new RegExp(`Skip ${cur.name}'s turn`).test(await text('#mp-panel-combat [data-mpc="next"]')) && /is playing their turn from their own screen/.test(await text('#mp-panel-combat')), JSON.stringify([cur && cur.name, await text('#mp-panel-combat .mp-cb-foot')]));
  check('Drawer: quick damage and healing stay', await has('#mp-panel-combat [data-mpc="dmg"]') && await has('#mp-panel-combat [data-mpc="heal"]'));
  await page.screenshot({ path: `${SHOTS}/turns-drawer-player-turn-1440-dark.png` });
  await page.setViewportSize({ width: 390, height: 860 }); await sleep(500);
  await page.screenshot({ path: `${SHOTS}/turns-drawer-player-turn-390-dark.png` });
  await page.setViewportSize({ width: 1440, height: 900 }); await sleep(300);
  await page.click('#mp-panel-combat [data-mpc="next"]'); await sleep(400);
  check('Drawer: Skip asks first', new RegExp(`Skip ${cur.name}'s turn\\?`).test(await text('dialog[open]')));
  await page.keyboard.press('Escape'); await sleep(300);
  check('Drawer: cancel keeps the turn', (await enc()).turnId === cur.id);
  await page.click('#mp-panel-combat [data-mpc="next"]'); await sleep(400);
  await confirmIfAsked(); await sleep(600);
  const a = await enc();
  check('Drawer: confirmed, the turn passes on and the log says so', a.turnId !== cur.id && new RegExp(`The Dungeon Master skips ${cur.name}'s turn`).test(a.log.map((l) => l.text).join(' | ')));
  const now = a.combatants.find((c) => c.id === a.turnId);
  check('Drawer: on a monster\'s turn it is "Next turn" again', now.kind !== 'pc' ? /Next turn/.test(await text('#mp-panel-combat [data-mpc="next"]')) : true, now.name);
  await page.screenshot({ path: `${SHOTS}/turns-drawer-monster-turn-1440-dark.png` });
  await page.evaluate(() => window.FogCampaign.meeting.leave && window.FogCampaign.meeting.leave()).catch(() => {});
});

// ---- the setup checklist, the empty page and the Map button --------------------------------------------------------------
/** A 12 × 8 map without tokens; shown to players only when asked. */
const addMap = (show) => page.evaluate(async ([A, show]) => {
  const c = document.createElement('canvas'); c.width = 240; c.height = 160; const g = c.getContext('2d'); g.fillStyle = '#3a3026'; g.fillRect(0, 0, 240, 160);
  const blob = await new Promise((res) => c.toBlob(res, 'image/jpeg'));
  const up = await FogCampaignData.uploadMapImage(A, new File([blob], 'm.jpg', { type: 'image/jpeg' }));
  const s = await FogCampaignData.saveMap(A, { key: 'crypt', title: 'The flooded crypt', imagePath: up.path, grid: { cols: 12, rows: 8 }, tokens: [], hidden: [], playersMove: true }, null);
  if (show) await FogCampaignData.showMap(A, s.id);
}, [A, show]);
const openDock = async (sel) => { if (!(await has('#cf-mapdock'))) await tap(sel, 500); };
await run('setup checklist and the Map button', async () => {
  await page.evaluate(() => localStorage.setItem('fog_combat_map_open', '0'));
  await go('dm&reset=1&dmplan=dungeon-master');
  check('Empty Combat (DM): an H3, one line and one primary, "Set up an encounter" (the Encounter Builder beside it)', /No encounter yet/.test(await text('.cw-empty-lg h3')) && (await page.$$('.cw-empty-lg .btn-primary')).length === 1 && await has('.cw-empty-lg .btn-primary[data-cb="new"]') && await has('.cw-empty-lg a[href="#encounterBuilder"]'));
  await go('p1');
  check('Empty Combat (player): its own line and no button', /No fight right now/.test(await text('.cw-empty-lg h3')) && !(await has('.cw-empty-lg .btn')));
  await go('dm&dmplan=dungeon-master');
  await tap('[data-cb="new"]', 400);
  const titles = await page.$$eval('.cf-checklist > .cf-cstep .cf-cstep-title', (l) => l.map((x) => x.textContent));
  check('Setup is one numbered checklist: Party, Monsters, How you play, Initiative (no Map step without a map)', titles.length === 4 && /Party/.test(titles[0]) && /Monsters/.test(titles[1]) && /How you play/.test(titles[2]) && /Initiative/.test(titles[3]), JSON.stringify(titles));
  const states = await page.$$eval('.cf-cstate', (l) => l.map((x) => x.innerText));
  check('Every step says its state in words', states.length === 4 && states.every((t) => /^(Done|Needs attention|Optional)/.test(t)), JSON.stringify(states));
  check('Nobody yet: Start is disabled, with the reason next to it', await page.$eval('[data-cb="start"]', (b) => b.disabled) && /at least two/.test(await text('#cf-setup-why')));
  check('Step 2 leads to the Encounter Builder', await has('.cf-checklist a[href="#encounterBuilder"]'));
  check('Step 3 explains At the table / Online in one sentence, beside who plays the monsters', /At the table you type the real dice/.test(await text('.cf-checklist')) && await has('.cf-checklist [data-cb="mode"]'));
  await tap('[data-cb="party-toggle"]', 300);
  check('Party: a toggle puts that character in the fight, and the step says so', (await enc()).combatants.filter((c) => c.kind === 'pc').length === 1 && /Done\s*·\s*1 of 2 characters/.test(await text('.cf-cstep:nth-child(1) .cf-cstate')), await text('.cf-cstep:nth-child(1) .cf-cstate'));
  await tap('[data-cb="party-toggle"][aria-pressed="true"]', 300);
  check('...and takes them out again', (await enc()).combatants.filter((c) => c.kind === 'pc').length === 0);
  await addParty();
  await addMonster('goblin warrior', 2);
  check('Monsters: grouped by stat block with a count ("2 × Goblin Warrior")', /2 ×/.test(await text('.cf-group')) && /Goblin Warrior/.test(await text('.cf-group')));
  await tap('.cf-group [data-cb="group-more"]', 300);
  check('"+" adds one more, numbered after the others', !!(await who('Goblin Warrior 3')));
  await tap('.cf-group [data-cb="group-less"]', 300);
  check('"−" takes one away', !(await who('Goblin Warrior 3')) && (await enc()).combatants.filter((c) => c.kind === 'monster').length === 2);
  const sum = await text('#cf-setup-sum');
  check('The summary line: characters vs monsters · how you play · initiative', /2 characters vs 2 monsters · At the table · 2 initiatives missing/.test(sum), sum);
  check('Initiative: the characters still missing are named, in words', /Missing:.*Brienne Ashford.*Tobias Vell/.test(await text('.cf-miss-line')) && /Needs attention/.test(await text('.cf-cstep:nth-child(4) .cf-cstate')));
  check('Start stays enabled and says what it will do', !(await page.$eval('[data-cb="start"]', (b) => b.disabled)) && /Start offers to roll it/.test(await text('#cf-setup-why')));
  await tap('[data-cb="rollmissing"]', 400);
  check('"Roll for everyone missing" gives everybody initiative; the summary says ready', (await enc()).combatants.every((c) => c.initiative != null) && /initiative ready/.test(await text('#cf-setup-sum')) && /Done/.test(await text('.cf-cstep:nth-child(4) .cf-cstate')));
  check('One crimson primary in the setup (Start combat)', (await page.$$('.cf-setup .btn-primary')).length === 1);
  check('No map in the campaign: no Map step, no Map button', !(await has('[data-cb="map-toggle"]')) && (await page.$$('.cf-cstep')).length === 4);

  await addMap(false);
  await go('dm&dmplan=dungeon-master');
  check('DM, a map that isn\'t shown: step 5 "Map" with a secondary "Map" button and its icon', (await page.$$('.cf-cstep')).length === 5 && /Map/.test(await text('.cf-checklist [data-cb="map-toggle"].btn-secondary')) && await has('.cf-checklist [data-cb="map-toggle"] svg'));
  await openDock('.cf-checklist [data-cb="map-toggle"]');
  check('The panel opens that map, says it isn\'t shown and offers "Show to players"', /The flooded crypt/.test(await text('.cf-mapdock')) && /Not shown to players/.test(await text('.cf-mapdock')) && await has('.cf-mapdock [data-cb="map-show"]'));
  await go('p1');
  check('Player, no map shown: no Map button', !(await has('[data-cb="map-toggle"]')));
  await go('dm&dmplan=dungeon-master');
  await openDock('.cf-checklist [data-cb="map-toggle"]');
  await tap('.cf-mapdock [data-cb="map-sync"]', 900);
  let st = await page.evaluate(() => __mock.state());
  check('"Add tokens" puts every creature of the fight on the map', st.maps[0].tokens.length + ((st.mapHidden || {})[st.maps[0].id] || []).length === 4, JSON.stringify(st.maps[0].tokens.length));
  const g1 = await who('Goblin Warrior 1');
  const tid = st.maps[0].tokens.find((t) => t.combatantId === g1.id).id;
  await dragToken(tid, 1, 6);
  check('Setup: the DM moves a token freely (no movement limit before Start)', JSON.stringify(await tokenAt(tid)) === '[1,6]', JSON.stringify(await tokenAt(tid)));
  await tap('.cf-mapdock [data-cb="map-show"]', 900);
  st = await page.evaluate(() => __mock.state());
  check('"Show to players" shows it to everyone', st.mapView[A] === st.maps[0].id && /Shown to players/.test(await text('.cf-mapdock')));
  await go('p1');
  check('Player, setup, a map shown: the Map button is in the bar', await has('.cf-bar [data-cb="map-toggle"]'));
  await go('dm&dmplan=dungeon-master');
  await tap('[data-cb="start"]', 600); await confirmIfAsked();
  check('Fight: the Map button is in the bar and in the turn card', await has('.cf-bar [data-cb="map-toggle"]') && await has('#cf-turn [data-cb="map-toggle"]'));
  await tap('.cf-bar [data-cb="end"]', 300); await confirmIfAsked();
  check('The result screen: no Map button and no map panel', (await enc()).status === 'ended' && !(await has('[data-cb="map-toggle"]')) && !(await has('#cf-mapdock')));
  await page.evaluate(() => localStorage.setItem('fog_combat_map_open', '0'));
});

// ---- the floating map and the speed limit ------------------------------------------------------------------------------
await run('map and movement', async () => {
  const f = await freshFight({ monsters: [['goblin warrior', 1]], order: { 'Goblin Warrior': 20, 'Brienne Ashford': 15, 'Tobias Vell': 10 }, mode: 'online' });
  check('No shared map: no Map button', !(await has('[data-cb="map-toggle"]')));
  await shareMap(true);
  await go('dm&dmplan=dungeon-master');
  await tap('.cf-bar [data-cb="map-toggle"]', 500);
  check('Shared map: the Map button opens the floating map with the feet left', await has('#cf-mapdock') && /Goblin Warrior has 30 ft left of 30 ft/.test(await text('.cf-moveline')), await text('.cf-moveline'));
  const gid = 't_' + f['Goblin Warrior'];
  await dragToken(gid, 8, 3);
  check('DM moves the goblin 2 squares: 10 ft counted', JSON.stringify(await tokenAt(gid)) === '[8,3]' && (await enc()).turn.moved === 10, JSON.stringify([await tokenAt(gid), (await enc()).turn]));
  await dragToken(gid, 0, 3);
  check('A longer move is stopped at the speed (30 ft in all)', JSON.stringify(await tokenAt(gid)) === '[4,3]' && (await enc()).turn.moved === 30 && /0 ft left/.test(await text('.cf-moveline')), JSON.stringify([await tokenAt(gid), (await text('.cf-moveline'))]));
  const bid = 't_' + f['Brienne Ashford'];
  await dragToken(bid, 2, 1);
  check('The DM can move any token (not counted against the goblin)', JSON.stringify(await tokenAt(bid)) === '[2,1]' && (await enc()).turn.moved === 30);
  await tap('[data-cb="pick-act"][data-action*="scimitar"]');
  await aim(f['Tobias Vell']);
  await tap('[data-cb="doit"]', 4500);
  check('Action used and no feet left: the turn passes by itself', (await enc()).turnId === f['Brienne Ashford'], await logText());
  await page.screenshot({ path: `${SHOTS}/table-map-dm-1440.png` });
  await go('p2');
  if (!(await has('#cf-mapdock'))) await tap('.cf-bar [data-cb="map-toggle"]', 500);
  check('Player, not their turn: the map is visible but no token can be moved', await has('#cf-mapdock') && (await page.$$('.cf-mapdock .mp-token.is-movable')).length === 0);
  await go('p1');
  if (!(await has('#cf-mapdock'))) await tap('.cf-bar [data-cb="map-toggle"]', 500);
  const movable = await page.$$eval('.cf-mapdock .mp-token.is-movable', (l) => l.map((e) => e.dataset.token));
  check('Player, their turn: only their own token can be moved', JSON.stringify(movable) === JSON.stringify([bid]), JSON.stringify(movable));
  await dragToken(bid, 11, 1);
  check('Player: the move stops at their speed (30 ft = 6 squares from where the turn started)', JSON.stringify(await tokenAt(bid)) === '[8,1]' && /0 ft left/.test(await text('.cf-moveline')), JSON.stringify([await tokenAt(bid), await text('.cf-moveline')]));
  await page.screenshot({ path: `${SHOTS}/table-map-player-1440.png` });
  check('Map open (player) 390: no sideways scroll', (await (async () => { await page.setViewportSize({ width: 390, height: 860 }); await sleep(500); await page.screenshot({ path: `${SHOTS}/table-map-player-390.png` }); return overflow(); })()) <= 0);
  await page.setViewportSize({ width: 1440, height: 900 }); await sleep(300);
  await tap('.cf-mapdock [data-cb="map-toggle"]', 300);
  check('The map closes with its own toggle', !(await has('#cf-mapdock')));
  // a map that doesn't let players move
  await go('dm&dmplan=dungeon-master');
  await page.evaluate(async (A) => { const r = await FogCampaignData.getMaps(A, true); const m = r.maps[0]; await FogCampaignData.saveMap(A, Object.assign({}, m, { playersMove: false }), m.version || null); }, A).catch(() => {});
  await go('p1');
  if (!(await has('#cf-mapdock'))) await tap('.cf-bar [data-cb="map-toggle"]', 500);
  const stillMovable = (await page.$$('.cf-mapdock .mp-token.is-movable')).length;
  const pm = await page.evaluate(() => __mock.state().maps[0].playersMove);
  check('When the map doesn\'t let players move, the player can\'t drag their token', pm === false && stillMovable === 0, JSON.stringify([pm, stillMovable]));
});

await run('Encounters → Combat (2024 rules)', async () => {
  await go('dm&dmplan=warlord', 'encounterBuilder');
  await page.waitForSelector('.eb-monster-row', { timeout: 15000 });
  const tiers = await page.$$eval('.eb-budget-tier', (l) => l.map((x) => x.innerText));
  check('Encounters: a 2024 campaign shows the Low / Moderate / High budgets and says which rules it uses', tiers.length === 3 && /^Low/.test(tiers[0]) && /High/.test(tiers[2]) && /2024 rules/.test(await text('.eb-rules')), JSON.stringify(tiers));
  await tap('.eb-monster-row');
  // Every monster's stat block, from the catalog and from the encounter (owner, 2026-12-06).
  check('Encounter Builder: every catalog monster has its own "Stats" button beside the row (not inside it)', (await page.$$('.eb-monster-item')).length > 0 && (await page.$$('.eb-monster-item > .eb-row-stats')).length === (await page.$$('.eb-monster-item')).length && !(await has('.eb-monster-row .eb-row-stats')));
  check('Encounter Builder: the encounter\'s monsters have "Stats" too', await has('.eb-built-row [data-eb-stats]'));
  const firstStats = await page.$eval('.eb-monster-item .eb-row-stats', (b) => b.dataset.ebStats);
  const firstName = await page.$eval('.eb-monster-item .eb-row-name', (b) => b.textContent);
  await page.focus('.eb-monster-item .eb-row-stats');
  await page.keyboard.press('Enter'); await sleep(500);
  check('Encounter Builder: Enter on "Stats" opens that monster\'s full stat block', (await text('dialog[open] .cmp-head h2')) === firstName && await has('dialog[open] .compendium-page .cmp-abilities'), await text('dialog[open] .cmp-head h2'));
  check('Encounter Builder: the stat block is styled (its stylesheet is loaded) and focus is in the dialog', await has('link[href$="Dashboard/compendium.css"]') && await page.evaluate(() => !!document.activeElement.closest('dialog[open]')));
  await page.screenshot({ path: `${SHOTS}/eb-statblock-1440-dark.png` });
  await page.keyboard.press('Escape'); await sleep(300);
  check('Encounter Builder: Escape closes it and focus returns to "Stats"', !(await has('dialog[open]')) && await page.evaluate((id) => document.activeElement && document.activeElement.getAttribute('data-eb-stats') === id, firstStats));
  await tap('.eb-built-row [data-eb-stats]', 500);
  check('Encounter Builder: "Stats" in the encounter opens the stat block; Close closes it', await has('dialog[open] .cmp-head') && await (async () => { await tap('dialog[open] [data-dialog-close]'); return !(await has('dialog[open]')); })());
  for (const [theme, w, h] of [['dark', 390, 860], ['light', 1440, 900], ['light', 390, 860]]) {
    await page.setViewportSize({ width: w, height: h });
    await go(`dm&dmplan=warlord${theme === 'light' ? '&theme=light' : ''}`, 'encounterBuilder');
    await page.waitForSelector('.eb-row-stats', { timeout: 15000 });
    await tap('.eb-monster-item .eb-row-stats', 600);
    check(`Encounter Builder stat block (${theme}) ${w}: opens without sideways scroll`, await has('dialog[open] .cmp-head') && (await overflow()) <= 0);
    await page.screenshot({ path: `${SHOTS}/eb-statblock-${w}-${theme}.png` });
    await page.keyboard.press('Escape'); await sleep(200);
    if (w === 390) await page.screenshot({ path: `${SHOTS}/eb-list-${w}-${theme}.png`, fullPage: true });
  }
  await page.setViewportSize({ width: 1440, height: 900 });
  await go('dm&dmplan=warlord', 'encounterBuilder');
  await page.waitForSelector('.eb-monster-row', { timeout: 15000 });
  await tap('.eb-monster-row');
  await tap('[data-eb="to-combat"]', 1500);
  check('Encounters: Add to Combat works from this page and links to Combat', await has('.eb-sent a[href="#combat"]'), await text('.eb-encounter'));
});

await run('Bestiary still loads the combat scripts', async () => {
  await go('dm&dmplan=warlord', 'bestiary');
  check('Bestiary renders', await has('#campaign-content .cw-page'));
});

const bad = res.filter((r) => r[0] === 'FAIL').length;
console.log('\nFAILS: ' + bad + ' / ' + res.length);
console.log('JS ERRORS:', errors);
await browser.close();
process.exit(bad || errors.length ? 1 : 0);
