begin;
create extension if not exists pgtap with schema extensions;
select plan(11);

insert into auth.users (id, email) values
  ('5ca10000-0000-0000-0000-000000000001', 'caller@example.test');
insert into public.company (id, name, slug, country, locale, timezone, currency_code, subscription_status) values
  ('5ca10000-0000-0000-0000-0000000000a0', 'Call Subscriber', 'call-subscriber', 'KR', 'ko', 'Asia/Seoul', 'KRW', 'active'),
  ('5ca10000-0000-0000-0000-0000000000b0', 'Call Trial', 'call-trial', 'KR', 'ko', 'Asia/Seoul', 'KRW', 'trialing'),
  ('5ca10000-0000-0000-0000-0000000000c0', 'Call Overdue', 'call-overdue', 'KR', 'ko', 'Asia/Seoul', 'KRW', 'past_due'),
  ('5ca10000-0000-0000-0000-0000000000d0', 'Call Free', 'call-free', 'KR', 'ko', 'Asia/Seoul', 'KRW', null);
insert into public.member (id, company_id, name, email, user_id, status, is_admin) values
  ('5ca10000-0000-0000-0000-0000000000a1', '5ca10000-0000-0000-0000-0000000000a0', '이샘플', 'caller@example.test',
   '5ca10000-0000-0000-0000-000000000001', 'active', false);

select is(public.company_subscription_pays('5ca10000-0000-0000-0000-0000000000a0'), true, 'an active subscription pays');
select is(public.company_subscription_pays('5ca10000-0000-0000-0000-0000000000b0'), true, 'a trial pays');
select is(public.company_subscription_pays('5ca10000-0000-0000-0000-0000000000c0'), false, 'a subscription past due does not pay');
select is(public.company_subscription_pays('5ca10000-0000-0000-0000-0000000000d0'), false, 'a company without a subscription does not pay');
select is(public.company_subscription_pays('5ca10000-0000-0000-0000-0000000000ff'), false, 'a company that does not exist does not pay');
select is(
  (select uses_own_model_key from public.company where id = '5ca10000-0000-0000-0000-0000000000c0'),
  true,
  'a company whose subscription does not pay still pays for models with its own key'
);

insert into public.call (id, company_id, started_by) values
  ('5ca10000-0000-0000-0000-0000000000e1', '5ca10000-0000-0000-0000-0000000000a0', '5ca10000-0000-0000-0000-0000000000a1');

set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', '5ca10000-0000-0000-0000-000000000001')::text, true);
select throws_ok($$select id from public.call$$, '42501', null,
  'a member cannot list calls, because a call is reached by its id');
select throws_ok(
  $$insert into public.call_session (id, call_id, member_id) values ('own', '5ca10000-0000-0000-0000-0000000000e1', '5ca10000-0000-0000-0000-0000000000a1')$$,
  '42501', null, 'a member cannot write themselves into a call');
reset role;

select lives_ok(
  $$insert into public.call_session (id, call_id, member_id, published_tracks) values ('e017a2629c754fedc1f7d8587e06d126', '5ca10000-0000-0000-0000-0000000000e1', '5ca10000-0000-0000-0000-0000000000a1', array['audio', 'video'])$$,
  'the web app records the session the SFU opened');
select throws_ok(
  $$insert into public.call_session (id, call_id, member_id) values ('../tracks', '5ca10000-0000-0000-0000-0000000000e1', '5ca10000-0000-0000-0000-0000000000a1')$$,
  '23514', null, 'a session id is one path segment of the SFU address');

delete from public.call where id = '5ca10000-0000-0000-0000-0000000000e1';
select is((select count(*)::integer from public.call_session), 0, 'a call takes its sessions with it');

select * from finish();
rollback;
