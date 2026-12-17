begin;
create extension if not exists pgtap with schema extensions;
select plan(13);

insert into auth.users (id, email) values ('49000000-0000-0000-0000-000000000001', 'counting-admin@example.test');
insert into public.company (id, name, slug, country, locale, timezone) values
  ('49000000-0000-0000-0000-0000000000a0', 'Counting A', 'counting-a', 'KR', 'ko', 'Asia/Seoul'),
  ('49000000-0000-0000-0000-0000000000b0', 'Counting B', 'counting-b', 'KR', 'ko', 'Asia/Seoul');
insert into public.member (id, company_id, email, user_id, status, is_admin) values
  ('49000000-0000-0000-0000-0000000000a1', '49000000-0000-0000-0000-0000000000a0', 'counting-admin@example.test', '49000000-0000-0000-0000-000000000001', 'active', true);
select public.keep_claimed_box('49000000-0000-0000-0000-0000000000a0', 'counting-holder', repeat('5', 43), null, false);
select vault.create_secret('1000', 'file_included_bytes');
update public.company set subscription_status = 'active', subscription_status_at = now() where id = '49000000-0000-0000-0000-0000000000a0';

create function pg_temp.file_numbered(number integer) returns text language sql as $$
  select '49000000-0000-0000-0000-0000000000a0/file/49000000-0000-4000-8000-' || lpad(number::text, 12, '0');
$$;

create function pg_temp.act_as_the_box() returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', 'counting-holder', 'app_metadata',
    json_build_object('company_id', '49000000-0000-0000-0000-0000000000a0', 'fleet_id', 'counting-holder'))::text, true);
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

create function pg_temp.count(digests text[]) returns table (released integer, named integer) language plpgsql as $$
begin
  perform pg_temp.act_as_the_box();
  return query select * from public.file_messages_name_exactly(digests);
  reset role;
end;
$$;
grant execute on all functions in schema pg_temp to authenticated;

insert into storage.objects (bucket_id, name, created_at, metadata)
  select 'asset', pg_temp.file_numbered(number), now() - interval '6 days', '{"size": 10}' from generate_series(1, 4) number;

select pg_temp.act_as_the_box();
select public.file_keep(pg_temp.file_numbered(number), repeat(digest, 64), null, is_messenger_attachment)
  from (values (1, 'a', true), (2, 'b', true), (3, 'c', false), (4, 'd', true)) kept (number, digest, is_messenger_attachment);
reset role;
select pg_temp.name('message-1', array[repeat('a', 64)]);
select pg_temp.name('message-2', array[repeat('b', 64)]);
update public.file_message_name set named_at = now() - interval '1 hour' where company_id = '49000000-0000-0000-0000-0000000000a0';
select pg_temp.name('message-4', array[repeat('d', 64)]);
insert into public.file_message_name (company_id, digest, message_id, named_at)
  values ('49000000-0000-0000-0000-0000000000b0', repeat('b', 64), 'message-elsewhere', now() - interval '1 hour');

select ok(pg_temp.stays(2), 'a file whose message was deleted while the company computer was not listening stays');
select ok(not pg_temp.stays(3), 'and one whose message was posted unheard is a seven-day copy');

select results_eq($$ select * from pg_temp.count(array[repeat('a', 64), repeat('c', 64)]) $$, $$ values (1, 1) $$,
  'the daily count lets go of one file no live message names and names one the record missed');
select ok(not pg_temp.stays(2), 'so the file of the deleted message goes back to its seven days');
select ok(pg_temp.stays(1), 'a file a live message names stays');
select ok(pg_temp.stays(3), 'the file of the unheard message is kept');
select ok(pg_temp.stays(4), 'a file named in the last few minutes stays though the count was read before its message');
select ok(exists (select 1 from public.file_message_name where company_id = '49000000-0000-0000-0000-0000000000b0'),
  'and what another company''s messages name is left alone');

select results_eq($$ select * from pg_temp.count(array[repeat('a', 64), repeat('c', 64)]) $$, $$ values (0, 0) $$,
  'counting again changes nothing');

select pg_temp.act_as_the_box();
select throws_ok($$ select public.file_messages_name_exactly(null) $$, '22023', null, 'a count that could not be read is refused');
select throws_ok($$ select public.file_messages_name_exactly(array[repeat('a', 64), 'half a digest']) $$, '22023', null,
  'and so is one carrying anything but digests');
reset role;
select ok(pg_temp.stays(1) and pg_temp.stays(3), 'neither lets anything go');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"49000000-0000-0000-0000-000000000001"}', true);
select throws_ok($$ select public.file_messages_name_exactly('{}') $$, '42501', null, 'a member does not count what messages name');
reset role;

select * from finish();
rollback;
