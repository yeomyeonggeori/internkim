create function internal.subscription_keeps_files(status text)
returns boolean language sql immutable set search_path = ''
as $$
  select coalesce(status in ('active', 'trialing', 'past_due', 'unpaid'), false);
$$;

comment on function internal.subscription_keeps_files(text) is
  'whether a subscription in this Stripe status holds its included file capacity: a failing card still does, an ended subscription does not';

create function internal.files_stay_after_a_subscription()
returns interval language sql immutable set search_path = ''
as $$
  select interval '90 days';
$$;

comment on function internal.files_stay_after_a_subscription() is
  'how long a company keeps its capacity, and so its kept messenger attachments, after its subscription fully ends';

alter table public.company add column subscription_ended_at timestamptz;

comment on column public.company.subscription_ended_at is
  'when the subscription fully ended, written once when it becomes canceled and cleared when the company subscribes again; a failing card leaves it alone';

create function internal.company_subscription_ends()
returns trigger language plpgsql set search_path = ''
as $$
begin
  if internal.subscription_keeps_files(new.subscription_status) then
    new.subscription_ended_at := null;
  elsif new.subscription_status = 'canceled' then
    new.subscription_ended_at := coalesce(new.subscription_ended_at, new.subscription_status_at, now());
  end if;
  return new;
end;
$$;

create trigger company_subscription_ends
  before update of subscription_status on public.company
  for each row when (old.subscription_status is distinct from new.subscription_status)
  execute function internal.company_subscription_ends();

create or replace function internal.company_billing_is_written_by_the_server()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if current_user not in ('anon', 'authenticated') then
    return new;
  end if;
  if (new.stripe_customer_id, new.stripe_subscription_id, new.subscription_status, new.subscription_status_at,
      new.subscription_ends_at, new.subscription_credits, new.permanent_credits,
      new.subscription_store, new.store_subscription_id, new.store_subscribed_seats, new.subscription_ended_at)
    is distinct from
     (case when tg_op = 'UPDATE' then
        (old.stripe_customer_id, old.stripe_subscription_id, old.subscription_status, old.subscription_status_at,
         old.subscription_ends_at, old.subscription_credits, old.permanent_credits,
         old.subscription_store, old.store_subscription_id, old.store_subscribed_seats, old.subscription_ended_at)
      else (null::text, null::text, null::text, null::timestamptz, null::timestamptz, 0::bigint, 0::bigint,
         null::text, null::text, null::integer, null::timestamptz) end) then
    raise exception 'a company''s subscription and credits are written by the server'
      using errcode = '42501';
  end if;
  if tg_op = 'UPDATE' and new.uses_own_model_key is distinct from old.uses_own_model_key then
    raise exception 'who pays for a company''s model calls is written by the server'
      using errcode = '42501';
  end if;
  return new;
end;
$$;

alter table public.file
  add column is_kept boolean not null default false,
  add column kept_at timestamptz,
  add column held_at timestamptz,
  add constraint file_is_kept_since_it_was_kept check (is_kept = (kept_at is not null));

comment on column public.file.is_kept is
  'a messenger attachment kept in storage until it is let go, within the capacity of its company; the computer keeps its own bytes as well';
comment on column public.file.held_at is
  'when the computer that holds the company last hashed its own bytes and found this digest';

create index file_kept_of_a_company on public.file (company_id, kept_at) where is_kept;

create or replace function internal.file_kept_until(object_name text, put_at timestamptz)
returns timestamptz language sql stable security definer set search_path = ''
as $$
  select case
    when exists (select 1 from public.file where path = object_name and (is_only_copy or is_kept)) then 'infinity'
    when public.asset_scope(object_name) = 'file' then put_at + interval '7 days'
    when public.asset_scope(object_name) = 'person' and public.asset_segment(object_name, 4) = 'upload' then put_at + interval '1 day'
    when public.asset_scope(object_name) = 'person' and public.asset_segment(object_name, 4) = 'transfer' then put_at + interval '7 days'
    else 'infinity'
  end;
$$;

comment on function internal.file_kept_until(text, timestamptz) is
  'the one place that says how long an object stays; an object it does not recognise stays. An upload lasts a day, as long as the resumable upload address Supabase Storage gives it';

create function internal.file_capacity_of(company uuid)
returns bigint language sql stable security definer set search_path = ''
as $$
  select case
    when included.bytes is null then null
    when internal.subscription_keeps_files(held.subscription_status)
      or held.subscription_ended_at > now() - internal.files_stay_after_a_subscription() then included.bytes
    else 0
  end
  from public.company held
  cross join lateral (select (select nullif(btrim(secret.decrypted_secret), '')::bigint
    from vault.decrypted_secrets secret where secret.name = 'file_included_bytes') as bytes) included
  where held.id = company;
$$;

comment on function internal.file_capacity_of(uuid) is
  'the bytes a company may keep until they are deleted: the deployment''s file_included_bytes from the vault while it subscribes and for 90 days after, otherwise none; a deployment with no such value bills nobody and has no limit, answered as null';

create table public.file_usage (
  company_id uuid primary key references public.company (id) on delete cascade,
  kept_bytes bigint not null check (kept_bytes >= 0),
  counted_at timestamptz not null
);

comment on table public.file_usage is
  'the daily total of what a company keeps until it is deleted: kept messenger attachments, data room documents and pictures, whatever file_kept_until keeps for good';

alter table public.file_usage enable row level security;
revoke all on public.file_usage from anon, authenticated;
grant select, insert, update, delete on public.file_usage to service_role;

create function internal.count_kept_files()
returns void language sql security definer set search_path = ''
as $$
  insert into public.file_usage (company_id, kept_bytes, counted_at)
  select company.id, coalesce(kept.bytes, 0), now()
  from public.company company
  left join (
    select public.asset_company(stored.name) as company_id, sum((stored.metadata ->> 'size')::bigint) as bytes
    from storage.objects stored
    where stored.bucket_id = 'asset'
      and internal.file_kept_until(stored.name, stored.created_at) = 'infinity'
    group by 1
  ) kept on kept.company_id = company.id
  on conflict (company_id) do update set kept_bytes = excluded.kept_bytes, counted_at = excluded.counted_at;
$$;

create function internal.file_kept_bytes(company uuid)
returns bigint language sql stable security definer set search_path = ''
as $$
  with counted as (
    select coalesce(max(usage.kept_bytes), 0) as kept_bytes, coalesce(max(usage.counted_at), '-infinity') as counted_at
    from public.file_usage usage where usage.company_id = company
  )
  select counted.kept_bytes + coalesce((
    select sum((stored.metadata ->> 'size')::bigint)
    from public.file kept
    join storage.objects stored on stored.bucket_id = 'asset' and stored.name = kept.path
    where kept.company_id = company and kept.is_kept and kept.kept_at >= counted.counted_at
  ), 0)
  from counted;
$$;

comment on function internal.file_kept_bytes(uuid) is
  'what a company keeps: the daily total and the messenger attachments kept since it was counted';

create function internal.file_fits(company uuid, object_path text)
returns boolean language plpgsql stable security definer set search_path = ''
as $$
declare
  capacity bigint := internal.file_capacity_of(company);
  object_bytes bigint;
begin
  if capacity is null then return true; end if;
  if capacity <= 0 then return false; end if;
  select coalesce((stored.metadata ->> 'size')::bigint, 0) into object_bytes
    from storage.objects stored where stored.bucket_id = 'asset' and stored.name = object_path;
  return internal.file_kept_bytes(company) + coalesce(object_bytes, 0) <= capacity;
end;
$$;

drop function public.file_keep(text, text, uuid);

create function public.file_keep(object_path text, object_digest text, reader uuid default null, is_messenger_attachment boolean default false)
returns table (path text, size_bytes bigint)
language plpgsql security definer set search_path = ''
as $$
declare
  company uuid := public.asset_company(object_path);
  keeps boolean;
begin
  if not public.my_box_holds_the_company() or company is distinct from public.my_app_company() then
    raise insufficient_privilege using message = 'only the computer that holds the company keeps its files';
  end if;
  keeps := is_messenger_attachment and internal.file_fits(company, object_path);
  insert into public.file (path, digest, is_kept, kept_at)
    values (object_path, object_digest, keeps, case when keeps then now() end);
  return query select * from public.file_copy_of(object_digest, reader);
end;
$$;

comment on function public.file_keep(text, text, uuid, boolean) is
  'called by the computer that holds the company, for an object it stored and whose bytes it hashed; a messenger attachment that fits the company''s capacity is kept until it is let go, anything else for seven days. Naming a reader opens it as file_copy_of does';

create table public.file_notice (
  company_id uuid not null references public.company (id) on delete cascade,
  subscription_ended_at timestamptz not null,
  kind text not null check (kind in ('ended', 'a_month_before', 'a_week_before')),
  recipient text not null,
  leaves_at timestamptz not null,
  sent_at timestamptz not null default now(),
  primary key (company_id, subscription_ended_at, kind, recipient)
);

comment on table public.file_notice is
  'one notice mailed to one administrator of a company whose subscription ended: when it ended, a month and a week before its kept messenger attachments leave storage, each saying when. A notice counts once every administrator has a row, and nobody gets the same one twice';

create table public.file_release_hold (
  company_id uuid not null references public.company (id) on delete cascade,
  reason text not null check (reason in ('an_administrator_has_no_address', 'a_notice_was_not_sent', 'the_computer_has_not_confirmed')),
  detail text not null default '',
  first_held_at timestamptz not null default now(),
  last_held_at timestamptz not null default now(),
  primary key (company_id, reason)
);

comment on table public.file_release_hold is
  'why a company''s kept messenger attachments are not leaving storage although their time came or is coming; let-files-go mails the operator about each and fails while any row stands';

create table public.file_release_hold_told (
  company_id uuid not null references public.company (id) on delete cascade,
  reason text not null,
  told_at timestamptz not null,
  primary key (company_id, reason)
);

comment on table public.file_release_hold_told is
  'when the operator was last mailed about a company''s hold for a reason, so a standing hold is told at most once a day';

alter table public.file_notice enable row level security;
alter table public.file_release_hold enable row level security;
alter table public.file_release_hold_told enable row level security;
revoke all on public.file_notice, public.file_release_hold, public.file_release_hold_told from anon, authenticated;
grant select, insert, update, delete on public.file_notice, public.file_release_hold, public.file_release_hold_told to service_role;

create function internal.file_release_held(company uuid, held_reason text, held_detail text)
returns void language sql security definer set search_path = ''
as $$
  insert into public.file_release_hold (company_id, reason, detail) values (company, held_reason, held_detail)
  on conflict (company_id, reason) do update set detail = excluded.detail, last_held_at = now();
$$;

create function internal.file_release_unheld(company uuid, held_reason text)
returns void language sql security definer set search_path = ''
as $$
  delete from public.file_release_hold where company_id = company and reason = held_reason;
$$;

create function internal.company_administrators(company uuid)
returns table (email text, locale text)
language sql stable security definer set search_path = ''
as $$
  select administrator.email, coalesce(administrator.locale, held.locale)
  from public.member administrator
  join public.company held on held.id = administrator.company_id
  where administrator.company_id = company and administrator.is_admin and administrator.is_working
  order by administrator.email;
$$;

create function internal.file_notice_leaves_at(company uuid, ended_at timestamptz, notice_kind text)
returns timestamptz language sql stable security definer set search_path = ''
as $$
  select min(notice.leaves_at) from public.file_notice notice
  where notice.company_id = company and notice.subscription_ended_at = ended_at and notice.kind = notice_kind;
$$;

create function internal.file_notice_reached_everyone(company uuid, ended_at timestamptz, notice_kind text)
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from internal.company_administrators(company))
    and not exists (select 1 from internal.company_administrators(company) administrator
      where administrator.email is null
        or not exists (select 1 from public.file_notice notice
          where notice.company_id = company and notice.subscription_ended_at = ended_at
            and notice.kind = notice_kind and notice.recipient = administrator.email));
$$;

comment on function internal.file_notice_reached_everyone(uuid, timestamptz, text) is
  'whether this notice went to every working administrator the company has now; an administrator without an address, or none at all, means it did not';

create function internal.kept_files_leave_at(company uuid)
returns timestamptz language sql stable security definer set search_path = ''
as $$
  select internal.file_notice_leaves_at(held.id, held.subscription_ended_at, 'a_week_before')
  from public.company held
  where held.id = company and internal.file_capacity_of(held.id) = 0
    and internal.file_notice_reached_everyone(held.id, held.subscription_ended_at, 'ended')
    and internal.file_notice_reached_everyone(held.id, held.subscription_ended_at, 'a_month_before')
    and internal.file_notice_reached_everyone(held.id, held.subscription_ended_at, 'a_week_before');
$$;

comment on function internal.kept_files_leave_at(uuid) is
  'when a company''s kept messenger attachments may leave storage: only once all three notices for the subscription that ended went to every administrator, only while the company has no capacity, and never once it subscribes again, which clears subscription_ended_at';

create function public.file_notices_to_send()
returns table (company_id uuid, company_name text, company_time_zone text, billing_address text, kind text,
  subscription_ended_at timestamptz, leaves_at timestamptz, recipients jsonb)
language plpgsql security definer set search_path = ''
as $$
declare
  ending record;
  has_ended boolean;
  month_leaves_at timestamptz;
  has_week boolean;
  is_addressed boolean;
  app_address text := (select rtrim(secret.decrypted_secret, '/') from vault.decrypted_secrets secret where secret.name = 'day_digest_app_url');
begin
  for ending in
    select held.id, held.name, held.slug, held.timezone, held.subscription_ended_at as ended_at,
      held.subscription_ended_at + internal.files_stay_after_a_subscription() as planned_at
    from public.company held
    where held.subscription_ended_at is not null
      and not internal.subscription_keeps_files(held.subscription_status)
      and internal.file_capacity_of(held.id) is not null
      and exists (select 1 from public.file kept where kept.company_id = held.id and kept.is_kept)
  loop
    has_ended := internal.file_notice_reached_everyone(ending.id, ending.ended_at, 'ended');
    month_leaves_at := case when internal.file_notice_reached_everyone(ending.id, ending.ended_at, 'a_month_before')
      then internal.file_notice_leaves_at(ending.id, ending.ended_at, 'a_month_before') end;
    has_week := internal.file_notice_reached_everyone(ending.id, ending.ended_at, 'a_week_before');
    kind := case
      when not has_ended then 'ended'
      when month_leaves_at is null and now() >= ending.planned_at - interval '30 days' then 'a_month_before'
      when month_leaves_at is not null and not has_week and now() >= month_leaves_at - interval '7 days' then 'a_week_before'
    end;
    continue when kind is null;
    select coalesce(bool_and(administrator.email is not null), false) into is_addressed
      from internal.company_administrators(ending.id) administrator;
    if not is_addressed then
      perform internal.file_release_held(ending.id, 'an_administrator_has_no_address',
        format('the %s notice waits until the company has working administrators who all have an email address', kind));
      continue;
    end if;
    perform internal.file_release_unheld(ending.id, 'an_administrator_has_no_address');
    select jsonb_agg(jsonb_build_object('email', administrator.email, 'locale', administrator.locale)) into recipients
      from internal.company_administrators(ending.id) administrator
      where not exists (select 1 from public.file_notice notice
        where notice.company_id = ending.id and notice.subscription_ended_at = ending.ended_at
          and notice.kind = file_notices_to_send.kind and notice.recipient = administrator.email);
    company_id := ending.id;
    company_name := ending.name;
    company_time_zone := ending.timezone;
    billing_address := app_address || '/' || ending.slug || '/settings/billing';
    subscription_ended_at := ending.ended_at;
    leaves_at := coalesce(internal.file_notice_leaves_at(ending.id, ending.ended_at, kind), case kind
      when 'ended' then ending.planned_at
      when 'a_month_before' then greatest(ending.planned_at, now() + interval '30 days')
      else greatest(month_leaves_at, now() + interval '7 days')
    end);
    return next;
  end loop;
end;
$$;

comment on function public.file_notices_to_send() is
  'the notices let-files-go owes now, each to the administrators it has not reached yet, naming the day the first of them named; a company with an administrator who has no address is held back instead, and file_release_hold says so';

create function public.file_notice_sent(company uuid, ended_at timestamptz, notice_kind text, notice_leaves_at timestamptz, recipient text)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  if not exists (select 1 from internal.company_administrators(company) administrator where administrator.email = recipient) then
    raise exception 'a notice is recorded only for an administrator of company %, and % is not one', company, recipient using errcode = '22023';
  end if;
  insert into public.file_notice (company_id, subscription_ended_at, kind, recipient, leaves_at)
    values (company, ended_at, notice_kind, recipient, notice_leaves_at)
    on conflict do nothing;
  if internal.file_notice_reached_everyone(company, ended_at, notice_kind) then
    perform internal.file_release_unheld(company, 'a_notice_was_not_sent');
  end if;
end;
$$;

create function public.file_notice_failed(company uuid, notice_kind text, reason text)
returns void language sql security definer set search_path = ''
as $$
  select internal.file_release_held(company, 'a_notice_was_not_sent', format('the %s notice was not sent: %s', notice_kind, reason));
$$;

create function public.file_release_holds_to_tell()
returns table (company_id uuid, company_name text, reason text, detail text, first_held_at timestamptz)
language sql stable security definer set search_path = ''
as $$
  select hold.company_id, held.name, hold.reason, hold.detail, hold.first_held_at
  from public.file_release_hold hold
  join public.company held on held.id = hold.company_id
  left join public.file_release_hold_told told on told.company_id = hold.company_id and told.reason = hold.reason
  where told.told_at is null or told.told_at <= now() - interval '1 day'
  order by hold.first_held_at;
$$;

create function public.file_release_hold_told(company uuid, told_reason text)
returns void language sql security definer set search_path = ''
as $$
  insert into public.file_release_hold_told (company_id, reason, told_at) values (company, told_reason, now())
  on conflict (company_id, reason) do update set told_at = excluded.told_at;
$$;

create function public.files_let_go_after_a_subscription()
returns integer language plpgsql security definer set search_path = ''
as $$
declare
  released integer;
  waiting record;
begin
  delete from public.file_release_hold hold using public.company held
    where held.id = hold.company_id and held.subscription_ended_at is null;
  update public.file kept set is_kept = false, kept_at = null
    where kept.is_kept and kept.held_at > now() - interval '1 day'
      and internal.kept_files_leave_at(kept.company_id) <= now();
  get diagnostics released = row_count;
  for waiting in
    select kept.company_id, count(*) as unconfirmed
    from public.file kept
    where kept.is_kept and internal.kept_files_leave_at(kept.company_id) <= now()
    group by kept.company_id
  loop
    perform internal.file_release_held(waiting.company_id, 'the_computer_has_not_confirmed',
      format('%s kept attachments wait for the company computer to confirm it holds their bytes', waiting.unconfirmed));
  end loop;
  delete from public.file_release_hold hold
    where hold.reason = 'the_computer_has_not_confirmed'
      and not exists (select 1 from public.file kept where kept.company_id = hold.company_id and kept.is_kept
        and internal.kept_files_leave_at(kept.company_id) <= now());
  return released;
end;
$$;

comment on function public.files_let_go_after_a_subscription() is
  'releases the kept messenger attachments whose time has come and whose bytes the company computer confirmed in the last day; the cleanup after it removes them from storage';

create function public.file_release_holds()
returns setof public.file_release_hold language sql stable security definer set search_path = ''
as $$
  select * from public.file_release_hold order by first_held_at;
$$;

create function public.file_digests_to_confirm()
returns setof text language plpgsql stable security definer set search_path = ''
as $$
begin
  if not public.my_box_holds_the_company() then
    raise insufficient_privilege using message = 'only the computer that holds the company confirms its files';
  end if;
  return query select distinct kept.digest from public.file kept
    where kept.company_id = public.my_app_company() and kept.is_kept
      and (kept.held_at is null or kept.held_at <= now() - interval '12 hours')
      and internal.kept_files_leave_at(kept.company_id) <= now()
    limit 500;
end;
$$;

comment on function public.file_digests_to_confirm() is
  'the digests of kept attachments due to leave storage that the company computer has not confirmed lately';

create function public.file_held(held_digests text[])
returns integer language plpgsql security definer set search_path = ''
as $$
declare
  confirmed integer;
begin
  if not public.my_box_holds_the_company() then
    raise insufficient_privilege using message = 'only the computer that holds the company confirms its files';
  end if;
  update public.file kept set held_at = now()
    where kept.company_id = public.my_app_company() and kept.is_kept and kept.digest = any(held_digests);
  get diagnostics confirmed = row_count;
  return confirmed;
end;
$$;

comment on function public.file_held(text[]) is
  'called by the computer that holds the company with the digests whose bytes it just read and hashed from its own disk';

create function public.company_file_storage()
returns table (kept_bytes bigint, counted_at timestamptz, capacity_bytes bigint, subscription_ended_at timestamptz, kept_until timestamptz)
language plpgsql stable security definer set search_path = ''
as $$
declare
  company uuid := internal.company_of_member(public.my_member());
begin
  if company is null or not public.is_company_admin() then
    raise insufficient_privilege using message = 'what a company keeps is read by its administrators';
  end if;
  return query select internal.file_kept_bytes(company),
    (select usage.counted_at from public.file_usage usage where usage.company_id = company),
    internal.file_capacity_of(company),
    held.subscription_ended_at,
    case when held.subscription_ended_at is not null and internal.file_capacity_of(company) is not null then greatest(
      held.subscription_ended_at + internal.files_stay_after_a_subscription(),
      (select max(notice.leaves_at) from public.file_notice notice
        where notice.company_id = company and notice.subscription_ended_at = held.subscription_ended_at))
    end
  from public.company held where held.id = company;
end;
$$;

comment on function public.company_file_storage() is
  'for an administrator: what the company keeps, as of the daily count plus what was kept since, how much it may keep, and when its kept messenger attachments leave storage after its subscription ended';

select internal.count_kept_files();
select cron.schedule('count-kept-files', '17 18 * * *', 'select internal.count_kept_files()');

revoke all on function internal.subscription_keeps_files(text), internal.files_stay_after_a_subscription(),
  internal.company_subscription_ends(), internal.file_capacity_of(uuid), internal.count_kept_files(),
  internal.file_kept_bytes(uuid), internal.file_fits(uuid, text), internal.file_release_held(uuid, text, text),
  internal.file_release_unheld(uuid, text), internal.company_administrators(uuid), internal.kept_files_leave_at(uuid),
  internal.file_notice_leaves_at(uuid, timestamptz, text), internal.file_notice_reached_everyone(uuid, timestamptz, text)
  from public, anon, authenticated;
revoke all on function public.file_keep(text, text, uuid, boolean), public.file_digests_to_confirm(), public.file_held(text[]),
  public.company_file_storage() from public, anon;
grant execute on function public.file_keep(text, text, uuid, boolean), public.file_digests_to_confirm(), public.file_held(text[]),
  public.company_file_storage() to authenticated;
revoke all on function public.file_notices_to_send(), public.file_notice_sent(uuid, timestamptz, text, timestamptz, text),
  public.file_notice_failed(uuid, text, text), public.files_let_go_after_a_subscription(), public.file_release_holds(),
  public.file_release_holds_to_tell(), public.file_release_hold_told(uuid, text)
  from public, anon, authenticated;
grant execute on function public.file_notices_to_send(), public.file_notice_sent(uuid, timestamptz, text, timestamptz, text),
  public.file_notice_failed(uuid, text, text), public.files_let_go_after_a_subscription(), public.file_release_holds(),
  public.file_release_holds_to_tell(), public.file_release_hold_told(uuid, text)
  to service_role;
