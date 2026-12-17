begin;
create extension if not exists pgtap with schema extensions;
select plan(8);

insert into public.company (id, name, slug, country, locale, timezone) values
  ('77700000-0000-0000-0000-0000000000a0', 'Told Company', 'told-company', 'KR', 'ko', 'Asia/Seoul');

select set_config('response.headers', '[{"Cache-Control": "no-store"}]', true);
insert into public.task (id, company_id, title) values
  ('77700000-0000-0000-0000-0000000000b1', '77700000-0000-0000-0000-0000000000a0', 'First task'),
  ('77700000-0000-0000-0000-0000000000b2', '77700000-0000-0000-0000-0000000000a0', 'Second task');

select is(
  current_setting('response.headers', true)::jsonb,
  '[{"Cache-Control": "no-store"}, {"Record-Changed": "task"}]'::jsonb,
  'a write to tasks tells the writer in its answer, beside the headers already said'
);

update public.task set title = 'Renamed' where id = '77700000-0000-0000-0000-0000000000b1';
delete from public.task where id = '77700000-0000-0000-0000-0000000000b2';

select is(
  current_setting('response.headers', true)::jsonb,
  '[{"Cache-Control": "no-store"}, {"Record-Changed": "task"}]'::jsonb,
  'more writes in the same answer still say it once'
);

select set_config('response.headers', '', true);
update public.task set title = 'Nothing' where id = '77700000-0000-0000-0000-00000000ffff';

select is(
  nullif(current_setting('response.headers', true), ''),
  null,
  'a statement that writes no task says nothing'
);

select ok(
  not (select prosecdef from pg_proc where oid = 'public.task_delete(uuid)'::regprocedure)
    and not (select prosecdef from pg_proc where oid = 'public.task_crm_links_set(uuid, uuid, uuid, uuid)'::regprocedure),
  'deleting a task and linking it to the CRM run as the caller, so row level security decides'
);

select is(
  public.task_delete('77700000-0000-0000-0000-0000000000b1'),
  '77700000-0000-0000-0000-0000000000b1'::uuid,
  'a task deleted answers with its id'
);

delete from vault.secrets where name in ('day_digest_app_url', 'scheduled_job_secret');
select vault.create_secret('https://ours.example.test', 'day_digest_app_url');
select vault.create_secret('job-secret-sample', 'scheduled_job_secret');
select public.advance_tasks_by_their_dates();
delete from net.http_request_queue;

select public.advance_tasks_by_their_dates();
select is(
  (select count(*)::integer from net.http_request_queue where url = 'https://ours.example.test/api/agent/record-changed'),
  0,
  'a minute in which no task moved tells the app nothing'
);

insert into public.task (id, company_id, title, status, starts_at, ends_at) values
  ('77700000-0000-0000-0000-0000000000b3', '77700000-0000-0000-0000-0000000000a0', 'Started task', 'planned', now() - interval '1 hour', now() + interval '1 day');
select public.advance_tasks_by_their_dates();

select is(
  (select convert_from(body, 'utf8')::jsonb from net.http_request_queue where url = 'https://ours.example.test/api/agent/record-changed'),
  '{"subjects": ["task"], "companyIDs": ["77700000-0000-0000-0000-0000000000a0"]}'::jsonb,
  'a task the minute started tells the app which company changed'
);

select is(
  (select status from public.task where id = '77700000-0000-0000-0000-0000000000b3'),
  'in_progress',
  'and the task did start'
);

select * from finish();
rollback;
