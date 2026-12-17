begin;
create extension if not exists pgtap with schema extensions;
select plan(17);

insert into auth.users (id, email) values ('48000000-0000-0000-0000-000000000001', 'naming-admin@example.test');
insert into public.company (id, name, slug, country, locale, timezone) values
  ('48000000-0000-0000-0000-0000000000a0', 'Naming A', 'naming-a', 'KR', 'ko', 'Asia/Seoul');
insert into public.member (id, company_id, email, user_id, status, is_admin) values
  ('48000000-0000-0000-0000-0000000000a1', '48000000-0000-0000-0000-0000000000a0', 'naming-admin@example.test', '48000000-0000-0000-0000-000000000001', 'active', true);
select public.keep_claimed_box('48000000-0000-0000-0000-0000000000a0', 'naming-holder', repeat('4', 43), null, false);
select vault.create_secret('1000', 'file_included_bytes');
update public.company set subscription_status = 'active', subscription_status_at = now() where id = '48000000-0000-0000-0000-0000000000a0';

create function pg_temp.file_numbered(number integer) returns text language sql as $$
  select '48000000-0000-0000-0000-0000000000a0/file/48000000-0000-4000-8000-' || lpad(number::text, 12, '0');
$$;

create function pg_temp.act_as_the_box() returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', 'naming-holder', 'app_metadata',
    json_build_object('company_id', '48000000-0000-0000-0000-0000000000a0', 'fleet_id', 'naming-holder'))::text, true);
  set local role authenticated;
end;
$$;

create function pg_temp.stays(number integer) returns boolean language sql as $$
  select internal.file_kept_until(stored.name, stored.created_at) = 'infinity'
    from storage.objects stored where stored.bucket_id = 'asset' and stored.name = pg_temp.file_numbered(number);
$$;

create function pg_temp.name(message text, digests text[]) returns void language plpgsql as $$
begin
  perform pg_temp.act_as_the_box();
  perform public.file_message_names('conversation-1', message, digests);
  reset role;
end;
$$;
grant execute on all functions in schema pg_temp to authenticated;

insert into storage.objects (bucket_id, name, created_at, metadata)
  select 'asset', pg_temp.file_numbered(number), now(), '{"size": 10}' from generate_series(1, 8) number;

select pg_temp.act_as_the_box();
select public.file_keep(pg_temp.file_numbered(number), repeat(digest, 64), null, true)
  from (values (1, 'a'), (2, 'b'), (3, 'c'), (5, 'e')) kept (number, digest);
reset role;
update storage.objects set created_at = now() - interval '8 days' where name like '48000000-0000-0000-0000-0000000000a0/file/%' and name not in (pg_temp.file_numbered(4), pg_temp.file_numbered(6), pg_temp.file_numbered(7), pg_temp.file_numbered(8));
update storage.objects set created_at = now() - interval '6 days' where name in (pg_temp.file_numbered(6), pg_temp.file_numbered(7), pg_temp.file_numbered(8));

select ok(not pg_temp.stays(1), 'an attachment admitted within the capacity stays only once a message names it');
select pg_temp.name('message-1', array[repeat('a', 64)]);
select ok(pg_temp.stays(1), 'a message that names it keeps it');
select pg_temp.name('message-1', '{}');
select ok(not pg_temp.stays(1), 'deleting the message lets it go after its seven days');
select ok(pg_temp.file_numbered(1) in (select public.files_past_their_time()), 'and the ordinary cleanup takes it');

select pg_temp.name('message-2', array[repeat('b', 64), repeat('c', 64)]);
select ok(pg_temp.stays(2) and pg_temp.stays(3), 'a message naming two files keeps both');
select pg_temp.name('message-2', array[repeat('c', 64)]);
select ok(not pg_temp.stays(2) and pg_temp.stays(3), 'an edit that drops one lets that one go and keeps the other');
select pg_temp.name('message-3', array[repeat('c', 64)]);
select pg_temp.name('message-2', '{}');
select ok(pg_temp.stays(3), 'a file another message still names stays when one of them is deleted');

select pg_temp.name('message-4', array[repeat('d', 64), 'not-a-digest']);
select pg_temp.act_as_the_box();
select public.file_keep(pg_temp.file_numbered(4), repeat('d', 64), null, true);
reset role;
select ok(pg_temp.stays(4), 'a copy made after its message was named, as when somebody opens it later, is kept');
select is((select count(*)::integer from public.file_message_name where message_id = 'message-4'), 1, 'and what is not a digest is named by nothing');

insert into public.file_message_name (company_id, digest, message_id) values ('48000000-0000-0000-0000-0000000000a0', repeat('e', 64), null);
select pg_temp.name('message-5', array[repeat('e', 64)]);
select pg_temp.name('message-5', '{}');
select ok(pg_temp.stays(5), 'a file kept before messages were named stays when a message stops naming it');

select pg_temp.act_as_the_box();
select public.file_keep(pg_temp.file_numbered(6), repeat('6', 64), null, false);
reset role;
select ok(not pg_temp.stays(6), 'a seven-day copy made before any message named its bytes, as when a workspace file is opened, stays seven days');
select pg_temp.name('message-6', array[repeat('6', 64)]);
select ok(pg_temp.stays(6), 'a message that then names those bytes keeps the copy the relay reused');

update storage.objects set metadata = '{"size": 2000}' where name = pg_temp.file_numbered(7);
select pg_temp.act_as_the_box();
select public.file_keep(pg_temp.file_numbered(7), repeat('7', 64), null, true);
reset role;
update storage.objects set metadata = '{"size": 10}' where name = pg_temp.file_numbered(7);
select pg_temp.name('message-7', array[repeat('7', 64)]);
select ok(pg_temp.stays(7), 'a copy made while it did not fit is kept once a message names it and it fits');

select pg_temp.act_as_the_box();
select public.file_keep(pg_temp.file_numbered(8), repeat('3', 64), null, true);
reset role;
select ok(not pg_temp.stays(8), 'a second copy of bytes already kept is not kept twice');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"48000000-0000-0000-0000-000000000001"}', true);
select throws_ok($$ select public.file_message_names('conversation-1', 'message-3', '{}') $$, '42501', null,
  'a member does not say what a message names');
reset role;
select ok(pg_temp.stays(3), 'so nothing they ask lets a file go');

select internal.count_kept_files();
select is((select kept_bytes from public.file_usage where company_id = '48000000-0000-0000-0000-0000000000a0'), 50::bigint,
  'the daily total counts the files messages still name, and none they stopped naming');

select * from finish();
rollback;
