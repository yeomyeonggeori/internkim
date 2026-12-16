-- A company that pays for its subscription holds group meetings in the browser.
-- Media goes through Cloudflare Realtime's SFU, never through the company's
-- computer, so a meeting holds only the bookkeeping the web app needs to hand a
-- browser the right tracks.
--
-- A meeting is reached by its id, the way a meeting link is: whoever started it
-- posts the link where the people who should join will read it, and any
-- member of the same company who holds the link may join. Row level security
-- cannot express "knows this id", so no client role is granted these tables;
-- the web app reads and writes them with the service key after it has checked
-- the caller's company.
--
-- meeting_attendee.id is the SFU's own session id. A browser may only receive
-- tracks from another attendee of the meeting it joined who is still there.
--
-- Whether a subscription pays was written inline in
-- company_payer_follows_its_subscription. It is now one function, read both
-- there and by the web app before a meeting starts.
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

create table public.meeting (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.company(id) on delete cascade,
  started_by uuid references public.member(id) on delete set null,
  started_at timestamptz not null default now()
);

create index meeting_company_id_idx on public.meeting (company_id);

create table public.meeting_attendee (
  id text primary key check (id ~ '^[A-Za-z0-9_-]{1,128}$'),
  meeting_id uuid not null references public.meeting(id) on delete cascade,
  member_id uuid not null references public.member(id) on delete cascade,
  published_tracks text[] not null default '{}',
  is_microphone_on boolean not null default true,
  is_camera_on boolean not null default true,
  joined_at timestamptz not null default now(),
  seen_at timestamptz not null default now(),
  left_at timestamptz
);

create index meeting_attendee_present_idx on public.meeting_attendee (meeting_id) where left_at is null;
create index meeting_attendee_member_id_idx on public.meeting_attendee (member_id);

alter table public.meeting enable row level security;
alter table public.meeting_attendee enable row level security;

revoke all on public.meeting, public.meeting_attendee from anon, authenticated;
grant select, insert, update, delete on public.meeting, public.meeting_attendee to service_role;

create function public.announce_meeting_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  meeting_company uuid;
begin
  select company_id into meeting_company from public.meeting where id = new.meeting_id;
  begin
    perform realtime.send('{}'::jsonb, 'meeting_changed', public.company_topic(meeting_company), true);
  exception when others then
    raise warning 'meeting change announcement failed: %', sqlerrm;
  end;
  return null;
end;
$$;

revoke execute on function public.announce_meeting_change() from public, anon, authenticated;

create trigger meeting_attendee_joined_announced
after insert on public.meeting_attendee
for each row execute function public.announce_meeting_change();

create trigger meeting_attendee_changed_announced
after update of published_tracks, is_microphone_on, is_camera_on, left_at on public.meeting_attendee
for each row
when (
  (old.published_tracks, old.is_microphone_on, old.is_camera_on, old.left_at)
  is distinct from (new.published_tracks, new.is_microphone_on, new.is_camera_on, new.left_at)
)
execute function public.announce_meeting_change();
