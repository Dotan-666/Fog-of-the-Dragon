/**
 * Paddle integration logic (supabase/functions/_shared/paddle.ts): webhook signature and its age, the price map, the
 * checkout request, and how webhook events map to plans, books and refunds. No network and no database.
 * Run with: node --test "tests/*.test.mjs"
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import * as pd from '../supabase/functions/_shared/paddle.ts';

const SECRET = 'pdl_ntfset_test_secret';
const NOW = 1_800_000_000;
const sig = (ts, body, secret = SECRET) => crypto.createHmac('sha256', secret).update(`${ts}:${body}`).digest('hex');
const PRICES = {
  plan_adventurer_monthly: 'pri_01adventurermo', plan_adventurer_yearly: 'pri_01adventureryr', plan_dm_monthly: 'pri_01dmmonthly000',
  plan_dm_yearly: 'pri_01dmyearly0000', plan_guild_monthly: 'pri_01guildmonthly', plan_guild_yearly: 'pri_01guildyearly0',
  book_free_owner: 'pri_01bookfree0000', book_adventurer_owner: 'pri_01bookadv00000', book_dm_owner: 'pri_01bookdm000000',
};
const REF = '3b241101-e2bb-4255-8caf-4136c566a962';

test('signature: HMAC-SHA256 of "ts:rawBody"; any h1 may match (rotation); old or future timestamps fail', async () => {
  const raw = JSON.stringify({ event_id: 'evt_01aaaaaaaaaa', event_type: 'subscription.updated', data: {} });
  const ok = (header, opts = {}) => pd.verifySignature(raw, header, SECRET, { nowSec: NOW, ...opts });
  assert.equal(await ok(`ts=${NOW};h1=${sig(NOW, raw)}`), true);
  assert.equal(await ok(`ts=${NOW};h1=${'0'.repeat(64)};h1=${sig(NOW, raw)}`), true, 'the second h1 (secret rotation) matches');
  assert.equal(await ok(`ts=${NOW};h1=${sig(NOW, raw).toUpperCase()}`), true, 'hex case does not matter');
  assert.equal(await pd.verifySignature(raw + ' ', `ts=${NOW};h1=${sig(NOW, raw)}`, SECRET, { nowSec: NOW }), false, 'a changed body fails');
  assert.equal(await ok(`ts=${NOW};h1=${sig(NOW, raw, 'other')}`), false, 'a wrong secret fails');
  assert.equal(await ok(`ts=${NOW - 301};h1=${sig(NOW - 301, raw)}`), false, 'older than 5 minutes: a replayed request fails');
  assert.equal(await ok(`ts=${NOW + 301};h1=${sig(NOW + 301, raw)}`), false, 'from the future fails');
  assert.equal(await ok(`ts=${NOW - 200};h1=${sig(NOW - 200, raw)}`), true, 'within the tolerance');
  assert.equal(await ok(`ts=${NOW + 1};h1=${sig(NOW, raw)}`), false, 'the timestamp is part of what is signed');
  for (const bad of [null, '', 'h1=abc', `ts=${NOW}`, 'ts=abc;h1=00', 'garbage', `ts=${NOW};h1=`]) assert.equal(await ok(bad), false, String(bad));
  assert.equal(await pd.verifySignature(raw, `ts=${NOW};h1=${sig(NOW, raw, '')}`, '', { nowSec: NOW }), false, 'no secret configured never verifies');
  assert.equal(await pd.sign(String(NOW), raw, SECRET), sig(NOW, raw), 'matches Node’s own HMAC');
});

test('price map: Paddle price ids for known products only, each used once', () => {
  assert.deepEqual({ ...pd.parsePrices(JSON.stringify(PRICES)).prices }, PRICES);
  assert.match(pd.parsePrices(undefined).error, /not set/);
  assert.match(pd.parsePrices('{oops').error, /valid JSON/);
  assert.match(pd.parsePrices('[]').error, /object/);
  assert.match(pd.parsePrices('{"one_shot":"pri_01aaaaaaaaaa"}').error, /unknown key/, 'One-Shot is no longer sold');
  assert.match(pd.parsePrices('{"plan_dm_monthly":"123"}').error, /pri_/);
  assert.match(pd.parsePrices('{"plan_dm_monthly":"pri_01aaaaaaaaaa","plan_dm_yearly":"pri_01aaaaaaaaaa"}').error, /twice/);
  assert.equal(pd.productForPrice('pri_01guildmonthly', PRICES), 'plan_guild_monthly');
  assert.equal(pd.productForPrice('pri_unknown', PRICES), null);
  assert.equal(pd.isPlanKey('plan_guild_yearly'), true);
  assert.equal(pd.isPlanKey('book_dm_owner'), false);
  assert.equal(pd.isProductKey('__proto__'), false);
  assert.equal(pd.apiBase('production'), 'https://api.paddle.com');
  assert.equal(pd.apiBase(undefined), 'https://sandbox-api.paddle.com', 'sandbox unless production is set');
});

test('checkout request: one catalog price; our reference travels in custom data; plan changes are prorated on the same subscription', () => {
  const body = pd.transactionBody({ priceId: 'pri_01bookdm000000', ref: REF, product: 'book_dm_owner', campaignId: '11111111-1111-4111-8111-111111111111' });
  assert.deepEqual(body.items, [{ price_id: 'pri_01bookdm000000', quantity: 1 }]);
  assert.deepEqual(body.custom_data, { fod_ref: REF, fod_product: 'book_dm_owner', fod_campaign: '11111111-1111-4111-8111-111111111111' });
  assert.equal(JSON.stringify(body).includes('user_id'), false, 'no user id: the server knows the buyer from its own record');
  assert.deepEqual(pd.planChangeBody('pri_01guildmonthly'), { items: [{ price_id: 'pri_01guildmonthly', quantity: 1 }], proration_billing_mode: 'prorated_immediately', on_payment_failure: 'prevent_change' });
});

const subEvent = (status, extra = {}) => ({
  event_id: 'evt_01subevent0001', event_type: 'subscription.updated', occurred_at: '2026-12-11T10:00:00Z',
  data: { id: 'sub_01subscription', status, customer_id: 'ctm_01customer000', custom_data: { fod_ref: REF }, updated_at: '2026-12-11T09:59:59Z',
    items: [{ price: { id: 'pri_01guildmonthly' }, quantity: 1 }], current_billing_period: { starts_at: '2026-12-01T00:00:00Z', ends_at: '2027-01-01T00:00:00Z' }, ...extra },
});

test('events: subscriptions map to plan, status and access end', () => {
  const a = pd.interpretEvent(subEvent('active', { scheduled_change: { action: 'cancel', effective_at: '2027-01-01T00:00:00Z' } }), PRICES);
  assert.deepEqual([a.type, a.planId, a.status, a.periodEnd, a.ref, a.customerId, a.subscriptionId], ['plan', 'guildmaster', 'active', '2027-01-01T00:00:00Z', REF, 'ctm_01customer000', 'sub_01subscription'], 'a scheduled cancel keeps access to the period end');
  assert.equal(pd.interpretEvent(subEvent('trialing'), PRICES).status, 'active');
  assert.deepEqual([pd.interpretEvent(subEvent('past_due'), PRICES).status, pd.interpretEvent(subEvent('past_due'), PRICES).periodEnd], ['past_due', '2027-01-01T00:00:00Z']);
  const c = pd.interpretEvent(subEvent('canceled', { current_billing_period: null, canceled_at: '2026-12-11T09:00:00Z' }), PRICES);
  assert.deepEqual([c.status, c.periodEnd], ['canceled', '2026-12-11T09:00:00Z'], 'cancelled: access ends when it took effect');
  const p = pd.interpretEvent(subEvent('paused', { current_billing_period: null, paused_at: '2026-12-11T08:00:00Z' }), PRICES);
  assert.deepEqual([p.status, p.periodEnd], ['canceled', '2026-12-11T08:00:00Z']);
  const created = pd.interpretEvent({ ...subEvent('active', { transaction_id: 'txn_01firstpayment' }), event_type: 'subscription.created' }, PRICES);
  assert.equal(created.transactionId, 'txn_01firstpayment');
  assert.equal(pd.interpretEvent(subEvent('active', { custom_data: { fod_ref: 'not-a-uuid' } }), PRICES).ref, null, 'a malformed reference is dropped');
  assert.equal(pd.interpretEvent(subEvent('active', { items: [{ price: { id: 'pri_01bookdm000000' } }] }), PRICES).type, 'ignore', 'a book price is not a plan');
  assert.equal(pd.interpretEvent(subEvent('active', { items: [{ price: { id: 'pri_someoneelse' } }] }), PRICES).type, 'ignore');
  assert.equal(pd.interpretEvent(subEvent('weird'), PRICES).type, 'ignore');
  assert.equal(pd.interpretEvent(subEvent('active', { id: 'not_a_sub' }), PRICES).type, 'ignore');
});

test('events: a completed book transaction, refunds and chargebacks; everything else is ignored', () => {
  const txn = { event_id: 'evt_01txn000000001', event_type: 'transaction.completed', data: { id: 'txn_01bookpaid0000', status: 'completed', currency_code: 'USD', custom_data: { fod_ref: REF },
    items: [{ price: { id: 'pri_01bookfree0000' }, quantity: 1 }], details: { totals: { total: '2499', grand_total: '2499' } } } };
  assert.deepEqual(pd.interpretEvent(txn, PRICES), { type: 'book', transactionId: 'txn_01bookpaid0000', ref: REF, amountCents: 2499, currency: 'usd' });
  const subPay = { ...txn, data: { ...txn.data, subscription_id: 'sub_01subscription', items: [{ price: { id: 'pri_01dmmonthly000' } }] } };
  assert.equal(pd.interpretEvent(subPay, PRICES).type, 'ignore', 'subscription payments: the subscription events carry the plan');
  const adj = pd.interpretEvent({ event_id: 'evt_01adj000000001', event_type: 'adjustment.updated', data: { id: 'adj_01aaaaaaaaaa', action: 'refund', type: 'full', status: 'approved', transaction_id: 'txn_01bookpaid0000', subscription_id: null } }, PRICES);
  assert.deepEqual(adj, { type: 'adjustment', transactionId: 'txn_01bookpaid0000', subscriptionId: null, action: 'refund', kind: 'full', status: 'approved' });
  assert.equal(pd.interpretEvent({ event_type: 'customer.updated', data: {} }, PRICES).type, 'ignore');
  assert.equal(pd.interpretEvent({}, PRICES).type, 'ignore');
});

test('Edge Functions: the webhook verifies before parsing, claims each event once, and never trusts a user id from Paddle', () => {
  const hook = fs.readFileSync(new URL('../supabase/functions/payments-webhook/index.ts', import.meta.url), 'utf8');
  assert.ok(hook.indexOf('verifySignature') < hook.indexOf('JSON.parse'), 'signature first, then parse');
  assert.ok(hook.indexOf('payment_event_claim') < hook.indexOf('interpretEvent(ev'), 'claim the event before applying it');
  assert.match(hook, /Paddle-Signature/);
  const shared = fs.readFileSync(new URL('../supabase/functions/_shared/paddle.ts', import.meta.url), 'utf8');
  assert.doesNotMatch(shared.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, ''), /user_id/, 'no user id read from or sent in custom data');
  const co = fs.readFileSync(new URL('../supabase/functions/payments-checkout/index.ts', import.meta.url), 'utf8');
  assert.match(co, /payment_checkout_open/);
  assert.match(co, /book_price_key/, 'the book price comes from the server');
  assert.doesNotMatch(co, /body\.price|body\.priceId|body\.amount/, 'the browser never chooses the price');
});
