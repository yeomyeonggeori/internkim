begin;
create extension if not exists pgtap with schema extensions;
select plan(5);

delete from public.company;

insert into public.company (id, name, slug, country, locale, timezone) values
  ('7d000000-0000-0000-0000-0000000000c1', 'Company A', 'company-a', 'KR', 'ko', 'Asia/Seoul');

insert into public.agent (company_id, name, api_key_hash)
values ('7d000000-0000-0000-0000-0000000000c1', 'company-computer', repeat('a', 64));

select is(
  public.keep_claimed_box('7d000000-0000-0000-0000-0000000000c1', 'kim-mini', repeat('k', 43), 'kimmini', false),
  'service',
  'the first box added to a company whose connection file is not yet spent serves it'
);
select is(
  public.keep_claimed_box('7d000000-0000-0000-0000-0000000000c1', 'kim-mini-two', repeat('m', 43), null, false),
  'standby',
  'a second box stands by beside it'
);

select is(
  public.keep_claimed_box('7d000000-0000-0000-0000-0000000000c1', 'kim-mini-three', repeat('n', 43), null, true),
  'service',
  'replacing serves from the new box'
);
select is(
  (select revoked_at from public.agent where company_id = '7d000000-0000-0000-0000-0000000000c1'),
  null,
  'and leaves the unspent connection file to claim a computer later'
);
select is(
  (select count(*)::integer from public.box where company_id = '7d000000-0000-0000-0000-0000000000c1'),
  1,
  'while the company runs on the one box'
);

select * from finish();
rollback;
