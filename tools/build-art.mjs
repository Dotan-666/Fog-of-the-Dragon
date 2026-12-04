/**
 * FOD art pipeline (DESIGN_SYSTEM_VISUAL.html, section 8 "Image pipeline", option 1): Gemini candidates, a person picks.
 *
 *   node tools/build-art.mjs plan                         list the manifest (tools/art-manifest.json) and its status
 *   node tools/build-art.mjs generate <id,id,…> [--n 1] --max-usd 1.00
 *                                                         asks Gemini for candidates of those assets; refuses to start if the
 *                                                         estimated cost is above --max-usd. Candidates go to art-candidates/
 *                                                         (untracked), never over existing files.
 *   node tools/build-art.mjs sheet                        writes art-candidates/contact-sheet.html: today's image beside each candidate
 *   node tools/build-art.mjs approve <id> <candidate-file> converts that candidate to WebP (Chrome, through puppeteer-core) and moves
 *                                                         it to the asset's target path; logs model and prompt in
 *                                                         Assets/Images/ART-ATTRIBUTION.md and marks the asset approved.
 *
 * The key comes from the developer's environment (GEMINI_API_KEY) and is never written anywhere. Every request is logged in
 * art-candidates/spend.json with its estimated cost. Model pinned below; prices as of 2026-11 (about US$0.034 per 1K image).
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
const USD_PER_IMAGE = 0.034;

// The prompt blocks, word for word from DESIGN_SYSTEM_VISUAL.html (section 8).
const FAMILY = {
  A: 'Hand-painted dark fantasy illustration in the manner of a Renaissance oil painting, chiaroscuro lighting from a single warm source, visible brushwork, atmospheric fog and depth, muted umber, oxblood, iron gray and warm ivory with small accents of crimson and old gold, low saturation.',
  B: 'Bestiary plate: ink and wash on dark toned paper, as in a medieval bestiary, one creature full body in a clear three-quarter view, fine engraved line work, subtle crimson and gold washes, soft vignette.',
};
const COMPOSITION = (ratio) => `Subject in the central 60%, low horizon, dark space at the top for text, ${ratio}.`;
const EXCLUSIONS = 'No text, letters, logos, signatures, watermarks, borders. Not a photo, 3D render, anime, cartoon or flat vector. No neon. No trademarked designs.';

const readJson = (f, d) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return d; } };
const writeJson = (f, v) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, JSON.stringify(v, null, 2) + '\n'); };
const manifest = () => readJson(MANIFEST, { assets: [] });
const promptFor = (a) => [`[SUBJECT] ${a.subject}`, FAMILY[a.family], COMPOSITION(a.ratio), EXCLUSIONS].join('\n');

async function generate(ids, n, maxUsd) {
  const key = (process.env.GEMINI_API_KEY || '').trim();
  if (!key) { console.error('GEMINI_API_KEY is not set in this environment.'); process.exit(1); }
  const m = manifest();
  const list = ids.map((id) => m.assets.find((a) => a.id === id) || (console.error('Not in the manifest:', id), process.exit(1)));
  const estimate = list.length * n * USD_PER_IMAGE;
  const spend = readJson(SPEND, { total_usd: 0, requests: [] });
  console.log(`${list.length * n} image(s) with ${MODEL}: about US$${estimate.toFixed(2)} (spent so far with this script: US$${spend.total_usd.toFixed(2)}).`);
  if (!(maxUsd >= estimate)) { console.error(`Refusing: the estimate is above --max-usd ${maxUsd}.`); process.exit(1); }
  fs.mkdirSync(OUT, { recursive: true });
  for (const a of list) {
    for (let i = 1; i <= n; i++) {
      const prompt = promptFor(a);
      const body = { contents: [{ role: 'user', parts: [{ text: prompt }] }], generationConfig: { responseModalities: ['IMAGE'], imageConfig: { aspectRatio: a.ratio, imageSize: '1K' } } };
      let ok = false, note = '';
      try {
        const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(MODEL)}:generateContent`, {
          method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key }, body: JSON.stringify(body), signal: AbortSignal.timeout(120000),
        });
        const json = await res.json().catch(() => ({}));
        if (!res.ok) note = `HTTP ${res.status}: ${(json.error && json.error.message || '').slice(0, 200)}`;
        const part = (json.candidates?.[0]?.content?.parts || []).find((p) => p.inlineData || p.inline_data);
        const data = part && (part.inlineData || part.inline_data);
        if (data && data.data) {
          const ext = /jpe?g/.test(data.mimeType || data.mime_type || '') ? 'jpg' : 'png';
          let file; let k = i;
          do { file = path.join(OUT, `${a.id}-${k}.${ext}`); k++; } while (fs.existsSync(file));
          fs.writeFileSync(file, Buffer.from(data.data, 'base64'));
          ok = true; note = path.relative(ROOT, file);
        } else if (!note) note = 'No image in the answer' + (json.promptFeedback?.blockReason ? ` (${json.promptFeedback.blockReason})` : '');
      } catch (e) { note = 'Request failed: ' + e.message; }
      // a request that reached the model is counted as spent, whether or not it returned an image
      spend.total_usd = +(spend.total_usd + USD_PER_IMAGE).toFixed(4);
      spend.requests.push({ at: new Date().toISOString(), id: a.id, model: MODEL, usd: USD_PER_IMAGE, ok, note });
      writeJson(SPEND, spend);
      console.log(ok ? `  ${a.id}: ${note}` : `  ${a.id}: FAILED ${note}`);
      if (ok) a.status = a.status === 'approved' ? a.status : 'candidates';
    }
  }
  writeJson(MANIFEST, m);
  console.log(`Done. Total with this script: US$${spend.total_usd.toFixed(2)}. Next: node tools/build-art.mjs sheet`);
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

async function approve(id, file) {
  const m = manifest();
  const a = m.assets.find((x) => x.id === id);
  const src = path.join(OUT, path.basename(file || ''));
  if (!a || !fs.existsSync(src)) { console.error('Usage: approve <id> <candidate file in art-candidates/>'); process.exit(1); }
  const mod = process.env.PUPPETEER_MODULE ? pathToFileURL(process.env.PUPPETEER_MODULE).href : 'puppeteer-core';
  const puppeteer = (await import(mod)).default;
  const browser = await puppeteer.launch({ executablePath: process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true });
  const page = await browser.newPage();
  const dataUrl = 'data:image/' + (src.endsWith('.jpg') ? 'jpeg' : 'png') + ';base64,' + fs.readFileSync(src).toString('base64');
  const webp = await page.evaluate(async (u, size) => {
    const img = new Image(); img.src = u; await img.decode();
    const c = document.createElement('canvas'); c.width = size; c.height = Math.round(size * img.naturalHeight / img.naturalWidth);
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    return c.toDataURL('image/webp', 0.86);
  }, dataUrl, a.width || 768);
  await browser.close();
  const target = path.join(ROOT, a.target);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, Buffer.from(webp.split(',')[1], 'base64'));
  a.status = 'approved';
  writeJson(MANIFEST, m);
  const line = `| ${a.target} | ${MODEL} | ${new Date().toISOString().slice(0, 10)} | ${promptFor(a).replace(/\n/g, ' ').replace(/\|/g, '/')} |\n`;
  if (!fs.existsSync(ATTRIBUTION)) fs.writeFileSync(ATTRIBUTION, '# AI-generated art (Gemini)\n\nEach image was picked by a person from candidates made with tools/build-art.mjs.\n\n| File | Model | Date | Prompt |\n|---|---|---|---|\n');
  fs.appendFileSync(ATTRIBUTION, line);
  console.log('Approved', a.target);
}

const [cmd, ...rest] = process.argv.slice(2);
const flag = (name, d) => { const i = rest.indexOf('--' + name); return i >= 0 ? rest[i + 1] : d; };
if (cmd === 'plan') manifest().assets.forEach((a) => console.log(`${a.status.padEnd(10)} ${a.id.padEnd(28)} ${a.family} ${a.ratio} ${a.target}`));
else if (cmd === 'generate') await generate((rest[0] || '').split(',').filter(Boolean), Number(flag('n', 1)), Number(flag('max-usd', 0)));
else if (cmd === 'sheet') sheet();
else if (cmd === 'approve') await approve(rest[0], rest[1]);
else console.log('Commands: plan · generate <ids> [--n 1] --max-usd <usd> · sheet · approve <id> <file>');
