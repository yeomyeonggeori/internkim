begin;
create extension if not exists pgtap with schema extensions;
select plan(14);

insert into auth.users (id, email) values
  ('4e000000-0000-0000-0000-000000000001', 'sign-reader@example.test');

insert into public.company (id, name, slug, country, locale, timezone) values
  ('4e000000-0000-0000-0000-0000000000a0', 'Sign A', 'sign-a', 'KR', 'ko', 'Asia/Seoul');

insert into public.member (id, company_id, email, user_id, status) values
  ('4e000000-0000-0000-0000-0000000000a1', '4e000000-0000-0000-0000-0000000000a0', 'sign-reader@example.test', '4e000000-0000-0000-0000-000000000001', 'active');

select public.keep_claimed_box('4e000000-0000-0000-0000-0000000000a0', 'sign-holder', repeat('4', 43), null, false);

create function pg_temp.file_numbered(number integer) returns text language sql as $$
  select '4e000000-0000-0000-0000-0000000000a0/file/4e000000-0000-4000-8000-' || lpad(number::text, 12, '0');
$$;

create function pg_temp.act_as_the_box() returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', '4e000000-0000-0000-0000-0000000000f0', 'app_metadata',
    json_build_object('company_id', '4e000000-0000-0000-0000-0000000000a0', 'fleet_id', 'sign-holder'))::text, true);
  set local role authenticated;
end;
$$;

create function pg_temp.act_as_the_reader() returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', '4e000000-0000-0000-0000-000000000001')::text, true);
  set local role authenticated;
end;
$$;
grant execute on all functions in schema pg_temp to authenticated;

insert into storage.objects (bucket_id, name, metadata)
  select 'asset', pg_temp.file_numbered(number), '{"size": 12}' from generate_series(1, 6) number;
insert into public.file (path, digest) values (pg_temp.file_numbered(1), repeat('1', 64)), (pg_temp.file_numbered(6), repeat('6', 64));
insert into public.file_reader (path) values (pg_temp.file_numbered(6));

select hasnt_column('public', 'file_reader', 'expires_at', 'whoever a file names reads it for good, never for a few minutes');
select hasnt_function('public', 'file_copy_of', array['text', 'uuid'], 'the record opens a copy for no member');
select hasnt_function('public', 'file_keep', array['text', 'text', 'uuid', 'boolean'], 'and keeping one opens it for no member either');

select pg_temp.act_as_the_box();
select throws_ok(format('select * from public.file_copy_of(object_digest => %L, reader => %L)', repeat('1', 64), '4e000000-0000-0000-0000-0000000000a1'),
  '42883', null, 'the computer that holds the company cannot let a member sign the copy of a file they read');
select throws_ok(format('select * from public.file_keep(object_path => %L, object_digest => %L, reader => %L)',
  pg_temp.file_numbered(2), repeat('2', 64), '4e000000-0000-0000-0000-0000000000a1'),
  '42883', null, 'nor the copy it is keeping');
reset role;

select pg_temp.act_as_the_reader();
select is((select array_agg(right(name, 2) order by name) from storage.objects where bucket_id = 'asset'), array['06'],
  'a member who read a file reads no copy in storage, so has none to sign, and still reads the company''s picture');
select ok(not public.asset_reader_may_read(pg_temp.file_numbered(1)), 'storage lets them sign no address for the copy');
reset role;

select pg_temp.act_as_the_box();
select results_eq(format('select path, size_bytes from public.file_keep(object_path => %L, object_digest => %L, is_messenger_attachment => false)',
  pg_temp.file_numbered(3), repeat('3', 64)),
  format('values (%L::text, 12::bigint)', pg_temp.file_numbered(3)), 'the computer keeps a copy it stored, as the relay asks');
select results_eq(format('select path, size_bytes from public.file_copy_of(object_digest => %L)', repeat('3', 64)),
  format('values (%L::text, 12::bigint)', pg_temp.file_numbered(3)), 'and finds it again by its digest, as the relay asks');
select is((select count(*)::integer from storage.objects where bucket_id = 'asset' and name = pg_temp.file_numbered(3)), 1,
  'and reads the object, so it signs the address it hands out');
select public.file_keep(object_path => pg_temp.file_numbered(4), object_digest => repeat('4', 64), is_messenger_attachment => true);
select public.file_keep(object_path => pg_temp.file_numbered(5), object_digest => repeat('5', 64), is_messenger_attachment => false);
select public.file_message_names('sign-conversation', 'sign-message', array[repeat('4', 64), repeat('5', 64)]);
reset role;

select ok((select fits_the_capacity from public.file where path = pg_temp.file_numbered(4)), 'a messenger attachment is still admitted when it is kept');
select is(internal.file_kept_until(pg_temp.file_numbered(4), now()), 'infinity'::timestamptz, 'and stays while a message names it');
select ok((select fits_the_capacity from public.file where path = pg_temp.file_numbered(5)), 'a copy made before a message named its bytes is still admitted');
select is((select count(*)::integer from public.file_reader where path in (pg_temp.file_numbered(3), pg_temp.file_numbered(4), pg_temp.file_numbered(5))), 0,
  'and keeping a copy names no reader');

select * from finish();
rollback;
