begin;
create extension if not exists pgtap with schema extensions;
select plan(6);

delete from public.company;

insert into public.company (id, name, slug, country, locale, timezone) values
  ('7f000000-0000-0000-0000-0000000002f1', 'Company L', 'company-l', 'KR', 'ko', 'Asia/Seoul');

select public.keep_claimed_box('7f000000-0000-0000-0000-0000000002f1', 'holder', repeat('h', 43), null, false);
select public.keep_claimed_box('7f000000-0000-0000-0000-0000000002f1', 'follower', repeat('f', 43), null, false);
update public.box set last_seen_at = now(), sealed_company_key = '{"version":1}'::jsonb where public_key = 'follower';
update public.box set last_seen_at = now() where public_key = 'holder';
insert into storage.objects (bucket_id, name)
values ('box_backup', '7f000000-0000-0000-0000-0000000002f1/base/internkim-base-20261216T000000Z.json');

select results_eq(
  $$select outcome, lapses_in_milliseconds from public.take_the_company_if_its_holder_stopped('follower')$$,
  $$values ('unbounded'::text, null::bigint)$$,
  'a follower is told no lapse while the holder''s lease is unbounded, since none would let it take the company'
);

select public.note_lease_seen_by_holder('holder', -1);
select public.note_lease_seen_by_holder('holder', (select transition from public.company_lease where company_id = '7f000000-0000-0000-0000-0000000002f1'));
update public.company_lease set held_since = now() - interval '1 hour' where company_id = '7f000000-0000-0000-0000-0000000002f1';
insert into storage.objects (bucket_id, name, created_at, updated_at)
select 'box_backup', '7f000000-0000-0000-0000-0000000002f1/lease/' || epoch, now() - interval '3 seconds', now() - interval '3 seconds'
from public.company_lease where company_id = '7f000000-0000-0000-0000-0000000002f1';

select results_eq(
  $$select outcome, lapses_in_milliseconds from public.take_the_company_if_its_holder_stopped('follower')$$,
  $$values ('holder_writes'::text, 7000::bigint)$$,
  'a follower whose holder wrote its heartbeat three seconds ago is told the lease lapses in the seven seconds left of internal.company_lease_lapse()'
);

set local storage.allow_delete_query = 'true';
delete from storage.objects where bucket_id = 'box_backup' and name like '7f000000-0000-0000-0000-0000000002f1/lease/%';
insert into storage.objects (bucket_id, name, created_at, updated_at)
select 'box_backup', '7f000000-0000-0000-0000-0000000002f1/lease/' || epoch, now() - interval '11 seconds', now() - interval '11 seconds'
from public.company_lease where company_id = '7f000000-0000-0000-0000-0000000002f1';
select results_eq(
  $$select outcome, lapses_in_milliseconds from public.take_the_company_if_its_holder_stopped('follower')$$,
  $$values ('not_ready'::text, 49000::bigint)$$,
  'a follower that has not followed the log when the lease lapses is told how long until internal.seeding_follower_lapse() lets it take the company anyway'
);
select is(
  (select holder_key from public.company_lease where company_id = '7f000000-0000-0000-0000-0000000002f1'),
  'holder',
  'and the holder keeps the company'
);

update public.box set followed_through = now() where public_key = 'follower';
select results_eq(
  $$select outcome, lapses_in_milliseconds from public.take_the_company_if_its_holder_stopped('follower')$$,
  $$values ('taken'::text, null::bigint)$$,
  'the same follower takes the company the moment it has followed the log, with no lapse left to tell'
);

select is(
  internal.milliseconds_until(now() - interval '1 second'),
  0::bigint,
  'a moment already past is no milliseconds away'
);

select * from finish();
rollback;
