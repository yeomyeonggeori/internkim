begin;
create extension if not exists pgtap with schema extensions;
select plan(3);

insert into auth.users (id, email) values
	('44000000-0000-0000-0000-000000000001', 'sequence-owner@example.test');

insert into public.company (
	id, name, slug, country, locale, timezone, work_locations, work_hours, minimum_daily_minutes
) values (
	'44000000-0000-0000-0000-000000000000', 'Sample Sequence', 'sequence-a', 'KR', 'ko', 'Asia/Seoul',
	'[{"name":"Office"},{"name":"Home"}]', '[[[],[],[],[],[],null,null]]', 480
);

insert into public.member (id, company_id, email, name, user_id, status, is_admin) values (
	'44000000-0000-0000-0000-000000000011', '44000000-0000-0000-0000-000000000000',
	'sequence-owner@example.test', '이샘플', '44000000-0000-0000-0000-000000000001', 'active', true
);

insert into public.attendance (id, member_id, kind, location, occurred_at) values
	('44000000-0000-0000-0000-000000000101', '44000000-0000-0000-0000-000000000011', 'clock_in', 'Office', '2026-08-10 09:30:00+09'),
	('44000000-0000-0000-0000-000000000103', '44000000-0000-0000-0000-000000000011', 'clock_out', null, '2026-08-10 20:49:25+09'),
	('44000000-0000-0000-0000-000000000102', '44000000-0000-0000-0000-000000000011', 'clock_in', 'Home', '2026-08-10 20:49:00+09');

select lives_ok($block$do $$
declare
	answer jsonb;
begin
	set local role authenticated;
	perform set_config('request.jwt.claim.sub', '44000000-0000-0000-0000-000000000001', true);
	answer := public.attendance_correct(
		jsonb_build_array(jsonb_build_object(
			'event_id', '44000000-0000-0000-0000-000000000102', 'local_date', '2026-08-10', 'local_time', '20:50', 'location', 'Home'
		)),
		null
	);
	assert answer ->> 'status' = 'corrected', 'the correction is written';
end $$;$block$, 'a clock-in written into the minute before a clock-out moves past it to where it belongs');

select lives_ok($block$do $$
declare
	answer jsonb;
begin
	set local role authenticated;
	perform set_config('request.jwt.claim.sub', '44000000-0000-0000-0000-000000000001', true);
	answer := public.attendance_add(null, 'clock_out', null, null, null, null);
	assert answer ->> 'status' = 'added', 'the clock-out is written';
end $$;$block$, 'the shift the moved clock-in opened is clocked out');

reset role;

select throws_ok($block$
	update public.attendance set occurred_at = '2026-08-10 09:00:00+09'
		where id = '44000000-0000-0000-0000-000000000103'
$block$, '23514', 'cannot clock out without being clocked in',
	'a clock-out moved before every clock-in is refused');

select * from finish();
rollback;
