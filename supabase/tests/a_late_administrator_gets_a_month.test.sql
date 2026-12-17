begin;
create extension if not exists pgtap with schema extensions;
select plan(13);

insert into auth.users (id, email) values
  ('4a000000-0000-0000-0000-000000000001', 'late-first@example.test'),
  ('4a000000-0000-0000-0000-000000000002', 'late-second@example.test');
insert into public.company (id, name, slug, country, locale, timezone) values
  ('4a000000-0000-0000-0000-0000000000a0', 'Late A', 'late-a', 'KR', 'ko', 'Asia/Seoul');
insert into public.member (id, company_id, email, user_id, status, is_admin) values
  ('4a000000-0000-0000-0000-0000000000a1', '4a000000-0000-0000-0000-0000000000a0', 'late-first@example.test', '4a000000-0000-0000-0000-000000000001', 'active', true);
select vault.create_secret('100', 'file_included_bytes');

create function pg_temp.file_path() returns text language sql as $$
  select '4a000000-0000-0000-0000-0000000000a0/file/4a000000-0000-4000-8000-000000000001';
$$;

create function pg_temp.owed() returns table (kind text, leaves_at timestamptz, recipients text[]) language sql as $$
  select owed.kind, owed.leaves_at, array(select recipient ->> 'email' from jsonb_array_elements(owed.recipients) recipient order by 1)
    from public.file_notices_to_send() owed where owed.company_id = '4a000000-0000-0000-0000-0000000000a0';
$$;

create function pg_temp.send() returns void language sql as $$
  select public.file_notice_sent(owed.company_id, owed.subscription_ended_at, owed.kind, owed.leaves_at, recipient ->> 'email')
    from public.file_notices_to_send() owed, jsonb_array_elements(owed.recipients) recipient
    where owed.company_id = '4a000000-0000-0000-0000-0000000000a0';
$$;

create function pg_temp.days_pass(days integer) returns void language sql as $$
  update public.file_notice set leaves_at = leaves_at - make_interval(days => days), sent_at = sent_at - make_interval(days => days)
    where company_id = '4a000000-0000-0000-0000-0000000000a0';
  update public.company set subscription_ended_at = subscription_ended_at - make_interval(days => days)
    where id = '4a000000-0000-0000-0000-0000000000a0';
  update public.file_notice notice set subscription_ended_at = held.subscription_ended_at
    from public.company held where held.id = notice.company_id and held.id = '4a000000-0000-0000-0000-0000000000a0';
$$;

insert into storage.objects (bucket_id, name, created_at, metadata) values ('asset', pg_temp.file_path(), now(), '{"size": 10}');
insert into public.file (path, digest, fits_the_capacity, kept_at, held_at) values (pg_temp.file_path(), repeat('a', 64), true, now(), now());
update storage.objects set created_at = now() - interval '1 year' where name = pg_temp.file_path();
insert into public.file_message_name (company_id, digest, message_id) values ('4a000000-0000-0000-0000-0000000000a0', repeat('a', 64), 'message-1');
update public.company set subscription_status = 'canceled', subscription_status_at = now()
  where id = '4a000000-0000-0000-0000-0000000000a0';
select is((select leaves_at from pg_temp.owed()), now() + interval '90 days',
  'an administrator there when the subscription ends is told the day ninety days on, which their notice does not move');
select pg_temp.send();
select pg_temp.days_pass(60);
select pg_temp.send();
select pg_temp.days_pass(23);
select pg_temp.send();
select pg_temp.days_pass(8);
select ok(internal.kept_files_leave_at('4a000000-0000-0000-0000-0000000000a0') < now(),
  'a company whose one administrator heard all three notices is due to let its attachments go');

insert into public.member (id, company_id, email, user_id, status, is_admin) values
  ('4a000000-0000-0000-0000-0000000000a2', '4a000000-0000-0000-0000-0000000000a0', 'late-second@example.test', '4a000000-0000-0000-0000-000000000002', 'active', true);
select is(public.files_let_go_after_a_subscription(), 0, 'an administrator added on the last day holds the deletion back');
select results_eq('select * from pg_temp.owed()', $$ values ('ended'::text, now() + interval '30 days', array['late-second@example.test']) $$,
  'they are told it ended, and the day named is thirty days on rather than a day already past');
select pg_temp.send();
select results_eq('select * from pg_temp.owed()', $$ values ('a_month_before'::text, now() + interval '30 days', array['late-second@example.test']) $$,
  'the month notice names that same day');
select pg_temp.send();
select is_empty('select * from pg_temp.owed()', 'the week notice waits for its week');
select is(public.files_let_go_after_a_subscription(), 0, 'and nothing leaves in the meantime');

select pg_temp.days_pass(28);
select results_eq('select * from pg_temp.owed()', $$ values ('a_week_before'::text, now() + interval '7 days', array['late-second@example.test']) $$,
  'a week notice that goes late names a day seven days after it goes');
select pg_temp.send();
select is(internal.kept_files_leave_at('4a000000-0000-0000-0000-0000000000a0'), now() + interval '7 days',
  'and the deletion moves to that day for everyone');
select is(public.files_let_go_after_a_subscription(), 0, 'so nothing leaves before it');
select is((select count(*)::integer from public.file_notice where recipient = 'late-first@example.test'), 3,
  'the administrator told on time is not told again');

select pg_temp.days_pass(7);
select is(public.files_let_go_after_a_subscription(), 1, 'on the day every notice named, the confirmed attachment leaves');

select set_config('request.jwt.claims', '{"sub":"4a000000-0000-0000-0000-000000000001"}', true);
set local role authenticated;
select is((select kept_until from public.company_file_storage()), now(),
  'the billing settings show administrators the day every notice named');
reset role;

select * from finish();
rollback;
