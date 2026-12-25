/**
 * Supabase Edge Function: Paddle webhook receiver. The ONLY place subscriptions and purchases are recorded.
 *
 * Deploy WITHOUT JWT verification (Paddle can't send one; the signature is the authentication):
 *   supabase functions deploy payments-webhook --no-verify-jwt
 * Notification destination in Paddle (Developer tools → Notifications), one per environment (sandbox, then live):
 *   URL      https://<project-ref>.supabase.co/functions/v1/payments-webhook
 *   Events   subscription.created, subscription.activated, subscription.updated, subscription.past_due, subscription.paused,
 *            subscription.resumed, subscription.canceled, transaction.completed, adjustment.created, adjustment.updated
 *
 * Secrets (supabase secrets set …; never in the frontend or in Git):
 *   PADDLE_WEBHOOK_SECRET  the destination's secret key (pdl_ntfset_…)
 *   PADDLE_PRICES          JSON: our product keys → Paddle price ids (same value as payments-checkout)
 *   PADDLE_PORTAL_URL      optional: your Paddle customer portal link (https), saved as the account's "Manage subscription"
 * SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are provided by the Edge runtime.
 *
 * Steps: verify the signature (and its age) → claim the event id once (payment_events) → apply → record the result.
 * 200 for everything handled or deliberately ignored; 5xx only when a retry can help (Paddle retries with backoff).
 */
import { createClient } from 'npm:@supabase/supabase-js@2.118.0';
import { interpretEvent, parsePrices, verifySignature, type PaddleEvent } from '../_shared/paddle.ts';

function reply(status: number, body: unknown) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return reply(405, { error: 'Method not allowed' });
  const secret = Deno.env.get('PADDLE_WEBHOOK_SECRET');
  const parsed = parsePrices(Deno.env.get('PADDLE_PRICES'));
  if (!secret || 'error' in parsed) return reply(503, { error: 'Payments are not configured on the server.' });

  // The signature covers the exact bytes received: read the body as text before anything else.
  const raw = await req.text();
  if (raw.length > 1_000_000) return reply(413, { error: 'Request too large.' });
  if (!(await verifySignature(raw, req.headers.get('Paddle-Signature'), secret))) return reply(401, { error: 'Invalid signature.' });

  let ev: PaddleEvent;
  try { ev = JSON.parse(raw); } catch { return reply(400, { error: 'Invalid JSON.' }); }
  const eventId = typeof ev?.event_id === 'string' ? ev.event_id : '';
  if (!/^evt_[a-z0-9]{10,60}$/.test(eventId)) return reply(400, { error: 'Missing event id.' });

  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
  const occurred = typeof ev.occurred_at === 'string' && !Number.isNaN(Date.parse(ev.occurred_at)) ? ev.occurred_at : null;
  const claim = await db.rpc('payment_event_claim', { p_event: eventId, p_type: String(ev.event_type || ''), p_occurred: occurred });
  if (claim.error) { console.error('payment_event_claim failed', claim.error.message); return reply(500, { error: 'Could not record the event.' }); }
  if (claim.data === 'duplicate') return reply(200, { ok: true, duplicate: true });
  if (claim.data === 'busy') return reply(503, { error: 'This event is being handled; try again shortly.' });

  const done = (status: 'processed' | 'ignored' | 'failed', result: string) => db.rpc('payment_event_done', { p_event: eventId, p_status: status, p_result: result });

  const action = interpretEvent(ev, parsed.prices);
  if (action.type === 'ignore') { await done('ignored', action.reason); return reply(200, { ok: true, ignored: action.reason }); }

  let res: { data: unknown; error: { message: string } | null };
  if (action.type === 'plan') {
    const portal = Deno.env.get('PADDLE_PORTAL_URL') || null;
    res = await db.rpc('apply_paddle_subscription', {
      p_subscription: action.subscriptionId, p_ref: action.ref, p_transaction: action.transactionId, p_plan: action.planId, p_status: action.status,
      p_period_end: action.periodEnd, p_customer: action.customerId, p_portal_url: portal && /^https:\/\//.test(portal) ? portal : null, p_updated_at: action.updatedAt,
    });
  } else if (action.type === 'credits') {
    res = await db.rpc('apply_paddle_credits', { p_transaction: action.transactionId, p_ref: action.ref });
  } else if (action.type === 'supporter') {
    // Supporter cosmetics (migration 20261225120000_tiers_supporter_cosmetics.sql): a one-time purchase (kept for good) or a
    // Supporter subscription of its own. Never touches account_plans, so it can't change a plan.
    res = await db.rpc('apply_paddle_supporter', {
      p_mode: action.mode, p_product: action.product, p_subscription: action.subscriptionId, p_transaction: action.transactionId, p_ref: action.ref,
      p_status: action.status, p_period_end: action.periodEnd, p_customer: action.customerId, p_updated_at: action.updatedAt,
    });
  } else if (action.type === 'book') {
    res = await db.rpc('apply_paddle_book', { p_transaction: action.transactionId, p_ref: action.ref, p_amount: action.amountCents, p_currency: action.currency || 'usd' });
  } else {
    res = await db.rpc('apply_paddle_adjustment', { p_transaction: action.transactionId, p_subscription: action.subscriptionId, p_action: action.action, p_type: action.kind, p_status: action.status });
  }
  if (res.error) {
    console.error('payment event failed', eventId, action.type, res.error.message);
    await done('failed', `${action.type}: ${res.error.message}`.slice(0, 300));
    return reply(500, { error: 'Could not record the event.' });
  }
  const result = String(res.data);
  // Nothing to apply to (a checkout we did not open, a campaign that was deleted): record it for the admin, don't retry.
  if (/^unknown_|^no_match$/.test(result)) console.error('payment event matched nothing', eventId, action.type, result);
  if (result === 'duplicate_needs_refund') console.error('Second paid book for one campaign: refund transaction', action.type === 'book' ? action.transactionId : '');
  if (/chargeback/.test(result)) console.error('Chargeback: access revoked', eventId, result);
  await done('processed', `${action.type}: ${result}`);
  return reply(200, { ok: true, result });
});
