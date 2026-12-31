begin;
create extension if not exists pgtap with schema extensions;
select plan(5);

delete from public.company;

insert into public.company (id, name, slug, country, locale, timezone) values
  ('7f000000-0000-0000-0000-0000000003e1', 'Company A', 'company-a', 'KR', 'ko', 'Asia/Seoul');

create function pg_temp.lease() returns table (holder_key text, epoch bigint)
language sql as $$
  select leased.holder_key, leased.epoch from public.company_lease as leased
  where leased.company_id = '7f000000-0000-0000-0000-0000000003e1'
$$;

select public.keep_claimed_box('7f000000-0000-0000-0000-0000000003e1', 'first', repeat('1', 43), null, false);
select results_eq('select * from pg_temp.lease()', $$values ('first'::text, 1::bigint)$$, 'the first box claimed holds epoch 1');

delete from public.box where public_key = 'first';
select results_eq('select * from pg_temp.lease()', $$values (null::text, 1::bigint)$$, 'letting the holder go hands the company to nobody, so the epoch stays');

select public.keep_claimed_box('7f000000-0000-0000-0000-0000000003e1', 'first', repeat('1', 43), null, false);
select results_eq('select * from pg_temp.lease()', $$values ('first'::text, 2::bigint)$$,
  'the box claimed again holds the very next epoch, by which internal/box/held_data.go knows that no other box held the company since');

delete from public.box where public_key = 'first';
select public.keep_claimed_box('7f000000-0000-0000-0000-0000000003e1', 'second', repeat('2', 43), null, false);
select results_eq('select * from pg_temp.lease()', $$values ('second'::text, 3::bigint)$$, 'another box takes an epoch of its own');

delete from public.box where public_key = 'second';
select public.keep_claimed_box('7f000000-0000-0000-0000-0000000003e1', 'first', repeat('1', 43), null, false);
select results_eq('select * from pg_temp.lease()', $$values ('first'::text, 4::bigint)$$, 'so the first box comes back two epochs after the one it served under');

select * from finish();
rollback;
