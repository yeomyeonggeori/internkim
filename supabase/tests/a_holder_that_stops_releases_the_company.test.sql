begin;
create extension if not exists pgtap with schema extensions;
select plan(8);

delete from public.company;

insert into public.company (id, name, slug, country, locale, timezone) values
  ('7f000000-0000-0000-0000-0000000002f9', 'Company R', 'company-r', 'KR', 'ko', 'Asia/Seoul');

select public.keep_claimed_box('7f000000-0000-0000-0000-0000000002f9', 'holder', repeat('h', 43), null, false);
select public.keep_claimed_box('7f000000-0000-0000-0000-0000000002f9', 'follower', repeat('f', 43), null, false);
update public.box set last_seen_at = now(), followed_through = now(), sealed_company_key = '{"version":1}'::jsonb where public_key = 'follower';
update public.box set last_seen_at = now() where public_key = 'holder';
insert into storage.objects (bucket_id, name)
values ('box_backup', '7f000000-0000-0000-0000-0000000002f9/base/internkim-base-20261229T000000Z.json');
update public.company_lease set held_since = now() - interval '1 hour' where company_id = '7f000000-0000-0000-0000-0000000002f9';
insert into storage.objects (bucket_id, name, created_at, updated_at)
select 'box_backup', '7f000000-0000-0000-0000-0000000002f9/lease/' || epoch, now() - interval '2 seconds', now() - interval '2 seconds'
from public.company_lease where company_id = '7f000000-0000-0000-0000-0000000002f9';

select is(
  public.release_the_company('follower', (select epoch from public.company_lease where company_id = '7f000000-0000-0000-0000-0000000002f9')),
  false,
  'a box that does not hold the company cannot release it'
);

select is(
  public.release_the_company('holder', (select epoch + 1 from public.company_lease where company_id = '7f000000-0000-0000-0000-0000000002f9')),
  false,
  'the holder cannot release an epoch it does not hold'
);

select is(
  (select outcome from public.take_the_company_if_its_holder_stopped('follower')),
  'unbounded',
  'before it releases, an unbounded holder keeps the company'
);

select is(
  public.release_the_company('holder', (select epoch from public.company_lease where company_id = '7f000000-0000-0000-0000-0000000002f9')),
  true,
  'the holder releases the company under the epoch it holds'
);

set local storage.allow_delete_query = 'true';
delete from storage.objects where bucket_id = 'box_backup' and name like '7f000000-0000-0000-0000-0000000002f9/lease/%';
insert into storage.objects (bucket_id, name, created_at, updated_at)
select 'box_backup', '7f000000-0000-0000-0000-0000000002f9/lease/' || epoch, now() + interval '1 second', now() + interval '1 second'
from public.company_lease where company_id = '7f000000-0000-0000-0000-0000000002f9';
select is(
  (select outcome from public.take_the_company_if_its_holder_stopped('follower')),
  'unbounded',
  'a heartbeat after the release means the holder came back, and it keeps the company'
);

delete from storage.objects where bucket_id = 'box_backup' and name like '7f000000-0000-0000-0000-0000000002f9/lease/%';
insert into storage.objects (bucket_id, name, created_at, updated_at)
select 'box_backup', '7f000000-0000-0000-0000-0000000002f9/lease/' || epoch, now() - interval '2 seconds', now() - interval '2 seconds'
from public.company_lease where company_id = '7f000000-0000-0000-0000-0000000002f9';
select is(
  (select outcome from public.take_the_company_if_its_holder_stopped('follower')),
  'taken',
  'a follower takes a released company at once, without waiting for the lease to lapse, though the holder never bounded it'
);

select is(
  (select holder_key from public.company_lease where company_id = '7f000000-0000-0000-0000-0000000002f9'),
  'follower',
  'and the follower now holds it'
);

select is(
  (select released_at from public.company_lease where company_id = '7f000000-0000-0000-0000-0000000002f9'),
  null,
  'the release belongs to the epoch it was made under, so the new holder starts unreleased'
);

select * from finish();
rollback;
