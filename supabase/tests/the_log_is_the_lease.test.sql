begin;
create extension if not exists pgtap with schema extensions;
select plan(27);

delete from public.company;

insert into public.company (id, name, slug, country, locale, timezone) values
  ('7f000000-0000-0000-0000-0000000000f1', 'Company F', 'company-f', 'KR', 'ko', 'Asia/Seoul');

select public.keep_claimed_box('7f000000-0000-0000-0000-0000000000f1', 'holder', repeat('h', 43), null, false);
update public.box set last_seen_at = now();

select results_eq(
  $$select epoch, is_bounded from public.note_lease_seen_by_holder('holder', -1)$$,
  $$values (1::bigint, false)$$,
  'a holder with no standby box holds an unbounded lease'
);

select public.keep_claimed_box('7f000000-0000-0000-0000-0000000000f1', 'follower', repeat('f', 43), null, false);
update public.box set last_seen_at = now() where public_key = 'follower';
select is(
  (select count(*)::integer from public.note_lease_seen_by_holder('follower', -1)),
  0,
  'a standby holds no lease'
);
select results_eq(
  $$select outcome from public.take_the_company_if_its_holder_stopped('follower')$$,
  $$values ('unbounded'::text)$$,
  'no standby takes the company while the holder''s lease is unbounded'
);
select results_eq(
  $$select transition, is_bounded from public.note_lease_seen_by_holder('holder', -1)$$,
  $$values (1::bigint, true)$$,
  'a standby box bounds the holder''s lease before it is ready, and raises the transition'
);

update public.box set sealed_company_key = '{"version":1}'::jsonb where public_key = 'follower';
insert into storage.objects (bucket_id, name)
values ('box_backup', '7f000000-0000-0000-0000-0000000000f1/base/internkim-base-20261209T000000Z.json');
update public.box
  set share_ranked_against = internal.followers_digest(company_id), share_pieces = 0, held_pieces = 0, share_kept_through = now()
  where public_key = 'follower';
select ok(internal.box_is_ready((select box from public.box as box where public_key = 'follower')), 'the follower is ready to take the company');
update public.company_lease set held_since = now() - interval '1 minute' where company_id = '7f000000-0000-0000-0000-0000000000f1';
select results_eq(
  $$select outcome from public.take_the_company_if_its_holder_stopped('follower')$$,
  $$values ('unbounded'::text)$$,
  'a bound the holder has not acknowledged lets no standby take the company, however long it has been silent'
);

select public.note_lease_seen_by_holder('holder', 1);
select is(
  (select acknowledged_transition from public.company_lease where company_id = '7f000000-0000-0000-0000-0000000000f1'),
  1::bigint,
  'the holder''s acknowledgement of the transition is kept'
);

set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"7f000000-0000-0000-0000-00000000f0f1","app_metadata":{"company_id":"7f000000-0000-0000-0000-0000000000f1","fleet_id":"holder"}}',
  true);
select lives_ok(
  $$insert into storage.objects (bucket_id, name) values ('box_backup', '7f000000-0000-0000-0000-0000000000f1/lease/1')$$,
  'the holder writes its heartbeat under the current epoch'
);
reset role;
select is(
  (select quiet_milliseconds from public.note_lease_seen_by_holder('holder', 1)),
  0::bigint,
  'the holder is told it has been quiet for no time right after the store accepted its heartbeat'
);
select results_eq(
  $$select outcome from public.take_the_company_if_its_holder_stopped('follower')$$,
  $$values ('holder_writes'::text)$$,
  'no standby takes the company while the store keeps accepting the holder''s heartbeat'
);

set local storage.allow_delete_query = 'true';
delete from storage.objects where bucket_id = 'box_backup' and name = '7f000000-0000-0000-0000-0000000000f1/lease/1';
insert into storage.objects (bucket_id, name, created_at, updated_at)
values ('box_backup', '7f000000-0000-0000-0000-0000000000f1/lease/1', now() - interval '1 minute', now() - interval '1 minute');
select is(
  (select quiet_milliseconds from public.note_lease_seen_by_holder('holder', 1)),
  60000::bigint,
  'and is told how long ago the store accepted its last heartbeat once it has accepted none since'
);
select results_eq(
  $$select outcome, epoch from public.take_the_company_if_its_holder_stopped('follower')$$,
  $$values ('taken'::text, 2::bigint)$$,
  'a ready standby takes the company with a new epoch once the acknowledged holder''s heartbeat went unwritten for the lapse'
);
select is(
  (select holder_key from public.company_lease where company_id = '7f000000-0000-0000-0000-0000000000f1'),
  'follower',
  'and the lease names it the holder'
);
select results_eq(
  $$select epoch, is_bounded from public.company_lease where company_id = '7f000000-0000-0000-0000-0000000000f1'$$,
  $$values (2::bigint, false)$$,
  'the new holder''s lease is unbounded until it acknowledges a bound'
);

set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"7f000000-0000-0000-0000-00000000f0f1","app_metadata":{"company_id":"7f000000-0000-0000-0000-0000000000f1","fleet_id":"holder"}}',
  true);
select throws_ok(
  $$insert into storage.objects (bucket_id, name) values ('box_backup', '7f000000-0000-0000-0000-0000000000f1/lease/2')$$,
  '42501', null,
  'the box that lost the company has its writes refused, its heartbeat among them'
);
reset role;

select results_eq(
  $$select outcome from public.take_the_company_if_its_holder_stopped('follower')$$,
  $$values ('not_a_follower'::text)$$,
  'the holder asks for nothing'
);
select results_eq(
  $$select outcome, epoch from public.take_the_company_if_its_holder_stopped('no-such-box')$$,
  $$values ('not_a_follower'::text, null::bigint)$$,
  'nor does a box no company has'
);

delete from public.box where public_key = 'follower';
update public.box
  set share_ranked_against = internal.followers_digest(company_id), share_pieces = 0, held_pieces = 0, share_kept_through = now(), last_seen_at = now()
  where public_key = 'holder';
select results_eq(
  $$select outcome from public.take_the_company_if_its_holder_stopped('holder')$$,
  $$values ('holder_writes'::text)$$,
  'a follower waits out the lapse after the holder is removed, since the removed holder runs until its own clock stops it'
);
update public.company_lease set held_since = now() - interval '1 minute' where company_id = '7f000000-0000-0000-0000-0000000000f1';
select results_eq(
  $$select outcome from public.take_the_company_if_its_holder_stopped('holder')$$,
  $$values ('taken'::text)$$,
  'a ready standby takes a company no box holds, as after an administrator removed the holder, though no bound was ever acknowledged'
);
select is(
  (select holder_key from public.company_lease where company_id = '7f000000-0000-0000-0000-0000000000f1'),
  'holder',
  'and holds it'
);

select public.keep_claimed_box('7f000000-0000-0000-0000-0000000000f1', 'seeder', repeat('s', 43), null, false);
select public.keep_claimed_box('7f000000-0000-0000-0000-0000000000f1', 'late-one', repeat('l', 43), null, false);
update public.box set sealed_company_key = '{"version":1}'::jsonb, last_seen_at = now() where public_key in ('seeder', 'late-one');
update public.box
  set share_ranked_against = internal.followers_digest(company_id), share_pieces = 1, held_pieces = 0, share_kept_through = now()
  where public_key in ('seeder', 'late-one');
select public.note_lease_seen_by_holder('holder', -1);
select public.note_lease_seen_by_holder('holder', (select transition from public.company_lease where company_id = '7f000000-0000-0000-0000-0000000000f1'));
update public.company_lease set held_since = now() - interval '30 seconds' where company_id = '7f000000-0000-0000-0000-0000000000f1';

select results_eq(
  $$select outcome from public.take_the_company_if_its_holder_stopped('seeder')$$,
  $$values ('not_ready'::text)$$,
  'a standby still seeding leaves a holder silent for less than a minute to a ready standby'
);

select internal.hand_the_company_to('7f000000-0000-0000-0000-0000000000f1', 'seeder');

select public.note_lease_seen_by_holder('seeder', -1);
select public.note_lease_seen_by_holder('seeder', (select transition from public.company_lease where company_id = '7f000000-0000-0000-0000-0000000000f1'));
update public.company_lease set held_since = now() - interval '2 minutes' where company_id = '7f000000-0000-0000-0000-0000000000f1';
select results_eq(
  $$select outcome from public.take_the_company_if_its_holder_stopped('late-one')$$,
  $$values ('taken'::text)$$,
  'and a standby still seeding takes it from the store once no ready standby took it within the minute'
);

select public.note_lease_seen_by_holder('late-one', -1);
delete from public.box where public_key in ('holder', 'seeder');
select results_eq(
  $$select transition, is_bounded from public.note_lease_seen_by_holder('late-one', -1)$$,
  $$select transition, true from public.company_lease where company_id = '7f000000-0000-0000-0000-0000000000f1'$$,
  'a bound stays for the rest of the epoch once the standbys that brought it are gone, so an acknowledgement never goes stale'
);

select public.note_lease_seen_by_holder('late-one', (select transition from public.company_lease where company_id = '7f000000-0000-0000-0000-0000000000f1'));
select ok(
  (select is_bounded and acknowledged_transition = transition from public.company_lease where company_id = '7f000000-0000-0000-0000-0000000000f1'),
  'the box about to be replaced holds a bounded lease it acknowledged'
);
create temporary table lease_before_the_replace as
  select epoch, transition from public.company_lease where company_id = '7f000000-0000-0000-0000-0000000000f1';
select public.keep_claimed_box('7f000000-0000-0000-0000-0000000000f1', 'replacing', repeat('p', 43), null, true);
select results_eq(
  $$select l.holder_key, l.epoch > before.epoch, l.transition > before.transition, l.acknowledged_transition = l.transition
    from public.company_lease as l, lease_before_the_replace as before
    where l.company_id = '7f000000-0000-0000-0000-0000000000f1'$$,
  $$values ('replacing'::text, true, true, false)$$,
  'a claim that replaces every box hands the company to the new box under an epoch of its own, which an acknowledgement of the old one cannot satisfy'
);
select is(
  (select quiet_milliseconds from public.note_lease_seen_by_holder('replacing', (select transition from lease_before_the_replace))),
  0::bigint,
  'and counts the new holder quiet from the epoch it just started, whatever the old epoch''s heartbeat says'
);
select public.keep_claimed_box('7f000000-0000-0000-0000-0000000000f1', 'after-replace', repeat('a', 43), null, false);
update public.box set sealed_company_key = '{"version":1}'::jsonb, last_seen_at = now() where public_key in ('replacing', 'after-replace');
update public.box
  set share_ranked_against = internal.followers_digest(company_id), share_pieces = 0, held_pieces = 0, share_kept_through = now()
  where public_key = 'after-replace';
update public.company_lease set held_since = now() - interval '2 minutes' where company_id = '7f000000-0000-0000-0000-0000000000f1';
select results_eq(
  $$select outcome from public.take_the_company_if_its_holder_stopped('after-replace')$$,
  $$values ('unbounded'::text)$$,
  'a box that replaced every other has acknowledged nothing yet, so no standby takes the company from it on the lease it found'
);

select * from finish();
rollback;
