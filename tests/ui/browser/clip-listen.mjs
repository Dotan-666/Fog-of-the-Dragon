/** Browser test (see lib.mjs for setup): Clip That listens only after it is pressed (owner decision D3, 2026-12-11).
 * A stand-in speech recognizer replaces the browser's (headless Chrome has no microphone), so the test sees exactly when
 * the microphone would be on. It covers: nothing listens on page load or when a call connects (even with the old "Listen"
 * preference stored), no Listen switch, the press turns listening on and shows a countdown and the words so far,
 * "Done" keeps what was said NEXT (not before), the microphone turns off after 30 s by itself, "Type instead" saves
 * nothing until the person does, and closing the card turns the microphone off.
 * Timers of 20 s and more run 30× faster here, so the 30-second window takes one second. */
import { open, go, A, SHOTS, text } from './lib.mjs';
const { browser, page, errors } = await open({ w: 1440, h: 900 });
await page.evaluateOnNewDocument(() => {
  const st = window.setTimeout.bind(window);
  window.setTimeout = (fn, ms, ...a) => st(fn, ms >= 20000 ? ms / 30 : ms, ...a);
  localStorage.setItem('fog_clip_listen', '1');   // the old "Listen" switch, left on: it must not start anything any more
  // The stand-in recognizer: records starts and stops; window.__say(text) is "someone speaks".
  window.__rec = { made: 0, started: 0, stopped: 0, live: null };
  class FakeRecognition {
    constructor() { window.__rec.made++; }
    start() { window.__rec.started++; window.__rec.live = this; setTimeout(() => this.onstart && this.onstart(), 10); }
    stop() { this.abort(); }
    abort() { if (window.__rec.live !== this) return; window.__rec.stopped++; window.__rec.live = null; setTimeout(() => this.onend && this.onend(), 10); }
  }
  window.SpeechRecognition = FakeRecognition;
  window.webkitSpeechRecognition = FakeRecognition;
  window.__say = (words, final = true) => {
    const r = window.__rec.live;
    if (!r || !r.onresult) return false;
    const res = [{ transcript: words }]; res.isFinal = final;
    r.onresult({ resultIndex: 0, results: [res] });
    return true;
  };
});
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const res = [];
const check = (name, cond, extra = '') => res.push([cond ? 'PASS' : 'FAIL', name, cond ? '' : String(extra).slice(0, 300)]);
const run = async (name, fn) => { try { await fn(); } catch (e) { check(name + ' (crashed)', false, e.stack || e.message); } };
const rec = () => page.evaluate(() => ({ ...window.__rec, live: !!window.__rec.live }));
const mems = () => page.evaluate(() => (__mock.state().memories || []).filter((m) => m.campaignId === '11111111-1111-4111-8111-111111111111'));

await run('nothing-before-the-press', async () => {
  await go(page, `as=dm&c=${A}&reset=1&media=test`, 'feed');
  await page.waitForSelector('.ct-dock .ct-clip', { timeout: 8000 });
  await sleep(400);
  check('Page load: the microphone is not used (the old "Listen" preference is ignored)', (await rec()).started === 0, JSON.stringify(await rec()));
  check('No Listen switch next to Clip That', !(await page.$('.ct-dock .ct-listen, .ct-dock [data-ct="listen"]')));
  check('The old preference is removed', await page.evaluate(() => localStorage.getItem('fog_clip_listen') === null));
  await page.waitForSelector('[data-fog="start"]:not([disabled])', { timeout: 8000 });
  await page.$eval('[data-fog="start"]', (b) => b.click());
  await page.waitForFunction(() => window.FogCampaign.meeting.state().status === 'connected', { timeout: 8000 });
  await sleep(400);
  check('A call that connects doesn\'t start listening either', (await rec()).started === 0, JSON.stringify(await rec()));
  check('No Listen switch in the call', !(await page.$('#mf-controls [data-mf="listen"]')));
  await page.evaluate(() => window.FogCampaign.meeting.leave());
  await sleep(300);
});

await run('press-then-done', async () => {
  await go(page, `as=dm&c=${A}&reset=1`, 'feed');
  await page.waitForSelector('.ct-dock .ct-clip', { timeout: 8000 });
  await page.evaluate(() => window.__say('words said before the press'));   // nobody listens: lost, as decided
  const before = (await mems()).length;
  await page.click('.ct-dock .ct-clip');
  await sleep(150);
  check('The press turns the microphone on', (await rec()).live === true && (await rec()).started === 1, JSON.stringify(await rec()));
  check('The card says it is listening, with the seconds left', /Say it now/.test(await text(page, '.ct-card')) && /\d+ s/.test(await text(page, '.ct-count')), await text(page, '.ct-card'));
  check('The dock button becomes "Done"', /Done/.test(await text(page, '.ct-dock .ct-clip')));
  await page.evaluate(() => window.__say('The goblin king laughed'));
  await page.evaluate(() => window.__say('and fell into the well', false));   // still being recognised
  await sleep(150);
  check('The words appear as they are recognised', /goblin king laughed and fell into the well/.test(await text(page, '.ct-live')), await text(page, '.ct-live'));
  await page.screenshot({ path: SHOTS + '/clip-listening-1440.png' });
  await page.click('.ct-card [data-ct="done"]');
  await sleep(600);
  const r = await rec();
  check('"Done" turns the microphone off', r.live === false && r.stopped >= 1, JSON.stringify(r));
  const m = await mems();
  const last = m[m.length - 1] || {};
  check('The DM\'s clip is saved at once as a draft quote with what was said after the press (also the words still being recognised)', m.length === before + 1 && last.kind === 'quote' && last.status === 'draft' &&
    /The goblin king laughed and fell into the well/.test(JSON.stringify(last)) && !/before the press/.test(JSON.stringify(last)), JSON.stringify(last).slice(0, 300));
  await page.screenshot({ path: SHOTS + '/clip-saved-1440.png' });
  await page.click('.ct-card [data-ct="close"]');
});

await run('auto-stop', async () => {
  await page.click('.ct-dock .ct-clip');
  await sleep(150);
  await page.evaluate(() => window.__say('Roll for initiative'));
  await sleep(1600);   // 30 s at 30× speed
  const r = await rec();
  check('After 30 seconds the microphone turns off by itself', r.live === false, JSON.stringify(r));
  check('…and the clip keeps what was said', /Roll for initiative/.test(JSON.stringify((await mems()).slice(-1)[0] || {})));
  await page.click('.ct-card [data-ct="close"]');
});

await run('alt-c-again', async () => {
  await page.keyboard.down('Alt'); await page.keyboard.press('KeyC'); await page.keyboard.up('Alt');
  await sleep(150);
  check('Alt+C starts listening', (await rec()).live === true);
  await page.evaluate(() => window.__say('Natural twenty'));
  await page.keyboard.down('Alt'); await page.keyboard.press('KeyC'); await page.keyboard.up('Alt');
  await sleep(500);
  check('Alt+C again is "Done"', (await rec()).live === false && /Natural twenty/.test(JSON.stringify((await mems()).slice(-1)[0] || {})));
  await page.click('.ct-card [data-ct="close"]');
});

await run('type-instead', async () => {
  const before = (await mems()).length;
  await page.click('.ct-dock .ct-clip');
  await sleep(150);
  await page.evaluate(() => window.__say('half a sentence'));
  await page.click('.ct-card [data-ct="type"]');
  await sleep(500);
  check('"Type instead" turns the microphone off', (await rec()).live === false);
  const val = await page.$eval('.ct-card textarea', (t) => t.value).catch(() => null);
  check('"Type instead" keeps what was heard as a start, and saves nothing yet', val === 'half a sentence' && (await mems()).length === before, String(val));
  await page.click('.ct-card [data-ct="close"]');
});

await run('close-while-listening', async () => {
  const before = (await mems()).length;
  await page.click('.ct-dock .ct-clip');
  await sleep(150);
  await page.evaluate(() => window.__say('never mind'));
  await page.click('.ct-card [data-ct="close"]');
  await sleep(400);
  check('Closing the card turns the microphone off and saves nothing', (await rec()).live === false && (await mems()).length === before && !(await page.$('.ct-card:not([hidden])')));
});

await run('player-and-phone', async () => {
  await page.setViewport({ width: 390, height: 844 });
  await go(page, `as=p1&c=${A}`, 'feed');
  await page.waitForSelector('.ct-dock .ct-clip', { timeout: 8000 });
  await page.click('.ct-dock .ct-clip');
  await sleep(200);
  check('Phone (390): the listening card fits', !(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)));
  await page.screenshot({ path: SHOTS + '/clip-listening-390.png' });
  await page.evaluate(() => window.__say('I search the altar'));
  await page.click('.ct-card [data-ct="done"]');
  await sleep(700);
  check('A player\'s clip is sent to the Feed with the words', /I search the altar/.test(await page.evaluate(() => JSON.stringify(__mock.state().messages.slice(-3)))));
});

const own = errors.filter((e) => !/404|Failed to load resource/.test(e));
check('No page errors', own.length === 0, own.join(' | '));
await browser.close();
for (const [r, n, x] of res) console.log(r, n, x ? '— ' + x : '');
const failed = res.filter((r) => r[0] === 'FAIL').length;
console.log(`\n${res.length - failed}/${res.length} passed`);
process.exit(failed ? 1 : 0);
