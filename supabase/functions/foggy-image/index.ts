/**
 * Supabase Edge Function: foggy-image — Foggy's pictures and maps. Text models can't make image files: this uses an image
 * model (Gemini image generation through generateContent) and stores the file in the private bucket "foggy-images".
 * Gemini is the only AI provider: one picture per request, no retries, 1K resolution on Gemini 3 image models.
 *
 * Secrets: GEMINI_API_KEY (the same paid key as the text functions; image output is not on the free tier),
 * optional FOGGY_IMAGE_MODEL (default gemini-nano-banana-2.1, about US$0.034 per 1K image at 2026-11 prices; cheaper
 * alternative: gemini-3.1-flash-lite-image). Allowance: the caller's MONTHLY pictures (Free 0 · Adventurer 10 ·
 * Dungeon Master 20 · Guildmaster 40, a 10% daily cap; database: private.plan_limits) or else 70 pack credits, one reserved atomically per
 * request and given back when no picture could be made. The FOGGY_DAILY_IMAGES_* secrets are no longer read.
 * Deploy: supabase functions deploy foggy-image --no-verify-jwt
 */
import { createClient } from 'npm:@supabase/supabase-js@2.118.0';
import { cleanKey, explainError, badField } from '../_shared/gemini.ts';
import { KINDS, validateRequest, buildPrompt, geminiImageBody, pickImage } from './core.ts';
import { reserveUsage, settleUsage, refusal, leftOf } from '../_shared/usage.ts';

// gemini-2.5-flash-image (the old default) is deprecated by Google (shutdown 2027-03-15); Nano Banana 2.1 is its stable successor.
const MODEL = (Deno.env.get('FOGGY_IMAGE_MODEL') || '').trim() || 'gemini-nano-banana-2.1';
const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type', 'Access-Control-Allow-Methods': 'POST, OPTIONS' };
const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });

function b64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/** The image provider (interface: generate → bytes). */
async function geminiProvider(key: string, prompt: string, aspect: string) {
  let res: Response;
  try {
    res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(MODEL)}:generateContent`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key }, body: JSON.stringify(geminiImageBody(prompt, aspect, MODEL)), signal: AbortSignal.timeout(90_000),
    });
  } catch { return { ok: false as const, status: 504, code: 'ai_error', message: 'The image service took too long. Try again.' }; }
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    const e = explainError(res.status, text);
    console.error('foggy-image: provider', res.status, e.code, badField(text));
    const quota = e.code === 'busy' ? ' Image generation usually needs a paid Gemini API plan (the free tier may allow none).' : '';
    return { ok: false as const, status: res.status, code: e.code, message: e.message + quota + (e.code === 'bad_model' ? ' Set FOGGY_IMAGE_MODEL to a Gemini image model, for example gemini-nano-banana-2.1.' : '') };
  }
  const picked = pickImage(await res.json().catch(() => null));
  if (!picked.ok) return { ok: false as const, status: 422, code: 'no_image', message: picked.reason };
  return { ok: true as const, bytes: b64ToBytes(picked.data), mime: picked.mime };
}

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (request.method !== 'POST') return reply(405, { error: 'Method not allowed' });
  const auth = request.headers.get('Authorization') || '';
  const token = auth.replace(/^Bearer\s+/i, '');
  if (!token) return reply(401, { error: 'Sign in to use Foggy.', code: 'auth' });
  const url = Deno.env.get('SUPABASE_URL')!;
  const user = createClient(url, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: auth } }, auth: { persistSession: false } });
  const { data: ud, error: ue } = await user.auth.getUser(token);
  if (ue || !ud?.user) return reply(401, { error: 'Sign in to use Foggy.', code: 'auth' });
  const uid = ud.user.id;

  let body: unknown;
  try { body = JSON.parse((await request.text()).slice(0, 10_000)); } catch { return reply(400, { error: 'Invalid JSON.', code: 'bad_request' }); }
  const v = validateRequest(body);
  if (!v.ok) return reply(400, { error: v.error, code: 'bad_request' });
  const r = v.req;

  const acc = await user.rpc('foggy_access', { p_campaign: r.campaignId });
  const access = acc.error ? null : acc.data as { tier: string | null; enabled: boolean; dashboard: boolean; campaign: boolean };
  if (!access) return reply(503, { error: 'Foggy isn’t set up on the server yet.', code: 'not_set_up' });
  if (r.scope === 'dashboard' ? !access.dashboard : !access.campaign) return reply(403, { error: r.scope === 'campaign' ? 'Campaign Foggie is for the Dungeon Master of an active campaign.' : 'Foggie isn’t available for this account.', code: r.scope === 'campaign' ? 'forbidden' : 'plan' });
  if (!access.enabled) return reply(503, { error: 'Foggy isn’t switched on yet.', code: 'not_enabled' });
  const key = cleanKey(Deno.env.get('GEMINI_API_KEY'));
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';
  if (!key || !serviceKey) return reply(503, { error: 'Foggy has no AI key on the server yet.', code: 'not_configured' });
  const admin = createClient(url, serviceKey, { auth: { persistSession: false } });

  // One picture, reserved atomically before the image model is called.
  const hold = await reserveUsage(admin, { account: uid, pool: 'image', amount: 1, source: 'foggy-image:' + r.kind, campaignId: r.campaignId });
  if (!hold) return reply(503, { error: 'Foggie couldn’t check your allowance. Try again in a moment.', code: 'error' });
  if (!hold.ok) { const no = refusal('image', hold); return reply(no.status, no.body); }

  const prompt = buildPrompt(r);
  const aspect = KINDS[r.kind].aspect;
  const gen = await geminiProvider(key, prompt, aspect);
  // No picture came back: it isn't counted.
  if (!gen.ok) { await settleUsage(admin, hold.key, 0); return reply(gen.status === 429 ? 429 : 502, { error: gen.message, code: gen.code }); }

  const id = crypto.randomUUID();
  const ext = gen.mime === 'image/jpeg' ? 'jpg' : gen.mime === 'image/webp' ? 'webp' : 'png';
  const path = `${uid}/${id}.${ext}`;
  const up = await admin.storage.from('foggy-images').upload(path, gen.bytes, { contentType: gen.mime, upsert: false });
  // A picture that can't be stored or recorded is never charged (the person never gets it).
  if (up.error) { console.error('foggy-image: upload failed'); await settleUsage(admin, hold.key, 0); return reply(500, { error: 'The picture was made but couldn’t be stored. Is migration 20261119120000_foggy_assistant.sql applied?', code: 'error' }); }
  const ins = await admin.from('foggy_images').insert({
    id, owner_id: uid, scope: r.scope, campaign_id: r.campaignId, kind: r.kind, playable: !!KINDS[r.kind].playable, grid: r.grid, title: r.title, prompt: r.prompt, path, mime: gen.mime, model: MODEL,
  }).select('*').single();
  if (ins.error) { await settleUsage(admin, hold.key, 0); return reply(500, { error: 'The picture couldn’t be recorded.', code: 'error' }); }
  const after = (await settleUsage(admin, hold.key, 1)) || hold;
  const signed = await admin.storage.from('foggy-images').createSignedUrl(path, 3600);
  return reply(200, { ok: true, image: ins.data, url: signed.data?.signedUrl || null, remainingToday: leftOf(after, 'image') ?? 0, coins: after.credits ?? null, resetsOn: after.resetsOn ?? null });
});
