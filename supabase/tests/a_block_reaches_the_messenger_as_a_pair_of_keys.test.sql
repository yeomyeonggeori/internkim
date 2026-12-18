begin;
create extension if not exists pgtap with schema extensions;
select plan(4);

insert into public.company (id, name, slug, country, locale, timezone, currency_code) values
  ('57400000-0000-0000-0000-0000000000a0', 'Pair Sample', 'pair-sample', 'KR', 'ko', 'Asia/Seoul', 'KRW'),
  ('57400000-0000-0000-0000-0000000000a1', 'Pair Elsewhere', 'pair-elsewhere', 'KR', 'ko', 'Asia/Seoul', 'KRW');
insert into public.member (id, company_id, email, status, is_admin, name, messenger) values
  ('57400000-0000-0000-0000-0000000000b1', '57400000-0000-0000-0000-0000000000a0', 'pair-first@example.com',
   'active', false, '이샘플', jsonb_build_object('buzz', repeat('a', 64))),
  ('57400000-0000-0000-0000-0000000000b2', '57400000-0000-0000-0000-0000000000a0', 'pair-second@example.com',
   'active', false, '박예시', jsonb_build_object('buzz', repeat('b', 64))),
  ('57400000-0000-0000-0000-0000000000b3', '57400000-0000-0000-0000-0000000000a0', 'pair-keyless@example.com',
   'active', false, '최견본', '{}'::jsonb),
  ('57400000-0000-0000-0000-0000000000b4', '57400000-0000-0000-0000-0000000000a1', 'pair-elsewhere-first@example.com',
   'active', false, '이샘플', jsonb_build_object('buzz', repeat('c', 64))),
  ('57400000-0000-0000-0000-0000000000b5', '57400000-0000-0000-0000-0000000000a1', 'pair-elsewhere-second@example.com',
   'active', false, '박예시', jsonb_build_object('buzz', repeat('d', 64)));
insert into public.member_block (member_id, blocked_member_id) values
  ('57400000-0000-0000-0000-0000000000b1', '57400000-0000-0000-0000-0000000000b2'),
  ('57400000-0000-0000-0000-0000000000b2', '57400000-0000-0000-0000-0000000000b3'),
  ('57400000-0000-0000-0000-0000000000b4', '57400000-0000-0000-0000-0000000000b5');

set local role authenticated;
select throws_ok($$select * from public.member_block_pairs_of('57400000-0000-0000-0000-0000000000a0')$$,
  '42501', null, 'a member does not read the company''s blocked pairs');
reset role;

set local role service_role;
select results_eq(
  $$select blocking_key, blocked_key from public.member_block_pairs_of('57400000-0000-0000-0000-0000000000a0')$$,
  $$values (repeat('a', 64), repeat('b', 64))$$,
  'a company''s pairs name both members by messenger key and leave out a member without one');
select results_eq(
  $$select blocking_key, blocked_key from public.member_block_pairs_of('57400000-0000-0000-0000-0000000000a1')$$,
  $$values (repeat('c', 64), repeat('d', 64))$$,
  'a company reads only its own pairs');
reset role;

update public.member set messenger = '{}'::jsonb
where id = '57400000-0000-0000-0000-0000000000b2';
set local role service_role;
select is((select count(*)::integer from public.member_block_pairs_of('57400000-0000-0000-0000-0000000000a0')), 0,
  'a member who loses their messenger key leaves their pair');
reset role;

select * from finish();
rollback;
