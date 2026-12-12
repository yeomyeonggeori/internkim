begin;
create extension if not exists pgtap with schema extensions;
select plan(4);

insert into auth.users (id, email) values
  ('45000000-0000-0000-0000-000000000001', 'seam-upload@example.test');

insert into public.company (id, name, slug, country, locale, timezone) values
  ('45000000-0000-0000-0000-0000000000a0', 'Seam Upload', 'seam-upload', 'KR', 'ko', 'Asia/Seoul');

insert into public.member (id, company_id, email, user_id, status) values
  ('45000000-0000-0000-0000-0000000000a1', '45000000-0000-0000-0000-0000000000a0', 'seam-upload@example.test', '45000000-0000-0000-0000-000000000001', 'active');

select public.keep_claimed_box('45000000-0000-0000-0000-0000000000a0', 'seam-holder', repeat('1', 43), null, false);
select public.keep_claimed_box('45000000-0000-0000-0000-0000000000a0', 'seam-follower', repeat('2', 43), null, false);

create function pg_temp.member_puts(object_name text)
returns boolean
language plpgsql
as $$
declare
  kept text;
begin
  set local role authenticated;
  perform set_config('request.jwt.claims', '{"sub":"45000000-0000-0000-0000-000000000001"}', true);
  insert into storage.objects (bucket_id, name) values ('asset', object_name) returning name into kept;
  reset role;
  return kept = object_name;
exception when insufficient_privilege then
  reset role;
  return false;
end;
$$;

select ok(
  pg_temp.member_puts('45000000-0000-0000-0000-0000000000a0/person/45000000-0000-0000-0000-0000000000a1/upload/while-the-first-box-holds'),
  'a member puts a file under their own upload prefix and reads it back while the first box holds the company'
);

update public.company_lease
  set holder_key = 'seam-follower', epoch = epoch + 1, held_since = now()
  where company_id = '45000000-0000-0000-0000-0000000000a0';

select ok(
  pg_temp.member_puts('45000000-0000-0000-0000-0000000000a0/person/45000000-0000-0000-0000-0000000000a1/upload/the-moment-the-lease-moves'),
  'the moment the lease names the box taking over, the same member puts a file the same way'
);

delete from public.box where public_key = 'seam-follower';

select ok(
  pg_temp.member_puts('45000000-0000-0000-0000-0000000000a0/person/45000000-0000-0000-0000-0000000000a1/upload/while-no-box-holds'),
  'and while no box holds the company at all'
);

select ok(
  not pg_temp.member_puts('45000000-0000-0000-0000-0000000000a0/person//upload/a-session-that-never-learned-its-member'),
  'an upload path that names no member is refused, which is what a session that never learned its member is told'
);

select * from finish();
rollback;
