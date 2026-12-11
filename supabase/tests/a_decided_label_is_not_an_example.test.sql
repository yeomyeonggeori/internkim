begin;
create extension if not exists pgtap with schema extensions;
select plan(8);

insert into auth.users (id, email, email_confirmed_at) values
  ('73000000-0000-0000-0000-000000000001', 'decision-admin@example.com', now()),
  ('73000000-0000-0000-0000-000000000002', 'decision-outsider@example.com', now());
insert into public.company (id, name, slug, country, locale, timezone, task_vocabulary) values
  ('73000000-0000-0000-0000-000000000000', 'Decision Sample', 'decision-sample', 'KR', 'ko', 'Asia/Seoul',
   '{"businesses":[{"name":"견본 앱","description":"자사 앱의 일"},{"name":"견본 연구","description":"연구 과제의 일"}],"types":[{"name":"개발","description":"코드를 쓰는 일"}]}'),
  ('73000000-0000-0000-0000-0000000000f0', 'Outside Sample', 'outside-sample', 'KR', 'ko', 'Asia/Seoul', '{"businesses":[],"types":[]}');
insert into public.member (id, company_id, email, user_id, status, is_admin, name) values
  ('73000000-0000-0000-0000-000000000011', '73000000-0000-0000-0000-000000000000', 'decision-admin@example.com', '73000000-0000-0000-0000-000000000001', 'active', true, '이샘플'),
  ('73000000-0000-0000-0000-000000000012', '73000000-0000-0000-0000-0000000000f0', 'decision-outsider@example.com', '73000000-0000-0000-0000-000000000002', 'active', true, '박예시');
insert into public.task (id, company_id, title, status, business, type, created_at) values
  ('73000000-0000-0000-0000-0000000000a1', '73000000-0000-0000-0000-000000000000', '사람이 고른 앱 일', 'planned', '견본 앱', '개발', now() - interval '3 days'),
  ('73000000-0000-0000-0000-0000000000a2', '73000000-0000-0000-0000-000000000000', '결정기가 고른 앱 일', 'planned', '견본 앱', '개발', now() - interval '2 days'),
  ('73000000-0000-0000-0000-0000000000a3', '73000000-0000-0000-0000-000000000000', '사람이 고쳐 준 앱 일', 'planned', '견본 앱', null, now() - interval '1 day'),
  ('73000000-0000-0000-0000-0000000000a4', '73000000-0000-0000-0000-000000000000', '가장 최근 앱 일', 'planned', '견본 앱', null, now());
insert into public.task_label_decision (task_id, business, type) values
  ('73000000-0000-0000-0000-0000000000a2', '견본 앱', '개발'),
  ('73000000-0000-0000-0000-0000000000a3', '견본 연구', null);

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"73000000-0000-0000-0000-000000000001"}', true);

select is(public.task_label_examples(8) -> 'businesses' -> '견본 앱',
  '["가장 최근 앱 일", "사람이 고쳐 준 앱 일", "사람이 고른 앱 일"]'::jsonb,
  'a business shows the work people filed under it, newest first, and leaves out what the decision model filed');
select is(public.task_label_examples(8) -> 'types' -> '개발', '["사람이 고른 앱 일"]'::jsonb,
  'a type shows only the work a person filed under it');
select is(jsonb_array_length(public.task_label_examples(2) -> 'businesses' -> '견본 앱'), 2,
  'a label shows no more work than asked');

select lives_ok($$select public.task_label_decision_record('73000000-0000-0000-0000-0000000000a4', '견본 앱', null)$$,
  'a member records the labels the decision model chose for a task of the company');
select is(public.task_label_examples(8) -> 'businesses' -> '견본 앱', '["사람이 고쳐 준 앱 일", "사람이 고른 앱 일"]'::jsonb,
  'a recorded decision takes the task out of the examples');

select lives_ok($$select public.task_vocabulary_save('{"businesses":[{"name":"새 앱","description":"자사 앱의 일","renamedFrom":"견본 앱"},{"name":"견본 연구","description":"연구 과제의 일"}],"types":[{"name":"개발","description":"코드를 쓰는 일"}]}')$$,
  'a business the decision model chose is renamed');
select is(public.task_label_examples(8) -> 'businesses' -> '새 앱', '["사람이 고쳐 준 앱 일", "사람이 고른 앱 일"]'::jsonb,
  'a rename carries the decision with it, so decided work stays out of the examples');

select set_config('request.jwt.claims', '{"sub":"73000000-0000-0000-0000-000000000002"}', true);
select throws_ok($$select public.task_label_decision_record('73000000-0000-0000-0000-0000000000a1', '견본 앱', null)$$,
  '42501', null, 'another company cannot record a decision on this company''s task');

select * from finish();
rollback;
