begin;
create extension if not exists pgtap with schema extensions;
select plan(12);

insert into auth.users (id, email, email_confirmed_at) values
  ('72000000-0000-0000-0000-000000000001', 'rename-admin@example.com', now());
insert into public.company (id, name, slug, country, locale, timezone, task_vocabulary) values
  ('72000000-0000-0000-0000-000000000000', 'Rename Sample', 'rename-sample', 'KR', 'ko', 'Asia/Seoul',
   '{"businesses":[{"name":"견본 디자인","color":"#db3333"},{"name":"견본 앱"},{"name":"견본 연구"}],"types":[{"name":"개발"},{"name":"총무"}]}');
insert into public.member (id, company_id, email, user_id, status, is_admin, name) values
  ('72000000-0000-0000-0000-000000000011', '72000000-0000-0000-0000-000000000000', 'rename-admin@example.com',
   '72000000-0000-0000-0000-000000000001', 'active', true, '이샘플');
insert into public.organization (id, company_id, name) values
  ('72000000-0000-0000-0000-000000000101', '72000000-0000-0000-0000-000000000000', '견본 고객사');
insert into public.task (id, company_id, title, status, business, type) values
  ('72000000-0000-0000-0000-0000000000a1', '72000000-0000-0000-0000-000000000000', '랜딩 페이지 시안', 'in_progress', '견본 디자인', '개발'),
  ('72000000-0000-0000-0000-0000000000a2', '72000000-0000-0000-0000-000000000000', '디자인 PoC', 'planned', '견본 디자인', null),
  ('72000000-0000-0000-0000-0000000000a3', '72000000-0000-0000-0000-000000000000', '앱 출시 준비', 'planned', '견본 앱', '총무'),
  ('72000000-0000-0000-0000-0000000000a4', '72000000-0000-0000-0000-000000000000', '논문 정리', 'planned', '견본 연구', null);
insert into public.opportunity (id, company_id, organization_id, name, business, pipeline_id, stage_id, amount) values
  ('72000000-0000-0000-0000-000000000121', '72000000-0000-0000-0000-000000000000', '72000000-0000-0000-0000-000000000101',
   '견본 고객사 랜딩', '견본 디자인', 'partnership', 'review', '(1000000,KRW)');
insert into public.task_invitation (company_id, email, businesses, inviter_member_id) values
  ('72000000-0000-0000-0000-000000000000', 'rename-guest@example.com', array['견본 디자인', '견본 앱'], '72000000-0000-0000-0000-000000000011');

set constraints all immediate;
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"72000000-0000-0000-0000-000000000001"}', true);

select lives_ok($$select public.task_vocabulary_save('{"businesses":[{"name":"견본 스튜디오","color":"#db3333","renamedFrom":"견본 디자인"},{"name":"견본 앱"},{"name":"견본 연구"}],"types":[{"name":"개발"},{"name":"총무"}]}')$$,
  'a business in use is renamed in one write');

reset role;
select is((select array_agg(business order by title) from public.task where company_id = '72000000-0000-0000-0000-000000000000' and title in ('랜딩 페이지 시안', '디자인 PoC')),
  array['견본 스튜디오', '견본 스튜디오'], 'every task filed under the old name carries the new one');
select is((select business from public.opportunity where id = '72000000-0000-0000-0000-000000000121'), '견본 스튜디오',
  'a deal filed under the old name carries the new one');
select is((select businesses from public.task_invitation where company_id = '72000000-0000-0000-0000-000000000000'), array['견본 스튜디오', '견본 앱'],
  'an invitation to the old name opens the new one, in its place');
select is((select task_vocabulary -> 'businesses' -> 0 from public.company where id = '72000000-0000-0000-0000-000000000000'), '{"name":"견본 스튜디오","color":"#db3333"}'::jsonb,
  'the renamed label keeps its colour and stores no trace of the old name');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"72000000-0000-0000-0000-000000000001"}', true);
select lives_ok($$select public.task_vocabulary_save('{"businesses":[{"name":"견본 스튜디오"},{"name":"견본 앱","renamedFrom":"견본 연구"}],"types":[{"name":"개발"},{"name":"사내 총무","renamedFrom":"총무"}]}')$$,
  'renaming one label onto another merges them, and a type renames the same way');

reset role;
select is((select business from public.task where id = '72000000-0000-0000-0000-0000000000a4'), '견본 앱',
  'work under the merged label moves to the one it was merged into');
select is((select type from public.task where id = '72000000-0000-0000-0000-0000000000a3'), '사내 총무',
  'a task carries its renamed type');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"72000000-0000-0000-0000-000000000001"}', true);
select throws_ok($$select public.task_vocabulary_save('{"businesses":[{"name":"견본 스튜디오"},{"name":"견본 앱"},{"name":"새 사업","renamedFrom":"없는 사업"}],"types":[{"name":"개발"},{"name":"사내 총무"}]}')$$,
  '22023', null, 'a rename from a label the company never had is refused');
select throws_ok($$select public.task_vocabulary_save('{"businesses":[{"name":"견본 스튜디오"},{"name":"견본 앱"},{"name":"새 사업","renamedFrom":"견본 스튜디오"}],"types":[{"name":"개발"},{"name":"사내 총무"}]}')$$,
  '22023', null, 'a rename whose old name stays on the list is refused');
select throws_ok($$select public.task_vocabulary_save('{"businesses":[{"name":"하나","renamedFrom":"견본 스튜디오"},{"name":"둘","renamedFrom":"견본 스튜디오"},{"name":"견본 앱"}],"types":[{"name":"개발"},{"name":"사내 총무"}]}')$$,
  '22023', null, 'one label renamed twice in one write is refused');
select throws_ok($$select public.task_vocabulary_save('{"businesses":[{"name":"견본 스튜디오"}],"types":[{"name":"개발"},{"name":"사내 총무"}]}')$$,
  '2BP01', null, 'a label in use that nothing renames still cannot be dropped');

select * from finish();
rollback;
