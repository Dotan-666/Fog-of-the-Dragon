/**
 * Monthly allowances (Foggie text credits, pictures, listening): reserve before an AI call, settle after it.
 *
 * The database does the counting (public.usage_reserve / public.usage_settle, migration 20261212120000_entitlements.sql,
 * service role only). A reservation is ONE conditional update of the account's counter, so two requests at the same
 * moment can never both spend the last credits, whatever the browser sends. The browser never says how much is left.
 *
 *   const r = await reserveUsage(admin, { account, pool: 'text', amount: maxCredits(...), source: 'foggy-assistant:chat' });
 *   if (!r) → 503   if (!r.ok) → refusal('text', r)
 *   … call Gemini …
 *   const s = await settleUsage(admin, r.key, actualCredits(...))      (0 when nothing was spent)
 *
 * Who pays: the signed-in caller (personal Foggie). Campaign tools are DM-only today, so the caller is the campaign owner.
 *
 * Tasks (migration 20261225130000_task_grace.sql): a call that is part of a longer job the website runs in several calls
 * (Foggie writing an adventure) passes `task` (its task id). When the coins run out part-way through, the rest of that
 * task may finish within hard bounds (TASK_GRACE) and the forgiven units are recorded; new tasks are then refused. Without
 * `task`, or before that migration is applied (the function is missing), the call is reserved exactly as before.
 */

export type Pool = 'text' | 'image' | 'listen';

export interface PoolState {
  ok: boolean;
  key?: string;
  reserved?: number;
  amount?: number;
  repeat?: boolean;
  reason?: 'plan' | 'monthly' | 'daily' | 'unknown';
  monthly?: number | null;
  monthlyUsed?: number;
  daily?: number | null;
  dailyUsed?: number | null;
  resetsOn?: string;
  fromPack?: boolean;      // paid from Gold Coins (migration 20261223130000_foggie_credit_packs.sql)
  credits?: number;        // Gold Coin balance left, in meter units (20 = 1 coin)
  task?: string | null;    // the task id this call belongs to (20261225130000_task_grace.sql)
  grace?: boolean;         // true: the coins had run out; this call of a started task is forgiven (nothing is charged)
  graceCallsLeft?: number;
  graceUnitsLeft?: number;
  forgiven?: number;       // settle: units forgiven (a grace call, or an overrun the empty balance couldn't pay)
}

/** The bounds of task grace: private.task_grace_limits(), last set in 20261225140000_task_grace_one_a_month.sql. Keep the two equal. */
export const TASK_GRACE = { maxCalls: 10, maxUnits: 300, tasksPerMonth: 1, maxAgeHours: 6 } as const;

/** A task id from the browser, or null (8–64 letters, digits, - and _; anything else is ignored, never trusted). */
export function taskIdOf(v: unknown): string | null {
  return typeof v === 'string' && /^[A-Za-z0-9_-]{8,64}$/.test(v) ? v : null;
}

/** The database answers this when a function doesn't exist (the migration isn't applied yet). */
function missingFunction(err: { message?: string; code?: string } | null): boolean {
  return !!err && (err.code === 'PGRST202' || err.code === '42883' || /could not find the function|does not exist/i.test(String(err.message || '')));
}

interface Rpc {
  rpc: (fn: string, args: Record<string, unknown>) => PromiseLike<{ data: unknown; error: { message?: string; code?: string } | null }>;
}

/** A fresh idempotency key for one request (8–200 characters). */
export function usageKey(source: string): string {
  return `${String(source || 'ai').slice(0, 60)}:${crypto.randomUUID()}`;
}

/** Reserves up to `amount` (at least `min`, default 1). null = the database couldn't be asked (treat as 503). */
export async function reserveUsage(db: Rpc, o: { account: string; pool: Pool; amount: number; min?: number; source: string; campaignId?: string | null; key?: string; task?: string | null }): Promise<(PoolState & { key: string }) | null> {
  const key = o.key || usageKey(o.source);
  const amount = Math.max(1, Math.ceil(o.amount));
  const min = Math.min(amount, Math.max(1, Math.ceil(o.min ?? 1)));
  const args = { p_account: o.account, p_pool: o.pool, p_amount: amount, p_min: min, p_key: key, p_source: o.source.slice(0, 40), p_campaign: o.campaignId || null };
  const task = taskIdOf(o.task);
  if (task) {
    const t = await db.rpc('usage_reserve_task', { ...args, p_task: task });
    if (!t.error && t.data) return { ...(t.data as PoolState), key };
    if (!missingFunction(t.error)) { console.error('usage_reserve_task failed', t.error?.code || ''); return null; }
    // Not applied yet: reserved as a plain call (a clean stop between calls).
  }
  const { data, error } = await db.rpc('usage_reserve', args);
  if (error || !data) { console.error('usage_reserve failed', error?.code || ''); return null; }
  return { ...(data as PoolState), key };
}

/** Replaces the reservation with the real cost. null = not recorded (logged; the reservation stays charged). */
export async function settleUsage(db: Rpc, key: string, actual: number): Promise<PoolState | null> {
  const { data, error } = await db.rpc('usage_settle', { p_key: key, p_actual: Math.max(0, Math.ceil(actual)) });
  if (error || !data) { console.error('usage_settle failed', error?.code || ''); return null; }
  return data as PoolState;
}

/** Meter units one pool credit costs when paid from Gold Coins: private.credit_pack_rate() in migration
 *  20261223130000_foggie_credit_packs.sql (text 1, a picture 70; listening has no coin price). Keep the two equal. */
export const PACK_RATE: Record<Pool, number | null> = { text: 1, image: 70, listen: null };

/**
 * What this pool can still pay for, in pool credits (text: meter units; image: pictures): the monthly allowance left
 * (capped by today's) PLUS what the Gold Coin balance (`credits`, meter units) buys. Before 2026-12-24 this counted only
 * the monthly allowance, so a free account with coins was told it had 0 left after every answer. null when unknown.
 */
export function leftOf(s: PoolState | null | undefined, pool: Pool = 'text'): number | null {
  if (!s) return null;
  const rate = PACK_RATE[pool];
  const coins = rate && typeof s.credits === 'number' ? Math.floor(Math.max(0, s.credits) / rate) : null;
  if (typeof s.monthly !== 'number' || typeof s.monthlyUsed !== 'number') return coins;
  let m = Math.max(0, s.monthly - s.monthlyUsed);
  if (typeof s.daily === 'number' && typeof s.dailyUsed === 'number') m = Math.min(m, Math.max(0, s.daily - s.dailyUsed));
  return m + (coins ?? 0);
}

const NOUN: Record<Pool, string> = { text: 'Gold Coins', image: 'Foggie pictures', listen: 'listening credits' };

/** Meter units in one Gold Coin (private.coin_units, migration 20261223130000_foggie_credit_packs.sql). */
export const COIN_UNITS = 20;

/** A text-pool amount as the website says it: Gold Coins, to one decimal ("7.5"); other pools unchanged. */
export function shown(pool: Pool, n: number): string {
  if (pool !== 'text') return String(n);
  const c = Math.floor((n / COIN_UNITS) * 10 + 1e-9) / 10; // down to a tenth, like the site (fog-account.js formatCoins)
  return c.toLocaleString('en-US', { maximumFractionDigits: 1 });
}

/** "1 January" from "2027-01-01". */
export function resetDate(iso: string | undefined): string {
  const d = iso ? new Date(iso + 'T00:00:00Z') : null;
  if (!d || isNaN(d.getTime())) return 'the 1st of next month';
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', timeZone: 'UTC' });
}

/**
 * The answer when a reservation was refused. Codes stay what the website already understands: 'plan' (the plan has
 * none of this) and 'daily_limit' (used up; `limit` says whether for today or for the month).
 */
export function refusal(pool: Pool, s: PoolState): { status: number; body: { error: string; code: string; limit?: string; allowance: Record<string, unknown> } } {
  const allowance = { pool, monthly: s.monthly ?? null, monthlyUsed: s.monthlyUsed ?? null, daily: s.daily ?? null, dailyUsed: s.dailyUsed ?? null, resetsOn: s.resetsOn ?? null, credits: s.credits ?? null };
  if (s.reason === 'plan') {
    const error = pool === 'image' ? 'Foggie pictures are paid with Gold Coins (3.5 Gold Coins a picture), and you have too few Gold Coins.'
      : pool === 'listen' ? 'Foggie listening is only part of subscriptions made before Fog of the Dragon became free.'
      : 'You have no Gold Coins left. Get more on the Gold Coins page.';
    return { status: 403, body: { error, code: 'plan', allowance } };
  }
  if (s.reason === 'daily') {
    const monthLeft = typeof s.monthly === 'number' && typeof s.monthlyUsed === 'number' ? Math.max(0, s.monthly - s.monthlyUsed) : null;
    return { status: 429, body: {
      error: `You’ve reached today’s limit of ${shown(pool, s.daily ?? 0)} ${NOUN[pool]}. It resets at midnight UTC${monthLeft != null ? `; ${shown(pool, monthLeft)} are left this month` : ''}.`,
      code: 'daily_limit', limit: 'daily', allowance } };
  }
  return { status: 429, body: {
    error: `You’ve used this month’s ${NOUN[pool]} (${shown(pool, s.monthly ?? 0)}). They come back on ${resetDate(s.resetsOn)}.`,
    code: 'daily_limit', limit: 'monthly', allowance } };
}
