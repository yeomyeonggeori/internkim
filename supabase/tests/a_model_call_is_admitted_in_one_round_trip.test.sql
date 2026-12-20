begin;
create extension if not exists pgtap with schema extensions;
select plan(6);

insert into public.company (id, name, slug, country, locale, timezone, currency_code, rules) values
  ('57800000-0000-0000-0000-000000000000', 'Admission Sample', 'admission-sample', 'KR', 'ko', 'Asia/Seoul', 'KRW',
   '{"creditPolicy": {"usageLimit": 500}, "modelData": {"zeroDataRetention": true}}');
insert into public.member (id, company_id, email, status, is_admin, name) values
  ('57800000-0000-0000-0000-000000000010', '57800000-0000-0000-0000-000000000000', 'Sample@Example.com',
   'active', false, '이샘플');
insert into public.company_credit_entry (company_id, credit_kind, entry_kind, credits) values
  ('57800000-0000-0000-0000-000000000000', 'permanent', 'purchase', 100);

set local role service_role;
select is(public.company_model_call_admission('57800000-0000-0000-0000-000000000000', null, ' sample@example.com ', 10000)
  ->> 'memberID', '57800000-0000-0000-0000-000000000010',
  'the member a requester address names is found whatever its case and spacing');
select is(public.company_model_call_admission('57800000-0000-0000-0000-000000000000', null, 'nobody@example.com', 10000)
  ->> 'memberID', null,
  'an address no member answers to leaves the call to the company alone');
select is(public.company_model_call_admission('57800000-0000-0000-0000-000000000000', null, 'sample@example.com', 10000)
  -> 'rules' -> 'modelData' ->> 'zeroDataRetention', 'true',
  'the company rules come back with the admission');
select is(public.company_model_call_admission('57800000-0000-0000-0000-000000000000',
  '57800000-0000-0000-0000-000000000010', null, 10000) ->> 'refusal', null,
  'a member under the ceiling of a company with credits is admitted');
update public.member set credits_used = 500 where id = '57800000-0000-0000-0000-000000000010';
select is(public.company_model_call_admission('57800000-0000-0000-0000-000000000000', null, 'sample@example.com', 10000)
  ->> 'refusal', 'usage_limit',
  'the refusal is the one company_member_credit_refusal gives the member the address names');
reset role;

set local role authenticated;
select throws_ok($$select public.company_model_call_admission('57800000-0000-0000-0000-000000000000', null, null, 1)$$,
  '42501', null, 'only the server admits a model call');
reset role;

select * from finish();
rollback;
