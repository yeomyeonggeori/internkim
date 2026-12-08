begin;
create extension if not exists pgtap with schema extensions;
select plan(13);

insert into auth.users (id, email) values
  ('43200000-0000-0000-0000-000000000001', 'zone-owner@example.com'),
  ('43200000-0000-0000-0000-000000000002', 'zone-peer@example.com');
insert into public.company (id, name, slug, country, locale, timezone, rules) values
  ('43200000-0000-0000-0000-000000000000', 'Zone Sample', 'zone-sample', 'US', 'en', 'Pacific/Pago_Pago',
   '{"teamViewVisibleToAll":true}');
insert into public.member (id, company_id, email, user_id, status, is_admin) values
  ('43200000-0000-0000-0000-000000000011', '43200000-0000-0000-0000-000000000000', 'zone-owner@example.com', '43200000-0000-0000-0000-000000000001', 'active', false),
  ('43200000-0000-0000-0000-000000000012', '43200000-0000-0000-0000-000000000000', 'zone-peer@example.com', '43200000-0000-0000-0000-000000000002', 'active', false);

select ok(has_function_privilege('authenticated', 'public.member_timezone_set(text)', 'execute'), 'a signed-in member may set their own time zone');
select ok(not has_function_privilege('anon', 'public.member_timezone_set(text)', 'execute'), 'an anonymous caller may not set a time zone');

set local role authenticated;
select set_config('request.jwt.claim.sub', '43200000-0000-0000-0000-000000000001', true);
select lives_ok($$select public.member_timezone_set('Pacific/Kiritimati')$$, 'a member sets their own time zone');
select throws_ok($$select public.member_timezone_set('Nowhere/Sample_City')$$, '22023', null, 'a time zone the database does not know is refused');
reset role;

select is((select timezone from public.member where id = '43200000-0000-0000-0000-000000000011'), 'Pacific/Kiritimati', 'the zone set is the caller''s own');
select is((select timezone from public.member where id = '43200000-0000-0000-0000-000000000012'), null, 'a colleague''s zone is left alone');

insert into public.attendance (id, member_id, kind, occurred_at, location) values
  ('43200000-0000-0000-0000-000000000020', '43200000-0000-0000-0000-000000000011', 'clock_in',
   (date_trunc('day', now() at time zone 'Pacific/Kiritimati') at time zone 'Pacific/Kiritimati') - interval '3 hours', null),
  ('43200000-0000-0000-0000-000000000021', '43200000-0000-0000-0000-000000000011', 'clock_out',
   (date_trunc('day', now() at time zone 'Pacific/Kiritimati') at time zone 'Pacific/Kiritimati') - interval '2 minutes', null),
  ('43200000-0000-0000-0000-000000000023', '43200000-0000-0000-0000-000000000011', 'clock_in',
   (date_trunc('day', now() at time zone 'Pacific/Kiritimati') at time zone 'Pacific/Kiritimati') + interval '1 second', null),
  ('43200000-0000-0000-0000-000000000022', '43200000-0000-0000-0000-000000000011', 'clock_out',
   (date_trunc('day', now() at time zone 'Pacific/Kiritimati') at time zone 'Pacific/Kiritimati') + interval '2 seconds', null);

set local role authenticated;
select set_config('request.jwt.claim.sub', '43200000-0000-0000-0000-000000000001', true);
select is(public.attendance_current()->>'timeZone', 'Pacific/Kiritimati', 'a member''s own attendance names the zone their day is kept in');
select is(
  (select jsonb_agg(event->>'id') from jsonb_array_elements(public.attendance_current()->'todayEvents') as event),
  '["43200000-0000-0000-0000-000000000023", "43200000-0000-0000-0000-000000000022"]'::jsonb,
  'today runs from midnight in the member''s own zone, not the company''s'
);
select is(
  (select member_row->>'status' from jsonb_array_elements(public.attendance_team_page('members')->'members') as member_row
    where member_row->>'memberID' = '43200000-0000-0000-0000-000000000011'),
  'done',
  'a clock-out after midnight in the member''s own zone counts as done today on the team page'
);
select is(public.attendance_team_page('members')->>'timeZone', 'Pacific/Kiritimati', 'the team page names the caller''s own zone');
reset role;

select is(
  internal.attendance_moment('43200000-0000-0000-0000-000000000011', date '2026-01-15', time '09:00'),
  timestamp '2026-01-15 09:00' at time zone 'Pacific/Kiritimati',
  'a time written by hand is read in the zone of the member whose record it is'
);
select is(
  internal.attendance_moment('43200000-0000-0000-0000-000000000012', date '2026-01-15', time '09:00'),
  timestamp '2026-01-15 09:00' at time zone 'Pacific/Pago_Pago',
  'a member with no zone of their own keeps the company''s'
);
select is(
  internal.attendance_latest_day_at('43200000-0000-0000-0000-000000000011', time '00:00'),
  (now() at time zone 'Pacific/Kiritimati')::date,
  'a time alone is the latest such day in the member''s own zone'
);

select * from finish();
rollback;
