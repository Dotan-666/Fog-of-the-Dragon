/**
 * Browser test (Playwright) for Combat at the table, on the campaign harness:
 *   - the plan split: the tracker is free; Foggy Assist needs Adventurer (dungeon-master), Full Auto needs Dungeon Master
 *     (fogger-of-the-dragons); locked modes stay visible with their plan and a link to the plans; no PRO tag on Combat.
 *   - quick hit points, Undo, keyboard shortcuts, death saving throws, massive damage, concentration checks, condition
 *     durations and rules, Reactions, Legendary Action uses, recharges, creatures joining mid-fight, stat blocks.
 *   - the players' view, Encounters → Combat (2024 budgets), the Bestiary route, phone width, Dark and Light.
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
const setInit = async (id, v) => { await page.fill(`#ini-${id}`, String(v)); await page.dispatchEvent(`#ini-${id}`, 'change'); await sleep(150); };
const addMonster = async (q, n = 1) => {
  await page.fill('#cb-search', q); await sleep(300);
  if (n > 1) await page.fill('[data-count]', String(n));
  await tap('[data-cb="addmonster"]');
};
const quick = async (id, amount, kind = 'qdmg') => { await page.fill(`[data-qhp="${id}"]`, String(amount)); await tap(`[data-cb="${kind}"][data-id="${id}"]`); };
const logText = async () => (await enc()).log.map((l) => l.text).join(' | '); // the whole log (Basic shows only the last lines)
const shot = async (name, w, h) => { await page.setViewportSize({ width: w, height: h }); await page.goto(page.url().replace(/([?&])reset=1&?/, '$1')); // reload at this width (without starting the harness over)
   await page.waitForSelector('#campaign-content .cw-page', { timeout: 20000 }); await sleep(1200); const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  if (over > 0) console.log(name, 'overflow by', over, await page.evaluate(() => { const W = document.documentElement.clientWidth; return [...document.querySelectorAll('body *')].filter((e) => e.getClientRects().length && e.getBoundingClientRect().right > W + 1).slice(0, 6).map((e) => e.tagName + '.' + String(e.className).slice(0, 40) + ' → ' + Math.round(e.getBoundingClientRect().right)); })); await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true }); return over; };

// ---------------------------------------------------------------------------------------------------------------------
await run('free plan: modes', async () => {
  await go('dm&reset=1&dmplan=warlord');
  const nav = await page.$$eval('.fod-nav-label', (l) => l.map((x) => [x.innerText, !!x.parentElement.querySelector('.nav-pro-tag')]));
  check('Sidebar: Combat and Encounters carry no PRO tag (the basic tracker is free)', nav.some(([n, p]) => n === 'Combat' && !p) && nav.some(([n, p]) => n === 'Encounters' && !p), JSON.stringify(nav));
  await tap('[data-cb="new"]');
  const modes = await page.$$eval('[data-cb="mode"]', (l) => l.map((b) => [b.dataset.mode, b.classList.contains('is-locked'), b.getAttribute('aria-pressed'), b.innerText.replace(/\s+/g, ' ')]));
  check('Free: Manual is on; Foggy Assist and Full Auto are visible, locked and tagged with their plan', JSON.stringify(modes) === JSON.stringify([['manual', false, 'true', 'Manual'], ['assist', true, 'false', 'Foggy Assist ADVENTURER'], ['auto', true, 'false', 'Full Auto DUNGEON MASTER']]) || (modes[0][2] === 'true' && modes[1][1] && modes[2][1] && /Adventurer/i.test(modes[1][3]) && /Dungeon Master/i.test(modes[2][3])), JSON.stringify(modes));
  await tap('[data-cb="mode"][data-mode="auto"]');
  const note = await text('.cw-locknote');
  const href = await page.$eval('.cw-locknote a', (a) => a.getAttribute('href')).catch(() => '');
  check('Free: a locked mode explains the plan it needs and links to the plans (never a dead control)', /Full Auto.*Dungeon Master/.test(note) && /upgrade/.test(href) && (await enc()).autoMode === undefined, note + ' ' + href);
  await tap('[data-cb="lock-close"]');
});

let ids = {};
await run('free plan: a full fight', async () => {
  await tap('[data-cb="addparty"]');
  await addMonster('goblin warrior', 2);
  await addMonster('red dragon wyrmling');
  const e0 = await enc();
  e0.combatants.forEach((c) => { ids[c.name] = c.id; });
  const order = [['Goblin Warrior 1', 20], ['Brienne Ashford', 17], ['Goblin Warrior 2', 15], ['Tobias Vell', 12], ['Red Dragon Wyrmling', 10]];
  for (const [n, v] of order) await setInit(ids[n], v);
  await tap('[data-cb="start"]', 500);
  check('Start: the first goblin acts', (await enc()).turnId === ids['Goblin Warrior 1']);

  // quick hit points + undo
  await quick(ids['Goblin Warrior 2'], 4);
  check('Quick damage on a card: 10 → 6', (await who('Goblin Warrior 2')).hp === 6);
  await quick(ids['Goblin Warrior 2'], 2, 'qheal');
  check('Quick heal: 6 → 8', (await who('Goblin Warrior 2')).hp === 8);
  await quick(ids['Goblin Warrior 2'], 5, 'qtemp');
  check('Temporary HP from the card', (await who('Goblin Warrior 2')).tempHp === 5);
  await tap('[data-cb="undo"]');
  check('Undo reverts the last change (the temporary HP)', (await who('Goblin Warrior 2')).tempHp === 0 && (await who('Goblin Warrior 2')).hp === 8);
  await page.fill(`[data-qhp="${ids['Goblin Warrior 2']}"]`, '3'); await page.press(`[data-qhp="${ids['Goblin Warrior 2']}"]`, 'Enter'); await sleep(300);
  check('Enter in the quick box deals damage', (await who('Goblin Warrior 2')).hp === 5);

  // keyboard shortcuts
  await page.click('.cw-page-title'); await page.keyboard.press('n'); await sleep(400);
  check('N moves to the next turn', (await enc()).turnId === ids['Brienne Ashford']);
  await page.keyboard.press('p'); await sleep(400);
  check('P goes back a turn', (await enc()).turnId === ids['Goblin Warrior 1']);
  await page.keyboard.press('u'); await sleep(400);
  check('U undoes (the move back)', (await enc()).turnId === ids['Brienne Ashford']);

  // condition with a duration, its rules text
  await page.selectOption(`[data-cb="addcond"][data-id="${ids['Goblin Warrior 2']}"]`, 'Prone'); await sleep(300);
  await tap(`.cw-row[data-id="${ids['Goblin Warrior 2']}"] [data-cb="cond-info"][data-name="Prone"]`);
  const dlg = await text('dialog.cw-dialog');
  check('Condition chip opens its rules text and the duration choices', /Restricted Movement|Prone condition/.test(dlg) && /How long it lasts/.test(dlg), dlg.slice(0, 200));
  await page.click('dialog.cw-dialog [data-dur="1"]'); await sleep(300);
  check('Duration set: the chip counts the rounds left', (await who('Goblin Warrior 2')).condTimers.Prone === 1 && /Prone\s*1/.test(await text(`.cw-row[data-id="${ids['Goblin Warrior 2']}"] .cw-row-conds`)));

  // Brienne drops to 0: Unconscious, death saves on her turn
  await quick(ids['Brienne Ashford'], 30);
  const b = await who('Brienne Ashford');
  check('A character at 0 HP falls Unconscious and starts Death Saving Throws (still in the order)', b.hp === 0 && b.conditions.includes('Unconscious') && b.deathSaves && !b.dead && (await enc()).turnId === ids['Brienne Ashford']);
  check('The stage shows the death save box for the dying character on their turn', await has('.cw-stage [data-cb="death-roll"]'));
  await page.fill('.cw-stage [data-cb="death-d20"]', '12'); await page.dispatchEvent('.cw-stage [data-cb="death-d20"]', 'change'); await sleep(300);
  check('Death save typed from the table: 12 is a success', (await who('Brienne Ashford')).deathSaves.s === 1 && /succeeds on a Death Saving Throw/.test(await logText()), JSON.stringify((await who('Brienne Ashford')).deathSaves));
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
  await tap(`[data-cb="select"][data-id="${ids['Goblin Warrior 1']}"]`);
  await page.fill('.cw-concform input[name="what"]', 'Hold Person'); await page.click('.cw-concform button[type="submit"]'); await sleep(300);
  await quick(ids['Goblin Warrior 1'], 4);
  const conc = await text('.cw-checks-card');
  check('Damage to a concentrating creature asks for a DC 10 Constitution save, with a roll button from its stat block', /DC 10/.test(conc) && /Hold Person/.test(conc) && await has('.cw-checks-card [data-cb="check-roll"]'), conc);
  await tap('.cw-checks-card [data-outcome="lost"]');
  check('Lost: concentration ends and is logged', !(await who('Goblin Warrior 1')).concentration && /loses Concentration on Hold Person/.test(await logText()));

  // reaction
  await page.click(`.cw-row[data-id="${ids['Goblin Warrior 1']}"] .cw-more summary`); await sleep(200);
  await tap(`.cw-row[data-id="${ids['Goblin Warrior 1']}"] .cw-row-more [data-cb="reaction"]`);
  check('Reaction marked used shows on the card', (await who('Goblin Warrior 1')).reactionUsed === true && /Reaction used/.test(await text(`.cw-row[data-id="${ids['Goblin Warrior 1']}"]`)));

  // the Prone with 1 round ends at the end of Goblin 2's turn; reactions come back at the start of a turn
  for (let i = 0; i < 6 && (await enc()).turnId !== ids['Goblin Warrior 2']; i++) await tap('[data-cb="next"]', 350);
  check('Goblin 2 still Prone during its turn', (await who('Goblin Warrior 2')).conditions.includes('Prone'));
  await tap('[data-cb="next"]', 350);
  check('A 1-round condition ends at the end of that creature\'s turn', !(await who('Goblin Warrior 2')).conditions.includes('Prone') && /Prone condition ends/.test(await logText()));

  // recharge: the wyrmling breathes, the button says Spent, and at the start of its next turn it rolls to recharge
  for (let i = 0; i < 6 && (await enc()).turnId !== ids['Red Dragon Wyrmling']; i++) await tap('[data-cb="next"]', 350);
  await tap('.cw-act [data-cb="act"][data-action*="fire-breath"]');
  await page.check(`[data-cb="target"][value="${ids['Brienne Ashford']}"]`); await sleep(250);
  await page.fill(`[data-cb="save"][data-target="${ids['Brienne Ashford']}"]`, '5'); await page.dispatchEvent(`[data-cb="save"][data-target="${ids['Brienne Ashford']}"]`, 'change'); await sleep(250);
  await page.fill('[data-cb="dmgtotal"]', '2'); await page.dispatchEvent('[data-cb="dmgtotal"]', 'change'); await sleep(250);
  await tap('[data-cb="apply"]', 400);
  check('A Recharge ability is marked Spent after use', /Spent/.test(await text('.cw-act')) && !!(await enc()).recharge);
  for (let i = 0; i < 7 && !((await enc()).turnId === ids['Red Dragon Wyrmling'] && (await enc()).round >= 3); i++) await tap('[data-cb="next"]', 350);
  check('At the start of its turn the recharge is rolled and logged', /Fire Breath.*(recharges|doesn.t recharge)/.test(await logText()));

  // reinforcements and stat blocks
  await page.click('.cw-addmid > summary'); await sleep(200);
  await addMonster('goblin warrior');
  const g3 = await who('Goblin Warrior 3');
  check('A creature added mid-fight rolls initiative and joins the order', g3 && g3.initiative != null && /Goblin Warrior 3 joins the fight/.test(await logText()));
  await tap(`.cw-row[data-id="${ids['Goblin Warrior 1']}"] [data-cb="statblock"]`);
  check('A monster\'s name opens its stat block without leaving the fight', /Goblin Warrior/.test(await text('dialog.cw-dialog .cmp-head')) && await has('dialog.cw-dialog a[href^="#bestiary/monster/"]'));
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
  for (let i = 0; i < 6 && (await enc()).turnId !== ids['Red Dragon Wyrmling']; i++) await tap('[data-cb="next"]', 350);
  await sleep(2500);
  check('Free: the Full Auto choice is explained and monster turns stay manual', /needs the Dungeon Master plan/.test(await text('.cw-encbanner')) && !(await has('.cw-autorun')) && !(await enc()).log.slice(logLen).some((l) => /🤖/.test(l.text)));
});

await run('Adventurer plan: Foggy Assist, not Full Auto', async () => {
  await go('dm&dmplan=dungeon-master');
  const locked = await page.$$eval('[data-cb="mode"]', (l) => l.filter((b) => b.classList.contains('is-locked')).map((b) => b.dataset.mode));
  check('Adventurer: only Full Auto is locked', JSON.stringify(locked) === '["auto"]', JSON.stringify(locked));
  await tap('[data-cb="mode"][data-mode="assist"]');
  check('Adventurer: Foggy Assist can be chosen', (await enc()).autoMode === 'assist' && /Monster turns: Foggy Assist/.test(JSON.stringify((await enc()).log)));
});

await run('Dungeon Master plan: Full Auto plays a monster turn', async () => {
  await go('dm&dmplan=fogger-of-the-dragons');
  const locked = await page.$$eval('[data-cb="mode"].is-locked', (l) => l.length);
  check('Dungeon Master: no mode is locked', locked === 0);
  await tap('[data-cb="mode"][data-mode="auto"]');
  for (let i = 0; i < 8; i++) { const e = await enc(); const c = e.combatants.find((x) => x.id === e.turnId); if (c && c.kind !== 'pc') break; await tap('[data-cb="next"]', 350); }
  await sleep(6000);
  check('Full Auto: Foggy played the monster\'s turn and it is logged as Foggy', /🤖/.test(JSON.stringify((await enc()).log)) && await has('.cw-log li.is-auto'));
  check('DM plan (light) 1440 renders without sideways scroll', (await (async () => { await go('dm&dmplan=fogger-of-the-dragons&theme=light'); return shot('table-dm-1440-light', 1440, 900); })()) <= 0);
  check('DM plan (light) 390 renders without sideways scroll', (await shot('table-dm-390-light', 390, 860)) <= 0);
  await page.setViewportSize({ width: 1440, height: 900 });
});

await run('legendary actions', async () => {
  await go('dm&dmplan=fogger-of-the-dragons');
  await tap('[data-cb="mode"][data-mode="manual"]');
  await page.click('.cw-addmid > summary'); await sleep(200);
  await addMonster('adult red dragon');
  const d = await who('Adult Red Dragon');
  check('A legendary monster gets its Legendary Action uses from the stat block (3)', d && d.legendary && d.legendary.max === 3, JSON.stringify(d && d.legendary));
  await tap(`[data-cb="select"][data-id="${d.id}"]`);
  check('Its card and actions panel show the uses left', /Legendary[\s\S]*3\/3/.test(await text(`.cw-row[data-id="${d.id}"]`)) && /Legendary[\s\S]*3\/3/.test(await text('.cw-act')) && /3 of 3 uses left/.test(await page.$eval('.cw-act', (e) => e.textContent)));
  const btn = await page.$('.cw-act .cw-act-group:has(h4:text("Legendary")) [data-cb="act"]');
  if (btn) {
    await btn.click(); await sleep(300);
    const target = await page.$eval('[data-cb="target"]', (e) => e.value);
    await page.check(`[data-cb="target"][value="${target}"]`); await sleep(250);
    if (await has('[data-cb="d20"]')) { await page.fill('[data-cb="d20"]', '15'); await page.dispatchEvent('[data-cb="d20"]', 'change'); await sleep(250); }
    for (const s of await page.$$('[data-cb="save"]')) { await s.fill('5'); await s.dispatchEvent('change'); await sleep(200); }
    if (await has('[data-cb="dmgtotal"]')) { await page.fill('[data-cb="dmgtotal"]', '3'); await page.dispatchEvent('[data-cb="dmgtotal"]', 'change'); await sleep(250); }
    if (await has('[data-cb="hitsel"]')) { const hs = await page.$$('[data-cb="hitsel"]'); for (const h of hs) { await h.selectOption('1'); await sleep(150); } }
    await tap('[data-cb="apply"]', 400);
  } else {
    await tap('.cw-act-more summary'); await tap('.cw-act [data-cb="use-text"][data-action^="legendary:"]');
  }
  check('Using a Legendary Action spends a use and logs it', (await who('Adult Red Dragon')).legendary.left === 2 && /uses a Legendary Action/.test(await logText()), JSON.stringify((await who('Adult Red Dragon')).legendary));
});

await run('players', async () => {
  // put Brienne at 0 HP for the player view
  await page.evaluate(async (A) => { const r = await FogCampaignData.getCombat(A, true); const b = r.encounter.combatants.find((c) => c.name === 'Brienne Ashford'); FogCombatModel.damage(r.encounter, b.id, 99); FogCombatModel.toggleCondition(r.encounter, b.id, 'Prone'); await FogCampaignData.saveCombat(A, r.encounter, r.version); }, A);
  await go('p1');
  const mine = await text(`#cb-row-${ids['Brienne Ashford']}`);
  check('Player: sees their own death saves', /Death saves/.test(mine), mine);
  check('Player: no DM controls (no quick HP, no modes, no undo)', !(await has('[data-qhp]')) && !(await has('[data-cb="mode"]')) && !(await has('[data-cb="undo"]')));
  await tap(`#cb-row-${ids['Brienne Ashford']} [data-cb="cond-info"][data-name="Prone"]`);
  const dlg = await text('dialog.cw-dialog');
  check('Player: a condition opens its rules text (read only)', /Prone/.test(dlg) && !/How long it lasts/.test(dlg));
  await page.click('dialog.cw-dialog [data-dialog-close]'); await sleep(200);
  check('Player (dark) 390: no sideways scroll', (await shot('table-player-390-dark', 390, 860)) <= 0);
  await go('p1&theme=light');
  check('Player (light) 1440: no sideways scroll', (await shot('table-player-1440-light', 1440, 900)) <= 0);
  await page.setViewportSize({ width: 1440, height: 900 });
});

await run('Encounters → Combat (2024 rules)', async () => {
  await go('dm&dmplan=warlord', 'encounterBuilder');
  await page.waitForSelector('.eb-monster-row', { timeout: 15000 });
  const tiers = await page.$$eval('.eb-budget-tier', (l) => l.map((x) => x.innerText));
  check('Encounters: a 2024 campaign shows the Low / Moderate / High budgets and says which rules it uses', tiers.length === 3 && /^Low/.test(tiers[0]) && /High/.test(tiers[2]) && /2024 rules/.test(await text('.eb-rules')), JSON.stringify(tiers));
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
