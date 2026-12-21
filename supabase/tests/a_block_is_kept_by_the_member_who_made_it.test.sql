begin;
create extension if not exists pgtap with schema extensions;
select plan(13);

insert into auth.users (id, email) values
  ('57300000-0000-0000-0000-000000000001', 'block-first@example.com'),
  ('57300000-0000-0000-0000-000000000002', 'block-second@example.com'),
  ('57300000-0000-0000-0000-000000000003', 'block-elsewhere@example.com');
insert into public.company (id, name, slug, country, locale, timezone, currency_code) values
  ('57300000-0000-0000-0000-0000000000a0', 'Block Sample', 'block-sample', 'KR', 'ko', 'Asia/Seoul', 'KRW'),
  ('57300000-0000-0000-0000-0000000000a1', 'Block Elsewhere', 'block-elsewhere', 'KR', 'ko', 'Asia/Seoul', 'KRW');
insert into public.member (id, company_id, email, user_id, status, is_admin, name) values
  ('57300000-0000-0000-0000-0000000000b1', '57300000-0000-0000-0000-0000000000a0', 'block-first@example.com',
   '57300000-0000-0000-0000-000000000001', 'active', false, '이샘플'),
  ('57300000-0000-0000-0000-0000000000b2', '57300000-0000-0000-0000-0000000000a0', 'block-second@example.com',
   '57300000-0000-0000-0000-000000000002', 'active', false, '박예시'),
  ('57300000-0000-0000-0000-0000000000b3', '57300000-0000-0000-0000-0000000000a1', 'block-elsewhere@example.com',
   '57300000-0000-0000-0000-000000000003', 'active', false, '최견본'),
  ('57300000-0000-0000-0000-0000000000b4', '57300000-0000-0000-0000-0000000000a0', 'block-third@example.com',
   null, 'active', false, '최견본');

set local role authenticated;
select set_config('request.jwt.claim.sub', '57300000-0000-0000-0000-000000000001', true);
select lives_ok($$insert into public.member_block (member_id, blocked_member_id)
  values ('57300000-0000-0000-0000-0000000000b1', '57300000-0000-0000-0000-0000000000b2')$$,
  'a member blocks a colleague');
select throws_ok($$insert into public.member_block (member_id, blocked_member_id)
  values ('57300000-0000-0000-0000-0000000000b1', '57300000-0000-0000-0000-0000000000b1')$$,
  '23514', null, 'a member does not block themself');
select throws_ok($$insert into public.member_block (member_id, blocked_member_id)
  values ('57300000-0000-0000-0000-0000000000b1', '57300000-0000-0000-0000-0000000000b3')$$,
  '42501', null, 'a member blocks no one from another company');
select throws_ok($$insert into public.member_block (member_id, blocked_member_id)
  values ('57300000-0000-0000-0000-0000000000b2', '57300000-0000-0000-0000-0000000000b4')$$,
  '42501', null, 'a member makes no block in a colleague''s name');
select throws_ok($$select public.member_block_counterparts_for('57300000-0000-0000-0000-0000000000b1')$$,
  '42501', null, 'a member does not ask who blocked whom');

select set_config('request.jwt.claim.sub', '57300000-0000-0000-0000-000000000002', true);
select lives_ok($$insert into public.member_block (member_id, blocked_member_id)
  values ('57300000-0000-0000-0000-0000000000b2', '57300000-0000-0000-0000-0000000000b4')$$,
  'another member blocks another colleague');
select is((select array_agg(blocked_member_id) from public.member_block),
  array['57300000-0000-0000-0000-0000000000b4']::uuid[], 'a member reads only their own blocks');

select set_config('request.jwt.claim.sub', '57300000-0000-0000-0000-000000000001', true);
select is((select array_agg(blocked_member_id) from public.member_block),
  array['57300000-0000-0000-0000-0000000000b2']::uuid[], 'the blocking member reads their block');
reset role;

set local role service_role;
select is(array(select public.member_block_counterparts_for('57300000-0000-0000-0000-0000000000b1')),
  array['57300000-0000-0000-0000-0000000000b2']::uuid[], 'a block counts from the member who made it');
select ok('57300000-0000-0000-0000-0000000000b1'::uuid = any(array(select public.member_block_counterparts_for('57300000-0000-0000-0000-0000000000b2'))),
  'a block counts from the member who was blocked');
reset role;

set local role authenticated;
select set_config('request.jwt.claim.sub', '57300000-0000-0000-0000-000000000001', true);
delete from public.member_block where blocked_member_id = '57300000-0000-0000-0000-0000000000b2';
select is((select count(*)::integer from public.member_block), 0, 'a member lifts their block');
reset role;

set local role service_role;
select is(array(select public.member_block_counterparts_for('57300000-0000-0000-0000-0000000000b1')),
  '{}'::uuid[], 'a lifted block no longer counts for the member who made it');
select ok(not '57300000-0000-0000-0000-0000000000b1'::uuid = any(array(select public.member_block_counterparts_for('57300000-0000-0000-0000-0000000000b2'))),
  'a lifted block no longer counts for the member who was blocked');
reset role;

select * from finish();
rollback;
