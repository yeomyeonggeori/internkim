-- A company that pays for its subscription holds group calls in the browser.
-- Media goes through Cloudflare Realtime's SFU, never through the company's
-- computer, so a call holds only the bookkeeping the web app needs to hand a
-- browser the right tracks.
--
-- A call is reached by its id, the way a meeting link is: whoever started it
-- posts the link where the people who should join will read it, and any
-- member of the same company who holds the link may join. Row level security
-- cannot express "knows this id", so no client role is granted these tables;
-- the web app reads and writes them with the service key after it has checked
-- the caller's company.
--
-- call_session.id is the SFU's own session id. A browser may only receive
-- tracks from a session of the call it joined that is still there.
--
-- Whether a subscription pays was written inline in
-- company_payer_follows_its_subscription. It is now one function, read both
-- there and by the web app before a call starts.
--
-- To go back, drop the two tables and their trigger function, restore
-- public.company_payer_follows_its_subscription() as
-- 20261117000001_the_subscription_decides_who_pays_for_models.sql defines it,
-- and drop public.subscription_status_pays and public.company_subscription_pays.

create function public.subscription_status_pays(status text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select coalesce(status in ('active', 'trialing'), false);
$$;

create function public.company_subscription_pays(target_company uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    (select public.subscription_status_pays(subscription_status) from public.company where id = target_company),
    false
  );
$$;

revoke execute on function public.company_subscription_pays(uuid) from public, anon, authenticated;
grant execute on function public.company_subscription_pays(uuid) to service_role;

create or replace function public.company_payer_follows_its_subscription()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.uses_own_model_key := not public.subscription_status_pays(new.subscription_status);
  return new;
end;
$$;

create table public.call (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.company(id) on delete cascade,
  started_by uuid references public.member(id) on delete set null,
  started_at timestamptz not null default now()
);

create index call_company_id_idx on public.call (company_id);

create table public.call_session (
  id text primary key check (id ~ '^[A-Za-z0-9_-]{1,128}$'),
  call_id uuid not null references public.call(id) on delete cascade,
  member_id uuid not null references public.member(id) on delete cascade,
  published_tracks text[] not null default '{}',
  is_microphone_on boolean not null default true,
  is_camera_on boolean not null default true,
  joined_at timestamptz not null default now(),
  seen_at timestamptz not null default now(),
  left_at timestamptz
);

create index call_session_present_idx on public.call_session (call_id) where left_at is null;
create index call_session_member_id_idx on public.call_session (member_id);

alter table public.call enable row level security;
alter table public.call_session enable row level security;

revoke all on public.call, public.call_session from anon, authenticated;
grant select, insert, update, delete on public.call, public.call_session to service_role;

create function public.announce_call_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  call_company uuid;
begin
  select company_id into call_company from public.call where id = new.call_id;
  begin
    perform realtime.send('{}'::jsonb, 'call_changed', public.company_topic(call_company), true);
  exception when others then
    raise warning 'call change announcement failed: %', sqlerrm;
  end;
  return null;
end;
$$;

revoke execute on function public.announce_call_change() from public, anon, authenticated;

create trigger call_session_joined_announced
after insert on public.call_session
for each row execute function public.announce_call_change();

create trigger call_session_changed_announced
after update of published_tracks, is_microphone_on, is_camera_on, left_at on public.call_session
for each row
when (
  (old.published_tracks, old.is_microphone_on, old.is_camera_on, old.left_at)
  is distinct from (new.published_tracks, new.is_microphone_on, new.is_camera_on, new.left_at)
)
execute function public.announce_call_change();
