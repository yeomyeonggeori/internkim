create table public.file_message_name (
  company_id uuid not null references public.company (id) on delete cascade,
  digest text not null check (digest ~ '^[0-9a-f]{64}$'),
  message_id text,
  conversation_id text,
  named_at timestamptz not null default now(),
  constraint file_message_name_is_named_once unique nulls not distinct (company_id, digest, message_id)
);

create index file_message_name_of_a_message on public.file_message_name (company_id, message_id);

comment on table public.file_message_name is
  'which live messenger message names the bytes of a file, by their digest, as the company computer heard it; a null message marks a file kept before messages were named, which stays kept until the company''s files leave after its subscription';

alter table public.file_message_name enable row level security;
revoke all on public.file_message_name from anon, authenticated;
grant select, insert, update, delete on public.file_message_name to service_role;

alter table public.file rename column is_kept to fits_the_capacity;

comment on column public.file.fits_the_capacity is
  'a messenger attachment admitted within the company''s capacity when the computer stored it; internal.file_is_kept says whether it is kept';

insert into public.file_message_name (company_id, digest, message_id)
  select distinct kept.company_id, kept.digest, null::text from public.file kept where kept.fits_the_capacity
  on conflict do nothing;

create function internal.file_is_kept(kept public.file)
returns boolean language sql stable security definer set search_path = ''
as $$
  select kept.fits_the_capacity and exists (select 1 from public.file_message_name name
    where name.company_id = kept.company_id and name.digest = kept.digest);
$$;

comment on function internal.file_is_kept(public.file) is
  'the one place that says a stored file is kept until it leaves: admitted within the capacity, and its bytes named by a message nobody deleted or edited them out of';

create or replace function internal.file_kept_until(object_name text, put_at timestamptz)
returns timestamptz language sql stable security definer set search_path = ''
as $$
  select case
    when exists (select 1 from public.file kept where kept.path = object_name and (kept.is_only_copy or internal.file_is_kept(kept))) then 'infinity'
    when public.asset_scope(object_name) = 'file' then put_at + interval '7 days'
    when public.asset_scope(object_name) = 'person' and public.asset_segment(object_name, 4) = 'upload' then put_at + interval '1 day'
    when public.asset_scope(object_name) = 'person' and public.asset_segment(object_name, 4) = 'transfer' then put_at + interval '7 days'
    else 'infinity'
  end;
$$;

create or replace function public.file_keep(object_path text, object_digest text, reader uuid default null, is_messenger_attachment boolean default false)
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
  insert into public.file (path, digest, fits_the_capacity, kept_at)
    values (object_path, object_digest, keeps, case when keeps then now() end);
  return query select * from public.file_copy_of(object_digest, reader);
end;
$$;

create or replace function internal.file_kept_bytes(company uuid)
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
    where kept.company_id = company and internal.file_is_kept(kept) and kept.kept_at >= counted.counted_at
  ), 0)
  from counted;
$$;

create or replace function public.file_notices_to_send()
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
      and exists (select 1 from public.file kept where kept.company_id = held.id and internal.file_is_kept(kept))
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

create or replace function public.files_let_go_after_a_subscription()
returns integer language plpgsql security definer set search_path = ''
as $$
declare
  released integer;
  waiting record;
begin
  delete from public.file_release_hold hold using public.company held
    where held.id = hold.company_id and held.subscription_ended_at is null;
  update public.file kept set fits_the_capacity = false, kept_at = null
    where internal.file_is_kept(kept) and kept.held_at > now() - interval '1 day'
      and internal.kept_files_leave_at(kept.company_id) <= now();
  get diagnostics released = row_count;
  for waiting in
    select kept.company_id, count(*) as unconfirmed
    from public.file kept
    where internal.file_is_kept(kept) and internal.kept_files_leave_at(kept.company_id) <= now()
    group by kept.company_id
  loop
    perform internal.file_release_held(waiting.company_id, 'the_computer_has_not_confirmed',
      format('%s kept attachments wait for the company computer to confirm it holds their bytes', waiting.unconfirmed));
  end loop;
  delete from public.file_release_hold hold
    where hold.reason = 'the_computer_has_not_confirmed'
      and not exists (select 1 from public.file kept where kept.company_id = hold.company_id and internal.file_is_kept(kept)
        and internal.kept_files_leave_at(kept.company_id) <= now());
  return released;
end;
$$;

create or replace function public.file_digests_to_confirm()
returns setof text language plpgsql stable security definer set search_path = ''
as $$
begin
  if not coalesce(public.my_box_holds_the_company(), false) then
    raise insufficient_privilege using message = 'only the computer that holds the company confirms its files';
  end if;
  return query select distinct kept.digest from public.file kept
    where kept.company_id = public.my_app_company() and internal.file_is_kept(kept)
      and (kept.held_at is null or kept.held_at <= now() - interval '12 hours')
      and internal.kept_files_leave_at(kept.company_id) <= now()
    limit 500;
end;
$$;

create or replace function public.file_held(held_digests text[])
returns integer language plpgsql security definer set search_path = ''
as $$
declare
  confirmed integer;
begin
  if not coalesce(public.my_box_holds_the_company(), false) then
    raise insufficient_privilege using message = 'only the computer that holds the company confirms its files';
  end if;
  update public.file kept set held_at = now()
    where kept.company_id = public.my_app_company() and internal.file_is_kept(kept) and kept.digest = any(held_digests);
  get diagnostics confirmed = row_count;
  return confirmed;
end;
$$;

create function public.file_message_names(conversation text, message text, named_digests text[])
returns void language plpgsql security definer set search_path = ''
as $$
declare
  company uuid := public.my_app_company();
begin
  if not coalesce(public.my_box_holds_the_company(), false) then
    raise insufficient_privilege using message = 'only the computer that holds the company says what its messages name';
  end if;
  delete from public.file_message_name name
    where name.company_id = company and name.message_id = message
      and name.digest <> all(coalesce(named_digests, '{}'));
  insert into public.file_message_name (company_id, digest, message_id, conversation_id)
    select company, named, message, conversation from unnest(coalesce(named_digests, '{}')) named
    where named ~ '^[0-9a-f]{64}$'
    on conflict do nothing;
end;
$$;

comment on function public.file_message_names(text, text, text[]) is
  'called by the computer that holds the company with the files a message names once it was posted, edited or deleted, a deleted one naming none; a kept file no message names any more is a seven-day copy again';

revoke all on function internal.file_is_kept(public.file) from public, anon, authenticated;
revoke all on function public.file_message_names(text, text, text[]) from public, anon;
grant execute on function public.file_message_names(text, text, text[]) to authenticated;
