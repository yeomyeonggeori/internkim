begin;
create extension if not exists pgtap with schema extensions;
select plan(51);

insert into auth.users (id, email) values
  ('47000000-0000-0000-0000-000000000001', 'keep-admin@example.test'),
  ('47000000-0000-0000-0000-000000000002', 'keep-member@example.test');

insert into public.company (id, name, slug, country, locale, timezone) values
  ('47000000-0000-0000-0000-0000000000a0', 'Keep A', 'keep-a', 'KR', 'ko', 'Asia/Seoul');

insert into public.member (id, company_id, email, user_id, status, is_admin) values
  ('47000000-0000-0000-0000-0000000000a1', '47000000-0000-0000-0000-0000000000a0', 'keep-admin@example.test', '47000000-0000-0000-0000-000000000001', 'active', true),
  ('47000000-0000-0000-0000-0000000000a2', '47000000-0000-0000-0000-0000000000a0', 'keep-member@example.test', '47000000-0000-0000-0000-000000000002', 'active', false);

select public.keep_claimed_box('47000000-0000-0000-0000-0000000000a0', 'keep-holder', repeat('3', 43), null, false);

create function pg_temp.file_numbered(number integer) returns text language sql as $$
  select '47000000-0000-0000-0000-0000000000a0/file/47000000-0000-4000-8000-' || lpad(number::text, 12, '0');
$$;

create function pg_temp.stored(object_path text, size_bytes integer, age interval default '0') returns void language sql as $$
  insert into storage.objects (bucket_id, name, created_at, metadata)
    values ('asset', object_path, now() - age, jsonb_build_object('size', size_bytes));
$$;

create function pg_temp.act_as_the_box() returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', 'keep-holder', 'app_metadata',
    json_build_object('company_id', '47000000-0000-0000-0000-0000000000a0', 'fleet_id', 'keep-holder'))::text, true);
  set local role authenticated;
end;
$$;

create function pg_temp.act_as(user_id text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', user_id)::text, true);
  set local role authenticated;
end;
$$;

create function pg_temp.kept(number integer) returns boolean language sql as $$
  select fits_the_capacity from public.file where path = pg_temp.file_numbered(number);
$$;

create function pg_temp.end_subscription(age interval) returns void language sql as $$
  update public.company set subscription_status = 'canceled', subscription_status_at = now() - age
    where id = '47000000-0000-0000-0000-0000000000a0';
$$;

create function pg_temp.notices_due() returns setof text language sql as $$
  select kind from public.file_notices_to_send() where company_id = '47000000-0000-0000-0000-0000000000a0';
$$;

create function pg_temp.send(notice_kind text, only_to text default null) returns void language sql as $$
  select public.file_notice_sent(owed.company_id, owed.subscription_ended_at, owed.kind, owed.leaves_at, recipient ->> 'email')
    from public.file_notices_to_send() owed, jsonb_array_elements(owed.recipients) recipient
    where owed.company_id = '47000000-0000-0000-0000-0000000000a0' and owed.kind = notice_kind
      and (only_to is null or recipient ->> 'email' = only_to);
$$;

create function pg_temp.owed_to(notice_kind text) returns text[] language sql as $$
  select coalesce(array_agg(recipient ->> 'email' order by recipient ->> 'email'), '{}')
    from public.file_notices_to_send() owed, jsonb_array_elements(owed.recipients) recipient
    where owed.company_id = '47000000-0000-0000-0000-0000000000a0' and owed.kind = notice_kind;
$$;

create function pg_temp.holds() returns setof text language sql as $$
  select reason from public.file_release_hold where company_id = '47000000-0000-0000-0000-0000000000a0' order by reason;
$$;
grant execute on all functions in schema pg_temp to authenticated;

select pg_temp.stored(pg_temp.file_numbered(number), 10) from generate_series(1, 3) number;
insert into public.file_message_name (company_id, digest, message_id)
  select '47000000-0000-0000-0000-0000000000a0', repeat(named, 64), 'message-naming-' || named from unnest(array['1', '2', 'a', 'b']) named;

select pg_temp.act_as_the_box();
select lives_ok(format('select public.file_keep(%L, repeat(%L, 64), null, true)', pg_temp.file_numbered(1), '1'),
  'an older computer and a newer one both keep a file');
reset role;
select ok(pg_temp.kept(1), 'a deployment with no file_included_bytes bills nobody, so every messenger attachment stays');
select is(internal.file_capacity_of('47000000-0000-0000-0000-0000000000a0'), null, 'and its capacity has no limit');

select vault.create_secret('100', 'file_included_bytes');
select is(internal.file_capacity_of('47000000-0000-0000-0000-0000000000a0'), 0::bigint,
  'where the deployment bills, a company that never subscribed keeps nothing for good');
select pg_temp.act_as_the_box();
select public.file_keep(pg_temp.file_numbered(2), repeat('2', 64), null, true);
reset role;
select ok(not pg_temp.kept(2), 'so its messenger attachment is a seven-day copy');
select is(internal.file_kept_until(pg_temp.file_numbered(2), now()), now() + interval '7 days', 'that leaves in seven days');
select is(internal.file_kept_until(pg_temp.file_numbered(1), now()), 'infinity'::timestamptz, 'while a kept one stays');

update public.company set subscription_status = 'active', subscription_status_at = now() where id = '47000000-0000-0000-0000-0000000000a0';
select is(internal.file_capacity_of('47000000-0000-0000-0000-0000000000a0'), 100::bigint, 'a subscribed company keeps what the deployment includes');
update public.company set subscription_status = 'past_due' where id = '47000000-0000-0000-0000-0000000000a0';
select is(internal.file_capacity_of('47000000-0000-0000-0000-0000000000a0'), 100::bigint, 'and so does one whose card is failing');
select is((select subscription_ended_at from public.company where id = '47000000-0000-0000-0000-0000000000a0'), null,
  'a failing card does not end the subscription');

delete from public.file where path = pg_temp.file_numbered(1);
select pg_temp.stored('47000000-0000-0000-0000-0000000000a0/dataroom/F/FS/statement.pdf', 60, interval '1 year');
select internal.count_kept_files();
select is((select kept_bytes from public.file_usage where company_id = '47000000-0000-0000-0000-0000000000a0'), 60::bigint,
  'the daily total counts what stays for good, a data room document among it, and no seven-day copy');
select pg_temp.stored(pg_temp.file_numbered(10), 40);
select pg_temp.stored(pg_temp.file_numbered(11), 1);
select pg_temp.act_as_the_box();
select public.file_keep(pg_temp.file_numbered(10), repeat('a', 64), null, true);
select public.file_keep(pg_temp.file_numbered(11), repeat('b', 64), null, true);
select public.file_keep(pg_temp.file_numbered(3), repeat('3', 64), null, false);
reset role;
select ok(pg_temp.kept(10), 'an attachment that fills the capacity to the byte is kept');
select ok(not pg_temp.kept(11), 'one byte over it is a seven-day copy, and the attachments already kept stay');
select ok(not pg_temp.kept(3), 'a file that is not a messenger attachment is never kept for good');
select is(internal.file_kept_bytes('47000000-0000-0000-0000-0000000000a0'), 100::bigint, 'what is kept is the daily total and what was kept since');

select pg_temp.act_as('47000000-0000-0000-0000-000000000001');
select results_eq('select kept_bytes, capacity_bytes from public.company_file_storage()', 'values (100::bigint, 100::bigint)',
  'an administrator reads what the company keeps and may keep');
reset role;
select pg_temp.act_as('47000000-0000-0000-0000-000000000002');
select throws_ok('select * from public.company_file_storage()', '42501', null, 'a member does not');
reset role;
select pg_temp.act_as('47000000-0000-0000-0000-000000000001');
select throws_ok($$ update public.company set subscription_ended_at = now() where id = '47000000-0000-0000-0000-0000000000a0' $$,
  '42501', null, 'and nobody signed in writes when a subscription ended');
reset role;

select pg_temp.end_subscription(interval '100 days');
select is((select subscription_ended_at from public.company where id = '47000000-0000-0000-0000-0000000000a0'), now() - interval '100 days',
  'a subscription that fully ends is written down when Stripe said so');
select is(internal.file_capacity_of('47000000-0000-0000-0000-0000000000a0'), 0::bigint, 'and ninety days on the company keeps nothing new');
update public.company set subscription_ended_at = now() - interval '89 days' where id = '47000000-0000-0000-0000-0000000000a0';
select is(internal.file_capacity_of('47000000-0000-0000-0000-0000000000a0'), 100::bigint, 'within ninety days it keeps as before');
update public.company set subscription_ended_at = now() - interval '100 days' where id = '47000000-0000-0000-0000-0000000000a0';

update public.member set email = null where id = '47000000-0000-0000-0000-0000000000a1';
select is_empty('select pg_temp.notices_due()', 'no notice goes while an administrator has no address');
select is(array(select pg_temp.holds()), array['an_administrator_has_no_address'], 'and the hold says why');
update public.member set email = 'keep-admin@example.test' where id = '47000000-0000-0000-0000-0000000000a1';
select is(array(select pg_temp.notices_due()), array['ended'], 'once every administrator has one, the notice that it ended is owed first');
select is_empty('select pg_temp.holds()', 'and the hold is lifted');
select throws_ok($$ select public.file_notice_sent('47000000-0000-0000-0000-0000000000a0', now() - interval '100 days', 'ended', now(), 'someone@example.test') $$,
  '22023', null, 'a notice is recorded only for an administrator of the company');
insert into auth.users (id, email) values ('47000000-0000-0000-0000-000000000003', 'keep-second@example.test');
insert into public.member (id, company_id, email, user_id, status, is_admin) values
  ('47000000-0000-0000-0000-0000000000a3', '47000000-0000-0000-0000-0000000000a0', 'keep-second@example.test', '47000000-0000-0000-0000-000000000003', 'active', true);
select pg_temp.send('ended', 'keep-admin@example.test');
select public.file_notice_failed('47000000-0000-0000-0000-0000000000a0', 'ended', 'the mail API answered 500');
select is(array(select pg_temp.holds()), array['a_notice_was_not_sent'], 'a notice that failed for one administrator holds deletion back and says so');
select is(pg_temp.owed_to('ended'), array['keep-second@example.test'], 'and its retry goes only to the administrator it did not reach');
select results_eq($$ select company_name, reason from public.file_release_holds_to_tell() where company_id = '47000000-0000-0000-0000-0000000000a0' $$,
  $$ values ('Keep A'::text, 'a_notice_was_not_sent'::text) $$, 'a hold is told to the operator');
select public.file_release_hold_told('47000000-0000-0000-0000-0000000000a0', 'a_notice_was_not_sent');
select is_empty($$ select 1 from public.file_release_holds_to_tell() where company_id = '47000000-0000-0000-0000-0000000000a0' $$,
  'once a day at most');
update public.file_release_hold_told set told_at = now() - interval '25 hours' where company_id = '47000000-0000-0000-0000-0000000000a0';
select isnt_empty($$ select 1 from public.file_release_holds_to_tell() where company_id = '47000000-0000-0000-0000-0000000000a0' $$,
  'and again the next day while it stands');
select public.file_notice_sent(company_id, subscription_ended_at, kind, leaves_at, 'keep-admin@example.test')
  from public.file_notices_to_send() where company_id = '47000000-0000-0000-0000-0000000000a0';
select is((select count(*)::integer from public.file_notice where company_id = '47000000-0000-0000-0000-0000000000a0' and recipient = 'keep-admin@example.test'), 1,
  'nobody is recorded as sent the same notice twice');
select pg_temp.send('ended');
select is_empty('select pg_temp.holds()', 'reaching the last administrator lifts the hold');
select is(array(select pg_temp.notices_due()), array['a_month_before'], 'past sixty days the month notice is owed next');
select is((select leaves_at from public.file_notices_to_send() where company_id = '47000000-0000-0000-0000-0000000000a0'), now() + interval '30 days',
  'and a late notice moves the deletion a month from when it is sent');
select pg_temp.send('a_month_before', 'keep-second@example.test');
select is(pg_temp.owed_to('a_month_before'), array['keep-admin@example.test'], 'a notice half sent is still owed to the rest, and the week notice waits for it');
select pg_temp.send('a_month_before');
select is_empty('select pg_temp.notices_due()', 'the week notice waits for its week');
update public.file_notice set leaves_at = now() + interval '6 days' where kind = 'a_month_before' and company_id = '47000000-0000-0000-0000-0000000000a0';
select is(array(select pg_temp.notices_due()), array['a_week_before'], 'and comes due a week before');
select pg_temp.send('a_week_before');

select is(public.files_let_go_after_a_subscription(), 0, 'nothing leaves before the day the notices named');
update public.file_notice set leaves_at = now() - interval '1 minute' where company_id = '47000000-0000-0000-0000-0000000000a0';
select is(public.files_let_go_after_a_subscription(), 0, 'nor before the company computer confirms it holds the bytes');
select is(array(select pg_temp.holds()), array['the_computer_has_not_confirmed'], 'which holds deletion back and says so');

select pg_temp.act_as_the_box();
select is(array(select public.file_digests_to_confirm()), array[repeat('a', 64)], 'the computer is asked about the kept attachments due to leave');
select is(public.file_held(array[repeat('a', 64)]), 1, 'and confirms the one it holds');
reset role;

delete from public.file_notice where kind = 'ended' and company_id = '47000000-0000-0000-0000-0000000000a0';
select is(public.files_let_go_after_a_subscription(), 0, 'without the notice that it ended, nothing leaves');
select pg_temp.send('ended');

update public.company set subscription_status = 'active' where id = '47000000-0000-0000-0000-0000000000a0';
select is(public.files_let_go_after_a_subscription(), 0, 'subscribing again clears the clock, so nothing leaves');
select is_empty('select pg_temp.holds()', 'and nothing is held back any more');
select pg_temp.end_subscription(interval '95 days');
select is_empty($$ select 1 from public.file_notice notice join public.company held on held.id = notice.company_id
  where held.id = '47000000-0000-0000-0000-0000000000a0' and notice.subscription_ended_at = held.subscription_ended_at and notice.kind = 'ended' $$,
  'a subscription that ends again starts its notices over');
select is(internal.kept_files_leave_at('47000000-0000-0000-0000-0000000000a0'), null, 'so its attachments wait for them again');

update public.company set subscription_ended_at = (select distinct subscription_ended_at from public.file_notice
  where company_id = '47000000-0000-0000-0000-0000000000a0' and kind = 'a_week_before') where id = '47000000-0000-0000-0000-0000000000a0';
update public.file set is_only_copy = true, held_at = now() where path = pg_temp.file_numbered(10);
update storage.objects set created_at = now() - interval '1 year' where name = pg_temp.file_numbered(10);
select is(public.files_let_go_after_a_subscription(), 1, 'once every gate passed, the confirmed attachment is released');
select ok(pg_temp.file_numbered(10) not in (select public.files_past_their_time()), 'and cleanup still cannot pick an only copy');
update public.file set is_only_copy = false where path = pg_temp.file_numbered(10);
select ok(pg_temp.file_numbered(10) in (select public.files_past_their_time()), 'while a released attachment that is no only copy goes');

select * from finish();
rollback;
