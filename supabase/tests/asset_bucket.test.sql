begin;
create extension if not exists pgtap with schema extensions;
select plan(10);

insert into auth.users (id, email) values
  ('43000000-0000-0000-0000-000000000001', 'asset-a@example.test'),
  ('43000000-0000-0000-0000-000000000002', 'asset-b@example.test'),
  ('43000000-0000-0000-0000-000000000003', 'asset-c@example.test'),
  ('43000000-0000-0000-0000-000000000004', 'asset-admin@example.test');

insert into public.company (id, name, slug, country, locale, timezone) values
  ('43000000-0000-0000-0000-0000000000a0', 'Asset A', 'asset-a', 'KR', 'ko', 'Asia/Seoul'),
  ('43000000-0000-0000-0000-0000000000b0', 'Asset B', 'asset-b', 'KR', 'ko', 'Asia/Seoul');

insert into public.member (id, company_id, email, user_id, status, is_admin) values
  (
    '43000000-0000-0000-0000-0000000000a4',
    '43000000-0000-0000-0000-0000000000a0',
    'asset-admin@example.test',
    '43000000-0000-0000-0000-000000000004',
    'active',
    true
  );

select public.keep_claimed_box('43000000-0000-0000-0000-0000000000a0', 'asset-test-box', repeat('e', 43), null, false);

insert into public.member (id, company_id, email, user_id, status) values
  (
    '43000000-0000-0000-0000-0000000000a1',
    '43000000-0000-0000-0000-0000000000a0',
    'asset-a@example.test',
    '43000000-0000-0000-0000-000000000001',
    'active'
  ),
  (
    '43000000-0000-0000-0000-0000000000a2',
    '43000000-0000-0000-0000-0000000000a0',
    'asset-c@example.test',
    '43000000-0000-0000-0000-000000000003',
    'active'
  ),
  (
    '43000000-0000-0000-0000-0000000000b1',
    '43000000-0000-0000-0000-0000000000b0',
    'asset-b@example.test',
    '43000000-0000-0000-0000-000000000002',
    'active'
  );

select is(
  public.asset_scope('43000000-0000-0000-0000-0000000000a0/person/43000000-0000-0000-0000-0000000000a1/note.txt'),
  'person',
  'the second segment names the scope'
);

select is(
  public.asset_scope('43000000-0000-0000-0000-0000000000a0/secrets/note.txt'),
  null,
  'a scope nobody defined is no scope, so the policy denies it'
);

select is(
  public.asset_company('../43000000-0000-0000-0000-0000000000a0/file/x'),
  null,
  'a path that only contains a company does not belong to it'
);

select is(
  public.asset_scope('43000000-0000-0000-0000-0000000000a0/shared/note.txt'),
  null,
  'nor is shared, which everybody in the company used to read'
);

insert into storage.objects (bucket_id, name, owner) values
  ('asset', '43000000-0000-0000-0000-0000000000a0/shared/picture-hash', null),
  ('asset', '43000000-0000-0000-0000-0000000000a0/file/43000000-0000-4000-8000-000000000001', null),
  ('asset', '43000000-0000-0000-0000-0000000000a0/person/43000000-0000-0000-0000-0000000000a1/mine.txt', null),
  ('asset', '43000000-0000-0000-0000-0000000000a0/person/43000000-0000-0000-0000-0000000000a2/theirs.txt', null),
  ('asset', '43000000-0000-0000-0000-0000000000b0/file/43000000-0000-4000-8000-000000000002', null);

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"43000000-0000-0000-0000-000000000001"}', true);

select results_eq(
  $$ select name from storage.objects where bucket_id = 'asset' $$,
  array['43000000-0000-0000-0000-0000000000a0/person/43000000-0000-0000-0000-0000000000a1/mine.txt'],
  'a member reads their own person path, and nothing that names no reader'
);

select throws_ok(
  $$ insert into storage.objects (bucket_id, name) values ('asset', '43000000-0000-0000-0000-0000000000a0/file/planted') $$,
  '42501', null, 'a member may not write a file others read'
);

select set_config('request.jwt.claims', '{"sub":"43000000-0000-0000-0000-000000000004"}', true);

select throws_ok(
  $$ insert into storage.objects (bucket_id, name) values ('asset', '43000000-0000-0000-0000-0000000000a0/shared/company/picture.png') $$,
  '42501', null, 'nor does an administrator write one by its path'
);

select set_config(
  'request.jwt.claims',
  '{"sub":"43000000-0000-0000-0000-000000000001","app_metadata":{"company_id":"43000000-0000-0000-0000-0000000000a0","fleet_id":"asset-test-box"}}',
  true
);

select lives_ok(
  $$ insert into storage.objects (bucket_id, name) values ('asset', '43000000-0000-0000-0000-0000000000a0/file/written-by-host') $$,
  'the host writes the files of the company it hosts'
);

select throws_ok(
  $$ insert into storage.objects (bucket_id, name) values ('asset', '43000000-0000-0000-0000-0000000000a0/shared/written-by-host') $$,
  '42501', null, 'but none outside the scopes there are'
);

select throws_ok(
  $$ insert into storage.objects (bucket_id, name) values ('asset', '43000000-0000-0000-0000-0000000000b0/file/planted') $$,
  '42501', null, 'and none of another company'
);

reset role;
select finish();
rollback;
