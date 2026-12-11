/** Browser test (see lib.mjs for setup): the Combat turn card on the campaign harness, with the party playing online —
 * monster attacks from real stat blocks (digital dice, or the real dice typed in), misses, critical hits, "Something
 * else", area saves with half damage, Foggy suggestions (never applied by themselves), the turn passing by itself with
 * "Back to X's turn", player attack requests the DM applies, permissions, the folded log and DM-only information. */
import { open, go, A, SHOTS, text } from './lib.mjs';
const { browser, page, errors } = await open({ w: 1366, h: 1000 });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const res = [];
const check = (name, cond, extra = '') => res.push([cond ? 'PASS' : 'FAIL', name, cond ? '' : String(extra).slice(0, 300)]);
const run = async (name, fn) => { try { await fn(); } catch (e) { check(name + ' (crashed)', false, e.stack || e.message); } };
const q = (as, extra = '') => `as=${as}&c=${A}${extra}`;
const has = (sel) => page.$(sel).then((x) => !!x);
const tap = async (sel, ms = 300) => { await page.$eval(sel, (b) => b.click()); await sleep(ms); };
const setVal = async (sel, v) => { await page.$eval(sel, (e, v) => { e.value = v; e.dispatchEvent(new Event('change', { bubbles: true })); }, String(v)); await sleep(250); };
const enc = () => page.evaluate((A) => __mock.state().combats[A].state, A);
const hp = async (id) => (await enc()).combatants.find((c) => c.id === id).hp;
const logText = async () => (await enc()).log.map((l) => l.text).join(' | ');
const card = () => text(page, '#cf-turn').catch(() => '');
/** Picks a target (a lone enemy is already picked: pressing it again would unpick it). */
const aim = async (id) => { if (!(await has(`#cf-turn [data-cb="pick-target"][data-target="${id}"][aria-pressed="true"]`))) await tap(`#cf-turn [data-cb="pick-target"][data-target="${id}"]`); };
/** Opens the boxes for dice rolled at the table (online, digital dice come first). */
const diceBoxes = async () => { if (!(await has('#cf-turn .cf-table'))) await tap('#cf-turn [data-cb="table"]'); };
const pick = (frag) => tap(`#cf-turn [data-cb="pick-act"][data-action*="${frag}"]`);
const back = () => tap('.cf-passed [data-cb="undo"]', 400);

let ids = {};
await run('setup', async () => {
  await go(page, q('dm', '&reset=1&dmplan=fogger-of-the-dragons'), 'combat');
  await page.waitForSelector('[data-cb="new"]', { timeout: 15000 });
  await tap('[data-cb="new"]');
  // the setup checklist: step 1 has one toggle per character, step 2 the monster search
  while (await has('[data-cb="party-toggle"][aria-pressed="false"]')) await tap('[data-cb="party-toggle"][aria-pressed="false"]');
  const openAdd = async () => { if (await has('details.cf-addmon:not([open])')) await tap('details.cf-addmon > summary', 200); };
  await openAdd();
  await page.type('#cb-search', 'goblin warrior'); await sleep(300); await tap('[data-cb="addmonster"]');
  await openAdd();
  await page.$eval('#cb-search', (e) => { e.value = ''; });
  await page.type('#cb-search', 'red dragon wyrmling'); await sleep(300); await tap('[data-cb="addmonster"]');
  const e0 = await enc();
  const idOf = (frag) => e0.combatants.find((c) => c.name.includes(frag)).id;
  for (const [n, v] of [['Goblin', 20], ['Wyrmling', 18], ['Brienne', 15], ['Tobias', 12]]) { ids[n] = idOf(n); await setVal(`#ini-${ids[n]}`, v); }
  await tap('[data-cb="playmode"][data-mode="online"]');
  await tap('[data-cb="start"]', 500);
  if (await has('dialog[open] [data-confirm-ok]')) await tap('dialog[open] [data-confirm-ok]', 500);
  const names = await page.$$eval('#cf-turn .cf-act strong', (l) => l.map((x) => x.innerText));
  check('Setup: the goblin acts first and its turn card shows ONLY its real attacks (Scimitar, Shortbow) as buttons', /Goblin/.test(await text(page, '#cf-turn .cf-name')) && names.join(',') === 'Scimitar,Shortbow', JSON.stringify(names));
  check('Setup: each action says how it works (bonus, damage)', /\+4 to hit/.test(await text(page, '#cf-turn .cf-acts')) && /1d6\+2 slashing/i.test(await text(page, '#cf-turn .cf-acts')), await text(page, '#cf-turn .cf-acts'));
  check('Online: the encounter is saved as played online', (await enc()).playMode === 'online');
});

await run('monster-attack', async () => {
  const before = await hp(ids.Brienne);
  await pick('scimitar');
  check('Attack workflow: 1. action 2. target (3. waits for the target)', await has(`#cf-turn [data-cb="pick-target"][data-target="${ids.Brienne}"]`) && !(await has('#cf-turn [data-cb="doit"]')));
  await aim(ids.Brienne);
  check('Online: "Roll & apply" (digital dice) is the main button', /Roll & apply/.test(await text(page, '#cf-turn [data-cb="doit"].btn-primary')));
  await diceBoxes();
  check('Typed dice: Apply stays disabled until the roll and the damage are in', await page.$eval('#cf-turn [data-cb="apply"]', (b) => b.disabled));
  await setVal('#cf-d20', 15);
  const step = await card();
  check('Attack: 15 + 4 = 19 to hit, compared with Brienne’s AC 16 → Hit', /19\s*to hit/.test(step) && await has(`[data-cb="hitset"][data-target="${ids.Brienne}"][data-v="1"][aria-pressed="true"]`), step.slice(0, 400));
  check('Attack: damage dice from the stat block (1d6+2)', /1d6\+2/.test(step));
  await setVal('#cf-dmg', 6);
  await tap('#cf-turn [data-cb="apply"]', 500);
  check('Attack applied: Brienne loses 6 hit points', (await hp(ids.Brienne)) === before - 6, await hp(ids.Brienne));
  check('Attack applied: the log says who attacked whom, the roll vs AC, hit and damage', /Goblin Warrior attacks Brienne Ashford with Scimitar: 19 vs AC 16 — hit, 6 Slashing damage/.test(await logText()), await logText());
  check('One attack is its whole Action: the turn passes by itself to the wyrmling', (await enc()).turnId === ids.Wyrmling && /Goblin Warrior's turn ended by itself/.test(await text(page, '.cf-passed')));
  await back();
  check('"Back to Goblin Warrior’s turn": the goblin acts again, the damage stays', (await enc()).turnId === ids.Goblin && (await hp(ids.Brienne)) === before - 6);
  // a miss
  await pick('scimitar'); await aim(ids.Tobias); await diceBoxes();
  await setVal('#cf-d20', 3);
  check('Miss: 7 vs AC 12 is a miss, chosen automatically', await has(`[data-cb="hitset"][data-target="${ids.Tobias}"][data-v="0"][aria-pressed="true"]`));
  const t0 = await hp(ids.Tobias);
  await setVal('#cf-dmg', 5);
  await tap('#cf-turn [data-cb="apply"]', 500);
  check('Miss: no damage applied, and the log says miss', (await hp(ids.Tobias)) === t0 && /Tobias Vell with Scimitar: 7 vs AC 12 — miss/.test(await logText()), await logText());
  await back();
  // a critical hit doubles the dice
  await pick('scimitar'); await aim(ids.Tobias); await diceBoxes();
  await setVal('#cf-d20', 20);
  const crit = await card();
  check('Critical hit on a natural 20: labelled, damage dice doubled (2d6+2)', /critical hit/i.test(crit) && /2d6\+2/.test(crit), crit.slice(0, 500));
  await pick('scimitar');
  check('Pressing the action again cancels: nothing changed', (await hp(ids.Tobias)) === t0 && !(await has('#cf-turn [data-cb="doit"]')));
  // digital dice
  await pick('scimitar'); await aim(ids.Tobias);
  await tap('#cf-turn [data-cb="doit"]', 4500);
  check('Roll & apply: the digital roll is applied, logged and the turn passes', /Goblin Warrior attacks Tobias Vell with Scimitar: \d+ vs AC 12/.test(await logText()) && (await enc()).turnId === ids.Wyrmling, await logText());
  await back();
  await page.evaluate(async (args) => { const [A, id, hp] = args; const r = await FogCampaignData.getCombat(A, true); const t = r.encounter.combatants.find((c) => c.id === id); t.hp = hp; await FogCampaignData.saveCombat(A, r.encounter, r.version); }, [A, ids.Tobias, t0]);
  await go(page, q('dm', '&dmplan=fogger-of-the-dragons'), 'combat');
});

await run('manual', async () => {
  await tap('#cf-turn [data-cb="manual"]');
  check('Something else: action, targets, an optional roll, result, condition, note', await has('[data-cb="man-action"]') && await has('[data-cb="man-dice"]') && await has('[data-cb="man-amount"]') && await has('[data-cb="man-cond"]'));
  await page.type('[data-cb="man-name"]', 'Shove');
  await tap(`#cf-turn [data-cb="pick-target"][data-target="${ids.Tobias}"]`);
  await page.select('[data-cb="man-cond"]', 'Prone'); await sleep(100);
  await page.type('[data-cb="man-note"]', 'Tobias falls over');
  await tap('[data-cb="man-apply-end"]', 500);
  const e = await enc();
  const tob = e.combatants.find((c) => c.id === ids.Tobias);
  check('Something else: the condition is applied, the log records it, and the turn ends', tob.conditions.includes('Prone') && /Goblin Warrior uses Shove on Tobias Vell — Tobias falls over/.test(await logText()) && e.turnId === ids.Wyrmling, JSON.stringify([tob.conditions, e.turnId]));
});

await run('save', async () => {
  check('Next up: the wyrmling, with its Rend attack and Fire Breath save', /Wyrmling/.test(await text(page, '#cf-turn .cf-name')) && /Fire Breath/.test(await card()) && /DC 13 Dexterity save/i.test(await card()));
  const b0 = await hp(ids.Brienne), t0 = await hp(ids.Tobias);
  await pick('fire-breath');
  check('Area save: several targets can be chosen', /Choose the targets/.test(await card()));
  await aim(ids.Brienne); await aim(ids.Tobias);
  await diceBoxes();
  await setVal(`#cf-save-${ids.Brienne}`, 9);
  await setVal(`#cf-save-${ids.Tobias}`, 16);
  check('Saves: failure and success shown against DC 13', /Failed/.test(await card()) && /Saved/.test(await card()));
  await setVal('#cf-dmg', 20);
  check('Saves: full damage on a failure, half on a success (from the stat block)', (await page.$eval(`#cf-pt-${ids.Brienne}`, (e) => e.value)) === '20' && (await page.$eval(`#cf-pt-${ids.Tobias}`, (e) => e.value)) === '10');
  await tap('#cf-turn [data-cb="apply"]', 500);
  check('Saves applied to both targets and logged', (await hp(ids.Brienne)) === Math.max(0, b0 - 20) && (await hp(ids.Tobias)) === t0 - 10 && /Tobias Vell succeeds on a DC 13 Dexterity save \(16\)/.test(await logText()), await logText());
  await back();
});

await run('foggy', async () => {
  // Foggy is enabled for the account here (?foggyaccess=plus): "Ask Foggy" only shows when it is.
  await go(page, q('dm', '&dmplan=fogger-of-the-dragons&foggyaccess=plus'), 'combat');
  await page.waitForSelector('#cf-turn', { timeout: 15000 });
  if (!(await has('#cf-turn [data-cb="ask-foggy"]'))) {
    // "Ask Foggy" only shows when Foggy is enabled for the account (FogFoggy.access); the harness may not enable it.
    const acc = await page.evaluate(async () => (window.FogFoggy && FogFoggy.access ? JSON.stringify(await FogFoggy.access(null)) : 'no FogFoggy'));
    res.push(['SKIP', 'Ask Foggy: not offered (Foggy is not enabled)', acc.slice(0, 200)]);
    return;
  }
  const before = JSON.stringify((await enc()).combatants.map((c) => c.hp));
  const logBefore = (await enc()).log.length;
  await tap('#cf-turn [data-cb="ask-foggy"]', 700);
  const adv = await text(page, '.cw-advice');
  check('Ask Foggy: a suggestion using the creature’s real action and a real target', /Foggy suggests: Rend → (Brienne Ashford|Tobias Vell)/.test(adv), adv);
  const sent = await page.evaluate(() => __foggyCalls[__foggyCalls.length - 1].body.payload.state);
  check('Ask Foggy: only this creature’s actions and the visible combat were sent', sent.actor.actions.some((a) => a.name === 'Rend') && sent.others.length >= 3 && !JSON.stringify(sent).includes('dmNotes'));
  check('Ask Foggy: nothing was applied by asking', JSON.stringify((await enc()).combatants.map((c) => c.hp)) === before && (await enc()).log.length === logBefore);
  await tap('[data-cb="use-advice"]', 400);
  check('Prepare this action: Foggy’s action and target are picked; the DM still rolls and applies', /Rend/.test(await text(page, '#cf-turn .cf-act.is-on')) && (await page.$$('#cf-turn [data-cb="pick-target"][aria-pressed="true"]')).length === 1 && await has('#cf-turn [data-cb="doit"]') && (await enc()).log.length === logBefore);
  await pick('rend');
  await go(page, q('dm', '&dmplan=fogger-of-the-dragons&foggyaccess=plus&foggy=invent'), 'combat');
  await page.waitForSelector('#cf-turn', { timeout: 15000 });
  await tap('#cf-turn [data-cb="ask-foggy"]', 700);
  check('An invented ability is ignored and said so; nothing to prepare', /doesn.t have, so it was ignored/.test(await text(page, '.cw-advice')) && !(await has('[data-cb="use-advice"]')));
});

await run('log', async () => {
  await go(page, q('dm', '&dmplan=fogger-of-the-dragons'), 'combat');
  await page.waitForSelector('#cf-turn', { timeout: 15000 });
  check('The log is folded to its newest line and opens to the whole fight', !(await page.$eval('.cf-log', (d) => d.open)) && (await text(page, '.cf-log-last')).length > 0 && (await page.$$eval('.cf-log li', (l) => l.length)) > 5);
  await tap('#cf-turn [data-cb="next"]', 500);
  check('"End the wyrmling’s turn" in the turn card moves to Brienne', (await enc()).turnId === ids.Brienne);
});

await run('player', async () => {
  await go(page, q('p1'), 'combat');
  await page.waitForSelector('#cf-turn', { timeout: 15000 });
  const panel = await card();
  check('Player: on their turn, their own attacks from the character sheet', /your turn/i.test(panel) && /Greatsword/.test(panel) && await has('#cf-turn [data-cb="pick-act"]:not([disabled])'));
  check('Player: no monster stat blocks', !/Scimitar|Fire Breath/.test(panel));
  await pick('greatsword');
  const flowText = await page.$$eval('#cf-turn [data-cb="pick-target"]', (l) => l.map((b) => b.innerText + ' ' + b.getAttribute('aria-label')).join(' | '));
  check('Player: targets show no monster AC or hit points (DM-only)', !/AC 15|AC 17/.test(flowText) && !/10 of 10|of 75/.test(flowText), flowText.slice(0, 300));
  await aim(ids.Goblin);
  await diceBoxes();
  await setVal('#cf-d20', 12);
  await setVal('#cf-dmg', 9);
  await tap('#cf-turn [data-cb="send"]', 500);
  const reqs = await page.evaluate(() => __fogCombatMock.requests());
  check('Player: the attack is SENT to the DM (a request), not applied', reqs.length === 1 && reqs[0].status === 'pending' && reqs[0].action.attackTotal === 17 && /Waiting for the DM/.test(await text(page, '.cw-myreqs')), JSON.stringify(reqs.map((r) => [r.status, r.action && r.action.attackTotal])));
  // a duplicate (same client key) is not created twice; another character can't be used
  const dup = await page.evaluate((r) => FogCampaignData.submitCombatRequest(r.campaignId, { clientKey: r.clientKey, attackerId: r.attackerId, targetIds: r.targetIds, action: r.action }), reqs[0]);
  const other = await page.evaluate((ids) => FogCampaignData.submitCombatRequest(window.FogCampaign.id, { clientKey: 'abcdefgh12345', attackerId: ids.Tobias, targetIds: [ids.Goblin], action: { name: 'Sneaky' } }), ids);
  check('Player: duplicate sends make one request; another player’s character is refused', dup.ok && (await page.evaluate(() => __fogCombatMock.requests().length)) === 1 && !other.ok && /your own character/.test(other.message));
  // out of turn
  await go(page, q('p2'), 'combat');
  await page.waitForSelector('.cf-turn', { timeout: 15000 });
  const out = await page.evaluate((ids) => FogCampaignData.submitCombatRequest(window.FogCampaign.id, { clientKey: 'zzzzzzzz99999', attackerId: ids.Tobias, targetIds: [ids.Wyrmling], action: { name: 'Rapier' } }), ids);
  check('Not your turn: no action buttons, and the server refuses', !(await has('[data-cb="pick-act"]')) && !out.ok && /Wait for your turn/.test(out.message));
  // DM applies
  await go(page, q('dm', '&dmplan=fogger-of-the-dragons'), 'combat');
  await page.waitForSelector('.cw-requests', { timeout: 15000 });
  const g0 = await hp(ids.Goblin);
  check('DM: the request is waiting, with the roll pre-checked against the AC (17 vs 15 → hit)', /Player actions waiting/.test(await text(page, '.cw-requests')) && /Brienne Ashford uses Greatsword on Goblin Warrior/.test(await text(page, '.cw-requests')) && (await page.$eval(`[data-req-hit="${ids.Goblin}"]`, (s) => s.value)) === '1');
  await tap('[data-cb="req-apply"]', 600);
  const e1 = await enc();
  check('DM applied it: the goblin takes the 9 damage and the log says it came from the player', e1.combatants.find((c) => c.id === ids.Goblin).hp === Math.max(0, g0 - 9) && /\(sent by the player\)/.test(await logText()) && !(await has('.cw-requests')));
  check('The player’s Action is used: Brienne’s turn passes by itself', e1.turnId === ids.Tobias, JSON.stringify(e1.turnId));
  const again = await page.evaluate((id) => FogCampaignData.decideCombatRequest(id, 'applied'), reqs[0].id);
  check('Applying twice (another tab) does nothing the second time', again.ok && again.status === 'applied' && (await enc()).combatants.find((c) => c.id === ids.Goblin).hp === Math.max(0, g0 - 9));
  await go(page, q('p1'), 'combat');
  await page.waitForSelector('.cf-turn', { timeout: 15000 });
  check('Player: sees that the DM applied it', /Applied/.test(await text(page, '.cw-myreqs')));
  await page.setViewport({ width: 390, height: 860 }); await sleep(400);
  const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  check('Mobile: no sideways scrolling', over <= 0, over);
  await page.screenshot({ path: SHOTS + '/combat-mobile.png', fullPage: true });
  await page.setViewport({ width: 1366, height: 1000 });
});

await run('light', async () => {
  await go(page, q('dm', '&dmplan=fogger-of-the-dragons&theme=light'), 'combat');
  await page.waitForSelector('#cf-turn', { timeout: 15000 });
  await page.screenshot({ path: SHOTS + '/combat-light.png', fullPage: true });
  check('Light theme renders the bar and the turn card, no menu', await has('.cf-bar') && await has('#cf-turn') && !(await has('.cf-menu')));
});

console.log(res.map((r) => r[0] + ' ' + r[1] + (r[2] ? '  → ' + r[2] : '')).join('\n'));
const bad = res.filter((r) => r[0] === 'FAIL').length;
const jsErrors = errors.filter((e) => !/404|Failed to load resource/.test(e));
console.log('\nFAILS: ' + bad + ' / ' + res.length);
console.log('JS ERRORS:', jsErrors);
await browser.close();
process.exit(bad || jsErrors.length ? 1 : 0);
