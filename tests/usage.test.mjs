/**
 * Monthly allowances in the Edge Functions (supabase/functions/_shared/usage.ts, ai-cost.ts): the pure parts.
 * The counting itself is in the database and tested in tests/db/rls.test.mjs ("usage counters …").
 *   node --test tests/usage.test.mjs
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { ROOT } from './helpers/sandbox.mjs';
import * as usage from '../supabase/functions/_shared/usage.ts';
import * as cost from '../supabase/functions/_shared/ai-cost.ts';

const code = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');

test('refusals: the plan has none (403 plan) vs used up today or this month (429 daily_limit, which the website already shows)', () => {
  let r = usage.refusal('image', { ok: false, reason: 'plan', monthly: 0, resetsOn: '2027-01-01' });
  assert.deepEqual([r.status, r.body.code], [403, 'plan']);
  assert.match(r.body.error, /Adventurer plan \(10 a month\)/);
  assert.match(usage.refusal('listen', { ok: false, reason: 'plan' }).body.error, /Dungeon Master plan/);

  r = usage.refusal('text', { ok: false, reason: 'daily', monthly: 1500, monthlyUsed: 300, daily: 150, dailyUsed: 150, resetsOn: '2027-01-01' });
  assert.deepEqual([r.status, r.body.code, r.body.limit], [429, 'daily_limit', 'daily']);
  assert.match(r.body.error, /today’s limit of 150 Foggie credits.*midnight UTC; 1200 are left this month/);

  r = usage.refusal('text', { ok: false, reason: 'monthly', monthly: 100, monthlyUsed: 100, daily: 10, dailyUsed: 4, resetsOn: '2027-01-01' });
  assert.deepEqual([r.status, r.body.limit], [429, 'monthly']);
  assert.match(r.body.error, /this month’s Foggie credits \(100\)\. They come back on 1 January\. Higher plans include more\./);
  assert.deepEqual(r.body.allowance, { pool: 'text', monthly: 100, monthlyUsed: 100, daily: 10, dailyUsed: 4, resetsOn: '2027-01-01' });
});

test('left: the smaller of the month and the day; unknown when the database said nothing', () => {
  assert.equal(usage.leftOf({ ok: true, monthly: 2500, monthlyUsed: 2400, daily: 250, dailyUsed: 10 }), 100);
  assert.equal(usage.leftOf({ ok: true, monthly: 2500, monthlyUsed: 100, daily: 250, dailyUsed: 240 }), 10);
  assert.equal(usage.leftOf({ ok: true, monthly: 1200, monthlyUsed: 1300, daily: null, dailyUsed: null }), 0, 'never negative');
  assert.equal(usage.leftOf(null), null);
  assert.equal(usage.resetDate('2027-02-01'), '1 February');
  assert.equal(usage.resetDate(undefined), 'the 1st of next month');
});

test('keys: unique per request, within the database limits (8–200 characters)', () => {
  const a = usage.usageKey('foggy-assistant:chat');
  const b = usage.usageKey('foggy-assistant:chat');
  assert.notEqual(a, b);
  assert.ok(a.length >= 8 && a.length <= 200);
  assert.ok(usage.usageKey('x'.repeat(500)).length <= 200);
});

test('reserve/settle call the service-only database functions with the right arguments', async () => {
  const calls = [];
  const db = { rpc: async (fn, args) => { calls.push([fn, args]); return fn === 'usage_reserve' ? { data: { ok: true, reserved: 7 }, error: null } : { data: { ok: true, amount: 3 }, error: null }; } };
  const r = await usage.reserveUsage(db, { account: 'u1', pool: 'text', amount: 7.2, source: 'foggy-generate:npc', campaignId: null });
  assert.equal(r.ok, true);
  assert.deepEqual(calls[0][1], { p_account: 'u1', p_pool: 'text', p_amount: 8, p_min: 1, p_key: r.key, p_source: 'foggy-generate:npc', p_campaign: null });
  await usage.settleUsage(db, r.key, 2.1);
  assert.deepEqual(calls[1], ['usage_settle', { p_key: r.key, p_actual: 3 }]);
  const broken = { rpc: async () => ({ data: null, error: { code: 'XX' } }) };
  assert.equal(await usage.reserveUsage(broken, { account: 'u1', pool: 'image', amount: 1, source: 'x' }), null, 'no answer: the caller refuses (503), never generates for free');
});

test('cost: the reservation covers the most a call can cost; the charge is the real token count', () => {
  const body = { contents: [{ parts: [{ text: 'x'.repeat(3000) }] }] };
  const most = cost.maxCredits('gemini-3.5-flash-lite', body, 4096);
  const real = cost.actualCredits('gemini-3.5-flash-lite', body, { usageMetadata: { promptTokenCount: 900, candidatesTokenCount: 400 } });
  assert.ok(real <= most, 'a normal answer never costs more than was reserved');
  assert.equal(real, cost.creditsFor(cost.costUsd('gemini-3.5-flash-lite', 900, 400)));
  assert.equal(cost.actualCredits('gemini-3.5-flash-lite', body, { candidates: [] }) >= 1, true, 'no token count: estimated, at least 1');
});

test('every AI function reserves on the server before calling the model, and none keeps a per-day count of its own', () => {
  for (const [f, pool] of [['foggy-assistant', 'text'], ['foggy-generate', 'text'], ['foggy-image', 'image'], ['foggy-listen', 'listen'], ['character-guide-ai', 'text']]) {
    const src = code(`supabase/functions/${f}/index.ts`);
    assert.match(src, new RegExp(`reserveUsage\\([^)]*pool: '${pool}'`), f + ' reserves from the ' + pool + ' pool');
    assert.match(src, /settleUsage\(/, f + ' charges the real cost');
    const handler = src.slice(src.indexOf('Deno.serve('));
    const call = handler.search(/callGemini\(|geminiProvider\(key|fetch\(`https:\/\/generativelanguage/);
    assert.ok(call > 0 && handler.indexOf('reserveUsage(') < call, f + ': reserved before the model is called');
    const codeOnly = src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
    assert.doesNotMatch(codeOnly, /FOGGY_DAILY_|foggy_usage/, f + ': no old daily counter');
  }
});
