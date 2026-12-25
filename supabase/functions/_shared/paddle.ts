/**
 * Paddle Billing: everything provider-specific, as pure functions (no network, no database), so it can be tested.
 * Replaces _shared/lemonsqueezy.ts (never switched on; kept until Paddle is live, then removed).
 *
 *   verifySignature    Paddle-Signature: ts=<unix>;h1=<hex>[;h1=<hex>]  HMAC-SHA256 of `${ts}:${rawBody}` with the
 *                      notification destination's secret. Any h1 may match (secret rotation). Old timestamps are refused.
 *   parsePrices        PADDLE_PRICES secret: {"plan_dm_monthly":"pri_…", …} → our product for each Paddle price id
 *   transactionBody    POST /transactions for one catalog price; custom_data carries our checkout reference
 *   interpretEvent     a webhook event → what to do in our database ('plan' | 'book' | 'credits' | 'supporter' | 'adjustment' | 'ignore')
 *
 * Docs (read 2026-12-11): developer.paddle.com/webhooks/signature-verification, /api-reference/transactions/create-transaction,
 * /webhooks/subscriptions/*, /webhooks/transactions/transaction-completed, /webhooks/adjustments/adjustment-created,
 * /api-reference/customer-portals/create-customer-portal-session, /api-reference/subscriptions/update-subscription.
 */

// Plans. The adventurer / dm / guild keys are the prices sold before the free core (existing subscribers keep them, so
// their subscription events must keep mapping to a plan). The starter / print / pro keys are the 2026-12-24 tiers
// (Starter, Print & Prep, DM Pro): aliases that grant the SAME plan ids, so nothing else in the database changes.
export type LegacyPlanKey = 'plan_adventurer_monthly' | 'plan_adventurer_yearly' | 'plan_dm_monthly' | 'plan_dm_yearly' | 'plan_guild_monthly' | 'plan_guild_yearly';
export type TierPlanKey = 'plan_starter_monthly' | 'plan_starter_yearly' | 'plan_print_monthly' | 'plan_print_yearly' | 'plan_pro_monthly' | 'plan_pro_yearly';
export type PlanKey = LegacyPlanKey | TierPlanKey;
export type BookKey = 'book_free_owner' | 'book_adventurer_owner' | 'book_dm_owner';
// One-time Gold Coin packs (free core, 2026-12-22; four packs in phase 2). How many credits each adds is decided in the database
// (private.credit_pack_credits; re-sized in 20261225120000_tiers_supporter_cosmetics.sql); the price is set in Paddle.
export type CreditKey = 'credits_pouch' | 'credits_chest' | 'credits_hoard' | 'credits_vault';
// Supporter cosmetics (2026-12-24): a cosmetic product (the Supporter look, the Mimic Hunt game and a level badge), never a
// donation (Paddle does not allow donations). Three levels x three cadences. "once" is a one-time purchase that keeps the
// cosmetics for good; "monthly" / "yearly" are subscriptions of their own, separate from any plan subscription.
export type SupporterLevel = 'ember' | 'flame' | 'dragon';
export type SupporterCadence = 'once' | 'monthly' | 'yearly';
export type SupporterKey = `supporter_${SupporterLevel}_${SupporterCadence}`;
export type ProductKey = PlanKey | BookKey | CreditKey | SupporterKey;
export type PlanId = 'dungeon-master' | 'fogger-of-the-dragons' | 'guildmaster';
export type ProductInfo =
  | { kind: 'plan'; planId: PlanId }
  | { kind: 'book' }
  | { kind: 'credits' }
  | { kind: 'supporter'; level: SupporterLevel; cadence: SupporterCadence };

// planId = the plan id in public.account_plans (historical ids: 'dungeon-master' is rank 1 = Starter, 'fogger-of-the-dragons'
// is rank 2 = Print & Prep, 'guildmaster' is rank 3 = DM Pro). The One-Shot pass is no longer sold (owner, 2026-12-11).
export const PRODUCTS: Record<ProductKey, ProductInfo> = {
  plan_adventurer_monthly: { kind: 'plan', planId: 'dungeon-master' },
  plan_adventurer_yearly: { kind: 'plan', planId: 'dungeon-master' },
  plan_dm_monthly: { kind: 'plan', planId: 'fogger-of-the-dragons' },
  plan_dm_yearly: { kind: 'plan', planId: 'fogger-of-the-dragons' },
  plan_guild_monthly: { kind: 'plan', planId: 'guildmaster' },
  plan_guild_yearly: { kind: 'plan', planId: 'guildmaster' },
  plan_starter_monthly: { kind: 'plan', planId: 'dungeon-master' },        // Starter
  plan_starter_yearly: { kind: 'plan', planId: 'dungeon-master' },
  plan_print_monthly: { kind: 'plan', planId: 'fogger-of-the-dragons' },   // Print & Prep
  plan_print_yearly: { kind: 'plan', planId: 'fogger-of-the-dragons' },
  plan_pro_monthly: { kind: 'plan', planId: 'guildmaster' },               // DM Pro
  plan_pro_yearly: { kind: 'plan', planId: 'guildmaster' },
  book_free_owner: { kind: 'book' },
  book_adventurer_owner: { kind: 'book' },
  book_dm_owner: { kind: 'book' },
  credits_pouch: { kind: 'credits' },   // Pouch of Coins
  credits_chest: { kind: 'credits' },   // Adventurer's Chest
  credits_hoard: { kind: 'credits' },   // Dragon's Hoard
  credits_vault: { kind: 'credits' },   // Dwarf's Vault
  supporter_ember_once: { kind: 'supporter', level: 'ember', cadence: 'once' },
  supporter_ember_monthly: { kind: 'supporter', level: 'ember', cadence: 'monthly' },
  supporter_ember_yearly: { kind: 'supporter', level: 'ember', cadence: 'yearly' },
  supporter_flame_once: { kind: 'supporter', level: 'flame', cadence: 'once' },
  supporter_flame_monthly: { kind: 'supporter', level: 'flame', cadence: 'monthly' },
  supporter_flame_yearly: { kind: 'supporter', level: 'flame', cadence: 'yearly' },
  supporter_dragon_once: { kind: 'supporter', level: 'dragon', cadence: 'once' },
  supporter_dragon_monthly: { kind: 'supporter', level: 'dragon', cadence: 'monthly' },
  supporter_dragon_yearly: { kind: 'supporter', level: 'dragon', cadence: 'yearly' },
};

export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PRICE_ID = /^pri_[a-z0-9]{10,60}$/;

export function isProductKey(x: unknown): x is ProductKey {
  return typeof x === 'string' && Object.prototype.hasOwnProperty.call(PRODUCTS, x);
}
export function isPlanKey(x: unknown): x is PlanKey {
  return isProductKey(x) && PRODUCTS[x].kind === 'plan';
}
export function isCreditKey(x: unknown): x is CreditKey {
  return isProductKey(x) && PRODUCTS[x].kind === 'credits';
}
export function isSupporterKey(x: unknown): x is SupporterKey {
  return isProductKey(x) && PRODUCTS[x].kind === 'supporter';
}
/** A Supporter subscription (monthly / yearly), as opposed to the one-time Supporter purchase. */
export function isRecurringSupporterKey(x: unknown): x is SupporterKey {
  return isSupporterKey(x) && (PRODUCTS[x] as { cadence: SupporterCadence }).cadence !== 'once';
}

export function apiBase(env: string | undefined): string {
  return env === 'production' ? 'https://api.paddle.com' : 'https://sandbox-api.paddle.com';
}

/** PADDLE_PRICES is JSON: {"plan_dm_monthly":"pri_…", …}. Returns the map or an error text. */
export function parsePrices(raw: string | undefined): { prices: Partial<Record<ProductKey, string>> } | { error: string } {
  if (!raw) return { error: 'PADDLE_PRICES is not set.' };
  let v: unknown;
  try { v = JSON.parse(raw); } catch { return { error: 'PADDLE_PRICES is not valid JSON.' }; }
  if (!v || typeof v !== 'object' || Array.isArray(v)) return { error: 'PADDLE_PRICES must be an object.' };
  const out: Partial<Record<ProductKey, string>> = {};
  const seen = new Set<string>();
  for (const [k, id] of Object.entries(v as Record<string, unknown>)) {
    if (!isProductKey(k)) return { error: `PADDLE_PRICES has an unknown key: ${k}.` };
    if (typeof id !== 'string' || !PRICE_ID.test(id)) return { error: `PADDLE_PRICES.${k} must be a Paddle price id (pri_…).` };
    if (seen.has(id)) return { error: `PADDLE_PRICES uses ${id} twice.` };
    seen.add(id);
    out[k] = id;
  }
  return { prices: out };
}

export function productForPrice(priceId: unknown, prices: Partial<Record<ProductKey, string>>): ProductKey | null {
  if (typeof priceId !== 'string') return null;
  for (const [k, v] of Object.entries(prices)) if (v === priceId) return k as ProductKey;
  return null;
}

// ---------------------------------------------------------------------------------------------------------------
// Signature
// ---------------------------------------------------------------------------------------------------------------
const enc = new TextEncoder();
function toHex(buf: ArrayBuffer): string { return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join(''); }

/** Constant-time comparison of two strings of any length. */
export function safeEqual(a: string, b: string): boolean {
  const x = enc.encode(a);
  const y = enc.encode(b);
  let diff = x.length ^ y.length;
  const n = Math.max(x.length, y.length);
  for (let i = 0; i < n; i++) diff |= (x[i] ?? 0) ^ (y[i] ?? 0);
  return diff === 0;
}

export function parseSignatureHeader(header: string | null): { ts: string; h1: string[] } | null {
  if (!header || header.length > 2000) return null;
  let ts = '';
  const h1: string[] = [];
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i < 0) continue;
    const k = part.slice(0, i).trim();
    const v = part.slice(i + 1).trim();
    if (k === 'ts') ts = v;
    else if (k === 'h1' && v) h1.push(v.toLowerCase());
  }
  if (!/^\d{9,12}$/.test(ts) || !h1.length) return null;
  return { ts, h1 };
}

export async function sign(ts: string, rawBody: string, secret: string): Promise<string> {
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return toHex(await crypto.subtle.sign('HMAC', key, enc.encode(`${ts}:${rawBody}`)));
}

/**
 * true only when an h1 matches and the timestamp is within `toleranceSec` of now (both directions). Paddle's own samples
 * use 5 seconds; 300 s allows for clock drift and queueing, and every event id is also accepted only once (payment_events).
 */
export async function verifySignature(rawBody: string, header: string | null, secret: string, opts: { nowSec?: number; toleranceSec?: number } = {}): Promise<boolean> {
  if (!secret) return false;
  const p = parseSignatureHeader(header);
  if (!p) return false;
  const now = opts.nowSec ?? Math.floor(Date.now() / 1000);
  if (Math.abs(now - Number(p.ts)) > (opts.toleranceSec ?? 300)) return false;
  const expected = await sign(p.ts, rawBody, secret);
  let ok = false;
  for (const h of p.h1) ok = safeEqual(expected, h) || ok;   // check every value: no early exit
  return ok;
}

// ---------------------------------------------------------------------------------------------------------------
// Checkout
// ---------------------------------------------------------------------------------------------------------------
/** The transaction the browser then opens with Paddle.Checkout.open({ transactionId }). Created as a draft; Paddle
 *  collects the customer's email and address in the checkout. */
export function transactionBody(i: { priceId: string; ref: string; product: ProductKey; campaignId?: string | null }) {
  const custom: Record<string, string> = { fod_ref: i.ref, fod_product: i.product };
  if (i.campaignId) custom.fod_campaign = i.campaignId;
  return { items: [{ price_id: i.priceId, quantity: 1 }], custom_data: custom, collection_mode: 'automatic' };
}

/** A plan change on an existing subscription (no second subscription): complete item list, prorated now. */
export function planChangeBody(priceId: string) {
  return { items: [{ price_id: priceId, quantity: 1 }], proration_billing_mode: 'prorated_immediately', on_payment_failure: 'prevent_change' };
}

// ---------------------------------------------------------------------------------------------------------------
// Webhook events
// ---------------------------------------------------------------------------------------------------------------
export interface PaddleEvent {
  event_id?: string;
  event_type?: string;
  occurred_at?: string;
  notification_id?: string;
  data?: Record<string, any>;
}

export type SubStatus = 'active' | 'canceled' | 'past_due';
export type Action =
  | { type: 'plan'; subscriptionId: string; ref: string | null; transactionId: string | null; planId: string; status: SubStatus; periodEnd: string | null; customerId: string | null; updatedAt: string | null }
  | { type: 'book'; transactionId: string; ref: string | null; amountCents: number | null; currency: string | null }
  | { type: 'credits'; transactionId: string; ref: string | null; product: CreditKey }
  // Supporter cosmetics: mode 'once' (transaction.completed of a one-time price: kept for good) or 'subscription'
  // (subscription.* of a monthly / yearly Supporter price; same status rules as plans).
  | { type: 'supporter'; mode: 'once' | 'subscription'; product: SupporterKey; subscriptionId: string | null; transactionId: string | null; ref: string | null; status: SubStatus; periodEnd: string | null; customerId: string | null; updatedAt: string | null }
  | { type: 'adjustment'; transactionId: string; subscriptionId: string | null; action: string; kind: string | null; status: string }
  | { type: 'ignore'; reason: string };

function refOf(custom: unknown): string | null {
  const r = custom && typeof custom === 'object' ? (custom as Record<string, unknown>).fod_ref : null;
  return typeof r === 'string' && UUID.test(r) ? r : null;
}
function idOr(v: unknown, prefix: string): string | null {
  return typeof v === 'string' && new RegExp(`^${prefix}_[a-z0-9]{10,60}$`).test(v) ? v : null;
}
function priceIds(items: unknown): string[] {
  if (!Array.isArray(items)) return [];
  return items.map((it) => it?.price?.id ?? it?.price_id).filter((x): x is string => typeof x === 'string');
}

/** Paddle subscription status → ours, and until when access lasts. null for a status we don't know. */
function subscriptionStatus(d: Record<string, any>, ev: PaddleEvent): { status: SubStatus; end: string | null } | null {
  const st = String(d.status || '');
  const periodEnd = d.current_billing_period?.ends_at || null;
  if (st === 'active' || st === 'trialing') return { status: 'active', end: periodEnd };        // a scheduled cancel keeps access to ends_at
  if (st === 'past_due') return { status: 'past_due', end: periodEnd };                         // + 7 days of grace on the server
  if (st === 'paused') return { status: 'canceled', end: d.paused_at || ev.occurred_at || null };
  if (st === 'canceled') return { status: 'canceled', end: d.canceled_at || ev.occurred_at || null };
  return null;
}

export function interpretEvent(ev: PaddleEvent, prices: Partial<Record<ProductKey, string>>): Action {
  const name = String(ev?.event_type || '');
  const d = ev?.data || {};

  if (name.startsWith('subscription.')) {
    const sub = idOr(d.id, 'sub');
    if (!sub) return { type: 'ignore', reason: 'subscription event without a subscription id' };
    const products = priceIds(d.items).map((p) => productForPrice(p, prices)).filter((p): p is ProductKey => !!p);
    // A plan wins over anything else on the same subscription (we never sell mixed subscriptions; this is only a tie-break).
    const plan = products.find((p) => PRODUCTS[p].kind === 'plan') || null;
    const supporter = plan ? null : (products.find((p) => isRecurringSupporterKey(p)) as SupporterKey | undefined) || null;
    if (!plan && !supporter) return { type: 'ignore', reason: 'subscription for a price we do not sell as a plan' };
    const st = subscriptionStatus(d, ev);
    if (!st) return { type: 'ignore', reason: `unknown subscription status ${String(d.status || '')}` };
    const common = { subscriptionId: sub, ref: refOf(d.custom_data), transactionId: idOr(d.transaction_id, 'txn'), status: st.status, periodEnd: st.end, customerId: idOr(d.customer_id, 'ctm'), updatedAt: d.updated_at || ev.occurred_at || null };
    if (plan) return { type: 'plan', planId: (PRODUCTS[plan] as { kind: 'plan'; planId: PlanId }).planId, ...common };
    return { type: 'supporter', mode: 'subscription', product: supporter as SupporterKey, ...common };
  }

  if (name === 'transaction.completed') {
    const txn = idOr(d.id, 'txn');
    if (!txn) return { type: 'ignore', reason: 'transaction without an id' };
    const product = priceIds(d.items).map((p) => productForPrice(p, prices)).find(Boolean) || null;
    if (!product) return { type: 'ignore', reason: 'transaction for a price we do not sell' };
    if (PRODUCTS[product].kind === 'credits') return { type: 'credits', transactionId: txn, ref: refOf(d.custom_data), product: product as CreditKey };
    if (PRODUCTS[product].kind === 'supporter') {
      // A Supporter subscription's payments are carried by its subscription events; only the one-time price is granted here.
      if (isRecurringSupporterKey(product)) return { type: 'ignore', reason: 'subscription payment (the subscription events carry the Supporter subscription)' };
      return { type: 'supporter', mode: 'once', product: product as SupporterKey, subscriptionId: null, transactionId: txn, ref: refOf(d.custom_data), status: 'active', periodEnd: null, customerId: idOr(d.customer_id, 'ctm'), updatedAt: d.updated_at || ev.occurred_at || null };
    }
    if (PRODUCTS[product].kind !== 'book') return { type: 'ignore', reason: 'subscription payment (the subscription events carry the plan)' };
    const total = Number(d.details?.totals?.grand_total ?? d.details?.totals?.total);
    return { type: 'book', transactionId: txn, ref: refOf(d.custom_data), amountCents: Number.isFinite(total) && total >= 0 ? Math.round(total) : null, currency: typeof d.currency_code === 'string' ? d.currency_code.toLowerCase().slice(0, 3) : null };
  }

  if (name === 'adjustment.created' || name === 'adjustment.updated') {
    const txn = idOr(d.transaction_id, 'txn');
    if (!txn) return { type: 'ignore', reason: 'adjustment without a transaction' };
    return { type: 'adjustment', transactionId: txn, subscriptionId: idOr(d.subscription_id, 'sub'), action: String(d.action || ''), kind: d.type ? String(d.type) : null, status: String(d.status || '') };
  }
  return { type: 'ignore', reason: `event ${name || '(none)'} needs no action` };
}
