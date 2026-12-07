begin;
create extension if not exists pgtap with schema extensions;
select plan(10);

insert into auth.users (id, email) values
  ('55500000-0000-0000-0000-000000000001', 'rule-owner@example.com'),
  ('55500000-0000-0000-0000-000000000002', 'rule-peer@example.com');
insert into public.company (id, name, slug, country, locale, timezone, currency_code) values
  ('55500000-0000-0000-0000-000000000000', 'Rule Sample', 'rule-sample', 'KR', 'ko', 'Asia/Seoul', 'KRW');
insert into public.member (id, company_id, email, user_id, status, is_admin, name) values
  ('55500000-0000-0000-0000-000000000011', '55500000-0000-0000-0000-000000000000', 'rule-owner@example.com',
   '55500000-0000-0000-0000-000000000001', 'active', true, '이샘플'),
  ('55500000-0000-0000-0000-000000000012', '55500000-0000-0000-0000-000000000000', 'rule-peer@example.com',
   '55500000-0000-0000-0000-000000000002', 'active', false, '박예시');

select throws_ok($$insert into public.company_model_rule (company_id, name, matcher, pattern, action)
  values ('55500000-0000-0000-0000-000000000000', 'blocked regex', 'regex', 'PRJ-[0-9]{4}', 'block')$$, '23514', null,
  'a regex rule only masks');
select throws_ok($$insert into public.company_model_rule (company_id, name, matcher, pattern, description, action)
  values ('55500000-0000-0000-0000-000000000000', 'jev with pattern', 'jev', 'PRJ-[0-9]{4}', '미공개 계약 금액', 'block')$$, '23514', null,
  'a jev rule carries a description, never a pattern');
select throws_ok($$insert into public.company_model_rule (company_id, name, matcher, description, action)
  values ('55500000-0000-0000-0000-000000000000', 'jev that masks', 'jev', '미공개 계약 금액', 'mask')$$, '23514', null,
  'a jev rule blocks or logs');
select throws_ok($$insert into public.company_model_rule (company_id, name, matcher, pattern, action)
  values ('55500000-0000-0000-0000-000000000000', ' padded ', 'regex', 'x', 'mask')$$, '23514', null,
  'a rule name is trimmed');

set local role authenticated;
select set_config('request.jwt.claim.sub', '55500000-0000-0000-0000-000000000001', true);
select lives_ok($$insert into public.company_model_rule (company_id, name, matcher, pattern, description, action) values
  ('55500000-0000-0000-0000-000000000000', '프로젝트 번호', 'regex', 'PRJ-[0-9]{4}', null, 'mask'),
  ('55500000-0000-0000-0000-000000000000', '계약 금액', 'jev', null, '미공개 계약 금액', 'block')$$,
  'an administrator writes the rules');
select is((select count(*)::integer from public.company_model_rule), 2, 'an administrator reads the rules');

select set_config('request.jwt.claim.sub', '55500000-0000-0000-0000-000000000002', true);
select is((select count(*)::integer from public.company_model_rule), 0, 'a colleague who is not an administrator reads no rule');
select throws_ok($$insert into public.company_model_rule (company_id, name, matcher, pattern, action)
  values ('55500000-0000-0000-0000-000000000000', '몰래', 'regex', 'x', 'mask')$$, '42501', null,
  'a colleague who is not an administrator adds no rule');
update public.company_model_rule set action = 'log' where matcher = 'jev';
delete from public.company_model_rule;
reset role;

select is((select action from public.company_model_rule where matcher = 'jev'), 'block',
  'a colleague who is not an administrator changes no rule');
select is((select count(*)::integer from public.company_model_rule), 2,
  'a colleague who is not an administrator deletes no rule');

select * from finish();
rollback;
