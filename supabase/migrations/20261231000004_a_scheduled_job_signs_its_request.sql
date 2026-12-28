create function internal.signature_of_a_scheduled_job(message_id text, sent_at text, body text)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select 'v1,' || encode(extensions.hmac(concat_ws('.', message_id, sent_at, body), decrypted_secret, 'sha256'), 'base64')
  from vault.decrypted_secrets
  where name = 'scheduled_job_secret';
$$;

revoke all on function internal.signature_of_a_scheduled_job(text, text, text) from public, anon, authenticated, service_role;

create function internal.headers_of_a_scheduled_job(job text, body jsonb)
returns jsonb
language sql
volatile
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'Content-Type', 'application/json',
    'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'scheduled_job_secret'),
    'webhook-id', message.id,
    'webhook-timestamp', message.sent_at,
    'webhook-signature', internal.signature_of_a_scheduled_job(message.id, message.sent_at, body::text)
  )
  from (
    select job || '.' || gen_random_uuid() as id, extract(epoch from clock_timestamp())::bigint::text as sent_at
  ) as message;
$$;

revoke all on function internal.headers_of_a_scheduled_job(text, jsonb) from public, anon, authenticated, service_role;

comment on function internal.headers_of_a_scheduled_job(text, jsonb) is
  'the headers a scheduled job sends with this body, signed the way Standard Webhooks describes: the signature is good for one body, one job and five minutes. The secret still travels beside it for a web app that was deployed before it read signatures';

create function public.is_signed_by_a_scheduled_job(job text, message_id text, sent_at text, signature text, body text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when sent_at !~ '^[0-9]{1,11}$' or not starts_with(message_id, job || '.') then false
    when abs(extract(epoch from clock_timestamp()) - sent_at::bigint) > 300 then false
    else coalesce(
      sha256(convert_to(signature, 'utf8'))
        = sha256(convert_to(internal.signature_of_a_scheduled_job(message_id, sent_at, body), 'utf8')),
      false
    )
  end;
$$;

revoke all on function public.is_signed_by_a_scheduled_job(text, text, text, text, text) from public, anon, authenticated;
grant execute on function public.is_signed_by_a_scheduled_job(text, text, text, text, text) to service_role;

comment on function public.is_signed_by_a_scheduled_job(text, text, text, text, text) is
  'whether a request was signed by one of the record''s own jobs, for this job and this body, in the last five minutes';

create or replace function public.announce_event_reminders()
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  project_url text;
  job_secret text;
begin
  select decrypted_secret into project_url from vault.decrypted_secrets where name = 'project_url';
  select decrypted_secret into job_secret from vault.decrypted_secrets where name = 'scheduled_job_secret';

  if coalesce(project_url, '') = '' or job_secret is null then
    return;
  end if;

  perform net.http_post(
    url := rtrim(project_url, '/') || '/functions/v1/announce-event-reminder',
    headers := internal.headers_of_a_scheduled_job('announce-event-reminder', '{}'::jsonb),
    body := '{}'::jsonb,
    timeout_milliseconds := 30000
  );
end;
$$;

create or replace function public.ask_about_shifts_nobody_closed()
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  app_url text;
  job_secret text;
begin
  select decrypted_secret into app_url from vault.decrypted_secrets where name = 'day_digest_app_url';
  select decrypted_secret into job_secret from vault.decrypted_secrets where name = 'scheduled_job_secret';
  if app_url is null or job_secret is null then
    raise notice 'nobody is asked about an unclosed shift: day_digest_app_url or scheduled_job_secret is unset';
    return;
  end if;

  perform net.http_post(
    url := rtrim(app_url, '/') || '/api/agent/unclosed-shifts',
    headers := internal.headers_of_a_scheduled_job('unclosed-shifts', '{}'::jsonb),
    body := '{}'::jsonb,
    timeout_milliseconds := 30000
  );
end;
$$;

create or replace function public.ask_the_subscription_to_follow_its_seats()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  seats_before boolean := tg_op <> 'INSERT' and public.member_takes_a_seat(old.kind, old.status);
  seats_after boolean := tg_op <> 'DELETE' and public.member_takes_a_seat(new.kind, new.status);
  target_company uuid := case when tg_op = 'DELETE' then old.company_id else new.company_id end;
  app_url text;
  job_secret text;
begin
  if seats_before = seats_after then
    return null;
  end if;
  if not exists (select 1 from public.company where id = target_company and stripe_subscription_id is not null) then
    return null;
  end if;

  select decrypted_secret into app_url from vault.decrypted_secrets where name = 'day_digest_app_url';
  select decrypted_secret into job_secret from vault.decrypted_secrets where name = 'scheduled_job_secret';
  if coalesce(app_url, '') = '' or job_secret is null then
    raise notice 'company % changed its seats, but day_digest_app_url or scheduled_job_secret is unset', target_company;
    return null;
  end if;

  perform net.http_post(
    url := rtrim(app_url, '/') || '/api/stripe/seats',
    headers := internal.headers_of_a_scheduled_job('seats', jsonb_build_object('company_id', target_company)),
    body := jsonb_build_object('company_id', target_company),
    timeout_milliseconds := 30000
  );
  return null;
end;
$$;

create or replace function internal.company_credit_top_up_asked()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  company_row public.company;
  stale_top_up uuid;
  top_up uuid;
  app_url text;
  job_secret text;
begin
  if new.entry_kind <> 'usage' then
    return null;
  end if;
  select * into company_row from public.company where id = new.company_id;
  if company_row.stripe_subscription_id is null or company_row.subscription_status not in ('active', 'trialing') then
    return null;
  end if;
  if not exists (
    select 1 from public.company_credit_top_up_setting
    where company_id = new.company_id and enabled
      and company_row.subscription_credits + company_row.permanent_credits < threshold_credits
  ) then
    return null;
  end if;

  select id into stale_top_up from public.company_credit_top_up
  where company_id = new.company_id and status = 'pending' and created_at < now() - internal.top_up_settles_within();
  if stale_top_up is not null then
    perform public.company_credit_top_up_failed(stale_top_up, null, 'the charge did not settle in time');
    return null;
  end if;

  if (select count(*) from public.company_credit_top_up
      where company_id = new.company_id and created_at > now() - interval '30 days') >= internal.top_ups_per_month() then
    return null;
  end if;

  insert into public.company_credit_top_up (company_id)
  values (new.company_id)
  on conflict (company_id) where status = 'pending' do nothing
  returning id into top_up;
  if top_up is null then
    return null;
  end if;

  select decrypted_secret into app_url from vault.decrypted_secrets where name = 'day_digest_app_url';
  select decrypted_secret into job_secret from vault.decrypted_secrets where name = 'scheduled_job_secret';
  if coalesce(app_url, '') = '' or job_secret is null then
    raise notice 'company % asked for a top-up, but day_digest_app_url or scheduled_job_secret is unset', new.company_id;
    return null;
  end if;

  perform net.http_post(
    url := rtrim(app_url, '/') || '/api/stripe/top-up',
    headers := internal.headers_of_a_scheduled_job('top-up', jsonb_build_object('top_up_id', top_up)),
    body := jsonb_build_object('top_up_id', top_up),
    timeout_milliseconds := 30000
  );
  return null;
end;
$$;

create or replace function public.let_files_go()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  project_url text;
  job_secret text;
begin
  select decrypted_secret into project_url from vault.decrypted_secrets where name = 'project_url';
  select decrypted_secret into job_secret from vault.decrypted_secrets where name = 'scheduled_job_secret';
  if coalesce(project_url, '') = '' or job_secret is null then
    raise notice 'no file past its time is let go: project_url or scheduled_job_secret is unset';
    return;
  end if;
  perform net.http_post(
    url := rtrim(project_url, '/') || '/functions/v1/let-files-go',
    headers := internal.headers_of_a_scheduled_job('let-files-go', '{}'::jsonb),
    body := '{}'::jsonb,
    timeout_milliseconds := 30000
  );
end;
$$;

create or replace function internal.tell_the_app_what_the_record_changed(subject text, companies uuid[])
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  app_url text;
  job_secret text;
begin
  if coalesce(cardinality(companies), 0) = 0 then
    return;
  end if;
  select decrypted_secret into app_url from vault.decrypted_secrets where name = 'day_digest_app_url';
  select decrypted_secret into job_secret from vault.decrypted_secrets where name = 'scheduled_job_secret';
  if coalesce(app_url, '') = '' or job_secret is null then
    return;
  end if;
  perform net.http_post(
    url := rtrim(app_url, '/') || '/api/agent/record-changed',
    headers := internal.headers_of_a_scheduled_job('record-changed', jsonb_build_object('subjects', jsonb_build_array(subject), 'companyIDs', to_jsonb(companies))),
    body := jsonb_build_object('subjects', jsonb_build_array(subject), 'companyIDs', to_jsonb(companies)),
    timeout_milliseconds := 10000
  );
end;
$$;

create or replace function internal.tell_the_operator_of_an_agent_report()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  project_url text;
  job_secret text;
begin
  select decrypted_secret into project_url from vault.decrypted_secrets where name = 'project_url';
  select decrypted_secret into job_secret from vault.decrypted_secrets where name = 'scheduled_job_secret';
  if coalesce(project_url, '') = '' or job_secret is null then
    raise warning 'the operator is not told of agent answer report %: the vault holds no %', new.id,
      concat_ws(' and ',
        case when coalesce(project_url, '') = '' then 'project_url' end,
        case when job_secret is null then 'scheduled_job_secret' end);
    return null;
  end if;
  perform net.http_post(
    url := rtrim(project_url, '/') || '/functions/v1/tell-the-operator-of-an-agent-report',
    headers := internal.headers_of_a_scheduled_job('tell-the-operator-of-an-agent-report', jsonb_build_object('reportID', new.id)),
    body := jsonb_build_object('reportID', new.id),
    timeout_milliseconds := 10000
  );
  return null;
end;
$$;
