/**
 * FOD art pipeline (DESIGN_SYSTEM_VISUAL.html, section 8 "Image pipeline", option 1): Gemini candidates, a person picks.
 *
 *   node tools/build-art.mjs plan                         list the manifest (tools/art-manifest.json) and its status
 *   node tools/build-art.mjs generate <id,id,…|pending> --max-usd 14 [--budget-total 14.9] [--concurrency 4]
 *                                                         asks Gemini for one candidate per asset ("pending" = every asset not
 *                                                         yet generated). Refuses to start if the estimate is above --max-usd,
 *                                                         and never starts a request that could take the running total in
 *                                                         art-candidates/spend.json past --budget-total (the hard cap).
 *                                                         Candidates go to art-candidates/ (untracked), never over existing files.
 *   node tools/build-art.mjs sheet                        writes art-candidates/contact-sheet.html: today's image beside each candidate
 *   node tools/build-art.mjs approve <id> <candidate-file> converts that candidate to WebP (Chrome, through puppeteer-core) and moves
 *                                                         it to the asset's target path; logs model and prompt in
 *                                                         Assets/Images/ART-ATTRIBUTION.md and marks the asset approved.
 *   node tools/build-art.mjs approve-latest <id,id,…|candidates>
 *                                                         the same for the newest candidate of each asset, in one Chrome session
 *                                                         (after a person has checked the contact sheet).
 *
 * The key comes from the developer's environment (GEMINI_API_KEY) and is never written anywhere. Every request is logged in
 * art-candidates/spend.json. Model pinned below; price as documented 2026-11: about US$0.034 per 1K image, counted at US$0.039.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const MANIFEST = path.join(ROOT, 'tools/art-manifest.json');
const OUT = path.join(ROOT, 'art-candidates');
const SPEND = path.join(OUT, 'spend.json');
const ATTRIBUTION = path.join(ROOT, 'Assets/Images/ART-ATTRIBUTION.md');
const MODEL = process.env.FOD_ART_MODEL || 'gemini-nano-banana-2.1';
// Price accounting: US$0.034 per 1K image as documented, counted at US$0.039 (15% margin) so the real bill stays under the cap.
const COUNT_USD = 0.039;

// The prompt blocks, word for word from DESIGN_SYSTEM_VISUAL.html (section 8).
const FAMILY = {
  A: 'Hand-painted dark fantasy illustration in the manner of a Renaissance oil painting, chiaroscuro lighting from a single warm source, visible brushwork, atmospheric fog and depth, muted umber, oxblood, iron gray and warm ivory with small accents of crimson and old gold, low saturation.',
  B: 'Bestiary plate: ink and wash on dark toned paper, as in a medieval bestiary, one creature full body in a clear three-quarter view, fine engraved line work, subtle crimson and gold washes, soft vignette.',
  // F (owner, 2026-12-06): small creature figures that stand beside, sit on or hang from parts of the page. Painted like
  // family A, but alone on plain white so `approve` can cut the figure out (transparent WebP, trimmed to the creature).
  F: 'A single creature figure painted like a Renaissance dark fantasy oil painting, chiaroscuro lighting from a single warm source, visible brushwork, muted umber, oxblood, iron gray and warm ivory with small accents of crimson and old gold. The creature stands alone on a perfectly plain flat pure white background: no scenery, no floor, no cast shadow, no vignette, no frame.',
};
const COMPOSITION = (ratio, family) => family === 'F'
  ? `The whole figure visible, clean silhouette, empty white margin on every side, ${ratio}.`
  : `Subject in the central 60%, low horizon, dark space at the top for text, ${ratio}.`;
const EXCLUSIONS = 'No text, letters, logos, signatures, watermarks, borders. Not a photo, 3D render, anime, cartoon or flat vector. No neon. No trademarked designs.';

const readJson = (f, d) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return d; } };
const writeJson = (f, v) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, JSON.stringify(v, null, 2) + '\n'); };
const manifest = () => readJson(MANIFEST, { assets: [] });
const promptFor = (a) => [`[SUBJECT] ${a.subject}`, FAMILY[a.family], COMPOSITION(a.ratio, a.family), EXCLUSIONS].join('\n');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function oneRequest(a, key) {
  const body = { contents: [{ role: 'user', parts: [{ text: promptFor(a) }] }], generationConfig: { responseModalities: ['IMAGE'], imageConfig: { aspectRatio: a.ratio, imageSize: '1K' } } };
  for (let attempt = 1; attempt <= 4; attempt++) {
    try {
      const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(MODEL)}:generateContent`, {
        method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key }, body: JSON.stringify(body), signal: AbortSignal.timeout(150000),
      });
      const json = await res.json().catch(() => ({}));
      // A rate-limited request is refused before the model runs, so it isn't billed: wait and try again.
      if (res.status === 429) { await sleep(5000 * attempt); continue; }
      if (!res.ok) return { billed: res.status >= 500, ok: false, note: `HTTP ${res.status}: ${(json.error && json.error.message || '').slice(0, 200)}` };
      const part = (json.candidates?.[0]?.content?.parts || []).find((p) => p.inlineData || p.inline_data);
      const data = part && (part.inlineData || part.inline_data);
      if (!data || !data.data) return { billed: true, ok: false, usage: json.usageMetadata, note: 'No image in the answer' + (json.promptFeedback?.blockReason ? ` (${json.promptFeedback.blockReason})` : '') };
      const ext = /jpe?g/.test(data.mimeType || data.mime_type || '') ? 'jpg' : 'png';
      let file; let k = 1;
      do { file = path.join(OUT, `${a.id}-${k}.${ext}`); k++; } while (fs.existsSync(file));
      fs.writeFileSync(file, Buffer.from(data.data, 'base64'));
      return { billed: true, ok: true, usage: json.usageMetadata, note: path.relative(ROOT, file) };
    } catch (e) { return { billed: true, ok: false, note: 'Request failed: ' + e.message }; }
  }
  return { billed: false, ok: false, note: 'Rate limited four times; not sent' };
}

async function generate(ids, maxUsd, budgetTotal, concurrency) {
  const key = (process.env.GEMINI_API_KEY || '').trim();
  if (!key) { console.error('GEMINI_API_KEY is not set in this environment.'); process.exit(1); }
  const m = manifest();
  const list = ids[0] === 'pending' ? m.assets.filter((a) => a.status === 'pending')
    : ids.map((id) => m.assets.find((a) => a.id === id) || (console.error('Not in the manifest:', id), process.exit(1)));
  const spend = readJson(SPEND, { total_usd: 0, requests: [] });
  const estimate = list.length * COUNT_USD;
  console.log(`${list.length} image(s) with ${MODEL}: about US$${estimate.toFixed(2)} (counted at US$${COUNT_USD} each). Spent so far: US$${spend.total_usd.toFixed(2)}. Hard cap on the total: US$${budgetTotal.toFixed(2)}.`);
  if (!(maxUsd >= estimate)) { console.error(`Refusing: the estimate is above --max-usd ${maxUsd}.`); process.exit(1); }
  fs.mkdirSync(OUT, { recursive: true });
  let next = 0, stopped = false, done = 0;
  async function worker() {
    while (!stopped && next < list.length) {
      // The hard cap: never start a request that could take the total past it. The cost is reserved before sending.
      if (spend.total_usd + COUNT_USD > budgetTotal) { stopped = true; console.log('Stopped: the next request could pass the hard cap.'); return; }
      const a = list[next++];
      spend.total_usd = +(spend.total_usd + COUNT_USD).toFixed(4);
      const r = await oneRequest(a, key);
      if (!r.billed) spend.total_usd = +(spend.total_usd - COUNT_USD).toFixed(4);
      spend.requests.push({ at: new Date().toISOString(), id: a.id, model: MODEL, usd: r.billed ? COUNT_USD : 0, ok: r.ok, note: r.note, usage: r.usage || null });
      writeJson(SPEND, spend);
      if (r.ok && a.status !== 'approved') a.status = 'candidates';
      writeJson(MANIFEST, m);
      done++;
      console.log(`[${done}/${list.length}] total US$${spend.total_usd.toFixed(2)} ${a.id}: ${r.ok ? r.note : 'FAILED ' + r.note}`);
    }
  }
  await Promise.all(Array.from({ length: Math.max(1, concurrency) }, worker));
  console.log(`Done. Total with this script: US$${spend.total_usd.toFixed(2)}.`);
}

function sheet() {
  const m = manifest();
  const files = fs.existsSync(OUT) ? fs.readdirSync(OUT).filter((f) => /\.(png|jpg)$/.test(f)) : [];
  const rows = m.assets.filter((a) => files.some((f) => f.startsWith(a.id + '-'))).map((a) => {
    const cands = files.filter((f) => f.startsWith(a.id + '-') && /^\d+\.(png|jpg)$/.test(f.slice(a.id.length + 1)));
    const today = fs.existsSync(path.join(ROOT, a.target)) ? `<figure><img src="../${a.target}" alt=""><figcaption>Today</figcaption></figure>` : '';
    return `<section><h2>${a.name} <small>${a.family} · ${a.ratio} · ${a.status}</small></h2><div class="row">${today}${cands.map((f) =>
      `<figure><img src="${f}" alt=""><figcaption>${f}<br><code>node tools/build-art.mjs approve ${a.id} ${f}</code></figcaption></figure>`).join('')}</div></section>`;
  }).join('');
  const html = `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>FOD art: contact sheet</title><style>
body{background:#0c0809;color:#eee7dd;font:14px/1.5 system-ui,sans-serif;margin:24px}h1{font:600 22px Georgia,serif}h2{font:600 17px Georgia,serif;margin:28px 0 10px}small{color:#8a7a6f;font:12px system-ui}
.row{display:flex;gap:16px;flex-wrap:wrap}figure{margin:0;width:260px}img{width:260px;aspect-ratio:1;object-fit:cover;border:1px solid #4a2a30;border-radius:6px;background:#1a1012}
figcaption{font-size:12px;color:#b8a89c;margin-top:6px;word-break:break-all}code{color:#d4a853}</style></head><body><h1>Contact sheet: pick one candidate per asset</h1>
<p>Nothing is replaced until a candidate is approved with the command under it.</p>${rows || '<p>No candidates yet.</p>'}</body></html>`;
  fs.mkdirSync(OUT, { recursive: true });
  fs.writeFileSync(path.join(OUT, 'contact-sheet.html'), html);
  console.log('Wrote', path.relative(ROOT, path.join(OUT, 'contact-sheet.html')));
}

function latestCandidate(id) {
  if (!fs.existsSync(OUT)) return null;
  const files = fs.readdirSync(OUT).filter((f) => f.startsWith(id + '-') && /^\d+\.(png|jpg)$/.test(f.slice(id.length + 1)));
  files.sort((x, y) => parseInt(x.slice(id.length + 1), 10) - parseInt(y.slice(id.length + 1), 10));
  return files.length ? files[files.length - 1] : null;
}

/** pairs: [[id, candidate file], ...]. Converts each to WebP in one Chrome session and moves it into place. */
async function approveMany(pairs) {
  const m = manifest();
  const mod = process.env.PUPPETEER_MODULE ? pathToFileURL(process.env.PUPPETEER_MODULE).href : 'puppeteer-core';
  const puppeteer = (await import(mod)).default;
  const browser = await puppeteer.launch({ executablePath: process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true });
  const page = await browser.newPage();
  if (!fs.existsSync(ATTRIBUTION)) fs.writeFileSync(ATTRIBUTION, '# AI-generated art (Gemini)\n\nEach image was picked by a person from candidates made with tools/build-art.mjs.\n\n| File | Model | Date | Prompt |\n|---|---|---|---|\n');
  for (const [id, file] of pairs) {
    const a = m.assets.find((x) => x.id === id);
    const src = path.join(OUT, path.basename(file || ''));
    if (!a || !fs.existsSync(src)) { console.error('Skipped (no asset or candidate):', id, file); continue; }
    const dataUrl = 'data:image/' + (src.endsWith('.jpg') ? 'jpeg' : 'png') + ';base64,' + fs.readFileSync(src).toString('base64');
    const webp = await page.evaluate(async (u, size, cutout) => {
      const img = new Image(); img.src = u; await img.decode();
      let src = img, sx = 0, sy = 0, sw = img.naturalWidth, sh = img.naturalHeight;
      if (cutout) {
        // Family F: the white background, reached from the edges, becomes transparent (with a soft edge); then the
        // picture is trimmed to the creature with a small margin.
        const W = img.naturalWidth, H = img.naturalHeight;
        const k = document.createElement('canvas'); k.width = W; k.height = H;
        const g = k.getContext('2d'); g.drawImage(img, 0, 0);
        const d = g.getImageData(0, 0, W, H), px = d.data;
        const light = (i) => { const lo = Math.min(px[i], px[i + 1], px[i + 2]), hi = Math.max(px[i], px[i + 1], px[i + 2]); return lo > 226 && hi - lo < 26; };
        const bg = new Uint8Array(W * H), stack = [];
        for (let x = 0; x < W; x++) stack.push(x, (H - 1) * W + x);
        for (let y = 0; y < H; y++) stack.push(y * W, y * W + W - 1);
        while (stack.length) {
          const p = stack.pop();
          if (bg[p] || !light(p * 4)) continue;
          bg[p] = 1;
          const x = p % W, y = (p - x) / W;
          if (x > 0) stack.push(p - 1);
          if (x < W - 1) stack.push(p + 1);
          if (y > 0) stack.push(p - W);
          if (y < H - 1) stack.push(p + W);
        }
        // White background enclosed by the figure (between an arm and the body, inside a tail loop) is not reached from
        // the edges: clear any such pocket of near-pure white that is too big to be a highlight (an eye, a flame).
        const seen = new Uint8Array(W * H), minPocket = Math.round(W * H * 0.0006);
        const white = (i) => { const lo = Math.min(px[i], px[i + 1], px[i + 2]), hi = Math.max(px[i], px[i + 1], px[i + 2]); return lo > 236 && hi - lo < 18; };
        for (let s = 0; s < W * H; s++) {
          if (bg[s] || seen[s] || !white(s * 4)) continue;
          const region = [], st = [s]; seen[s] = 1;
          while (st.length) {
            const p = st.pop(); region.push(p);
            const x = p % W;
            for (const q of [x > 0 ? p - 1 : -1, x < W - 1 ? p + 1 : -1, p - W, p + W]) {
              if (q >= 0 && q < W * H && !bg[q] && !seen[q] && white(q * 4)) { seen[q] = 1; st.push(q); }
            }
          }
          if (region.length >= minPocket) for (const p of region) bg[p] = 1;
        }
        let x0 = W, y0 = H, x1 = -1, y1 = -1;
        for (let p = 0; p < W * H; p++) {
          const i = p * 4;
          if (bg[p]) { px[i + 3] = 0; continue; }
          const x = p % W, y = (p - x) / W;
          const edge = (x > 0 && bg[p - 1]) || (x < W - 1 && bg[p + 1]) || (y > 0 && bg[p - W]) || (y < H - 1 && bg[p + W]);
          if (edge) px[i + 3] = Math.max(0, Math.min(255, (255 - Math.min(px[i], px[i + 1], px[i + 2])) * 3));
          if (px[i + 3] > 24) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
        }
        g.putImageData(d, 0, 0);
        const pad = Math.round(Math.max(W, H) * 0.01);
        if (x1 >= x0 && y1 >= y0) { sx = Math.max(0, x0 - pad); sy = Math.max(0, y0 - pad); sw = Math.min(W, x1 + pad + 1) - sx; sh = Math.min(H, y1 + pad + 1) - sy; }
        src = k;
      }
      const w = Math.min(size, sw); // never upscale
      const c = document.createElement('canvas'); c.width = w; c.height = Math.round(w * sh / sw);
      c.getContext('2d').drawImage(src, sx, sy, sw, sh, 0, 0, c.width, c.height);
      return c.toDataURL('image/webp', 0.86);
    }, dataUrl, a.width || 768, a.family === 'F');
    const target = path.join(ROOT, a.target);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, Buffer.from(webp.split(',')[1], 'base64'));
    a.status = 'approved';
    fs.appendFileSync(ATTRIBUTION, `| ${a.target} | ${MODEL} | ${new Date().toISOString().slice(0, 10)} | ${promptFor(a).replace(/\n/g, ' ').replace(/\|/g, '/')} |\n`);
    console.log('Approved', a.target);
  }
  writeJson(MANIFEST, m);
  await browser.close();
}

const [cmd, ...rest] = process.argv.slice(2);
const flag = (name, d) => { const i = rest.indexOf('--' + name); return i >= 0 ? rest[i + 1] : d; };
if (cmd === 'plan') manifest().assets.forEach((a) => console.log(`${a.status.padEnd(10)} ${a.id.padEnd(34)} ${a.family} ${a.ratio} ${a.target}`));
else if (cmd === 'generate') await generate((rest[0] || '').split(',').filter(Boolean), Number(flag('max-usd', 0)), Number(flag('budget-total', 14.9)), Number(flag('concurrency', 1)));
else if (cmd === 'sheet') sheet();
else if (cmd === 'approve') await approveMany([[rest[0], rest[1]]]);
else if (cmd === 'approve-latest') {
  const ids = rest[0] === 'candidates' ? manifest().assets.filter((a) => a.status === 'candidates').map((a) => a.id) : (rest[0] || '').split(',').filter(Boolean);
  await approveMany(ids.map((id) => [id, latestCandidate(id)]).filter((p) => p[1]));
}
else console.log('Commands: plan · generate <ids|pending> --max-usd <usd> [--budget-total 14.9] [--concurrency 4] · sheet · approve <id> <file> · approve-latest <ids|candidates>');
