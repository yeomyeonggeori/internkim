begin;
create extension if not exists pgtap with schema extensions;
select plan(11);

select is(
  (select count(*)::int from vault.secrets where name = 'scheduled_job_secret'),
  1,
  'the plane holds a scheduled job secret without anyone founding a company first'
);

select hasnt_function(
  'public',
  'digest_agent_key_keep',
  'no company is asked to lend the scheduled jobs an agent key'
);

select ok(
  not has_function_privilege('anon', 'public.is_signed_by_a_scheduled_job(text, text, text, text, text)', 'execute')
    and not has_function_privilege('authenticated', 'public.is_signed_by_a_scheduled_job(text, text, text, text, text)', 'execute')
    and not has_function_privilege('service_role', 'internal.headers_of_a_scheduled_job(text, jsonb)', 'execute')
    and not has_function_privilege('service_role', 'internal.signature_of_a_scheduled_job(text, text, text)', 'execute'),
  'nobody but the record signs, and no signed-in caller probes a signature'
);

create temporary table sent as
  select headers ->> 'webhook-id' as id, headers ->> 'webhook-timestamp' as sent_at, headers ->> 'webhook-signature' as signature
  from internal.headers_of_a_scheduled_job('seats', '{"company": "sample"}') as headers;
grant select on sent to service_role;
create temporary table an_hour_ago as
  select id, (sent_at::bigint - 3600)::text as sent_at,
    internal.signature_of_a_scheduled_job(id, (sent_at::bigint - 3600)::text, '{"company": "sample"}') as signature
  from sent;
grant select on an_hour_ago to service_role;

set local role service_role;

select ok(
  (select public.is_signed_by_a_scheduled_job('seats', id, sent_at, signature, '{"company": "sample"}') from sent),
  'what a job sends is recognized'
);

select ok(
  (select not public.is_signed_by_a_scheduled_job('seats', id, sent_at, signature, '{"company": "another"}') from sent),
  'its signature is good for no other body'
);

select ok(
  (select not public.is_signed_by_a_scheduled_job('top-up', id, sent_at, signature, '{"company": "sample"}') from sent),
  'nor for another job'
);

select ok(
  (select not public.is_signed_by_a_scheduled_job('seats', id, sent_at, signature, '{"company": "sample"}') from an_hour_ago),
  'nor an hour later'
);

select ok(
  not public.is_signed_by_a_scheduled_job('seats', 'seats.sample', 'yesterday', '', '')
    and not public.is_signed_by_a_scheduled_job('seats', null, null, null, null),
  'and a request that is not signed is refused'
);

reset role;

delete from net.http_request_queue;
delete from vault.secrets where name in ('day_digest_app_url', 'scheduled_job_secret');
select vault.create_secret('https://ours.example.test', 'day_digest_app_url');
select vault.create_secret('the-job-secret', 'scheduled_job_secret');

select public.ask_about_shifts_nobody_closed();

select is(
  (select url from net.http_request_queue order by id desc limit 1),
  'https://ours.example.test/api/agent/unclosed-shifts',
  'the unclosed shift is asked about at the app'
);

select ok(
  (select public.is_signed_by_a_scheduled_job('unclosed-shifts', headers->>'webhook-id', headers->>'webhook-timestamp', headers->>'webhook-signature', convert_from(body, 'utf8'))
    from net.http_request_queue order by id desc limit 1),
  'and the ask is signed over the body that is sent'
);

select is_empty(
  $$select 1 from net.http_request_queue where headers::text like '%the-job-secret%' or convert_from(body, 'utf8') like '%the-job-secret%'$$,
  'the secret itself never enters the queue every database role can read'
);

select * from finish();
rollback;
