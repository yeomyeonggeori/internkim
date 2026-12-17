begin;
create extension if not exists pgtap with schema extensions;
select plan(6);

delete from vault.secrets where name in ('day_digest_app_url', 'scheduled_job_secret');
select vault.create_secret('https://ours.example.test', 'day_digest_app_url');
select vault.create_secret('job-secret-sample', 'scheduled_job_secret');
delete from net.http_request_queue;

insert into public.company (id, name, slug, country, locale, timezone) values
  ('77700000-0000-0000-0000-0000000000a0', 'Announce Company', 'announce-company', 'KR', 'ko', 'Asia/Seoul'),
  ('77700000-0000-0000-0000-0000000000a1', 'Other Company', 'other-announce-company', 'KR', 'ko', 'Asia/Seoul');

insert into public.task (id, company_id, title) values
  ('77700000-0000-0000-0000-0000000000b1', '77700000-0000-0000-0000-0000000000a0', 'First task'),
  ('77700000-0000-0000-0000-0000000000b2', '77700000-0000-0000-0000-0000000000a0', 'Second task'),
  ('77700000-0000-0000-0000-0000000000b3', '77700000-0000-0000-0000-0000000000a1', 'Other task');

select is(
  (select count(*)::integer from net.http_request_queue),
  1,
  'one statement writing three tasks tells the app once'
);

select is(
  (select (convert_from(body, 'utf8')::jsonb -> 'companyIDs') from net.http_request_queue),
  '["77700000-0000-0000-0000-0000000000a0", "77700000-0000-0000-0000-0000000000a1"]'::jsonb,
  'and names each company written, once'
);

select is(
  (select url from net.http_request_queue),
  'https://ours.example.test/api/agent/tasks-written',
  'at the app, under the scheduled jobs'' own secret'
);

delete from net.http_request_queue;
update public.task set title = 'Renamed task' where id = '77700000-0000-0000-0000-0000000000b1';
delete from public.task where id = '77700000-0000-0000-0000-0000000000b3';

select is(
  (select count(*)::integer from net.http_request_queue),
  2,
  'an update and a delete each tell the app'
);

delete from net.http_request_queue;
update public.task set title = 'Nothing' where id = '77700000-0000-0000-0000-00000000ffff';

select is(
  (select count(*)::integer from net.http_request_queue),
  0,
  'a statement that writes no task tells nobody'
);

delete from vault.secrets where name = 'scheduled_job_secret';
update public.task set title = 'Unannounced' where id = '77700000-0000-0000-0000-0000000000b2';

select is(
  (select count(*)::integer from net.http_request_queue),
  0,
  'a plane without the jobs'' secret tells nobody'
);

select * from finish();
rollback;
