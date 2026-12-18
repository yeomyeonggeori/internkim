begin;
create extension if not exists pgtap with schema extensions;
select plan(42);

insert into auth.users (id, email) values
  ('57200000-0000-0000-0000-000000000001', 'report-admin@example.com'),
  ('57200000-0000-0000-0000-000000000002', 'report-member@example.com'),
  ('57200000-0000-0000-0000-000000000003', 'report-elsewhere@example.com'),
  ('57200000-0000-0000-0000-000000000004', 'report-second-admin@example.com'),
  ('57200000-0000-0000-0000-000000000005', 'report-sole-admin@example.com'),
  ('57200000-0000-0000-0000-000000000006', 'report-sole-member@example.com');
insert into public.company (id, name, slug, country, locale, timezone, currency_code) values
  ('57200000-0000-0000-0000-0000000000a0', 'Report Sample', 'report-sample', 'KR', 'ko', 'Asia/Seoul', 'KRW'),
  ('57200000-0000-0000-0000-0000000000a1', 'Report Elsewhere', 'report-elsewhere', 'KR', 'ko', 'Asia/Seoul', 'KRW'),
  ('57200000-0000-0000-0000-0000000000a2', 'Report Sole', 'report-sole', 'KR', 'ko', 'Asia/Seoul', 'KRW');
insert into public.member (id, company_id, email, user_id, status, is_admin, name) values
  ('57200000-0000-0000-0000-0000000000b1', '57200000-0000-0000-0000-0000000000a0', 'report-admin@example.com',
   '57200000-0000-0000-0000-000000000001', 'active', true, '이샘플'),
  ('57200000-0000-0000-0000-0000000000b2', '57200000-0000-0000-0000-0000000000a0', 'report-member@example.com',
   '57200000-0000-0000-0000-000000000002', 'active', false, '박예시'),
  ('57200000-0000-0000-0000-0000000000b3', '57200000-0000-0000-0000-0000000000a1', 'report-elsewhere@example.com',
   '57200000-0000-0000-0000-000000000003', 'active', true, '최견본'),
  ('57200000-0000-0000-0000-0000000000b4', '57200000-0000-0000-0000-0000000000a0', 'report-second-admin@example.com',
   '57200000-0000-0000-0000-000000000004', 'active', true, '최견본'),
  ('57200000-0000-0000-0000-0000000000b5', '57200000-0000-0000-0000-0000000000a0', 'report-colleague@example.com',
   null, 'active', false, '박예시'),
  ('57200000-0000-0000-0000-0000000000c1', '57200000-0000-0000-0000-0000000000a2', 'report-sole-admin@example.com',
   '57200000-0000-0000-0000-000000000005', 'active', true, '이샘플'),
  ('57200000-0000-0000-0000-0000000000c2', '57200000-0000-0000-0000-0000000000a2', 'report-sole-member@example.com',
   '57200000-0000-0000-0000-000000000006', 'active', false, '박예시');

delete from vault.secrets where name in ('project_url', 'scheduled_job_secret');
select vault.create_secret('https://plane.example.test', 'project_url');
select vault.create_secret('job-secret-sample', 'scheduled_job_secret');
delete from net.http_request_queue;

set local role authenticated;
select set_config('request.jwt.claim.sub', '57200000-0000-0000-0000-000000000002', true);
select throws_ok($$insert into public.message_report
  (company_id, reporter_id, reported_kind, reported_member_id, conversation_id, message_id, message_text, reported_author_key, reason)
  values ('57200000-0000-0000-0000-0000000000a0', '57200000-0000-0000-0000-0000000000b2', 'message',
          '57200000-0000-0000-0000-0000000000b5', 'conversation-1', 'message-1', '보고된 메시지', 'author-key-1', 'abuse')$$,
  '42501', null, 'a member does not file a report directly, which only the server does once the company host confirmed it');
reset role;

set local role service_role;
select lives_ok($$insert into public.message_report
  (company_id, reporter_id, reported_kind, reported_member_id, conversation_id, message_id, message_text, reported_author_key, reason)
  values ('57200000-0000-0000-0000-0000000000a0', '57200000-0000-0000-0000-0000000000b2', 'message',
          '57200000-0000-0000-0000-0000000000b5', 'conversation-1', 'message-1', '보고된 메시지', 'author-key-1', 'abuse')$$,
  'the server files a member''s report of a colleague''s message');
select lives_ok($$insert into public.message_report
  (company_id, reporter_id, reported_kind, conversation_id, message_id, message_text, reported_author_key, reason, comment)
  values ('57200000-0000-0000-0000-0000000000a0', '57200000-0000-0000-0000-0000000000b2', 'agent',
          'conversation-1', 'message-2', '에이전트 답변', 'assistant-key', 'dangerous', '위험한 안내')$$,
  'the server files a report of an agent answer, which names no member');
select lives_ok($$insert into public.message_report
  (company_id, reporter_id, reported_kind, reported_member_id, conversation_id, reason)
  values ('57200000-0000-0000-0000-0000000000a0', '57200000-0000-0000-0000-0000000000b2', 'member',
          '57200000-0000-0000-0000-0000000000b1', 'conversation-1', 'other')$$,
  'the server files a member''s report of a person');
select lives_ok($$insert into public.message_report
  (company_id, reporter_id, reported_kind, reported_member_id, conversation_id, message_id, message_text, reported_author_key, reason,
   reported_at, resolution, resolved_at, resolved_by, removal_started_at)
  values ('57200000-0000-0000-0000-0000000000a0', '57200000-0000-0000-0000-0000000000b2', 'message',
          '57200000-0000-0000-0000-0000000000b5', 'conversation-1', 'message-5', '미리 처리된 척', 'author-key-1', 'abuse',
          now() - interval '10 days', 'dismissed', now() - interval '1 day', '57200000-0000-0000-0000-0000000000b2', now())$$,
  'a report is filed even when the insert claims it was resolved already');
select throws_ok($$insert into public.message_report
  (company_id, reporter_id, reported_kind, reported_member_id, conversation_id, message_id, message_text, reported_author_key, reason)
  values ('57200000-0000-0000-0000-0000000000a0', '57200000-0000-0000-0000-0000000000b2', 'message',
          '57200000-0000-0000-0000-0000000000b5', 'conversation-1', 'message-1', '보고된 메시지', 'author-key-1', 'sexual')$$,
  '23505', null, 'a member reports one message once');
select throws_ok($$insert into public.message_report
  (company_id, reporter_id, reported_kind, reported_member_id, conversation_id, reason)
  values ('57200000-0000-0000-0000-0000000000a0', '57200000-0000-0000-0000-0000000000b2', 'member',
          '57200000-0000-0000-0000-0000000000b1', 'conversation-1', 'abuse')$$,
  '23505', null, 'a member reports one person once while that report is pending');
select throws_ok($$insert into public.message_report
  (company_id, reporter_id, reported_kind, reported_member_id, conversation_id, message_id, message_text, reported_author_key, reason)
  values ('57200000-0000-0000-0000-0000000000a0', '57200000-0000-0000-0000-0000000000b2', 'message',
          '57200000-0000-0000-0000-0000000000b3', 'conversation-1', 'message-4', '다른 회사', 'author-key-3', 'abuse')$$,
  '23514', null, 'a member of another company is never the reported member');
select throws_ok($$insert into public.message_report
  (company_id, reporter_id, reported_kind, reported_member_id, conversation_id, message_id, message_text, reason)
  values ('57200000-0000-0000-0000-0000000000a0', '57200000-0000-0000-0000-0000000000b2', 'message',
          '57200000-0000-0000-0000-0000000000b5', 'conversation-1', 'message-6', '작성자 키 없음', 'abuse')$$,
  '23514', null, 'a reported message keeps the messenger key of its author');
select lives_ok($$insert into public.message_report
  (company_id, reporter_id, reported_kind, reported_member_id, conversation_id, reason)
  values ('57200000-0000-0000-0000-0000000000a2', '57200000-0000-0000-0000-0000000000c2', 'member',
          '57200000-0000-0000-0000-0000000000c1', 'conversation-2', 'abuse')$$,
  'the server files a member''s report of their company''s only administrator');
reset role;

select ok((select reported_at = now() and resolution is null and resolved_at is null and resolved_by is null
    and removal_started_at is null
    from public.message_report where message_id = 'message-5'),
  'a report is filed now and pending, whatever the insert said');

set local role authenticated;
select set_config('request.jwt.claim.sub', '57200000-0000-0000-0000-000000000002', true);
select is((select count(*)::integer from public.message_report), 0,
  'a member who is not an administrator, the reporter included, reads no report');

select set_config('request.jwt.claim.sub', '57200000-0000-0000-0000-000000000003', true);
select is((select count(*)::integer from public.message_report), 0,
  'another company''s administrator reads none of this company''s reports');

select set_config('request.jwt.claim.sub', '57200000-0000-0000-0000-000000000001', true);
select is((select count(*)::integer from public.message_report), 3,
  'an administrator reads the company''s reports');
select is((select count(*)::integer from public.message_report where reported_kind = 'member'), 0,
  'an administrator reported while another administrator is here does not read the report about themself');

select set_config('request.jwt.claim.sub', '57200000-0000-0000-0000-000000000004', true);
select is((select count(*)::integer from public.message_report), 4,
  'the other administrator reads the report about their colleague');

select set_config('request.jwt.claim.sub', '57200000-0000-0000-0000-000000000005', true);
select is((select count(*)::integer from public.message_report), 1,
  'a sole administrator reads the report about themself, since nobody else could');

select set_config('request.jwt.claim.sub', '57200000-0000-0000-0000-000000000001', true);
select throws_ok($$update public.message_report
  set resolution = 'removed', resolved_at = now(), resolved_by = '57200000-0000-0000-0000-0000000000b1'
  where message_id = 'message-1'$$,
  '42501', null, 'an administrator does not record a message as removed, which only the server does once the host deleted it');
with changed as (
  update public.message_report
  set resolution = null, resolved_at = now(), resolved_by = '57200000-0000-0000-0000-0000000000b1'
  where reported_kind = 'member'
  returning id
)
select is(count(*)::integer, 0,
  'a reported administrator does not resolve the report about themself while another administrator is here') from changed;

select set_config('request.jwt.claim.sub', '57200000-0000-0000-0000-000000000004', true);
with changed as (
  update public.message_report
  set resolution = 'dismissed', resolved_at = '2000-01-01', resolved_by = '57200000-0000-0000-0000-0000000000b1'
  where message_id = 'message-1'
  returning id
)
select is(count(*)::integer, 1, 'an administrator dismisses a reported message') from changed;
with changed as (
  update public.message_report
  set resolution = 'dismissed', resolved_at = now(), resolved_by = '57200000-0000-0000-0000-0000000000b4'
  where message_id = 'message-1'
  returning id
)
select is(count(*)::integer, 0, 'a resolved report is not resolved again') from changed;
select throws_ok($$update public.message_report
  set resolution = 'dismissed', resolved_at = now(), resolved_by = '57200000-0000-0000-0000-0000000000b4'
  where reported_kind = 'member'$$,
  '23514', null, 'a report about a person is resolved without a resolution');
with changed as (
  update public.message_report set resolution = null where reported_kind = 'member'
  returning resolved_at
)
select is((select count(*)::integer from changed where resolved_at = now()), 1,
  'an administrator acknowledges a report about a person, an update that names no change');
select throws_ok($$update public.message_report set comment = '고쳐 쓴 설명' where message_id = 'message-2'$$,
  '42501', null, 'an administrator does not rewrite what the reporter wrote');
select throws_ok($$update public.message_report set removal_started_at = now() where message_id = 'message-2'$$,
  '42501', null, 'an administrator does not claim a removal, which only the server does');

select set_config('request.jwt.claim.sub', '57200000-0000-0000-0000-000000000002', true);
with changed as (
  update public.message_report
  set resolution = 'dismissed', resolved_at = now(), resolved_by = '57200000-0000-0000-0000-0000000000b2'
  where message_id = 'message-2'
  returning id
)
select is(count(*)::integer, 0, 'a member who is not an administrator resolves no report') from changed;
reset role;

select is((select resolved_at from public.message_report where message_id = 'message-1'), now(),
  'a report is resolved now, whatever the update said');
select is((select resolved_by from public.message_report where message_id = 'message-1'),
  '57200000-0000-0000-0000-0000000000b4'::uuid,
  'a report is resolved by the administrator who decided, whatever the update said');
set local role service_role;
select throws_ok($$update public.message_report set resolution = 'removed' where message_id = 'message-1'$$,
  '55000', null, 'a resolved report is not changed again, not even by the server');
with claimed as (
  update public.message_report set removal_started_at = '2000-01-01' where message_id = 'message-2'
  returning removal_started_at
)
select is((select removal_started_at from claimed), now(),
  'the server claims a report for removal now, whatever the update said');
select throws_ok($$update public.message_report set removal_started_at = now() where message_id = 'message-2'$$,
  '55000', null, 'a report being removed is not claimed a second time');
reset role;

set local role authenticated;
select set_config('request.jwt.claim.sub', '57200000-0000-0000-0000-000000000004', true);
select throws_ok($$update public.message_report set resolution = 'dismissed' where message_id = 'message-2'$$,
  '55000', null, 'an administrator does not dismiss a report the server is removing');
reset role;

set local role service_role;
with released as (
  update public.message_report set removal_started_at = null where message_id = 'message-2'
  returning removal_started_at
)
select ok((select removal_started_at is null from released),
  'the server releases its claim when the company host did not delete the message');
with changed as (
  update public.message_report
  set resolution = 'removed', resolved_by = '57200000-0000-0000-0000-0000000000b4'
  where message_id = 'message-2'
  returning resolution, resolved_by
)
select is((select resolution || ' by ' || resolved_by::text from changed),
  'removed by 57200000-0000-0000-0000-0000000000b4',
  'the server records a removed message, naming the administrator who decided');
reset role;

set local session_replication_role = replica;
update public.message_report set removal_started_at = now() - interval '3 minutes' where message_id = 'message-5';
set local session_replication_role = origin;
set local role service_role;
with claimed as (
  update public.message_report set removal_started_at = now() where message_id = 'message-5'
  returning id
)
select is((select count(*)::integer from claimed), 1,
  'a claim older than two minutes is taken over, since that removal stopped');
reset role;
set local session_replication_role = replica;
update public.message_report set removal_started_at = now() - interval '3 minutes' where message_id = 'message-5';
set local session_replication_role = origin;
set local role authenticated;
select set_config('request.jwt.claim.sub', '57200000-0000-0000-0000-000000000001', true);
with changed as (
  update public.message_report set resolution = 'dismissed' where message_id = 'message-5'
  returning id
)
select is(count(*)::integer, 1, 'an administrator dismisses a report whose removal stopped two minutes ago') from changed;
reset role;

select is(
  (select count(*)::integer from net.http_request_queue
    where url = 'https://plane.example.test/functions/v1/tell-the-operator-of-an-agent-report'),
  1,
  'only the report of an agent answer asks for the operator to be told, a message or a person''s report does not');
select is(
  (select convert_from(body, 'utf8')::jsonb ->> 'reportID' from net.http_request_queue
    where url = 'https://plane.example.test/functions/v1/tell-the-operator-of-an-agent-report'),
  (select id::text from public.message_report where message_id = 'message-2'),
  'the operator is told of the agent answer that was reported, by the report''s id');

select lives_ok($$delete from public.member where id = '57200000-0000-0000-0000-0000000000b4'$$,
  'an administrator who resolved reports still leaves the record');
select is((select count(*)::integer from public.message_report
    where message_id in ('message-1', 'message-2') and resolved_at is not null and resolved_by is null), 2,
  'the reports they resolved stay resolved, without naming them');

set local session_replication_role = replica;

insert into public.message_report
  (company_id, reporter_id, reported_kind, conversation_id, message_id, message_text, reported_author_key, reason,
   reported_at, resolution, resolved_at)
values
  ('57200000-0000-0000-0000-0000000000a0', '57200000-0000-0000-0000-0000000000b2', 'agent', 'conversation-1',
   'resolved-long-ago', '오래된 답변', 'assistant-key', 'other', now() - interval '100 days', 'dismissed', now() - interval '91 days'),
  ('57200000-0000-0000-0000-0000000000a0', '57200000-0000-0000-0000-0000000000b2', 'agent', 'conversation-1',
   'resolved-lately', '최근 답변', 'assistant-key', 'other', now() - interval '100 days', 'dismissed', now() - interval '89 days');
set local session_replication_role = origin;
select public.forget_resolved_message_reports();
select is((select count(*)::integer from public.message_report where message_id = 'resolved-long-ago'), 0,
  'a report resolved more than ninety days ago is forgotten');
select is((select count(*)::integer from public.message_report where message_id = 'resolved-lately'), 1,
  'a report resolved within ninety days is kept');

select * from finish();
rollback;
