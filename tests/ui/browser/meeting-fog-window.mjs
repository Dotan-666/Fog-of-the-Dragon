/** Browser test (see lib.mjs for setup): the Meeting in the Fog call window — move (drag, touch, keyboard), resize
 * (corner, keyboard, quick sizes), remembered place and size, reset, phone behaviour, and opening the call in its own tab
 * (hand-over, bring it back, closing that tab). Dark and Light screenshots at 1440 and 390. */
import { open, go, A, SHOTS, text } from './lib.mjs';
const { browser, page, errors } = await open({ w: 1440, h: 900 });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const res = [];
const check = (name, cond, extra = '') => res.push([cond ? 'PASS' : 'FAIL', name, cond ? '' : String(extra).slice(0, 300)]);
const run = async (name, fn) => { try { await fn(); } catch (e) { check(name + ' (crashed)', false, e.stack || e.message); } };
const q = (as, extra = '') => `as=${as}&c=${A}${extra}`;
const st = (p = page) => p.evaluate(() => window.FogCampaign.meeting.state());
const rect = (p = page) => p.$eval('#mf-panel', (e) => { const r = e.getBoundingClientRect(); return { x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height) }; });
const inView = (r, vw, vh) => r.x >= 0 && r.y >= 0 && r.x + r.w <= vw && r.y + r.h <= vh;
const visible = (sel, p = page) => p.$eval(sel, (e) => !e.hidden && getComputedStyle(e).display !== 'none' && e.getClientRects().length > 0).catch(() => false);

async function startCall(as, extra = '') {
  await go(page, q(as, '&media=test' + extra), 'feed');
  if (as === 'dm') {
    await page.waitForSelector('[data-fog="start"]:not([disabled]), [data-fog="join"]', { timeout: 8000 });
    await page.$eval('[data-fog="start"], [data-fog="join"]', (b) => b.click());
  } else {
    await page.waitForSelector('[data-fog="join"]', { timeout: 8000 });
    await page.$eval('[data-fog="join"]', (b) => b.click());
  }
  await page.waitForFunction(() => window.FogCampaign.meeting.state().status === 'connected', { timeout: 8000 });
  await sleep(300);
}

await run('move-and-resize', async () => {
  await page.goto(`${(process.env.BASE_URL || 'http://localhost:8123')}/tests/ui/campaign-harness.html?${q('dm', '&reset=1')}#overview`);
  await page.evaluate(() => localStorage.removeItem('fog_mf_window'));
  await startCall('dm', '&reset=1');
  check('Desktop: Move handle, resize corner, window menu and new-tab button are shown', await visible('.mf-move') && await visible('.mf-resize') && await visible('[data-mf="window"]') && await visible('[data-mf="popout"]'));
  const r0 = await rect();
  await page.screenshot({ path: SHOTS + '/fog-window-default-1440.png' });
  // drag by the title bar (mouse)
  const head = await page.$eval('.mf-head-text', (e) => { const r = e.getBoundingClientRect(); return { x: r.left + 40, y: r.top + 10 }; });
  await page.mouse.move(head.x, head.y); await page.mouse.down();
  await page.mouse.move(head.x - 150, head.y - 60, { steps: 8 }); await page.mouse.move(head.x - 300, head.y - 120, { steps: 8 }); await page.mouse.up();
  await sleep(150);
  const r1 = await rect();
  check('Drag by the title bar moves the window', Math.abs(r1.x - (r0.x - 300)) <= 3 && Math.abs(r1.y - (r0.y - 120)) <= 3 && r1.w === r0.w, JSON.stringify([r0, r1]));
  // drag far outside: stays in the viewport
  const h2 = await page.$eval('.mf-head-text', (e) => { const r = e.getBoundingClientRect(); return { x: r.left + 40, y: r.top + 10 }; });
  await page.mouse.move(h2.x, h2.y); await page.mouse.down(); await page.mouse.move(h2.x - 2000, h2.y - 2000, { steps: 10 }); await page.mouse.up();
  await sleep(150);
  const r2 = await rect();
  check('Dragging past the edge keeps the window inside the viewport', r2.x === 0 && r2.y === 0 && inView(r2, 1440, 900), JSON.stringify(r2));
  // a click on a header button doesn't start a drag
  await page.$eval('[data-mf="window"]', (b) => b.click()); await sleep(100);
  check('Window menu opens from its button (no drag)', await visible('#mf-winmenu') && JSON.stringify(await rect()) === JSON.stringify(r2));
  check('Window menu: Small, Medium, Large, Full screen and Reset', /Small[\s\S]*Medium[\s\S]*Large[\s\S]*Full screen[\s\S]*Reset position and size/.test(await text(page, '#mf-winmenu')));
  await page.keyboard.press('Escape'); await sleep(100);
  check('Escape closes the window menu first (the call window stays open)', !(await visible('#mf-winmenu')) && !(await page.$eval('#mf-panel', (p) => p.hidden)));
  // keyboard move
  await page.focus('.mf-move');
  await page.keyboard.press('ArrowRight'); await page.keyboard.press('ArrowRight'); await page.keyboard.press('ArrowDown');
  await page.keyboard.down('Shift'); await page.keyboard.press('ArrowRight'); await page.keyboard.up('Shift');
  await sleep(100);
  const r3 = await rect();
  check('Keyboard: arrow keys on the Move handle move the window (Shift = bigger steps)', r3.x === r2.x + 120 && r3.y === r2.y + 20, JSON.stringify([r2, r3]));
  // resize with the corner (mouse)
  const c = await page.$eval('.mf-resize', (e) => { const r = e.getBoundingClientRect(); return { x: r.left + 10, y: r.top + 10 }; });
  await page.mouse.move(c.x, c.y); await page.mouse.down(); await page.mouse.move(c.x - 200, c.y - 100, { steps: 8 }); await page.mouse.up();
  await sleep(200);
  const r4 = await rect();
  check('Resize corner changes the size (position stays)', Math.abs(r4.w - (r3.w - 200)) <= 3 && Math.abs(r4.h - (r3.h - 100)) <= 3 && r4.x === r3.x && r4.y === r3.y, JSON.stringify([r3, r4]));
  // can't go below the minimum
  const c2 = await page.$eval('.mf-resize', (e) => { const r = e.getBoundingClientRect(); return { x: r.left + 10, y: r.top + 10 }; });
  await page.mouse.move(c2.x, c2.y); await page.mouse.down(); await page.mouse.move(c2.x - 2000, c2.y - 2000, { steps: 8 }); await page.mouse.up();
  await sleep(200);
  const r5 = await rect();
  const fits = await page.$eval('#mf-controls', (e) => e.scrollWidth <= e.clientWidth + 1 && [...e.children].every((b) => b.getBoundingClientRect().right <= e.getBoundingClientRect().right + 1));
  check('Minimum size (460 × 360) where the controls still fit', r5.w === 460 && r5.h === 360 && fits, JSON.stringify(r5));
  check('Small window: compact layout (icons only), People list goes under the video', await page.$eval('#mf-panel', (p) => p.classList.contains('is-compact') && p.classList.contains('is-narrow')));
  await page.$eval('[data-mf="people"]', (b) => b.click()); await sleep(150);
  const ppl = await page.$eval('#mf-people', (e) => { const r = e.getBoundingClientRect(); const g = document.querySelector('#mf-grid').getBoundingClientRect(); return r.top >= g.bottom - 1; });
  check('Small window: tiles and the People list reflow (stacked)', ppl);
  await page.screenshot({ path: SHOTS + '/fog-window-min-1440.png' });
  await page.$eval('[data-mf="people"]', (b) => b.click()); await sleep(100);
  // keyboard resize
  await page.focus('.mf-resize');
  await page.keyboard.press('ArrowRight'); await page.keyboard.press('ArrowDown'); await sleep(100);
  const r6 = await rect();
  check('Keyboard: arrow keys on the resize corner resize the window', r6.w === 480 && r6.h === 380, JSON.stringify(r6));
  // persistence across a reload
  await go(page, q('dm', '&media=test'), 'feed');
  await page.waitForSelector('[data-fog="open"], [data-fog="join"]', { timeout: 8000 });
  await page.$eval('[data-fog="open"], [data-fog="join"]', (b) => b.click());
  await page.waitForFunction(() => window.FogCampaign.meeting.state().status === 'connected' && !document.querySelector('#mf-panel').hidden, { timeout: 8000 });
  await sleep(200);
  const r7 = await rect();
  check('Place and size are remembered in this browser (after a reload)', JSON.stringify(r7) === JSON.stringify(r6), JSON.stringify([r6, r7]));
  // quick sizes
  const size = async (name) => { await page.$eval('[data-mf="window"]', (b) => b.click()); await page.$eval(`[data-mf="size"][data-size="${name}"]`, (b) => b.click()); await sleep(150); return rect(); };
  const sm = await size('small');
  check('Quick size Small (520 × 400), menu closes after choosing', sm.w === 520 && sm.h === 400 && !(await visible('#mf-winmenu')), JSON.stringify(sm));
  const md = await size('medium');
  check('Quick size Medium (980 × 680), kept inside the viewport', md.w === 980 && md.h === 680 && inView(md, 1440, 900), JSON.stringify(md));
  const lg = await size('large');
  check('Quick size Large', lg.w === 1400 && lg.h === 868 && inView(lg, 1440, 900), JSON.stringify(lg));
  const fl = await size('full');
  check('Full screen fills the browser window; Move and resize step aside', fl.x === 0 && fl.y === 0 && fl.w === 1440 && fl.h === 900 && !(await visible('.mf-resize')) && (await page.$eval('.mf-move', (b) => b.disabled)), JSON.stringify(fl));
  check('The chosen size is marked in the menu', await page.$eval('[data-size="full"]', (b) => b.getAttribute('aria-pressed') === 'true'));
  await page.screenshot({ path: SHOTS + '/fog-window-full-1440.png' });
  await page.$eval('[data-mf="window"]', (b) => b.click()); await page.$eval('[data-mf="win-reset"]', (b) => b.click()); await sleep(150);
  const rr = await rect();
  check('Reset position and size: back to the default (bottom right, medium)', JSON.stringify(rr) === JSON.stringify(r0) && (await page.evaluate(() => localStorage.getItem('fog_mf_window'))) === null, JSON.stringify([r0, rr]));
  // browser window shrinks: the window stays inside
  await size('large');
  await page.setViewport({ width: 1000, height: 700 }); await sleep(300);
  const rs = await rect();
  check('Smaller browser window: the call window is fitted inside it', inView(rs, 1000, 700), JSON.stringify(rs));
  await page.setViewport({ width: 1440, height: 900 }); await sleep(200);
  // touch drag
  await size('medium');
  const t0 = await rect();
  const th = await page.$eval('.mf-head-text', (e) => { const r = e.getBoundingClientRect(); return { x: r.left + 40, y: r.top + 10 }; });
  const cdp = await page.createCDPSession();
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: th.x, y: th.y }] });
  for (let i = 1; i <= 6; i++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: th.x + i * 20, y: th.y + i * 10 }] });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await sleep(200);
  const t1 = await rect();
  check('Touch: dragging the title bar moves the window', t1.x > t0.x + 60 && t1.y > t0.y + 30, JSON.stringify([t0, t1]));
  // the drawers and Clip That keep working with a moved window
  await page.$eval('.mp-bar [data-mp="music"]', (b) => b.click()); await sleep(800);
  check('Music drawer still opens beside the moved call window', await page.$eval('#mp-panel-music', (p) => p.classList.contains('is-open')));
  await page.$eval('.mp-panel-close[data-mp-close="music"]', (b) => b.click()); await sleep(400);
  check('Call still connected after moving and resizing (no reconnect)', (await st()).status === 'connected' && (await page.evaluate(() => window.__fogConnects)) === 1);
  await page.$eval('[data-mf="window"]', (b) => b.click()); await page.$eval('[data-mf="win-reset"]', (b) => b.click());
  await page.$eval('#mf-controls [data-mf="leave"]', (b) => b.click()); await sleep(300);
});

await run('phone', async () => {
  await page.setViewport({ width: 390, height: 800 }); await sleep(200);
  await page.evaluate(() => localStorage.setItem('fog_mf_window', JSON.stringify({ size: 'small', x: 300, y: 300, w: 520, h: 400 })));
  await startCall('dm');
  const r = await rect();
  check('Phone: the call fills the screen (a remembered desktop place is ignored)', r.x === 0 && r.y === 0 && r.w === 390 && r.h === 800, JSON.stringify(r));
  check('Phone: no Move handle, resize corner, window menu or new-tab button', !(await visible('.mf-move')) && !(await visible('.mf-resize')) && !(await visible('[data-mf="window"]')) && !(await visible('[data-mf="popout"]')));
  const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  check('Phone: no sideways scrolling', over <= 0, over);
  check('Phone: buttons without an icon keep their label (no empty buttons)', await page.$$eval('#mf-controls .mf-btn', (bs) => bs.every((b) => b.querySelector('svg') || b.innerText.trim().length > 0)));
  await page.screenshot({ path: SHOTS + '/fog-window-phone-390.png' });
  await go(page, q('dm', '&media=test&theme=light'), 'feed');
  await page.waitForSelector('[data-fog="open"], [data-fog="join"]', { timeout: 8000 });
  await page.$eval('[data-fog="open"], [data-fog="join"]', (b) => b.click());
  await page.waitForFunction(() => window.FogCampaign.meeting.state().status === 'connected', { timeout: 8000 }); await sleep(300);
  await page.screenshot({ path: SHOTS + '/fog-window-phone-390-light.png' });
  await page.$eval('#mf-controls [data-mf="leave"]', (b) => b.click()); await sleep(300);
  await page.setViewport({ width: 1440, height: 900 });
  await page.evaluate(() => localStorage.removeItem('fog_mf_window'));
});

await run('light-desktop', async () => {
  await startCall('dm', '&theme=light');
  await page.$eval('[data-mf="window"]', (b) => b.click()); await sleep(100);
  await page.screenshot({ path: SHOTS + '/fog-window-menu-1440-light.png' });
  await page.keyboard.press('Escape');
  check('Light theme: the call window renders with its window controls', await visible('.mf-move') && await visible('.mf-resize'));
  await page.$eval('#mf-controls [data-mf="leave"]', (b) => b.click()); await sleep(300);
});

await run('pop-out', async () => {
  await startCall('dm');
  await page.evaluate(() => window.__mock && window.__fogMock.remoteJoin('Pip'));
  const leaves0 = await page.evaluate(() => window.__fogLeaves || 0);
  const targetP = browser.waitForTarget((t) => /meeting=1/.test(t.url()), { timeout: 10000 });
  await page.$eval('[data-mf="popout"]', (b) => b.click());
  const target = await targetP;
  const pop = await target.page();
  const popErrors = [];
  pop.on('pageerror', (e) => popErrors.push(e.message));
  pop.on('console', (m) => { if (m.type() === 'error' && !/404|Failed to load resource/.test(m.text())) popErrors.push(m.text()); });
  await pop.setViewport({ width: 1440, height: 900 });
  check('New tab address: same page and campaign with meeting=1 and the room', new RegExp(`c=${A}`).test(pop.url()) && /meeting=1/.test(pop.url()) && /room=[\w-]+/.test(pop.url()) && !/#/.test(pop.url()), pop.url());
  await pop.waitForFunction(() => window.FogCampaign && window.FogCampaign.meeting && window.FogCampaign.meeting.state().status === 'connected', { timeout: 15000 });
  await sleep(500);
  const s1 = await st();
  check('Hand-over: the original tab left the call before the new tab joined (no double audio)', s1.status === 'elsewhere' && s1.mic === false && (await page.evaluate(() => window.__fogLeaves)) === leaves0 + 1, JSON.stringify(s1));
  check('Original tab: says the call is open in another tab, with Bring it back here', /open in another tab/.test(await text(page, '#mf-dock') + (await page.$eval('#mf-panel', (p) => p.hidden) ? '' : await text(page, '#mf-panel'))) && await page.$('[data-mf="bring-back"]').then(Boolean));
  const parts = await pop.evaluate(() => window.__fogMock.parts().filter((p) => p.status === 'joined'));
  check('Presence: one participant record, joined once (no duplicate)', parts.length === 1, JSON.stringify(parts));
  check('Pop-out tab: only the call, filling the tab; no sidebar or sections', await pop.evaluate(() => {
    const p = document.querySelector('#mf-panel').getBoundingClientRect();
    const hidden = (s) => { const e = document.querySelector(s); return !e || getComputedStyle(e).display === 'none'; };
    return p.width === innerWidth && p.height === innerHeight && hidden('.dashboard-sidebar') && hidden('.dashboard-header') && hidden('.cw-content-area') && !document.querySelector('#campaign-content .cw-page');
  }));
  check('Pop-out tab: no minimise, Move, resize, window menu or new-tab button', !(await pop.$('[data-mf="minimize"]')) && !(await visible('.mf-move', pop)) && !(await visible('.mf-resize', pop)) && !(await visible('[data-mf="window"]', pop)) && !(await visible('[data-mf="popout"]', pop)));
  check('Pop-out tab: title says Meeting in the Fog', /^Meeting in the Fog — /.test(await pop.title()), await pop.title());
  const barTop = await pop.$eval('.mp-bar [data-mp="combat"]', (b) => { const r = b.getBoundingClientRect(); const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return !!(hit && hit.closest('.mp-bar')); });
  const ctrlClear = await pop.evaluate(() => document.querySelector('.mp-bar').getBoundingClientRect().bottom <= document.querySelector('#mf-controls').getBoundingClientRect().top);
  check('Pop-out tab: the meeting tools bar is on top of the call and clear of its controls', barTop && ctrlClear);
  await pop.click('.mp-bar [data-mp="combat"]'); await sleep(1200);
  check('Pop-out tab: the Combat drawer opens (real click) and shows above the call', await pop.$eval('#mp-panel-combat', (p) => { const r = p.getBoundingClientRect(); const hit = document.elementFromPoint(r.left + 40, r.top + 30); return p.classList.contains('is-open') && !!(hit && hit.closest('.mp-panel')); }) && await pop.$eval('#mp-panel-combat', (p) => p.classList.contains('is-open')));
  await pop.keyboard.press('Escape'); await sleep(400);
  check('Pop-out tab: Escape closes the drawer, the call stays', !(await pop.$eval('#mp-panel-combat', (p) => p.classList.contains('is-open'))) && !(await pop.$eval('#mf-panel', (p) => p.hidden)));
  await pop.screenshot({ path: SHOTS + '/fog-popout-1440.png' });
  await pop.click('.mp-bar [data-mp="music"]'); await sleep(1200);
  await pop.screenshot({ path: SHOTS + '/fog-popout-music-1440.png' });
  check('Pop-out tab: the Music drawer opens', await pop.$eval('#mp-panel-music', (p) => p.classList.contains('is-open')));
  check('Pop-out tab: with a drawer open, Leave is still reachable', await pop.$eval('#mf-controls [data-mf="leave"]', (b) => { const r = b.getBoundingClientRect(); const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return !!(hit && hit.closest('[data-mf="leave"]')); }));
  await pop.keyboard.press('Escape'); await sleep(400);
  await page.bringToFront();
  await page.$eval('#mf-dock [data-mf="open"]', (b) => b.click()).catch(() => {});
  await sleep(200);
  await page.screenshot({ path: SHOTS + '/fog-elsewhere-1440.png' });
  check('Original tab (call elsewhere): no head count, says "In another tab"', /In another tab\s*$/.test(await text(page, '.mf-sub')), await text(page, '.mf-sub'));
  await go(page, q('dm', '&media=test'), 'feed'); // a reloaded (or newly opened) campaign tab learns where the call is
  await page.waitForFunction(() => window.FogCampaign.meeting.state().status === 'elsewhere', { timeout: 5000 }).catch(() => {});
  check('A newly loaded campaign tab knows the call is in another tab (campaign bar and Feed card)', (await st()).status === 'elsewhere' && /another tab/.test(await text(page, '#cw-cbar-live')));
  await page.waitForFunction(() => /Bring it back here/.test(document.querySelector('#fd-fog').innerText), { timeout: 5000 }).catch(() => {});
  check('Feed card: "Open in another tab" with Bring it back here (no plain Join)', /Open in another tab/.test(await text(page, '#fd-fog')) && !!(await page.$('[data-fog="bring-back"]')));
  // bring it back
  await page.$eval('#mf-dock [data-mf="bring-back"]', (b) => b.click());
  await page.waitForFunction(() => window.FogCampaign.meeting.state().status === 'connected', { timeout: 10000 });
  await sleep(500);
  const popClosed = pop.isClosed();
  const popState = popClosed ? 'closed' : (await st(pop)).status;
  check('Bring it back here: the call is here again and the pop-out let go (and closed itself)', (await st()).status === 'connected' && (popClosed || popState === 'elsewhere'), popState);
  const parts2 = await page.evaluate(() => window.__fogMock.parts().filter((p) => p.status === 'joined'));
  check('Presence after bringing it back: still one joined record', parts2.length === 1, JSON.stringify(parts2));
  if (!popClosed) await pop.close();
  // pop out again, then close the pop-out tab
  const targetP2 = browser.waitForTarget((t) => /meeting=1/.test(t.url()), { timeout: 10000 });
  await page.$eval('[data-mf="popout"]', (b) => b.click());
  const pop2 = await (await targetP2).page();
  await pop2.waitForFunction(() => window.FogCampaign && window.FogCampaign.meeting && window.FogCampaign.meeting.state().status === 'connected', { timeout: 15000 });
  await sleep(300);
  check('Second pop-out: hand-over again', (await st()).status === 'elsewhere');
  await pop2.close({ runBeforeUnload: false });
  await page.waitForFunction(() => window.FogCampaign.meeting.state().status === 'disconnected', { timeout: 5000 }).catch(() => {});
  const s3 = await st();
  check('Closing the pop-out tab: the original says so and offers Rejoin (no automatic join)', s3.status === 'disconnected' && /tab with the call was closed/.test(s3.notice) && (await visible('#mf-dock [data-mf="rejoin"]') || await visible('#mf-panel [data-mf="rejoin"]')), JSON.stringify(s3));
  const parts3 = await page.evaluate(() => window.__fogMock.parts().filter((p) => p.status === 'joined'));
  check('Closing the pop-out tab records the leave (nobody shown as joined)', parts3.length === 0, JSON.stringify(parts3));
  await page.screenshot({ path: SHOTS + '/fog-popout-closed-1440.png' });
  await page.$eval('#mf-panel [data-mf="minimize"]', (b) => b.click()).catch(() => {}); await sleep(150);
  check('Minimised after the pop-out was closed: the dock says "Not connected" with Rejoin', /Not connected/.test(await text(page, '#mf-dock')) && await visible('#mf-dock [data-mf="rejoin"]'));
  await page.$eval('#mf-dock [data-mf="rejoin"]', (b) => b.click());
  await page.waitForFunction(() => window.FogCampaign.meeting.state().status === 'connected', { timeout: 8000 });
  check('Rejoin here after the pop-out was closed', (await st()).status === 'connected');
  // the pop-out's own Leave tells the original
  const targetP3 = browser.waitForTarget((t) => /meeting=1/.test(t.url()), { timeout: 10000 });
  await page.$eval('[data-mf="popout"]', (b) => b.click());
  const pop3 = await (await targetP3).page();
  await pop3.waitForFunction(() => window.FogCampaign && window.FogCampaign.meeting && window.FogCampaign.meeting.state().status === 'connected', { timeout: 15000 });
  await sleep(300);
  await pop3.$eval('#mf-controls [data-mf="leave"]', (b) => b.click()); await sleep(500);
  check('Leave in the pop-out: the original tab goes back to "not in the call" (no stale "another tab")', (await st()).status === 'idle' && !(await visible('#mf-dock')));
  check('Pop-out after Leave: Rejoin and Close this tab', !!(await pop3.$('#mf-controls [data-mf="rejoin"]')) && !!(await pop3.$('#mf-controls [data-mf="close-tab"]')));
  await pop3.close();
  check('Pop-out tab: no JS errors', popErrors.length === 0, popErrors.join(' | '));
});

// ---- Every call feature in the pop-out tab (real clicks, so a covered or dead button fails), as the DM and a player ----
const onTop = (p, sel) => p.$eval(sel, (e) => { const r = e.getBoundingClientRect(); if (!r.width) return false; const h = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return !!(h && (h === e || e.contains(h))); }).catch(() => false);
async function popOutFrom(as) {
  await startCall(as);
  const tp = browser.waitForTarget((t) => /meeting=1/.test(t.url()), { timeout: 10000 });
  await page.click('[data-mf="popout"]');
  const pop = await (await tp).page();
  const errs = [];
  pop.on('pageerror', (e) => errs.push(e.message));
  pop.on('console', (m) => { if (m.type() === 'error' && !/404|Failed to load resource/.test(m.text())) errs.push(m.text()); });
  await pop.setViewport({ width: 1440, height: 900 });
  await pop.waitForFunction(() => window.FogCampaign && window.FogCampaign.meeting && window.FogCampaign.meeting.state().status === 'connected', { timeout: 15000 });
  await sleep(600);
  return { pop, errs };
}
/** Clicks something that opens a campaign section from the pop-out: it must open the campaign (not the call) in a tab. */
async function opensSection(pop, sel, hash) {
  const tp = browser.waitForTarget((t) => t.url().includes('#' + hash) && !/meeting=1/.test(t.url()), { timeout: 8000 }).catch(() => null);
  await pop.click(sel);
  const t = await tp;
  const ok = !!t && /[?&]c=/.test(t.url());
  if (t) { const p = await t.page(); if (p) await p.close(); }
  await pop.bringToFront();
  return ok && (await pop.evaluate(() => location.hash)) === '';
}
const tool = async (pop, k) => { await pop.click(`.mp-bar [data-mp="${k}"]`); await sleep(1500); return pop.$eval(`#mp-panel-${k}`, (p) => p.classList.contains('is-open')).catch(() => false); };
const closeTool = async (pop, k) => { if (await pop.$eval(`#mp-panel-${k}`, (p) => p.classList.contains('is-open')).catch(() => false)) { await pop.click(`.mp-bar [data-mp="${k}"]`); await sleep(400); } };

await run('pop-out features (DM)', async () => {
  const { pop, errs } = await popOutFrom('dm');
  const P = 'Pop-out DM: ';
  const ctl = await pop.$$eval('#mf-controls [data-mf]', (xs) => xs.map((x) => x.getAttribute('data-mf')));
  check(P + 'every call control is there (microphone, camera, devices, people, share music, volume, Clip That, Listen, close room, leave)', ['mic', 'cam', 'devices', 'people', 'share-music', 'music-volume', 'clip-that', 'listen', 'close-room', 'leave'].every((k) => ctl.includes(k)), ctl.join(','));
  let reach = true;
  for (const k of ['mic', 'cam', 'devices', 'people', 'clip-that', 'listen', 'close-room', 'leave']) reach = reach && await onTop(pop, `#mf-controls [data-mf="${k}"]`);
  check(P + 'each control can be clicked (nothing covers it)', reach);
  await pop.click('#mf-controls [data-mf="mic"]'); await sleep(200);
  const micOff = (await st(pop)).mic === false;
  await pop.click('#mf-controls [data-mf="mic"]'); await sleep(200);
  check(P + 'microphone mute and unmute', micOff && (await st(pop)).mic === true);
  await pop.click('#mf-controls [data-mf="cam"]'); await sleep(300);
  check(P + 'camera on shows my picture', (await st(pop)).cam === true && await pop.$eval('.mf-tile.is-local', (t) => t.classList.contains('has-video')));
  await pop.click('#mf-controls [data-mf="cam"]'); await sleep(200);
  await pop.click('#mf-controls [data-mf="devices"]'); await sleep(300);
  await pop.select('[data-mf-device="audioinput"]', 'audioinput-2'); await sleep(200);
  check(P + 'devices: choose another microphone', (await pop.evaluate(() => window.__fogDevice)) === 'audioinput:audioinput-2');
  await pop.click('#mf-controls [data-mf="people"]'); await sleep(200);
  check(P + 'people list', await pop.$eval('#mf-people', (e) => !e.hidden && /In the call \(1\)/.test(e.innerText)));
  await pop.keyboard.press('Escape'); await sleep(200);
  // Listen (Clip That's speech to text) — in the call's controls, since the Clip That dock steps aside for the call
  // (headless Chrome refuses the microphone: listening starts, then stops with the reason, exactly as in a normal tab)
  await pop.click('#mf-controls [data-mf="listen"]');
  const lOn = await pop.evaluate(() => window.FogSpeechCapture.wanted());
  await sleep(800);
  const lWhy = await pop.evaluate(() => window.FogSpeechCapture.wanted() || /microphone/i.test((document.querySelector('.cw-notices') || {}).innerText || ''));
  check(P + 'Listen starts from the call (it was unreachable: the Clip That dock hides behind a call that can\'t be minimised), and says why when the microphone is refused', lOn && lWhy);
  if (await pop.evaluate(() => window.FogSpeechCapture.wanted())) { await pop.click('#mf-controls [data-mf="listen"]'); await sleep(300); }
  check(P + 'Listen is off again, and its button says so', !(await pop.evaluate(() => window.FogSpeechCapture.wanted())) && await pop.$eval('#mf-controls [data-mf="listen"]', (b) => b.getAttribute('aria-pressed') === 'false'));
  // Clip That
  const mem0 = await pop.evaluate(() => (__mock.state().memories || []).length);
  await pop.click('#mf-controls [data-mf="clip-that"]'); await sleep(1200);
  check(P + 'Clip That opens its card above the call', await onTop(pop, '.ct-card'));
  await pop.type('.ct-card textarea', 'The goblin king laughed.'); await sleep(100);
  const saveBtn = await pop.$$('.ct-card button');
  for (const s of saveBtn) if ((await s.evaluate((x) => x.textContent.trim())) === 'Save') { await s.click(); break; }
  await sleep(900);
  check(P + 'Clip That saves a draft in the Logbook', (await pop.evaluate(() => (__mock.state().memories || []).length)) > mem0 && (await pop.evaluate(() => (__mock.state().memories || []).some((m) => m.status === 'draft' && /goblin king laughed/.test(m.title || '')))));
  await pop.keyboard.press('Escape'); await sleep(300);
  check(P + 'Escape closes the clip card, the call stays', await pop.$eval('.ct-card', (e) => e.hidden || getComputedStyle(e).display === 'none').catch(() => true) && !(await pop.$eval('#mf-panel', (p) => p.hidden)));
  // tools bar: what the DM gets
  check(P + 'tools bar: Combat, Music, Bestiary, Map', (await pop.$$eval('.mp-bar [data-mp]', (xs) => xs.map((x) => x.getAttribute('data-mp')).join(','))) === 'combat,music,bestiary,map');
  // Combat: an encounter running
  check(P + 'Combat drawer opens', await tool(pop, 'combat'));
  check(P + 'Combat with no fight: "Set up an encounter" opens the Combat page in the campaign tab (it did nothing: no sections here)', await opensSection(pop, '#mp-panel-combat [data-mpc="open"]', 'combat'));
  await pop.evaluate(async (A) => {
    const r = await FogCampaignData.getCombat(A, true);
    const e = FogCombatModel.newEncounter('Ambush at the ford');
    FogCombatModel.addCombatant(e, { kind: 'monster', name: 'Goblin Boss', initiative: 17, hpMax: 21, ac: 17 });
    FogCombatModel.addCombatant(e, { kind: 'monster', name: 'Goblin', initiative: 12, hpMax: 7, ac: 15 });
    FogCombatModel.start(e);
    await FogCampaignData.saveCombat(A, e, r && r.ok ? r.version : null);
  }, A);
  await closeTool(pop, 'combat');
  await tool(pop, 'combat'); await sleep(800);
  check(P + 'Combat drawer shows the running fight (round, turn order)', /Round 1/i.test(await text(pop, '#mp-panel-combat')) && /Goblin Boss/.test(await text(pop, '#mp-panel-combat')));
  const t0 = await pop.evaluate((A) => __mock.state().combats[A].state.turnId, A);
  await pop.click('#mp-panel-combat [data-mpc="next"]'); await sleep(900);
  if (await pop.$('dialog[open] [data-confirm-ok]')) { await pop.click('dialog[open] [data-confirm-ok]'); await sleep(600); }
  check(P + 'Combat: Next turn is saved', t0 !== (await pop.evaluate((A) => __mock.state().combats[A].state.turnId, A)));
  await pop.type('#mp-panel-combat input[type=number]', '3').catch(() => {});
  const hp0 = await pop.evaluate((A) => __mock.state().combats[A].state.combatants.map((c) => c.hp).join(), A);
  await pop.click('#mp-panel-combat [data-mpc="dmg"]').catch(() => {}); await sleep(800);
  check(P + 'Combat: quick damage is saved', hp0 !== (await pop.evaluate((A) => __mock.state().combats[A].state.combatants.map((c) => c.hp).join(), A)));
  check(P + 'Combat: "Open full Combat" opens the Combat page in the campaign tab', await opensSection(pop, '#mp-panel-combat [data-mpc="open"]', 'combat'));
  await closeTool(pop, 'combat');
  // Music: a playlist plays and is shared with the room
  await pop.evaluate(() => { const p = FogMusicStore.createPlaylist('Tavern'); FogMusicStore.addToPlaylist(p.playlist ? p.playlist.id : p.id, 'rec:battle-theme-a'); });
  check(P + 'Music drawer opens with the playlists', await tool(pop, 'music') && /Tavern/.test(await text(pop, '#mp-panel-music')));
  await pop.click('#mp-panel-music [data-mpm="scene"]'); await sleep(1500);
  const shared = await pop.evaluate(() => (window.__fogAudio || []).slice(-1)[0] || null);
  check(P + 'Music: a playlist plays and is shared with the room', await pop.evaluate(() => FogMusicPlayer.state().playing || /allow audio/i.test(FogMusicPlayer.state().error || '')) && !!shared && shared.ref === 'rec:battle-theme-a', JSON.stringify(shared));
  await pop.click('#mp-panel-music [data-mpm="stop"]').catch(() => {}); await sleep(300);
  check(P + 'Music: "Open full Music" opens the Music Studio in a new tab', await pop.$eval('#mp-panel-music a[href*="dashboard.html#music"]', (a) => a.target === '_blank'));
  await closeTool(pop, 'music');
  // Bestiary (it searched before its data had loaded: every search said "No monsters match")
  check(P + 'Bestiary drawer opens', await tool(pop, 'bestiary'));
  await pop.waitForFunction(() => { const i = document.querySelector('#mp-panel-bestiary [data-mp-search]'); return i && !i.disabled; }, { timeout: 10000 }).catch(() => {});
  await pop.type('#mp-panel-bestiary [data-mp-search]', 'goblin'); await sleep(500);
  check(P + 'Bestiary: a search finds monsters', (await pop.$$('#mp-panel-bestiary [data-mp-monster]')).length > 0, await text(pop, '#mp-panel-bestiary'));
  await pop.click('#mp-panel-bestiary [data-mp-monster]').catch(() => {}); await sleep(400);
  check(P + 'Bestiary: a monster\'s stat block opens', /Armor Class|AC/.test(await text(pop, '#mp-panel-bestiary')) && !!(await pop.$('#mp-panel-bestiary [data-mp-back]')));
  await closeTool(pop, 'bestiary');
  // Map
  check(P + 'Map drawer opens', await tool(pop, 'map'));
  check(P + 'Map: "Open Map Page" opens the Map in the campaign tab', await opensSection(pop, '#mp-panel-map [data-mp-go]', 'map'));
  await closeTool(pop, 'map');
  // notices, the Alt+C shortcut, the DM's Close room confirmation
  await pop.evaluate(() => window.FogCampaignUI.notice('Pop-out notice'));
  await sleep(150);
  check(P + 'notices show above the call', await onTop(pop, '.cw-notices .cw-notice:last-child'));
  check(P + 'notices sit clear of the side drawers (they covered the right drawer\'s buttons)', await pop.$eval('.cw-notices .cw-notice:last-child', (n) => { const r = n.getBoundingClientRect(); return r.left >= 420 && r.right <= innerWidth - 420; }));
  await pop.keyboard.down('Alt'); await pop.keyboard.press('c'); await pop.keyboard.up('Alt'); await sleep(900);
  check(P + 'Alt+C opens Clip That', await onTop(pop, '.ct-card'));
  await pop.keyboard.press('Escape'); await sleep(300);
  await pop.click('#mf-controls [data-mf="close-room"]'); await sleep(500);
  check(P + 'Close room asks first, above the call', await onTop(pop, 'dialog[open]'));
  await pop.click('dialog[open] [data-dialog-close]').catch(async () => { await pop.keyboard.press('Escape'); }); await sleep(300);
  check(P + 'Cancelling keeps the call', (await st(pop)).status === 'connected');
  await pop.screenshot({ path: SHOTS + '/fog-popout-features-dm-1440.png' });
  await pop.click('#mf-controls [data-mf="leave"]'); await sleep(500);
  await pop.close();
  check(P + 'no JS errors', errs.length === 0, errs.join(' | '));
});

await run('pop-out features (player)', async () => {
  const { pop, errs } = await popOutFrom('p1');
  const P = 'Pop-out player: ';
  const ctl = await pop.$$eval('#mf-controls [data-mf]', (xs) => xs.map((x) => x.getAttribute('data-mf')));
  check(P + 'call controls (microphone, camera, devices, people, hear the DM\'s music, volume, Clip That, Listen, leave); no DM controls', ['mic', 'cam', 'devices', 'people', 'hear-music', 'music-volume', 'clip-that', 'listen', 'leave'].every((k) => ctl.includes(k)) && !ctl.includes('close-room') && !ctl.includes('share-music'), ctl.join(','));
  check(P + 'tools bar: Combat, Music, Map (no Bestiary)', (await pop.$$eval('.mp-bar [data-mp]', (xs) => xs.map((x) => x.getAttribute('data-mp')).join(','))) === 'combat,music,map');
  check(P + 'Combat drawer: the public view of the running fight, read-only', await tool(pop, 'combat') && /Round/i.test(await text(pop, '#mp-panel-combat')) && !(await pop.$('#mp-panel-combat [data-mpc="next"]')) && !(await pop.$('#mp-panel-combat [data-mpc="dmg"]')));
  await closeTool(pop, 'combat');
  check(P + 'Music drawer: hear the DM\'s music and my volume', await tool(pop, 'music') && !!(await pop.$('#mp-panel-music [data-mpm-hear]')) && !!(await pop.$('#mp-panel-music [data-mpm-vol]')));
  await closeTool(pop, 'music');
  check(P + 'Map: "Open Map Page" opens the Map in the campaign tab', await tool(pop, 'map') && await opensSection(pop, '#mp-panel-map [data-mp-go]', 'map'));
  await closeTool(pop, 'map');
  await pop.click('#mf-controls [data-mf="listen"]');
  await sleep(800);
  // A refused microphone can switch Listen off before the first read, so "started, or said why" passes either way.
  check(P + 'Listen starts from the call (and says why when the microphone is refused)', await pop.evaluate(() => window.FogSpeechCapture.wanted() || /microphone/i.test((document.querySelector('.cw-notices') || {}).innerText || '')));
  if (await pop.evaluate(() => window.FogSpeechCapture.wanted())) { await pop.click('#mf-controls [data-mf="listen"]'); await sleep(300); }
  const msgs0 = await pop.evaluate((A) => __mock.state().messages.filter((m) => (m.campaignId || m.campaign_id) === A).length, A);
  await pop.click('#mf-controls [data-mf="clip-that"]'); await sleep(1000);
  await pop.type('.ct-card textarea', 'Pip found the hidden door.'); await sleep(100);
  for (const s of await pop.$$('.ct-card button')) if (/Send clip/.test(await s.evaluate((x) => x.textContent))) { await s.click(); break; }
  await sleep(900);
  check(P + 'Clip That sends the clip to the Feed', (await pop.evaluate((A) => __mock.state().messages.filter((m) => (m.campaignId || m.campaign_id) === A).length, A)) > msgs0);
  await pop.keyboard.press('Escape'); await sleep(300);
  await pop.screenshot({ path: SHOTS + '/fog-popout-features-player-1440.png' });
  await pop.click('#mf-controls [data-mf="leave"]'); await sleep(400);
  await pop.close();
  check(P + 'no JS errors', errs.length === 0, errs.join(' | '));
});

console.log(res.map((r) => r[0] + ' ' + r[1] + (r[2] ? '  → ' + r[2] : '')).join('\n'));
const bad = res.filter((r) => r[0] === 'FAIL').length;
console.log('\nFAILS: ' + bad + ' / ' + res.length);
console.log('JS ERRORS:', errors.filter((e) => !/404|Failed to load resource/.test(e)));
await browser.close();
process.exit(bad ? 1 : 0);
