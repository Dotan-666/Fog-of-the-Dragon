-- =============================================================================
-- Contact form that works without an email app (owner, 2026-12-18)
--
-- The Contact page used a mailto: link, which does nothing for visitors without an email app. Now the form saves the
-- message in this table and the admin page (#admin) lists it.
--
--   public.contact_messages          the messages. Nobody can read or change it from the website (no policies, no grants).
--   public.submit_contact_message()  the ONLY way in: callable by visitors and signed-in users; checks the fields, a hidden
--                                    "honeypot" field and simple limits (30 messages an hour in total, 3 a day per email
--                                    address), and returns 'ok' or a short reason.
--   public.admin_contact_messages()  admins only: the latest 100 messages, newest first.
--   public.admin_contact_mark()      admins only: mark a message new / done.
--
-- Additive: no existing table or function changes. Safe to run again.
-- =============================================================================

create table if not exists public.contact_messages (
  id         bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  name       text not null check (char_length(btrim(name)) between 1 and 100),
  email      text not null check (char_length(email) between 5 and 200),
  topic      text not null default 'other' check (topic in ('bug', 'feature', 'account', 'billing', 'general', 'other')),
  message    text not null check (char_length(btrim(message)) between 5 and 4000),
  status     text not null default 'new' check (status in ('new', 'done')),
  handled_at timestamptz
);
create index if not exists contact_messages_created on public.contact_messages (created_at desc);
revoke all on public.contact_messages from anon, authenticated;
alter table public.contact_messages enable row level security;   -- no policies: only the functions below reach it

create or replace function public.submit_contact_message(p_name text, p_email text, p_topic text, p_message text, p_website text default '')
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  n text := btrim(coalesce(p_name, ''));
  e text := lower(btrim(coalesce(p_email, '')));
  m text := btrim(coalesce(p_message, ''));
  t text := lower(btrim(coalesce(p_topic, '')));
begin
  -- A bot fills the hidden field; it is told "ok" and nothing is stored.
  if btrim(coalesce(p_website, '')) <> '' then return 'ok'; end if;
  if char_length(n) < 1 or char_length(n) > 100 then return 'Please enter your name.'; end if;
  if e !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or char_length(e) > 200 then return 'Please enter a valid email address.'; end if;
  if char_length(m) < 5 then return 'Please write a message.'; end if;
  if char_length(m) > 4000 then return 'That message is too long (4,000 characters at most).'; end if;
  if t not in ('bug', 'feature', 'account', 'billing', 'general', 'other') then t := 'other'; end if;
  if (select count(*) from public.contact_messages where created_at > now() - interval '1 hour') >= 30
     or (select count(*) from public.contact_messages where email = e and created_at > now() - interval '1 day') >= 3 then
    return 'Too many messages right now. Please try again later, or email support@fogofthedragon.com.';
  end if;
  insert into public.contact_messages (name, email, topic, message) values (n, e, t, m);
  return 'ok';
end;
$$;
revoke all on function public.submit_contact_message(text, text, text, text, text) from public;
grant execute on function public.submit_contact_message(text, text, text, text, text) to anon, authenticated;

create or replace function public.admin_contact_messages()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not private.is_admin(auth.uid()) then
    raise exception 'Not available' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'open', (select count(*) from public.contact_messages where status = 'new'),
    'messages', coalesce((select jsonb_agg(to_jsonb(x) order by x."createdAt" desc)
                            from (select c.id, c.created_at as "createdAt", c.name, c.email, c.topic, c.message, c.status
                                    from public.contact_messages c order by c.created_at desc limit 100) x), '[]'::jsonb));
end;
$$;
revoke all on function public.admin_contact_messages() from public, anon;
grant execute on function public.admin_contact_messages() to authenticated;

create or replace function public.admin_contact_mark(p_id bigint, p_status text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.is_admin(auth.uid()) then
    raise exception 'Not available' using errcode = '42501';
  end if;
  if p_status not in ('new', 'done') then
    raise exception 'Unknown status' using errcode = '22023';
  end if;
  update public.contact_messages set status = p_status, handled_at = case when p_status = 'done' then now() end where id = p_id;
end;
$$;
revoke all on function public.admin_contact_mark(bigint, text) from public, anon;
grant execute on function public.admin_contact_mark(bigint, text) to authenticated;
