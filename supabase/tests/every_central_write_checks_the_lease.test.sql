begin;
create extension if not exists pgtap with schema extensions;
select plan(15);

insert into public.company (id, name, slug, country, locale, timezone) values
  ('7e000000-0000-0000-0000-0000000000c1', 'Lease Writes', 'lease-writes', 'KR', 'ko', 'Asia/Seoul');

insert into public.member (id, company_id, email, status) values
  ('7e000000-0000-0000-0000-0000000000a1', '7e000000-0000-0000-0000-0000000000c1', 'lease-writes-colleague@example.test', 'active');

select public.keep_claimed_box('7e000000-0000-0000-0000-0000000000c1', 'holding', repeat('h', 43), null, false);
select public.keep_claimed_box('7e000000-0000-0000-0000-0000000000c1', 'following', repeat('f', 43), null, false);

set local role authenticated;

select set_config('request.jwt.claims', '{"sub":"7e000000-0000-0000-0000-00000000f0f0","app_metadata":{"company_id":"7e000000-0000-0000-0000-0000000000c1","fleet_id":"following"}}', true);
select throws_ok(
  $$insert into public.contact (company_id, name) values ('7e000000-0000-0000-0000-0000000000c1', 'Kept by a follower')$$,
  '42501', null,
  'a follower keeps no contact for the company'
);
select throws_ok(
  $$insert into storage.objects (bucket_id, name) values ('asset', '7e000000-0000-0000-0000-0000000000c1/shared/kept-by-a-follower')$$,
  '42501', null,
  'nor any of its files'
);
select set_config('realtime.topic', 'member:7e000000-0000-0000-0000-0000000000a1', true);
select throws_ok(
  $$insert into realtime.messages (topic, extension, event, payload, private)
    values ('member:7e000000-0000-0000-0000-0000000000a1', 'broadcast', 'answer', '{}', true)$$,
  '42501', null,
  'nor says anything to a member'
);
select set_config('realtime.topic', 'company:7e000000-0000-0000-0000-0000000000c1', true);
select throws_ok(
  $$insert into realtime.messages (topic, extension, payload, private)
    values ('company:7e000000-0000-0000-0000-0000000000c1', 'presence', '{}', true)$$,
  '42501', null,
  'nor joins the company channel'
);
select is(
  (select count(*)::integer from public.member where company_id = '7e000000-0000-0000-0000-0000000000c1'),
  1,
  'and still reads who works there'
);

select set_config('request.jwt.claims', '{"sub":"7e000000-0000-0000-0000-00000000f0f0","app_metadata":{"company_id":"7e000000-0000-0000-0000-0000000000c1","fleet_id":"holding"}}', true);
select lives_ok(
  $$insert into public.contact (company_id, name) values ('7e000000-0000-0000-0000-0000000000c1', 'Kept by the holder')$$,
  'the holder keeps a contact for the company'
);
select lives_ok(
  $$insert into storage.objects (bucket_id, name) values ('asset', '7e000000-0000-0000-0000-0000000000c1/shared/kept-by-the-holder')$$,
  'and its files'
);
select set_config('realtime.topic', 'member:7e000000-0000-0000-0000-0000000000a1', true);
select lives_ok(
  $$insert into realtime.messages (topic, extension, event, payload, private)
    values ('member:7e000000-0000-0000-0000-0000000000a1', 'broadcast', 'answer', '{}', true)$$,
  'and says something to a member'
);
select set_config('realtime.topic', 'company:7e000000-0000-0000-0000-0000000000c1', true);
select lives_ok(
  $$insert into realtime.messages (topic, extension, payload, private)
    values ('company:7e000000-0000-0000-0000-0000000000c1', 'presence', '{}', true)$$,
  'and joins the company channel'
);

reset role;
select internal.hand_the_company_to('7e000000-0000-0000-0000-0000000000c1', 'following');
set local role authenticated;

select set_config('request.jwt.claims', '{"sub":"7e000000-0000-0000-0000-00000000f0f0","app_metadata":{"company_id":"7e000000-0000-0000-0000-0000000000c1","fleet_id":"holding"}}', true);
select throws_ok(
  $$insert into public.contact (company_id, name) values ('7e000000-0000-0000-0000-0000000000c1', 'Kept after the lease moved on')$$,
  '42501', null,
  'the box that held the company keeps no contact for it once the lease names another'
);
update public.contact set name = 'Renamed after the lease moved on' where company_id = '7e000000-0000-0000-0000-0000000000c1';
select is(
  (select string_agg(name, ', ') from public.contact where company_id = '7e000000-0000-0000-0000-0000000000c1'),
  'Kept by the holder',
  'nor renames one'
);
select is(
  (select count(*)::integer from public.contact where company_id = '7e000000-0000-0000-0000-0000000000c1'),
  1,
  'and, a follower now, still reads the company''s contacts'
);
select is(
  (select count(*)::integer from storage.objects where bucket_id = 'asset' and name like '7e000000-0000-0000-0000-0000000000c1/%'),
  1,
  'and its files'
);
select set_config('request.jwt.claims', '{"sub":"7e000000-0000-0000-0000-00000000f0f0","app_metadata":{"company_id":"7e000000-0000-0000-0000-0000000000c1","fleet_id":"following"}}', true);
select lives_ok(
  $$insert into public.contact (company_id, name) values ('7e000000-0000-0000-0000-0000000000c1', 'Kept by the new holder')$$,
  'and the box the lease names does'
);

reset role;

select is_empty(
  $$select schemaname || '.' || tablename || ' ' || policyname
    from pg_policies
    where cmd <> 'SELECT'
      and (
        (qual ~ 'my_app_company' and qual !~ 'my_box_holds_the_company')
        or (with_check ~ 'my_app_company' and with_check !~ 'my_box_holds_the_company')
      )$$,
  'every policy a host session writes through asks whether its box holds the company'
);

select * from finish();
rollback;
