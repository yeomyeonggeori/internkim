begin;
create extension if not exists pgtap with schema extensions;
select plan(5);

delete from public.company;

insert into public.company (id, name, slug, country, locale, timezone) values
  ('7e000000-0000-0000-0000-0000000001c1', 'Company A', 'company-a', 'KR', 'ko', 'Asia/Seoul');

select public.keep_claimed_box('7e000000-0000-0000-0000-0000000001c1', 'box-holding', repeat('1', 43), null, false);
select public.keep_claimed_box('7e000000-0000-0000-0000-0000000001c1', 'box-following', repeat('2', 43), null, false);
update public.box set sealed_company_key = '{"version":1}'::jsonb, last_seen_at = now() where public_key = 'box-following';
delete from public.box where public_key = 'box-holding';
update public.company_lease set held_since = now() - interval '1 minute' where company_id = '7e000000-0000-0000-0000-0000000001c1';

insert into storage.objects (bucket_id, name) values
  ('box_backup', '7e000000-0000-0000-0000-0000000001c1/wal/7300000000000000001/000000010000000000000001-0000000100000000'),
  ('box_backup', '7e000000-0000-0000-0000-0000000001c1/base-chunks/00');

select is(
  public.company_keeps_a_backup('7e000000-0000-0000-0000-0000000001c1'),
  false,
  'kept WAL and chunks with no base backup to start from are no backup'
);
select results_eq(
  $$select outcome from public.take_the_company_if_its_holder_stopped('box-following')$$,
  $$values ('no_backup'::text)$$,
  'so a follower does not take the company from them'
);

insert into storage.objects (bucket_id, name)
values ('box_backup', '7e000000-0000-0000-0000-0000000001c1/base/internkim-base-20261122T030000Z.json');

select is(
  public.company_keeps_a_backup('7e000000-0000-0000-0000-0000000001c1'),
  true,
  'a base backup is a backup before any snapshot is kept'
);
select results_eq(
  $$select outcome from public.take_the_company_if_its_holder_stopped('box-following')$$,
  $$values ('taken'::text)$$,
  'so a follower takes the company once the log has its base backup'
);
select is(
  (select holder_key from public.company_lease where company_id = '7e000000-0000-0000-0000-0000000001c1'),
  'box-following',
  'and holds it'
);

select * from finish();
rollback;
