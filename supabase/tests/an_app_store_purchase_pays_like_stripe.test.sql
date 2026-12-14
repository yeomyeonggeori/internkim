begin;
create extension if not exists pgtap with schema extensions;
select plan(16);

insert into auth.users (id, email) values
  ('57700000-0000-0000-0000-000000000001', 'store-owner@example.com');
insert into public.company (id, name, slug, country, locale, timezone, currency_code) values
  ('57700000-0000-0000-0000-000000000000', '샘플회사', 'store-sample', 'KR', 'ko', 'Asia/Seoul', 'KRW'),
  ('57700000-0000-0000-0000-0000000000a0', '예시회사', 'store-sample-stripe', 'KR', 'ko', 'Asia/Seoul', 'KRW');
insert into public.member (id, company_id, email, user_id, status, is_admin, name) values
  ('57700000-0000-0000-0000-000000000010', '57700000-0000-0000-0000-000000000000', 'store-owner@example.com',
   '57700000-0000-0000-0000-000000000001', 'active', true, '이샘플');

set local role service_role;
select public.company_store_subscription_paid('57700000-0000-0000-0000-000000000000', 'app_store',
  'original-1', 'transaction-1', 5, 50000, '2027-01-11T00:00:00Z', '2026-12-11T00:00:00Z');
select public.company_store_subscription_paid('57700000-0000-0000-0000-000000000000', 'app_store',
  'original-1', 'transaction-1', 5, 50000, '2027-01-11T00:00:00Z', '2026-12-11T00:00:00Z');
reset role;

select is((select subscription_credits from public.company where id = '57700000-0000-0000-0000-000000000000'), 50000::bigint,
  'an App Store subscription grants its credits once, however often the transaction is confirmed');
select is((select subscription_store || ' ' || store_subscription_id || ' ' || store_subscribed_seats from public.company
  where id = '57700000-0000-0000-0000-000000000000'), 'app_store original-1 5',
  'the company records the store, the subscription and the seats it bought');
select is((select subscription_status from public.company where id = '57700000-0000-0000-0000-000000000000'), 'active',
  'a paid App Store subscription is active');
select is((select uses_own_model_key from public.company where id = '57700000-0000-0000-0000-000000000000'), false,
  'an active App Store subscription pays for models with credits, as Stripe does');
select is((select subscription_ends_at from public.company where id = '57700000-0000-0000-0000-000000000000'),
  '2027-01-11T00:00:00Z'::timestamptz, 'the period ends when Apple says it renews');

set local role service_role;
select public.company_store_subscription_paid('57700000-0000-0000-0000-000000000000', 'app_store',
  'original-1', 'transaction-2', 8, 80000, '2027-01-20T00:00:00Z', '2026-12-20T00:00:00Z');
reset role;

select is((select subscription_credits from public.company where id = '57700000-0000-0000-0000-000000000000'), 80000::bigint,
  'an upgrade expires what was left and grants the new seats');
select is((select store_subscribed_seats from public.company where id = '57700000-0000-0000-0000-000000000000'), 8,
  'an upgrade records the new seat count');

set local role service_role;
select throws_ok($$select public.company_store_subscription_paid('57700000-0000-0000-0000-000000000000', 'app_store',
  'original-2', 'transaction-3', 3, 30000, '2027-01-20T00:00:00Z', '2026-12-21T00:00:00Z')$$,
  'P0001', null, 'a second App Store subscription for a company that already pays is refused');
select public.company_store_credits_bought('57700000-0000-0000-0000-000000000000', 'app_store', 'transaction-4', 20000);
select public.company_store_credits_bought('57700000-0000-0000-0000-000000000000', 'app_store', 'transaction-4', 20000);
reset role;

select is((select permanent_credits from public.company where id = '57700000-0000-0000-0000-000000000000'), 20000::bigint,
  'bought credits are permanent and written once');

set local role service_role;
select is(public.company_store_purchase_refunded('57700000-0000-0000-0000-000000000000', 'app_store', 'transaction-4',
  'permanent', 20000), 20000::bigint, 'a refunded purchase takes its credits back');
select is(public.company_store_purchase_refunded('57700000-0000-0000-0000-000000000000', 'app_store', 'transaction-4',
  'permanent', 20000), 0::bigint, 'a refund confirmed twice takes nothing the second time');
select public.company_store_subscription_changed('57700000-0000-0000-0000-000000000000', 'app_store', 'original-1',
  'canceled', '2027-01-20T00:00:00Z');
reset role;

select is((select subscription_status || ' ' || subscription_credits from public.company
  where id = '57700000-0000-0000-0000-000000000000'), 'canceled 0',
  'an ended App Store subscription is canceled and its credits expire');
select is((select uses_own_model_key from public.company where id = '57700000-0000-0000-0000-000000000000'), true,
  'an ended App Store subscription stops paying for models');

set local role service_role;
select public.company_subscription_changed('57700000-0000-0000-0000-0000000000a0', 'cus_store_sample', 'sub_store_sample',
  'active', '2026-12-01T00:00:00Z');
select throws_ok($$select public.company_store_subscription_paid('57700000-0000-0000-0000-0000000000a0', 'app_store',
  'original-3', 'transaction-5', 2, 20000, '2027-01-11T00:00:00Z', '2026-12-11T00:00:00Z')$$,
  'P0001', null, 'a company that pays through Stripe is refused an App Store subscription');
reset role;

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"57700000-0000-0000-0000-000000000001","role":"authenticated"}', true);
select throws_ok($$update public.company set store_subscribed_seats = 50 where id = '57700000-0000-0000-0000-000000000000'$$,
  '42501', null, 'a member cannot change the seats a store subscription pays for');
select throws_ok($$select public.company_store_credits_bought('57700000-0000-0000-0000-000000000000', 'app_store', 'transaction-6', 1)$$,
  '42501', null, 'a member cannot grant themselves store credits');
reset role;

select * from finish();
rollback;
