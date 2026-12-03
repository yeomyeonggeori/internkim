drop trigger validate_attendance_update_order_after_update on public.attendance;
drop function public.validate_attendance_update_order();

create function internal.attendance_shifts_kept()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
	if exists (
		with affected_members as (
			select member_id from old_attendance
			union
			select member_id from new_attendance
		), live_events as (
			select held.member_id, held.id, held.kind, held.occurred_at,
				coalesce(previous.occurred_at, held.occurred_at) as previous_occurred_at
			from public.attendance as held
			join affected_members on affected_members.member_id = held.member_id
			left join old_attendance as previous on previous.id = held.id
			where held.deleted_at is null
		), preceding_now as (
			select id, kind,
				lag(id) over current_order as preceding_id,
				lag(kind) over current_order as preceding_kind
			from live_events
			window current_order as (partition by member_id order by occurred_at, id)
		), preceding_before as (
			select id,
				lag(id) over previous_order as preceding_id,
				lag(kind) over previous_order as preceding_kind
			from live_events
			window previous_order as (partition by member_id order by previous_occurred_at, id)
		)
		select 1
		from preceding_now
		where preceding_now.kind = 'clock_out'
			and preceding_now.preceding_kind is distinct from 'clock_in'
			and not exists (
				select 1 from preceding_before
				where preceding_before.id = preceding_now.id
					and preceding_before.preceding_id is not distinct from preceding_now.preceding_id
					and preceding_before.preceding_kind is distinct from 'clock_in'
			)
	) then
		raise exception 'cannot clock out without being clocked in'
			using errcode = 'check_violation';
	end if;

	return null;
end;
$$;
revoke execute on function internal.attendance_shifts_kept() from public, anon, authenticated, service_role;

create trigger attendance_shifts_kept_after_update
	after update on public.attendance
	referencing old table as old_attendance new table as new_attendance
	for each statement execute function internal.attendance_shifts_kept();

create or replace function internal.attendance_corrected(corrections jsonb, reason text)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
	requested_count integer;
	updated_count integer;
begin
	select count(*) into requested_count
	from jsonb_to_recordset(corrections) as correction(
		event_id uuid,
		local_date date,
		local_time time,
		location text
	);

	perform held.id
	from public.attendance as held
	where held.member_id in (
		select distinct requested_event.member_id
		from jsonb_to_recordset(corrections) as correction(
			event_id uuid,
			local_date date,
			local_time time,
			location text
		)
		join public.attendance as requested_event on requested_event.id = correction.event_id
	)
	order by held.member_id, held.id
	for update;

	with requested_input as (
		select correction.event_id, correction.local_date, correction.local_time, correction.location
		from jsonb_to_recordset(corrections) as correction(
			event_id uuid,
			local_date date,
			local_time time,
			location text
		)
	), requested as (
		select requested_input.event_id,
			internal.attendance_moment(held.member_id, requested_input.local_date, requested_input.local_time) as occurred_at,
			requested_input.location
		from requested_input
		join public.attendance as held on held.id = requested_input.event_id
	), updated as (
		update public.attendance as attendance
		set occurred_at = requested.occurred_at,
			location = case when attendance.kind = 'clock_in' then requested.location else null end,
			edit_reason = reason
		from requested
		where attendance.id = requested.event_id and attendance.deleted_at is null
		returning attendance.id
	)
	select count(*) into updated_count from updated;

	if updated_count <> requested_count then
		raise exception 'an attendance record named by this correction was not found'
			using errcode = 'no_data_found';
	end if;

	return updated_count;
end;
$$;
