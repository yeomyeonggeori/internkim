begin;
create extension if not exists pgtap with schema extensions;
select plan(11);

insert into public.company (id, name, slug, country, locale, timezone, currency_code) values
  ('57800000-0000-0000-0000-000000000000', '샘플회사', 'play-sample', 'KR', 'ko', 'Asia/Seoul', 'KRW'),
  ('57800000-0000-0000-0000-0000000000a0', '예시회사', 'play-sample-apple', 'KR', 'ko', 'Asia/Seoul', 'KRW');

set local role service_role;
select public.company_store_subscription_paid('57800000-0000-0000-0000-000000000000', 'google_play',
  'token-1', 'GPA.0000-0000-0000-00001', 5, 50000, '2027-01-11T00:00:00Z', '2026-12-11T00:00:00Z');
select public.company_store_subscription_paid('57800000-0000-0000-0000-000000000000', 'google_play',
  'token-1', 'GPA.0000-0000-0000-00001', 5, 50000, '2027-01-11T00:00:00Z', '2026-12-11T00:00:00Z');
reset role;

select is((select subscription_store || ' ' || store_subscription_id || ' ' || store_subscribed_seats || ' '
  || subscription_status || ' ' || subscription_credits from public.company where id = '57800000-0000-0000-0000-000000000000'),
  'google_play token-1 5 active 50000', 'a Google Play subscription is recorded once, as an App Store one is');

set local role service_role;
select throws_ok($$select public.company_store_subscription_paid('57800000-0000-0000-0000-000000000000', 'google_play',
  'token-2', 'GPA.0000-0000-0000-00002', 3, 30000, '2027-01-20T00:00:00Z', '2026-12-20T00:00:00Z')$$,
  'P0001', null, 'a second Google Play token for a company that already pays is refused');
select throws_ok($$select public.company_store_subscription_paid('57800000-0000-0000-0000-000000000000', 'app_store',
  'original-1', 'transaction-1', 3, 30000, '2027-01-20T00:00:00Z', '2026-12-20T00:00:00Z')$$,
  'P0001', null, 'an App Store subscription for a company that pays through Google Play is refused');

select public.company_store_subscription_changed('57800000-0000-0000-0000-000000000000', 'google_play', 'token-1',
  'canceled', '2026-12-20T00:00:00Z');
select public.company_store_subscription_paid('57800000-0000-0000-0000-000000000000', 'google_play',
  'token-2', 'GPA.0000-0000-0000-00002', 8, 80000, '2027-01-20T00:00:00Z', '2026-12-20T00:00:00Z');
reset role;

select is((select store_subscription_id || ' ' || store_subscribed_seats || ' ' || subscription_status || ' '
  || subscription_credits from public.company where id = '57800000-0000-0000-0000-000000000000'),
  'token-2 8 active 80000', 'a replacing token is paid once the token it links is canceled');
select is((select count(*) from public.company_credit_entry
  where company_id = '57800000-0000-0000-0000-000000000000' and entry_kind = 'expiry'), 1::bigint,
  'the replaced token''s credits expire once');

set local role service_role;
select public.company_store_credits_bought('57800000-0000-0000-0000-000000000000', 'google_play', 'pack-token-1', 20000);
select public.company_store_credits_bought('57800000-0000-0000-0000-000000000000', 'google_play', 'pack-token-1', 20000);
reset role;

select is((select permanent_credits from public.company where id = '57800000-0000-0000-0000-000000000000'), 20000::bigint,
  'a Google Play credit pack is permanent and written once');

set local role service_role;
select is(public.company_store_purchase_refunded('57800000-0000-0000-0000-000000000000', 'google_play', 'pack-token-never-paid',
  'permanent', 20000), 0::bigint, 'a refund of a purchase never recorded takes nothing');
select is(public.company_store_purchase_refunded('57800000-0000-0000-0000-000000000000', 'google_play', 'pack-token-1',
  'permanent', 20000), 20000::bigint, 'a refunded Google Play pack takes its credits back');
reset role;

select is((select permanent_credits from public.company where id = '57800000-0000-0000-0000-000000000000'), 0::bigint,
  'the refund leaves no credits the pack granted');

set local role service_role;
select public.company_store_subscription_paid('57800000-0000-0000-0000-0000000000a0', 'app_store',
  'original-2', 'transaction-2', 2, 20000, '2027-01-11T00:00:00Z', '2026-12-11T00:00:00Z');
select throws_ok($$select public.company_store_subscription_paid('57800000-0000-0000-0000-0000000000a0', 'google_play',
  'token-3', 'GPA.0000-0000-0000-00003', 2, 20000, '2027-01-11T00:00:00Z', '2026-12-11T00:00:00Z')$$,
  'P0001', null, 'a Google Play subscription for a company that pays through the App Store is refused');
select throws_ok($$select public.company_store_credits_bought('57800000-0000-0000-0000-000000000000', 'play_store', 'pack-token-2', 1)$$,
  '22023', null, 'a store this record does not know is refused');
reset role;

select * from finish();
rollback;
