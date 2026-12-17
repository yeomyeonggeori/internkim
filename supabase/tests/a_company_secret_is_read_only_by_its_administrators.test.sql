begin;
create extension if not exists pgtap with schema extensions;
select plan(9);

insert into auth.users (id, email) values
  ('52000000-0000-0000-0000-000000000001', 'admin@example.test'),
  ('52000000-0000-0000-0000-000000000002', 'member@example.test'),
  ('52000000-0000-0000-0000-000000000003', 'other-admin@example.test');

insert into public.company (id, name, slug, country, locale, timezone) values
  ('52000000-0000-0000-0000-0000000000a0', 'Company secret keepers', 'company-secret-keepers', 'KR', 'ko', 'Asia/Seoul'),
  ('52000000-0000-0000-0000-0000000000a1', 'Another company', 'another-secret-company', 'KR', 'ko', 'Asia/Seoul');

insert into public.member (id, company_id, user_id, email, name, status, is_admin) values
  ('52000000-0000-0000-0000-0000000000b1', '52000000-0000-0000-0000-0000000000a0',
   '52000000-0000-0000-0000-000000000001', 'admin@example.test', '이샘플', 'active', true),
  ('52000000-0000-0000-0000-0000000000b2', '52000000-0000-0000-0000-0000000000a0',
   '52000000-0000-0000-0000-000000000002', 'member@example.test', '박예시', 'active', false),
  ('52000000-0000-0000-0000-0000000000b3', '52000000-0000-0000-0000-0000000000a1',
   '52000000-0000-0000-0000-000000000003', 'other-admin@example.test', '최견본', 'active', true);

select lives_ok(
  $$insert into public.credential (company_id, kind, name, settings) values
      ('52000000-0000-0000-0000-0000000000a0', 'secret', 'calendar client', '{"purpose": "캘린더 앱"}')$$,
  'a company keeps a secret of its own by name'
);

select lives_ok(
  $$insert into public.credential (member_id, kind, name, settings) values
      ('52000000-0000-0000-0000-0000000000b1', 'secret', 'calendar client', '{"purpose": "내 캘린더"}')$$,
  'an administrator keeps a secret of their own by the name a company secret has'
);

select throws_ok(
  $$insert into public.credential (company_id, kind, name, settings) values
      ('52000000-0000-0000-0000-0000000000a0', 'secret', 'calendar client', '{}')$$,
  '23505',
  null,
  'a company keeps one secret by each name'
);

set local role authenticated;
set local request.jwt.claims = '{"sub":"52000000-0000-0000-0000-000000000001","role":"authenticated"}';

select is(
  (select count(*)::integer from public.credential where kind = 'secret' and company_id is not null),
  1,
  'the company''s administrator reads its secret'
);

set local request.jwt.claims = '{"sub":"52000000-0000-0000-0000-000000000002","role":"authenticated"}';

select is(
  (select count(*)::integer from public.credential where kind = 'secret'),
  0,
  'a member does not see that the company keeps a secret'
);

select throws_ok(
  $$insert into public.credential (company_id, kind, name, settings) values
      ('52000000-0000-0000-0000-0000000000a0', 'secret', 'a shared login', '{}')$$,
  '42501',
  null,
  'a member does not write a company secret'
);

select throws_ok(
  $$delete from public.credential where company_id = '52000000-0000-0000-0000-0000000000a0'$$,
  '42501',
  null,
  'a member does not delete a company secret'
);

set local request.jwt.claims = '{"sub":"52000000-0000-0000-0000-000000000003","role":"authenticated"}';

select is(
  (select count(*)::integer from public.credential where kind = 'secret'),
  0,
  'another company''s administrator does not see it'
);

select throws_ok(
  $$update public.credential set settings = '{}' where company_id = '52000000-0000-0000-0000-0000000000a0'$$,
  '42501',
  null,
  'another company''s administrator does not write it'
);

select * from finish();
rollback;
