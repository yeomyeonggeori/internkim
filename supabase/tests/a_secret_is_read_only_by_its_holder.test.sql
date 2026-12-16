begin;
create extension if not exists pgtap with schema extensions;
select plan(6);

insert into auth.users (id, email) values
  ('51000000-0000-0000-0000-000000000001', 'holder@example.test'),
  ('51000000-0000-0000-0000-000000000002', 'colleague@example.test'),
  ('51000000-0000-0000-0000-000000000003', 'admin@example.test');

insert into public.company (id, name, slug, country, locale, timezone) values
  ('51000000-0000-0000-0000-0000000000a0', 'Secret keepers', 'secret-keepers', 'KR', 'ko', 'Asia/Seoul');

insert into public.member (id, company_id, user_id, email, name, status, is_admin) values
  ('51000000-0000-0000-0000-0000000000b1', '51000000-0000-0000-0000-0000000000a0',
   '51000000-0000-0000-0000-000000000001', 'holder@example.test', '이샘플', 'active', false),
  ('51000000-0000-0000-0000-0000000000b2', '51000000-0000-0000-0000-0000000000a0',
   '51000000-0000-0000-0000-000000000002', 'colleague@example.test', '박예시', 'active', false),
  ('51000000-0000-0000-0000-0000000000b3', '51000000-0000-0000-0000-0000000000a0',
   '51000000-0000-0000-0000-000000000003', 'admin@example.test', '최견본', 'active', true);

insert into public.credential (member_id, kind, name, settings) values
  ('51000000-0000-0000-0000-0000000000b1', 'secret', 'github', '{"purpose": "GitHub 로그인"}');

select throws_ok(
  $$insert into public.credential (member_id, kind, name, settings) values
      ('51000000-0000-0000-0000-0000000000b1', 'secret', '', '{}')$$,
  '23514',
  null,
  'a secret is told from its holder''s others by a name'
);

select throws_ok(
  $$insert into public.credential (company_id, kind, name, settings) values
      ('51000000-0000-0000-0000-0000000000a0', 'secret', 'a shared login', '{}')$$,
  '23514',
  null,
  'a company holds no secret that would stand for somebody'
);

set local role authenticated;
set local request.jwt.claims = '{"sub":"51000000-0000-0000-0000-000000000001","role":"authenticated"}';

select is(
  (select count(*)::integer from public.credential where kind = 'secret'),
  1,
  'whoever entered a secret reads its row'
);

select throws_ok(
  $$insert into public.credential (member_id, kind, name, settings) values
      ('51000000-0000-0000-0000-0000000000b1', 'secret', 'naver', '{}')$$,
  '42501',
  null,
  'a secret is written by the server, never by a session directly'
);

set local request.jwt.claims = '{"sub":"51000000-0000-0000-0000-000000000002","role":"authenticated"}';

select is(
  (select count(*)::integer from public.credential where kind = 'secret'),
  0,
  'a colleague does not see that a secret exists'
);

set local request.jwt.claims = '{"sub":"51000000-0000-0000-0000-000000000003","role":"authenticated"}';

select is(
  (select count(*)::integer from public.credential where kind = 'secret'),
  0,
  'an administrator does not read a member''s secrets either'
);

select * from finish();
rollback;
