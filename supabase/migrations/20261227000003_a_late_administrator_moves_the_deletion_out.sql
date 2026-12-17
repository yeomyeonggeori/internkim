create function internal.file_notice_lead(notice_kind text)
returns interval language sql immutable set search_path = ''
as $$
  select case notice_kind when 'a_week_before' then interval '7 days' else interval '30 days' end;
$$;

comment on function internal.file_notice_lead(text) is
  'the least time between a notice going out and the attachments it names leaving storage: thirty days for the month notice and for the first notice an administrator gets, seven for the week notice';

create function internal.kept_files_leave_on(company uuid)
returns timestamptz language sql stable security definer set search_path = ''
as $$
  select greatest(held.subscription_ended_at + internal.files_stay_after_a_subscription(),
    (select max(notice.leaves_at) from public.file_notice notice
      where notice.company_id = held.id and notice.subscription_ended_at = held.subscription_ended_at))
  from public.company held
  where held.id = company and held.subscription_ended_at is not null;
$$;

comment on function internal.kept_files_leave_on(uuid) is
  'the day a company''s kept messenger attachments leave storage after its subscription ended: 90 days on, or the latest day a notice named, so an administrator told late moves the day for everyone';

create or replace function internal.kept_files_leave_at(company uuid)
returns timestamptz language sql stable security definer set search_path = ''
as $$
  select internal.kept_files_leave_on(held.id)
  from public.company held
  where held.id = company and internal.file_capacity_of(held.id) = 0
    and internal.file_notice_reached_everyone(held.id, held.subscription_ended_at, 'ended')
    and internal.file_notice_reached_everyone(held.id, held.subscription_ended_at, 'a_month_before')
    and internal.file_notice_reached_everyone(held.id, held.subscription_ended_at, 'a_week_before');
$$;

create or replace function public.file_notices_to_send()
returns table (company_id uuid, company_name text, company_time_zone text, billing_address text, kind text,
  subscription_ended_at timestamptz, leaves_at timestamptz, recipients jsonb)
language plpgsql security definer set search_path = ''
as $$
declare
  ending record;
  has_month boolean;
  has_someone_untold boolean;
  is_addressed boolean;
  app_address text := (select rtrim(secret.decrypted_secret, '/') from vault.decrypted_secrets secret where secret.name = 'day_digest_app_url');
begin
  for ending in
    select held.id, held.name, held.slug, held.timezone, held.subscription_ended_at as ended_at,
      internal.kept_files_leave_on(held.id) as leaves_on
    from public.company held
    where held.subscription_ended_at is not null
      and not internal.subscription_keeps_files(held.subscription_status)
      and internal.file_capacity_of(held.id) is not null
      and exists (select 1 from public.file kept where kept.company_id = held.id and internal.file_is_kept(kept))
  loop
    has_month := internal.file_notice_reached_everyone(ending.id, ending.ended_at, 'a_month_before');
    kind := case
      when not internal.file_notice_reached_everyone(ending.id, ending.ended_at, 'ended') then 'ended'
      when not has_month and now() >= ending.leaves_on - internal.file_notice_lead('a_month_before') then 'a_month_before'
      when has_month and not internal.file_notice_reached_everyone(ending.id, ending.ended_at, 'a_week_before')
        and now() >= ending.leaves_on - internal.file_notice_lead('a_week_before') then 'a_week_before'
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
    select exists (select 1 from internal.company_administrators(ending.id) administrator
      where not exists (select 1 from public.file_notice notice
        where notice.company_id = ending.id and notice.subscription_ended_at = ending.ended_at
          and notice.recipient = administrator.email)) into has_someone_untold;
    leaves_at := greatest(ending.leaves_on,
      case when kind <> 'ended' or has_someone_untold then now() + internal.file_notice_lead(kind) end);
    return next;
  end loop;
end;
$$;

comment on function public.file_notices_to_send() is
  'the notices let-files-go owes now, each to the administrators it has not reached yet, naming the day the attachments leave: the day already set, or later when the notice goes out less than its lead before it, as for an administrator added late; a company with an administrator who has no address is held back instead, and file_release_hold says so';

create or replace function public.company_file_storage()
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
    case when internal.file_capacity_of(company) is not null then internal.kept_files_leave_on(company) end
  from public.company held where held.id = company;
end;
$$;

drop function internal.file_notice_leaves_at(uuid, timestamptz, text);

revoke all on function internal.file_notice_lead(text), internal.kept_files_leave_on(uuid) from public, anon, authenticated;
