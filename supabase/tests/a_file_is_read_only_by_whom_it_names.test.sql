begin;
create extension if not exists pgtap with schema extensions;
select plan(28);

insert into auth.users (id, email) values
  ('46000000-0000-0000-0000-000000000001', 'file-a@example.test'),
  ('46000000-0000-0000-0000-000000000002', 'file-b@example.test'),
  ('46000000-0000-0000-0000-000000000003', 'file-c@example.test');

insert into public.company (id, name, slug, country, locale, timezone) values
  ('46000000-0000-0000-0000-0000000000a0', 'File A', 'file-a', 'KR', 'ko', 'Asia/Seoul'),
  ('46000000-0000-0000-0000-0000000000b0', 'File B', 'file-b', 'KR', 'ko', 'Asia/Seoul');

insert into public.member (id, company_id, email, user_id, status) values
  ('46000000-0000-0000-0000-0000000000a1', '46000000-0000-0000-0000-0000000000a0', 'file-a@example.test', '46000000-0000-0000-0000-000000000001', 'active'),
  ('46000000-0000-0000-0000-0000000000a2', '46000000-0000-0000-0000-0000000000a0', 'file-b@example.test', '46000000-0000-0000-0000-000000000002', 'active'),
  ('46000000-0000-0000-0000-0000000000b1', '46000000-0000-0000-0000-0000000000b0', 'file-c@example.test', '46000000-0000-0000-0000-000000000003', 'active');

insert into public.circle (company_id, id, name) values ('46000000-0000-0000-0000-0000000000a0', 'sample-circle', '샘플 서클');
insert into public.circle_member (company_id, circle_id, member_id) values
  ('46000000-0000-0000-0000-0000000000a0', 'sample-circle', '46000000-0000-0000-0000-0000000000a2');

select public.keep_claimed_box('46000000-0000-0000-0000-0000000000a0', 'file-holder', repeat('1', 43), null, false);
select public.keep_claimed_box('46000000-0000-0000-0000-0000000000a0', 'file-follower', repeat('2', 43), null, false);

create function pg_temp.file_numbered(number integer, company text default 'a0') returns text language sql as $$
  select '46000000-0000-0000-0000-0000000000' || company || '/file/46000000-0000-4000-8000-' || lpad(number::text, 12, '0');
$$;

create function pg_temp.stored(object_path text, age interval default '0') returns void language sql as $$
  insert into storage.objects (bucket_id, name, created_at, metadata) values ('asset', object_path, now() - age, '{"size": 12}');
$$;

create function pg_temp.names_read_by(caller text) returns text[] language plpgsql as $$
declare
  seen text[];
begin
  perform set_config('request.jwt.claims', json_build_object('sub', caller)::text, true);
  set local role authenticated;
  select coalesce(array_agg(right(name, 2) order by name), '{}') into seen from storage.objects where bucket_id = 'asset';
  reset role;
  return seen;
end;
$$;

create function pg_temp.act_as_the_box(box_key text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', box_key, 'app_metadata',
    json_build_object('company_id', '46000000-0000-0000-0000-0000000000a0', 'fleet_id', box_key))::text, true);
  set local role authenticated;
end;
$$;
grant execute on all functions in schema pg_temp to authenticated;

select pg_temp.stored(pg_temp.file_numbered(number)) from generate_series(1, 6) number;
select pg_temp.stored(pg_temp.file_numbered(number)) from generate_series(9, 10) number;
select pg_temp.stored(pg_temp.file_numbered(7, 'b0'));
insert into public.file (path, digest) select pg_temp.file_numbered(number), repeat(number::text, 64) from generate_series(1, 5) number;
insert into public.file_reader (path) values (pg_temp.file_numbered(1));
insert into public.file_reader (path, circle_id) values (pg_temp.file_numbered(2), 'sample-circle');
insert into public.file_reader (path, member_id) values (pg_temp.file_numbered(3), '46000000-0000-0000-0000-0000000000a1');
insert into public.file_reader (path, member_id, expires_at) values
  (pg_temp.file_numbered(4), '46000000-0000-0000-0000-0000000000a1', now() - interval '1 second');

select is(pg_temp.names_read_by('46000000-0000-0000-0000-000000000001'), array['01', '03'],
  'a member lists what the company reads and what names them, not a circle''s, an ended reading, a file naming nobody or an unregistered object');
select is(pg_temp.names_read_by('46000000-0000-0000-0000-000000000002'), array['01', '02'],
  'a member of the circle lists what the circle reads');
select is(pg_temp.names_read_by('46000000-0000-0000-0000-000000000003'), '{}'::text[],
  'a member of another company lists none of it');
delete from public.circle_member where member_id = '46000000-0000-0000-0000-0000000000a2';
select is(pg_temp.names_read_by('46000000-0000-0000-0000-000000000002'), array['01'],
  'whoever leaves the circle stops reading at once');
update public.member set status = 'departed' where id = '46000000-0000-0000-0000-0000000000a2';
select is(pg_temp.names_read_by('46000000-0000-0000-0000-000000000002'), '{}'::text[],
  'and whoever leaves the company reads nothing');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"46000000-0000-0000-0000-000000000001"}', true);
select throws_ok($$ select * from public.file_reader $$, '42501', null, 'who reads what is told to no member');
select throws_ok($$ select public.file_copy_of(repeat('5', 64), '46000000-0000-0000-0000-0000000000a1') $$, '42501', null,
  'a member does not let themselves read a file');
reset role;

select pg_temp.act_as_the_box('file-follower');
select throws_ok($$ select public.file_copy_of(repeat('5', 64), '46000000-0000-0000-0000-0000000000a1') $$, '42501', null,
  'nor does a computer that does not hold the company');
reset role;

select pg_temp.act_as_the_box('file-holder');
select throws_ok(format('select public.file_keep(%L, repeat(%L, 64))', pg_temp.file_numbered(7, 'b0'), '7'), '42501', null,
  'the computer that holds the company keeps no file for another');
select throws_ok(format('select public.file_keep(%L, repeat(%L, 64))', pg_temp.file_numbered(8), '8'), 'P0002', null,
  'nor one that was never stored');
select lives_ok(format('select public.file_keep(%L, repeat(%L, 64))', pg_temp.file_numbered(6), '6'), 'it keeps one it stored');
select results_eq($$ select path, size_bytes from public.file_copy_of(repeat('6', 64), '46000000-0000-0000-0000-0000000000a1') $$,
  format('values (%L::text, 12::bigint)', pg_temp.file_numbered(6)), 'and opens it for a member, as large as storage recorded');
select results_eq(format('select path, size_bytes from public.file_keep(%L, repeat(%L, 64), %L)', pg_temp.file_numbered(9), 'c', '46000000-0000-0000-0000-0000000000a1'),
  format('values (%L::text, 12::bigint)', pg_temp.file_numbered(9)), 'keeping one for a member opens it for them in the same call');
select throws_ok(format('select public.file_keep(%L, repeat(%L, 64), %L)', pg_temp.file_numbered(10), 'c', '46000000-0000-0000-0000-0000000000b1'), '42501', null,
  'and never for a member of another company');
select is_empty($$ select * from public.file_copy_of(repeat('9', 64), '46000000-0000-0000-0000-0000000000a1') $$,
  'bytes it keeps no copy of are opened for nobody');
select throws_ok($$ select public.file_copy_of(repeat('6', 64), '46000000-0000-0000-0000-0000000000b1') $$, '42501', null,
  'and nothing is opened for a member of another company');
reset role;

select is((select expires_at from public.file_reader where path = pg_temp.file_numbered(6)), now() + interval '10 minutes',
  'a member let in by the computer reads for ten minutes');
select pg_temp.act_as_the_box('file-holder');
select is((select path from public.file_copy_of(repeat('3', 64), '46000000-0000-0000-0000-0000000000a1')), pg_temp.file_numbered(3),
  'asking again for a file that names a member for good');
reset role;
select is((select expires_at from public.file_reader where path = pg_temp.file_numbered(3)), 'infinity'::timestamptz,
  'does not shorten how long they read it');

select is(internal.file_kept_until(pg_temp.file_numbered(6), now()), now() + interval '7 days', 'a copy stays seven days');
select is(internal.file_kept_until('46000000-0000-0000-0000-0000000000a0/person/46000000-0000-0000-0000-0000000000a1/upload/1f0e', now()),
  now() + interval '1 day', 'an upload stays a day, as long as its resumable upload address');
select is(internal.file_kept_until('46000000-0000-0000-0000-0000000000a0/person/46000000-0000-0000-0000-0000000000a1/transfer/1f0e', now()),
  now() + interval '7 days', 'and the copy of a workspace or mail file');
select is(internal.file_kept_until('46000000-0000-0000-0000-0000000000a0/dataroom/F/FS/statement.pdf', now()), 'infinity'::timestamptz,
  'a data room document stays');
select is(internal.file_kept_until('46000000-0000-0000-0000-0000000000a0/shared/member/face.png', now()), 'infinity'::timestamptz,
  'and so does an object the rule does not recognise');

select pg_temp.stored(pg_temp.file_numbered(number), interval '7 days 2 hours') from generate_series(20, 21) number;
select pg_temp.stored(pg_temp.file_numbered(22), interval '7 days 30 minutes');
select pg_temp.stored(pg_temp.file_numbered(23), interval '6 days');
insert into public.file (path, digest) values (pg_temp.file_numbered(23), repeat('a', 64));
update public.file set is_only_copy = true where path = pg_temp.file_numbered(23);
update storage.objects set created_at = now() - interval '1 year' where name = pg_temp.file_numbered(23);
select pg_temp.stored('46000000-0000-0000-0000-0000000000a0/' || stays, interval '1 year')
  from unnest(array['dataroom/F/FS/statement.pdf', 'shared/member/face.png', 'person/46000000-0000-0000-0000-0000000000a1/elsewhere/note']) stays;
select pg_temp.stored('46000000-0000-0000-0000-0000000000a0/person/46000000-0000-0000-0000-0000000000a1/' || kind || '/old', interval '8 days')
  from unnest(array['upload', 'transfer']) kind;

select throws_ok(format('insert into public.file (path, digest) values (%L, repeat(%L, 64))', pg_temp.file_numbered(number), 'b'),
  'P0002', null, said) from (values
    (22, 'an object past its time is not kept, though nothing has let it go yet'),
    (20, 'nor one that is about to be let go')) past (number, said);
select set_eq($$ select name from public.files_past_their_time() name where name like '46000000-%' $$, array[
  pg_temp.file_numbered(20), pg_temp.file_numbered(21),
  '46000000-0000-0000-0000-0000000000a0/person/46000000-0000-0000-0000-0000000000a1/upload/old',
  '46000000-0000-0000-0000-0000000000a0/person/46000000-0000-0000-0000-0000000000a1/transfer/old'
], 'what is let go is every copy and upload an hour past its time, and never an only copy, a document or an object nobody recognises');

set local session_replication_role = replica;
insert into public.file (path, digest) values (pg_temp.file_numbered(40), repeat('d', 64));
insert into public.file (path, digest, is_only_copy) values (pg_temp.file_numbered(41), repeat('e', 64), true);
set local session_replication_role = origin;
select count(*) from public.files_past_their_time();
select results_eq(format('select path from public.file where path in (%L, %L)', pg_temp.file_numbered(40), pg_temp.file_numbered(41)),
  format('values (%L::text)', pg_temp.file_numbered(41)), 'the name of a copy goes after its object, and the name of an only copy never does');

select * from finish();
rollback;
