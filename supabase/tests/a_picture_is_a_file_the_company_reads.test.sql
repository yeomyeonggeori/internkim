begin;
create extension if not exists pgtap with schema extensions;
select plan(13);

insert into auth.users (id, email) values
  ('44000000-0000-0000-0000-000000000001', 'face-a@example.test'),
  ('44000000-0000-0000-0000-000000000002', 'face-b@example.test');

insert into public.company (id, name, slug, country, locale, timezone) values
  ('44000000-0000-0000-0000-0000000000a0', 'Face', 'face', 'KR', 'ko', 'Asia/Seoul'),
  ('44000000-0000-0000-0000-0000000000a1', 'Other', 'other-face', 'KR', 'ko', 'Asia/Seoul');

insert into public.member (id, company_id, email, user_id, name, status) values
  ('44000000-0000-0000-0000-0000000000b0', '44000000-0000-0000-0000-0000000000a0', 'face-a@example.test', '44000000-0000-0000-0000-000000000001', '이샘플', 'active'),
  ('44000000-0000-0000-0000-0000000000b1', '44000000-0000-0000-0000-0000000000a0', 'face-b@example.test', '44000000-0000-0000-0000-000000000002', '박예시', 'active');

create function pg_temp.put(object_path text) returns text language plpgsql as $$
begin
  insert into storage.objects (bucket_id, name) values ('asset', object_path);
  insert into public.file (path, digest) values (object_path, repeat('a', 64));
  return object_path;
end;
$$;

create function pg_temp.read_by(caller text, object_path text) returns boolean language plpgsql as $$
declare
  seen boolean;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', caller)::text, true);
  set local role authenticated;
  select exists (select 1 from storage.objects where name = object_path) into seen;
  reset role;
  return seen;
end;
$$;

create function pg_temp.keep_as(caller text, object_path text) returns boolean language plpgsql as $$
declare
  kept boolean;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', caller)::text, true);
  set local role authenticated;
  kept := public.member_picture_keep(object_path);
  reset role;
  return kept;
end;
$$;

select pg_temp.put('44000000-0000-0000-0000-0000000000a0/file/44000000-0000-4000-8000-00000000000' || number) from generate_series(1, 5) number;
select pg_temp.put('44000000-0000-0000-0000-0000000000a1/file/44000000-0000-4000-8000-000000000009');

select ok(not pg_temp.read_by('44000000-0000-0000-0000-000000000002', '44000000-0000-0000-0000-0000000000a0/file/44000000-0000-4000-8000-000000000001'),
  'a picture nobody shows yet is read by nobody');
select ok(pg_temp.keep_as('44000000-0000-0000-0000-000000000001', '44000000-0000-0000-0000-0000000000a0/file/44000000-0000-4000-8000-000000000001'),
  'a member keeps a picture of themselves');
select ok(not pg_temp.keep_as('44000000-0000-0000-0000-000000000001', '44000000-0000-0000-0000-0000000000a0/file/44000000-0000-4000-8000-000000000001'),
  'and the same one is not written twice');
select ok(pg_temp.read_by('44000000-0000-0000-0000-000000000002', '44000000-0000-0000-0000-0000000000a0/file/44000000-0000-4000-8000-000000000001'),
  'a colleague then reads it');
select is(internal.file_kept_until('44000000-0000-0000-0000-0000000000a0/file/44000000-0000-4000-8000-000000000001', now() - interval '1 year'),
  'infinity'::timestamptz, 'and it stays for as long as it is shown');

select pg_temp.keep_as('44000000-0000-0000-0000-000000000001', '44000000-0000-0000-0000-0000000000a0/file/44000000-0000-4000-8000-000000000002');
select ok(not pg_temp.read_by('44000000-0000-0000-0000-000000000002', '44000000-0000-0000-0000-0000000000a0/file/44000000-0000-4000-8000-000000000001'),
  'the picture another replaced is read by nobody');
select is(internal.file_kept_until('44000000-0000-0000-0000-0000000000a0/file/44000000-0000-4000-8000-000000000001', now() - interval '1 year'),
  now() - interval '1 year' + interval '7 days', 'and goes the way a copy goes');

select throws_ok($$
  update public.member set profile_image = '44000000-0000-0000-0000-0000000000a1/file/44000000-0000-4000-8000-000000000009'
  where id = '44000000-0000-0000-0000-0000000000b0'
$$, '22023', null, 'a picture of another company is refused');
select throws_ok($$
  update public.member set profile_image = '44000000-0000-0000-0000-0000000000a0/shared/member/drawn.png'
  where id = '44000000-0000-0000-0000-0000000000b0'
$$, '23503', null, 'a path that is no file is refused');

insert into public.file_reader (path, member_id) values
  ('44000000-0000-0000-0000-0000000000a0/file/44000000-0000-4000-8000-000000000003', '44000000-0000-0000-0000-0000000000b0');
select throws_ok($$
  select pg_temp.keep_as('44000000-0000-0000-0000-000000000001', '44000000-0000-0000-0000-0000000000a0/file/44000000-0000-4000-8000-000000000003')
$$, '22023', null, 'a file one person was let read is not turned into a picture the company reads');

update public.company set profile_image = '44000000-0000-0000-0000-0000000000a0/file/44000000-0000-4000-8000-000000000004'
  where id = '44000000-0000-0000-0000-0000000000a0';
insert into public.contact (company_id, name, profile_image) values
  ('44000000-0000-0000-0000-0000000000a0', '최견본', '44000000-0000-0000-0000-0000000000a0/file/44000000-0000-4000-8000-000000000005');
delete from public.member where id = '44000000-0000-0000-0000-0000000000b0';
select is((select is_only_copy from public.file where path = '44000000-0000-0000-0000-0000000000a0/file/44000000-0000-4000-8000-000000000002'),
  false, 'a member who is removed lets their picture go');
select is((select count(*)::integer from public.file where is_only_copy and company_id = '44000000-0000-0000-0000-0000000000a0'),
  2, 'and the company and a contact keep theirs');
select lives_ok($$ delete from public.company where id = '44000000-0000-0000-0000-0000000000a0' $$,
  'a company is removed with the pictures it shows');

select * from finish();
rollback;
