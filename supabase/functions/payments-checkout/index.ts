/**
 * Supabase Edge Function: starts a Paddle checkout for the signed-in user.
 * Nothing is granted here: a plan or a book unlocks only when Paddle's signed webhook (payments-webhook) arrives.
 *
 * Deploy:  supabase functions deploy payments-checkout        (JWT verification stays ON: only signed-in users)
 * Request: POST { "product": "credits_pouch" | "credits_chest" | "credits_hoard" | "credits_vault" | "campaign_book"
 *                            | "plan_starter_monthly" | "plan_print_yearly" | "plan_pro_monthly" | … (the 2026-12-24 tiers)
 *                            | "plan_adventurer_monthly" | … (the older plan prices: kept for existing subscribers)
 *                            | "supporter_ember_once" | "supporter_flame_monthly" | … (Supporter cosmetics)
 *                            | "supporter_custom" (Supporter, the buyer's own amount: with "amount" and "cadence"),
 *                 "campaignId": "<uuid>"   (book only),
 *                 "amount": 25, "cadence": "once" | "monthly"   (supporter_custom only: whole US dollars, 1 to 1,000) }
 * Reply:   { "transactionId": "txn_…" }   the browser opens it with Paddle.Checkout.open({ transactionId })
 *          { "changed": true }            a plan change on the existing subscription (prorated; confirmed by the webhook)
 *
 * A Supporter subscription is its own Paddle subscription: it never changes the plan subscription, and a second
 * monthly / yearly Supporter subscription is refused (change the level under Manage subscription instead).
 *
 * Supporter, any amount (2026-12-27): the three level prices for the cadence are read from Paddle; the badge is the highest
 * level the amount reaches (below Ember's price is refused with the smallest amount), the checkout is recorded under that
 * level's product key (so the database grants it like the fixed level), and the transaction carries a non-catalog price of
 * exactly that amount under the level's Supporter product (_shared/paddle.ts customSupporterBody).
 *
 * The price is chosen here, never by the browser: plans by product key, the campaign book by the campaign owner's plan
 * (Free $24.99, Starter / older Adventurer $19.99, Print & Prep / older Dungeon Master $14.99, DM Pro / Guildmaster included).
 * The buyer is the signed-in user.
 * Every checkout is recorded (payment_checkouts) with a random reference that travels in Paddle's custom_data; the webhook
 * grants only purchases that match one.
 *
 * Secrets (supabase secrets set …):
 *   PADDLE_API_KEY   server-side API key (Developer tools → Authentication), with transaction.write, subscription.write
 *   PADDLE_ENV       "sandbox" (default) or "production"
 *   PADDLE_PRICES    JSON map product → price id (same value as the webhook)
 * SUPABASE_URL, SUPABASE_ANON_KEY and SUPABASE_SERVICE_ROLE_KEY are provided by the Edge runtime.
 */
import { createClient } from 'npm:@supabase/supabase-js@2.118.0';
import { UUID, apiBase, customAmountCents, customMinimumDollars, customSupporterBody, isCreditKey, isCustomCadence, isPlanKey, isRecurringSupporterKey, isSupporterKey, parsePrices, planChangeBody, supporterLevelForAmount, transactionBody, type ProductKey, type SupporterKey, type SupporterLevel } from '../_shared/paddle.ts';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const recent = new Map<string, number[]>();
function allow(user: string): boolean { // 5 checkouts per user per minute (per instance)
  const now = Date.now();
  const hits = (recent.get(user) || []).filter((t) => now - t < 60_000);
  if (hits.length >= 5) return false;
  hits.push(now);
  recent.set(user, hits);
  return true;
}
function reply(status: number, body: unknown) {
  return new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });
}

// A Supporter level's catalog price as Paddle holds it (amount in cents, its product), cached for 10 minutes per instance.
const priceCache = new Map<string, { at: number; cents: number; productId: string }>();
async function catalogPrice(base: string, headers: Record<string, string>, priceId: string): Promise<{ cents: number; productId: string } | null> {
  const hit = priceCache.get(priceId);
  if (hit && Date.now() - hit.at < 600_000) return hit;
  const res = await fetch(`${base}/prices/${encodeURIComponent(priceId)}`, { headers });
  const json = await res.json().catch(() => null);
  const d = json?.data;
  const cents = Number(d?.unit_price?.amount);
  if (!res.ok || !Number.isInteger(cents) || cents <= 0 || d?.unit_price?.currency_code !== 'USD' || typeof d?.product_id !== 'string' || !/^pro_[a-z0-9]{10,60}$/.test(d.product_id)) {
    console.error('Paddle price read failed', priceId, res.status, JSON.stringify(json?.error || null));
    return null;
  }
  const v = { at: Date.now(), cents, productId: d.product_id };
  priceCache.set(priceId, v);
  return v;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return reply(405, { error: 'Method not allowed' });

  const apiKey = Deno.env.get('PADDLE_API_KEY');
  const parsed = parsePrices(Deno.env.get('PADDLE_PRICES'));
  const service = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!apiKey || !service || 'error' in parsed) return reply(503, { error: 'Payments are not configured on the server yet.' });
  const base = apiBase(Deno.env.get('PADDLE_ENV'));

  const auth = req.headers.get('Authorization') || '';
  const token = auth.replace(/^Bearer\s+/i, '');
  if (!token) return reply(401, { error: 'Sign in to buy.' });
  const user = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: auth } }, auth: { persistSession: false } });
  const { data: u, error: ue } = await user.auth.getUser(token);
  if (ue || !u?.user) return reply(401, { error: 'Sign in to buy.' });
  if (!allow(u.user.id)) return reply(429, { error: 'Too many attempts. Try again in a minute.' });
  const admin = createClient(Deno.env.get('SUPABASE_URL')!, service, { auth: { persistSession: false } });

  let body: { product?: unknown; campaignId?: unknown; amount?: unknown; cadence?: unknown };
  try { body = await req.json(); } catch { return reply(400, { error: 'Invalid JSON.' }); }

  let product: ProductKey;
  let campaignId: string | null = null;
  let custom: { cents: number; cadence: 'once' | 'monthly' } | null = null;
  if (body.product === 'supporter_custom') {
    const cents = customAmountCents(body.amount);
    if (!cents) return reply(400, { error: 'Choose a whole amount from $1 to $1,000.' });
    if (!isCustomCadence(body.cadence)) return reply(400, { error: 'Choose one-time or monthly.' });
    custom = { cents, cadence: body.cadence };
    product = `supporter_ember_${body.cadence}` as SupporterKey;   // replaced by the level the amount reaches, below
  } else if (body.product === 'campaign_book') {
    campaignId = typeof body.campaignId === 'string' && UUID.test(body.campaignId) ? body.campaignId : null;
    if (!campaignId) return reply(400, { error: 'Choose a campaign.' });
    // Row level security through this user's token decides whether they are in the campaign; the server picks the price.
    const { data: access, error } = await user.rpc('campaign_feature_access', { target_campaign: campaignId });
    if (error || !access) return reply(403, { error: 'You are not part of that campaign.' });
    if (access.book_group_unlocked) return reply(409, { error: 'The campaign book is already unlocked for everyone in this campaign.' });
    if (!access.book_price_key) return reply(409, { error: 'The campaign book is included with this campaign’s plan.' });
    product = access.book_price_key as ProductKey;
  } else if (isPlanKey(body.product) || isCreditKey(body.product) || isSupporterKey(body.product)) {
    product = body.product;
  } else {
    return reply(400, { error: 'Unknown product.' });
  }
  let priceId = parsed.prices[product];
  let customProductId: string | null = null;
  if (custom) {
    const h = { Authorization: `Bearer ${apiKey}` };
    const levels: SupporterLevel[] = ['ember', 'flame', 'dragon'];
    const ids = levels.map((l) => parsed.prices[`supporter_${l}_${custom!.cadence}` as SupporterKey]);
    if (ids.some((x) => !x)) return reply(503, { error: 'Supporter cosmetics are not on sale yet.' });
    let read: ({ cents: number; productId: string } | null)[];
    try { read = await Promise.all(ids.map((id) => catalogPrice(base, h, id!))); } catch (e) { console.error('Paddle unreachable', (e as Error).message); return reply(502, { error: 'The payment provider could not be reached. Try again in a moment.' }); }
    if (read.some((x) => !x)) return reply(502, { error: 'The payment provider could not start the checkout. Try again in a moment.' });
    const byLevel = Object.fromEntries(levels.map((l, i) => [l, read[i]!.cents])) as Record<SupporterLevel, number>;
    const level = supporterLevelForAmount(custom.cents, byLevel);
    if (!level) return reply(400, { error: `The smallest ${custom.cadence === 'monthly' ? 'monthly ' : ''}amount is $${customMinimumDollars(byLevel)}.` });
    product = `supporter_${level}_${custom.cadence}` as SupporterKey;
    priceId = parsed.prices[product];
    customProductId = read[levels.indexOf(level)]!.productId;
  }
  if (!priceId) return reply(503, { error: isCreditKey(product) ? 'Gold Coin packs are not on sale yet.' : isSupporterKey(product) ? 'Supporter cosmetics are not on sale yet.' : 'That product is not set up yet.' });
  const headers = { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' };

  try {
    // A plan change for someone who already pays: change the subscription they have (prorated), never open a second one.
    if (isPlanKey(product)) {
      const { data: acct } = await admin.rpc('paddle_account', { p_user: u.user.id });
      if (acct?.live && typeof acct.subscription === 'string') {
        if (acct.status === 'past_due') return reply(409, { error: 'Your last payment didn’t go through. Update your payment method under Manage subscription first.' });
        const res = await fetch(`${base}/subscriptions/${encodeURIComponent(acct.subscription)}`, { method: 'PATCH', headers, body: JSON.stringify(planChangeBody(priceId)) });
        if (!res.ok) {
          const j = await res.json().catch(() => null);
          console.error('Paddle plan change failed', res.status, JSON.stringify(j?.error || j));
          return reply(502, { error: 'Your plan couldn’t be changed right now. Nothing was charged. Try again in a moment.' });
        }
        return reply(200, { changed: true });
      }
    }
    // One Supporter subscription per account: a second one would charge twice for the same cosmetics.
    if (isRecurringSupporterKey(product)) {
      const { data: acct } = await admin.rpc('paddle_account', { p_user: u.user.id });
      if (acct?.supporterRecurring === true) return reply(409, { error: 'You already have a Supporter subscription. Change or cancel it under Manage subscription.' });
    }

    const ref = await admin.rpc('payment_checkout_open', { p_user: u.user.id, p_product: product, p_campaign: campaignId });
    if (ref.error || typeof ref.data !== 'string') { console.error('payment_checkout_open failed', ref.error?.message); return reply(500, { error: 'The checkout could not be started. Try again in a moment.' }); }
    const txBody = custom && customProductId
      ? customSupporterBody({ cents: custom.cents, cadence: custom.cadence, productId: customProductId, ref: ref.data, product: product as SupporterKey })
      : transactionBody({ priceId, ref: ref.data, product, campaignId });
    const res = await fetch(`${base}/transactions`, { method: 'POST', headers, body: JSON.stringify(txBody) });
    const json = await res.json().catch(() => null);
    const txn = json?.data?.id;
    if (!res.ok || typeof txn !== 'string' || !/^txn_[a-z0-9]{10,60}$/.test(txn)) {
      console.error('Paddle transaction failed', res.status, JSON.stringify(json?.error || json));
      return reply(502, { error: 'The payment provider could not start the checkout. Try again in a moment.' });
    }
    await admin.rpc('payment_checkout_attach', { p_ref: ref.data, p_transaction: txn });
    return reply(200, { transactionId: txn });
  } catch (e) {
    console.error('Paddle unreachable', (e as Error).message);
    return reply(502, { error: 'The payment provider could not be reached. Try again in a moment.' });
  }
});
