begin;
create extension if not exists pgtap with schema extensions;
select plan(4);

select ok(
  not has_table_privilege('anon', 'public.cloud_kim', 'select')
    and not has_table_privilege('authenticated', 'public.cloud_kim', 'select')
    and not has_table_privilege('authenticated', 'public.cloud_kim', 'insert'),
  'nobody signed in reads or makes an offer'
);

select ok(
  has_table_privilege('service_role', 'public.cloud_kim', 'update'),
  'the server records which box runs in the cloud'
);

insert into public.company (id, name, slug, country, locale, timezone)
values ('c10d0000-0000-4000-8000-000000000001', 'Cloud', 'cloud-kim-test', 'KR', 'ko', 'Asia/Seoul');

select lives_ok(
  $$insert into public.cloud_kim (company_id) values ('c10d0000-0000-4000-8000-000000000001')$$,
  'an offer names no box'
);

select throws_ok(
  $$update public.cloud_kim set box_key = 'ERERERERERERERERERERERERERERERERERERERERERE'
    where company_id = 'c10d0000-0000-4000-8000-000000000001'$$,
  '23514',
  null,
  'a box is recorded with the time it started'
);

select * from finish();
rollback;
