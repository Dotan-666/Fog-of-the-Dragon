/**
 * Admin page (JS/Dashboard/admin/admin-page.js): the alert rules, and that the page is read-only and holds no secret.
 * The database function it reads (admin_overview) is tested in tests/db/rls.test.mjs. Run with: node --test "tests/*.test.mjs"
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { ROOT } from './helpers/sandbox.mjs';

const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const sandbox = { console }; sandbox.window = sandbox; vm.createContext(sandbox);
vm.runInContext(read('JS/Dashboard/admin/admin-page.js'), sandbox);
const alertsFrom = (o) => JSON.parse(JSON.stringify(sandbox.FogAdminPage.alertsFrom(o))); // out of the vm realm, so deepEqual compares plain arrays
const calm = () => ({ capacity: { level: 0, forecast: { usedMinutes: 900, quotaMinutes: 5000 } }, payments: { stuck: 0, failedLast7Days: 0, demoPayments: false } });

test('nothing to report when all is calm; nothing breaks on empty data', () => {
  assert.deepEqual(alertsFrom(calm()), []);
  assert.deepEqual(alertsFrom(null), []);
  assert.deepEqual(alertsFrom({}), []);
});

test('capacity alerts follow the level, the forecast and the measured use', () => {
  const o = calm(); o.capacity.level = 5;
  assert.equal(alertsFrom(o)[0].level, 'bad');
  assert.match(alertsFrom(o)[0].text, /No new Meeting calls/);
  const l2 = calm(); Object.assign(l2.capacity, { level: 2, name: 'Free paused for new calls', why: 'projected 4,800 min' });
  assert.match(alertsFrom(l2)[0].text, /Capacity level 2 \(Free paused for new calls\): projected 4,800 min/);
  const w = calm(); w.capacity.level = 1;
  assert.equal(alertsFrom(w)[0].level, 'warn');
  const run = calm(); run.capacity.forecast.runsOutAt = '2026-12-21T09:00:00Z';
  assert.match(alertsFrom(run)[0].text, /5,000-minute quota runs out/);
  const hi = calm(); hi.capacity.forecast.usedMinutes = 4100;
  assert.match(alertsFrom(hi)[0].text, /4,100 of 5,000 provider minutes/);
});

test('payment alerts: stuck events are urgent, failed ones a warning, demo payments are noted', () => {
  const o = calm(); Object.assign(o.payments, { stuck: 2, failedLast7Days: 1, demoPayments: true });
  const a = alertsFrom(o);
  assert.deepEqual(a.map((x) => x.level), ['bad', 'warn', 'info']);
  assert.match(a[0].text, /2 payment events are stuck/);
  assert.match(a[1].text, /1 payment event failed/);
});

test('the admin page only reads: two read functions, no writes, no keys, and its text is escaped', () => {
  const page = read('JS/Dashboard/admin/admin-page.js'), link = read('JS/Dashboard/admin/admin-link.js');
  const code = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
  const calls = [...(code(page) + code(link)).matchAll(/rpc\('([a-z_]+)'/g)].map((m) => m[1]).sort();
  assert.deepEqual(calls, ['admin_overview', 'am_i_admin']);
  assert.ok(!/\.(insert|update|delete|upsert)\(|\.from\(|localStorage|fetch\(|api[_-]?key|service_role/i.test(code(page) + code(link)), 'no writes, no table reads, no secret');
  for (const field of ['r.campaign', 'r.plan', 't.reason', 'e.type', 'e.result', 's.provider', 's.plan', 's.status', 'e.status']) {
    assert.ok(code(page).includes('esc(' + field) || code(page).includes('pill(' + field) , field + ' (text that comes from users or the server) goes through esc() or pill() before it is placed in the page');
  }
  const sql = read('supabase/migrations/20261212170000_admin_dashboard.sql');
  assert.ok(/private\.is_admin\(auth\.uid\(\)\)/.test(sql) && /revoke all on function public\.admin_overview\(\) from public, anon/.test(sql));
  assert.ok(!/\b(insert into|update public|delete from)\b/i.test(sql.replace(/--.*$/gm, '')), 'the migration adds no write path');
});
