begin;
create extension if not exists pgtap with schema extensions;
select plan(20);

delete from public.company;

insert into public.company (id, name, slug, country, locale, timezone) values
  ('7f000000-0000-0000-0000-0000000001a1', 'Company A', 'company-a', 'KR', 'ko', 'Asia/Seoul'),
  ('7f000000-0000-0000-0000-0000000001a2', 'Company B', 'company-b', 'KR', 'ko', 'Asia/Seoul');

select public.keep_claimed_box('7f000000-0000-0000-0000-0000000001a1', 'first', repeat('1', 43), null, false);
select results_eq(
  $$select holder_key, epoch, is_bounded from public.company_lease where company_id = '7f000000-0000-0000-0000-0000000001a1'$$,
  $$values ('first'::text, 1::bigint, false)$$,
  'the first box claimed holds the company at epoch 1, unbounded'
);

select public.keep_claimed_box('7f000000-0000-0000-0000-0000000001a1', 'second', repeat('2', 43), null, false);
select is(
  (select holder_key from public.company_lease where company_id = '7f000000-0000-0000-0000-0000000001a1'),
  'first',
  'a second box claimed does not'
);

create temporary table replacing_claim as
  select public.keep_claimed_box('7f000000-0000-0000-0000-0000000001a1', 'replacing', repeat('3', 43), null, true) as given;
select results_eq(
  $$select claimed.given, leased.holder_key, leased.epoch,
      (select string_agg(public_key || '=' || role, ',' order by public_key) from public.box
        where company_id = '7f000000-0000-0000-0000-0000000001a1')
    from replacing_claim as claimed, public.company_lease as leased
    where leased.company_id = '7f000000-0000-0000-0000-0000000001a1'$$,
  $$values ('service'::text, 'replacing'::text, 2::bigint, 'replacing=service'::text)$$,
  'a claim that replaces every box hands the company to the claimed box under a new epoch in the same transaction'
);

select public.keep_claimed_box('7f000000-0000-0000-0000-0000000001a1', 'next', repeat('4', 43), null, false);
delete from public.box where public_key = 'replacing';
select is(
  (select holder_key from public.company_lease where company_id = '7f000000-0000-0000-0000-0000000001a1'),
  null,
  'removing the holder''s box leaves the company held by no box'
);

update public.box set sealed_company_key = '{"version":1}'::jsonb, last_seen_at = now() where public_key = 'next';
insert into storage.objects (bucket_id, name)
values ('box_backup', '7f000000-0000-0000-0000-0000000001a1/base/internkim-base-20261212T000000Z.json');
update public.company_lease set held_since = now() - interval '30 seconds' where company_id = '7f000000-0000-0000-0000-0000000001a1';
select results_eq(
  $$select outcome from public.take_the_company_if_its_holder_stopped('next')$$,
  $$values ('holder_writes'::text)$$,
  'a follower waits a minute for a removed holder that never acknowledged a bound, which stops only once it checks in'
);
update public.company_lease set held_since = now() - interval '1 minute' where company_id = '7f000000-0000-0000-0000-0000000001a1';
select results_eq(
  $$select outcome, epoch from public.take_the_company_if_its_holder_stopped('next')$$,
  $$values ('taken'::text, 3::bigint)$$,
  'and then the first live follower holding the company key takes it under the next epoch'
);

select public.keep_claimed_box('7f000000-0000-0000-0000-0000000001a1', 'third', repeat('5', 43), null, false);

set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"7f000000-0000-0000-0000-00000000f1a1","app_metadata":{"company_id":"7f000000-0000-0000-0000-0000000001a1","fleet_id":"third"}}',
  true);
select is(public.my_box_holds_the_company(), false, 'a follower''s session is told it does not hold the company');
select is(public.my_app_box_role(), 'standby', 'which a relay or gateway that still asks for a role reads as standby');
select throws_ok(
  $$insert into storage.objects (bucket_id, name) values ('box_backup', '7f000000-0000-0000-0000-0000000001a1/lease/3')$$,
  '42501', null,
  'and is refused a write under the company''s backups'
);
reset role;

select internal.hand_the_company_to('7f000000-0000-0000-0000-0000000001a1', 'third');

set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"7f000000-0000-0000-0000-00000000f1a1","app_metadata":{"company_id":"7f000000-0000-0000-0000-0000000001a1","fleet_id":"next"}}',
  true);
select throws_ok(
  $$insert into storage.objects (bucket_id, name) values ('box_backup', '7f000000-0000-0000-0000-0000000001a1/lease/3')$$,
  '42501', null,
  'the box that held the company is refused a write the moment the lease names another'
);
select set_config('request.jwt.claims',
  '{"sub":"7f000000-0000-0000-0000-00000000f1a1","app_metadata":{"company_id":"7f000000-0000-0000-0000-0000000001a1","fleet_id":"third"}}',
  true);
select is(public.my_box_holds_the_company(), true, 'and the box it names is told it holds the company');
select is(public.my_app_box_role(), 'service', 'which a relay or gateway that still asks for a role reads as service');
select lives_ok(
  $$insert into storage.objects (bucket_id, name) values ('box_backup', '7f000000-0000-0000-0000-0000000001a1/lease/4')$$,
  'and writes under it'
);
select set_config('request.jwt.claims',
  '{"sub":"7f000000-0000-0000-0000-00000000f1a1","app_metadata":{"company_id":"7f000000-0000-0000-0000-0000000001a2","fleet_id":"third"}}',
  true);
select is(public.my_box_holds_the_company(), null, 'a session naming a box of another company is answered nothing');
reset role;

select throws_ok(
  $$select * from public.aim_the_other_boxes_at('next', 'v0.0.2')$$,
  '42501', null,
  'a follower does not aim the other boxes at a release'
);

update public.box set role = 'service' where public_key = 'next';
select results_eq(
  $$select role, (select holder_key from public.company_lease where company_id = '7f000000-0000-0000-0000-0000000001a1')
    from public.box where public_key = 'next'$$,
  $$values ('standby'::text, 'third'::text)$$,
  'writing a role onto a follower changes nothing'
);

select public.keep_claimed_box('7f000000-0000-0000-0000-0000000001a2', 'third', repeat('5', 43), null, false);
select results_eq(
  $$select company_id, holder_key from public.company_lease order by company_id$$,
  $$values ('7f000000-0000-0000-0000-0000000001a1'::uuid, null::text), ('7f000000-0000-0000-0000-0000000001a2'::uuid, 'third'::text)$$,
  'a holder another company claims leaves its first company held by no box, and holds the new one'
);

select public.keep_claimed_box('7f000000-0000-0000-0000-0000000001a2', 'fourth', repeat('6', 43), null, false);
update public.box set sealed_company_key = '{"version":1}'::jsonb, last_seen_at = now() where public_key = 'fourth';
update public.box
  set share_ranked_against = internal.followers_digest(company_id), share_pieces = 0, held_pieces = 0, share_kept_through = now()
  where public_key = 'fourth';
insert into storage.objects (bucket_id, name)
values ('box_backup', '7f000000-0000-0000-0000-0000000001a2/base/internkim-base-20261212T000000Z.json');
select public.note_lease_seen_by_holder('third', -1);
select public.note_lease_seen_by_holder('third', (select transition from public.company_lease where company_id = '7f000000-0000-0000-0000-0000000001a2'));
delete from public.box where public_key = 'third';
update public.company_lease set held_since = now() - interval '30 seconds' where company_id = '7f000000-0000-0000-0000-0000000001a2';
select results_eq(
  $$select outcome from public.take_the_company_if_its_holder_stopped('fourth')$$,
  $$values ('taken'::text)$$,
  'a removed holder that acknowledged its bound has stopped by its own clock, so a follower takes once the lapse has passed'
);

select is_empty(
  $$select box.public_key from public.box
    left join public.company_lease as leased on leased.company_id = box.company_id
    where (box.role = 'service') is distinct from (box.public_key is not distinct from leased.holder_key)$$,
  'every box is named service exactly where the lease names it the holder'
);

select is_empty(
  $$select p.oid::regprocedure::text
    from pg_proc as p
    join pg_namespace as n on n.oid = p.pronamespace
    where n.nspname in ('public', 'internal')
      and p.prosrc ~ 'public\.box\M'
      and p.prosrc ~ '\mrole\M'
      and p.proname not in ('box_role_follows_the_lease', 'box_roles_follow_the_lease')$$,
  'no function reads a box''s role but the triggers that write it'
);

select * from finish();
rollback;
