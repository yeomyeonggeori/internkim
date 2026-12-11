begin;
create extension if not exists pgtap with schema extensions;
select plan(13);

delete from public.company;

insert into public.company (id, name, slug, country, locale, timezone) values
  ('7f000000-0000-0000-0000-0000000000e1', 'Company A', 'company-a', 'KR', 'ko', 'Asia/Seoul');

select public.keep_claimed_box('7f000000-0000-0000-0000-0000000000e1', 'holder', repeat('h', 43), null, false);
select public.keep_claimed_box('7f000000-0000-0000-0000-0000000000e1', 'follower', repeat('f', 43), null, false);

update public.box set sealed_company_key = '{"version":1}'::jsonb where public_key = 'follower';
update public.box set last_seen_at = now();

insert into storage.objects (bucket_id, name, created_at) values
  ('box_backup', '7f000000-0000-0000-0000-0000000000e1/base/internkim-base-20261214T000000Z.json', now());

select is(
  (select is_ready from public.box_readiness_of('7f000000-0000-0000-0000-0000000000e1') where public_key = 'follower'),
  false,
  'a follower that has reported nothing is not ready, even while no piece of the log is 30 seconds old'
);

update storage.objects set created_at = now() - interval '10 minutes'
  where name = '7f000000-0000-0000-0000-0000000000e1/base/internkim-base-20261214T000000Z.json';
insert into storage.objects (bucket_id, name, created_at) values
  ('box_backup', '7f000000-0000-0000-0000-0000000000e1/wal/7000/00000001-0000000001000000-0000000001000100', now() - interval '5 minutes');

select is(
  (select is_ready from public.box_readiness_of('7f000000-0000-0000-0000-0000000000e1') where public_key = 'follower'),
  false,
  'a follower that has reported nothing is not ready'
);

select ok(
  public.note_box_followed('follower', now() - interval '5 minutes'),
  'a follower notes how far it followed the log'
);
select is(
  (select (is_ready, share) from public.box_readiness_of('7f000000-0000-0000-0000-0000000000e1') where public_key = 'follower'),
  (true, null::double precision),
  'a follower that followed the log through its newest piece is ready, and holds no share of it'
);

insert into storage.objects (bucket_id, name, created_at) values
  ('box_backup', '7f000000-0000-0000-0000-0000000000e1/file-journal/00000000000000000002', now() - interval '10 seconds');
select is(
  (select is_ready from public.box_readiness_of('7f000000-0000-0000-0000-0000000000e1') where public_key = 'follower'),
  true,
  'a piece kept since the follower last listed the log, within its next round, leaves it ready'
);

insert into storage.objects (bucket_id, name, created_at) values
  ('box_backup', '7f000000-0000-0000-0000-0000000000e1/file-journal/00000000000000000001', now() - interval '1 minute');
select is(
  (select is_ready from public.box_readiness_of('7f000000-0000-0000-0000-0000000000e1') where public_key = 'follower'),
  false,
  'a piece kept after the follower reported makes it not ready until it reports again'
);

select ok(
  public.note_box_followed('follower', now() - interval '50 seconds'),
  'a follower notes following the log past that entry'
);
insert into storage.objects (bucket_id, name, created_at) values
  ('box_backup', '7f000000-0000-0000-0000-0000000000e1/base-chunks/0f', now() - interval '40 seconds'),
  ('box_backup', '7f000000-0000-0000-0000-0000000000e1/file-chunks/1e', now() - interval '40 seconds'),
  ('box_backup', '7f000000-0000-0000-0000-0000000000e1/wal-history/00000002.history', now() - interval '40 seconds'),
  ('box_backup', '7f000000-0000-0000-0000-0000000000e1/base/internkim-base-20261214T001000Z.json', now() - interval '40 seconds');
select is(
  (select is_ready from public.box_readiness_of('7f000000-0000-0000-0000-0000000000e1') where public_key = 'follower'),
  true,
  'chunks, a history and a base backup kept since the follower listed leave it ready, since it lists only the WAL and the file journal'
);

update public.box
set share_ranked_against = 'digest', share_kept_through = now(), share_pieces = 3, held_pieces = 3, log_pieces = 9
where public_key = 'follower';
select ok(
  public.note_box_followed('follower', now() + interval '1 day'),
  'a follower notes a time still to come'
);
select is(
  (select followed_through from public.box where public_key = 'follower'),
  now(),
  'what a follower reports is noted no later than now'
);
select is(
  (select (share_ranked_against, share_kept_through, share_pieces, held_pieces, log_pieces) from public.box where public_key = 'follower'),
  (null::text, null::timestamptz, null::integer, null::integer, null::integer),
  'a follower that reports following clears the share it reported on an earlier release'
);

select is(
  public.note_box_followed('nobody', now()),
  false,
  'a box no company has notes nothing'
);

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"7f000000-0000-0000-0000-00000000f0f0"}', true);
select throws_ok(
  $$select public.note_box_followed('follower', now())$$,
  '42501', null,
  'only the server notes how far a follower followed'
);

select * from finish();
rollback;
