-- =====================================================================================================================
-- Task grace: one forgiven task a month per account (2026-12-25, owner approved)
--
-- Keeps every plan's worst-case AI cost under 30% of its price: 3 grace tasks a month (up to 900 forgiven units,
-- $0.45) pushed Starter yearly to 31.7%; 1 task (300 units, $0.15) brings it to 25.6%. Only the limits change; the
-- other bounds (10 calls, 300 units, 6 hours) stay. No table, column or row is touched. Safe to run twice.
-- 20261225130000_task_grace.sql is applied on production (its "NOT APPLIED" header is out of date).
-- =====================================================================================================================
create or replace function private.task_grace_limits()
returns table (max_calls integer, max_units integer, tasks_per_month integer, max_age interval)
language sql immutable set search_path = ''
as $$ select 10, 300, 1, interval '6 hours' $$;
revoke all on function private.task_grace_limits() from public, anon, authenticated;
