-- =====================================================================================================================
-- Retire private.meeting_meter_tick() (owner, 2026-12-24: "make sure that nothing calls it")
--
-- Meeting in the Fog was removed on 2026-12-22. Its per-minute cron job (fod-meeting-meter) was unscheduled by
-- 20261223120000_purge_meeting_marketplace.sql and the meeting-fog Edge Function was deleted on 2026-12-23. Checked on the
-- FOD project before writing this: no cron job, trigger or other database function calls meeting_meter_tick, and only
-- the postgres role may execute it.
--
-- This keeps the function (nothing is dropped) but makes it do nothing, and takes execute away from every API role, so
-- even a forgotten caller can't bill or touch meeting rows again. The meeting tables are not changed.
-- Safe to run twice.
-- =====================================================================================================================

do $$
begin
  if to_regprocedure('private.meeting_meter_tick()') is not null then
    execute $f$
      create or replace function private.meeting_meter_tick()
      returns void
      language plpgsql
      security definer
      set search_path = ''
      as $body$
      begin
        -- Retired with Meeting in the Fog (2026-12-22). Intentionally does nothing.
        return;
      end;
      $body$
    $f$;
    execute 'revoke all on function private.meeting_meter_tick() from public, anon, authenticated, service_role';
    execute $c$comment on function private.meeting_meter_tick() is 'Retired 2026-12-24 with Meeting in the Fog: does nothing, callable by no API role.'$c$;
  end if;
end;
$$;
