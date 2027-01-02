begin;
create extension if not exists pgtap with schema extensions;
select plan(8);

insert into public.company (id, name, slug, country, locale, timezone) values
  ('7b500000-0000-0000-0000-0000000000c1', 'Webhook Company', 'webhook-company', 'KR', 'ko', 'Asia/Seoul');

insert into public.member (id, company_id, email, status) values
  ('7b500000-0000-0000-0000-0000000000a1', '7b500000-0000-0000-0000-0000000000c1', 'holder@example.test', 'active');

insert into public.channel_webhook (id, company_id, channel_id, name, holder_id, address_hash) values
  ('7b500000-0000-0000-0000-0000000000d1', '7b500000-0000-0000-0000-0000000000c1', 'channel-1', 'deploys', '7b500000-0000-0000-0000-0000000000a1', repeat('a', 64));

select results_eq(
  $$select webhook_id, channel_id, name, retry_after_second from public.channel_webhook_take_post(repeat('a', 64), 2)$$,
  $$values ('7b500000-0000-0000-0000-0000000000d1'::uuid, 'channel-1', 'deploys', null::integer)$$,
  'an address answers the one channel it posts to'
);

select is_empty(
  $$select * from public.channel_webhook_take_post(repeat('b', 64), 2)$$,
  'an address nobody holds answers nothing'
);

select results_eq(
  $$select retry_after_second from public.channel_webhook_take_post(repeat('a', 64), 2)$$,
  $$values (null::integer)$$,
  'a minute''s posts may come all at once'
);

select results_eq(
  $$select retry_after_second from public.channel_webhook_take_post(repeat('a', 64), 2)$$,
  $$values (30)$$,
  'one more is told how long to wait'
);

update public.channel_webhook set paced_until = paced_until - interval '30 seconds' where id = '7b500000-0000-0000-0000-0000000000d1';

select results_eq(
  $$select retry_after_second from public.channel_webhook_take_post(repeat('a', 64), 2)$$,
  $$values (null::integer)$$,
  'and is taken once it has waited'
);

update public.member set status = 'departed' where id = '7b500000-0000-0000-0000-0000000000a1';
update public.channel_webhook set paced_until = null where id = '7b500000-0000-0000-0000-0000000000d1';

select isnt_empty(
  $$select * from public.channel_webhook_take_post(repeat('a', 64), 2)$$,
  'a webhook belongs to its channel and goes on when whoever took its address leaves the company'
);

set local role authenticated;

select throws_ok(
  $$select * from public.channel_webhook$$,
  '42501',
  null,
  'a member reads webhooks through the server alone'
);

select throws_ok(
  $$select * from public.channel_webhook_take_post(repeat('a', 64), 2)$$,
  '42501',
  null,
  'a member takes no post'
);

reset role;
select * from finish();
rollback;
