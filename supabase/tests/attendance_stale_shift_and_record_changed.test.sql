begin;
create extension if not exists pgtap with schema extensions;
select plan(4);

insert into auth.users (id, email) values
	('49000000-0000-0000-0000-000000000001', 'stale-shift@example.test');

insert into public.company (
	id, name, slug, country, locale, timezone, work_locations, work_hours, minimum_daily_minutes
) values
	('49000000-0000-0000-0000-000000000000', 'Sample Attendance Sync', 'sample-attendance-sync', 'KR', 'ko', 'Asia/Seoul',
	 '[{"name":"Office"},{"name":"Home"}]', '[[[],[],[],[],[],null,null]]', 480);

insert into public.member (id, company_id, email, user_id, status) values
	('49000000-0000-0000-0000-000000000011', '49000000-0000-0000-0000-000000000000',
	 'stale-shift@example.test', '49000000-0000-0000-0000-000000000001', 'active');

select set_config('record.changed', '', true);
select set_config('response.headers', '[{"Cache-Control": "no-store"}]', true);

insert into public.attendance (id, member_id, kind, location, occurred_at) values
	('49000000-0000-0000-0000-000000000101', '49000000-0000-0000-0000-000000000011',
	 'clock_in', 'Office', now() - interval '26 hours');

select is(
	current_setting('response.headers', true)::jsonb,
	'[{"Cache-Control": "no-store"}, {"Record-Changed": "attendance"}]'::jsonb,
	'a write to attendance tells the writer in Record-Changed'
);

set local role authenticated;
select set_config('request.jwt.claim.sub', '49000000-0000-0000-0000-000000000001', true);

select throws_like(
	$$select public.attendance_add(null, 'clock_in', null, null, 'Home', null)$$,
	'%an earlier clock-in has no clock-out%',
	'clocking in at another location refuses when an open clock-in is older than 24 hours'
);

select throws_like(
	$$select public.attendance_add(null, 'clock_in', null, null, 'Office', null)$$,
	'%an earlier clock-in has no clock-out%',
	'clocking in at the same location refuses with the missing clock-out reason when older than 24 hours'
);

reset role;
select is(
	(select count(*)::integer from public.attendance
	 where member_id = '49000000-0000-0000-0000-000000000011' and deleted_at is null),
	1,
	'a refused clock-in over a stale shift leaves no synthetic clock-out behind'
);

select * from finish();
rollback;
