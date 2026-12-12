/**
 * Supabase Edge Function: opens the Paddle customer portal for the signed-in user ("Manage subscription": cancel, change
 * the payment method, invoices). Portal links are temporary, so one is created on each request and never stored.
 *
 * Deploy:  supabase functions deploy payments-portal          (JWT verification stays ON)
 * Request: POST {}
 * Reply:   { "url": "https://customer-portal.paddle.com/…" }  (overview of the account's subscription)
 *
 * Secrets: PADDLE_API_KEY (with customer_portal_session.write), PADDLE_ENV. SUPABASE_* are provided by the Edge runtime.
 */
import { createClient } from 'npm:@supabase/supabase-js@2.118.0';
import { apiBase } from '../_shared/paddle.ts';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
function reply(status: number, body: unknown) {
  return new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return reply(405, { error: 'Method not allowed' });
  const apiKey = Deno.env.get('PADDLE_API_KEY');
  const service = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!apiKey || !service) return reply(503, { error: 'Payments are not configured on the server yet.' });

  const auth = req.headers.get('Authorization') || '';
  const token = auth.replace(/^Bearer\s+/i, '');
  if (!token) return reply(401, { error: 'Sign in first.' });
  const user = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: auth } }, auth: { persistSession: false } });
  const { data: u, error: ue } = await user.auth.getUser(token);
  if (ue || !u?.user) return reply(401, { error: 'Sign in first.' });

  const admin = createClient(Deno.env.get('SUPABASE_URL')!, service, { auth: { persistSession: false } });
  const { data: acct } = await admin.rpc('paddle_account', { p_user: u.user.id });
  const customer = acct?.customer;
  if (typeof customer !== 'string' || !/^ctm_[a-z0-9]{10,60}$/.test(customer)) return reply(404, { error: 'There is no Paddle subscription on this account.' });
  const subs = typeof acct.subscription === 'string' ? [acct.subscription] : [];

  try {
    const res = await fetch(`${apiBase(Deno.env.get('PADDLE_ENV'))}/customers/${encodeURIComponent(customer)}/portal-sessions`, {
      method: 'POST', headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ subscription_ids: subs }),
    });
    const json = await res.json().catch(() => null);
    const url = json?.data?.urls?.general?.overview;
    if (!res.ok || typeof url !== 'string' || !/^https:\/\//.test(url)) {
      console.error('Paddle portal session failed', res.status, JSON.stringify(json?.error || json));
      return reply(502, { error: 'The subscription page could not be opened. Try again in a moment.' });
    }
    return reply(200, { url });
  } catch (e) {
    console.error('Paddle unreachable', (e as Error).message);
    return reply(502, { error: 'The payment provider could not be reached. Try again in a moment.' });
  }
});
