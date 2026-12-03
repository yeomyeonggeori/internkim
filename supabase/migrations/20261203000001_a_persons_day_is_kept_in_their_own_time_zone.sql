create function internal.timezone_of_member(target_member uuid)
returns text
language sql
stable
security invoker
set search_path = ''
as $$
  select coalesce(member.timezone, company.timezone)
  from public.member
  join public.company on company.id = member.company_id
  where member.id = target_member;
$$;

comment on function internal.timezone_of_member(uuid) is
  'the zone a member''s day is kept in, read with the caller''s own row level security: theirs when they set one, the company''s otherwise';

revoke execute on function internal.timezone_of_member(uuid) from public, anon, service_role;
grant execute on function internal.timezone_of_member(uuid) to authenticated;

create or replace function internal.member_timezone(target_member uuid)
returns text
language sql
security definer
stable
set search_path = public
as $$
  select internal.timezone_of_member(target_member);
$$;

create function public.member_timezone_set(chosen text)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.member
  set timezone = chosen
  where member.id = public.my_member();
$$;

comment on function public.member_timezone_set(text) is
  'sets the caller''s own time zone, the zone their day is kept in; the member.timezone check refuses a zone the database does not know';

revoke execute on function public.member_timezone_set(text) from public, anon, service_role;
grant execute on function public.member_timezone_set(text) to authenticated;

create or replace function public.attendance_current()
returns jsonb
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  actor uuid := public.my_member();
  answer jsonb;
begin
  if actor is null then
    raise insufficient_privilege using message = 'only a current signed-in member reads their attendance';
  end if;

  select jsonb_build_object(
    'memberID', member.id,
    'email', coalesce(member.email, ''),
    'companyID', company.id,
    'timeZone', internal.timezone_of_member(member.id),
    'serverTime', public.attendance_server_time(),
    'backdatedAfterMinutes', public.attendance_backdated_after_minutes(),
    'workLocations', coalesce((select jsonb_agg(jsonb_build_object(
      'name', location.value ->> 'name', 'color', location.value ->> 'color'
    ) order by location.position) from jsonb_array_elements(coalesce(company.work_locations, '[]'::jsonb))
      with ordinality as location(value, position)), '[]'::jsonb),
    'authorization', jsonb_build_object(
      'isAdmin', public.is_company_admin(),
      'teamViewVisibleToAll', coalesce((company.rules ->> 'teamViewVisibleToAll')::boolean, true)
    ),
    'todayEvents', coalesce((select jsonb_agg(jsonb_build_object(
      'id', attendance.id, 'personID', attendance.member_id, 'kind', attendance.kind,
      'occurredAt', attendance.occurred_at, 'location', attendance.location
    ) order by attendance.occurred_at, attendance.id)
      from public.attendance
      where attendance.member_id = actor and attendance.deleted_at is null
        and attendance.occurred_at >= date_trunc('day', now() at time zone internal.timezone_of_member(member.id)) at time zone internal.timezone_of_member(member.id)
        and attendance.occurred_at < (date_trunc('day', now() at time zone internal.timezone_of_member(member.id)) + interval '1 day') at time zone internal.timezone_of_member(member.id)
    ), '[]'::jsonb),
    'latestEvent', (select jsonb_build_object(
      'id', attendance.id, 'personID', attendance.member_id, 'kind', attendance.kind,
      'occurredAt', attendance.occurred_at, 'location', attendance.location
    ) from public.attendance
      where attendance.member_id = actor and attendance.deleted_at is null
      order by attendance.occurred_at desc, attendance.id desc limit 1),
    'activeLeave', (select jsonb_build_object(
      'leaveID', leave.id, 'kindID', leave.kind,
      'kindName', (select kind.value ->> 'name'
        from jsonb_array_elements(coalesce(company.rules -> 'attendanceLeavePolicy' -> 'leaveTypes', '[]'::jsonb)) as kind(value)
        where kind.value ->> 'id' = leave.kind limit 1),
      'days', abs(leave.days), 'startsAt', leave.starts_at, 'endsAt', leave.ends_at
    ) from public.leave
      where leave.member_id = actor and leave.days < 0 and leave.status = 'approved'
        and leave.starts_at <= now() and leave.ends_at > now()
      order by leave.starts_at, leave.id limit 1)
  ) into answer
  from public.member
  join public.company on company.id = member.company_id
  where member.id = actor;

  if answer is null then
    raise insufficient_privilege using message = 'only a current signed-in member reads their attendance';
  end if;
  return answer;
end;
$$;

create or replace function internal.attendance_moment(target_member uuid, local_date date, local_time time)
returns timestamptz
language sql
stable
security definer
set search_path = public
as $$
	select (local_date + local_time) at time zone internal.member_timezone(member.id)
	from public.member
	join public.company on company.id = member.company_id
	where member.id = target_member;
$$;

create or replace function internal.attendance_latest_day_at(target_member uuid, local_time time)
returns date
language sql
stable
security definer
set search_path = public
as $$
	select case
		when (today + local_time) at time zone internal.member_timezone(member.id) > now() then today - 1
		else today
	end
	from public.member
	join public.company on company.id = member.company_id
	cross join lateral (select (now() at time zone internal.member_timezone(member.id))::date as today) as company_today
	where member.id = target_member;
$$;

drop function internal.attendance_page_states(uuid, timestamptz);

create function internal.attendance_page_states(own_company uuid)
returns table (member_id uuid, team_id uuid, display_name text, email text, state text, occurred_at timestamptz, location text)
language sql
stable
security invoker
set search_path = ''
as $$
  select colleague.id, colleague.team_id,
      coalesce(nullif(trim(colleague.name), ''), split_part(coalesce(colleague.email, ''), '@', 1), ''),
      coalesce(colleague.email, ''),
      case
        when active_leave.id is not null then 'away'
        when latest.kind = 'clock_in' then 'working'
        when latest.kind = 'clock_out' and latest.occurred_at >= colleague_day.day_start then 'done'
        else 'not_started'
      end,
      latest.occurred_at,
      case when latest.kind = 'clock_in' then latest.location when latest.occurred_at >= colleague_day.day_start then (
        select previous.location from public.attendance as previous
        where previous.member_id = colleague.id and previous.deleted_at is null
          and previous.kind = 'clock_in' and previous.occurred_at <= latest.occurred_at
        order by previous.occurred_at desc, previous.id desc limit 1
      ) end
  from public.member as colleague
  cross join lateral (
    select date_trunc('day', now() at time zone internal.timezone_of_member(colleague.id))
      at time zone internal.timezone_of_member(colleague.id) as day_start
  ) colleague_day
  left join lateral (
    select event.kind, event.occurred_at, event.location from public.attendance as event
    where event.member_id = colleague.id and event.deleted_at is null
    order by event.occurred_at desc, event.id desc limit 1
  ) latest on true
  left join lateral (
    select leave.id from public.leave
    where leave.member_id = colleague.id and leave.status = 'approved'
      and leave.days < 0 and leave.starts_at <= now() and leave.ends_at > now()
    order by leave.starts_at, leave.id limit 1
  ) active_leave on true
  where colleague.company_id = own_company and colleague.status = 'active';
$$;

comment on function internal.attendance_page_states(uuid) is
  'where each active member of a company stands today, each today kept in that member''s own time zone, read with the caller''s own row level security; attendance_team_page reads every count and list from it';

revoke execute on function internal.attendance_page_states(uuid) from public, anon, service_role;
grant execute on function internal.attendance_page_states(uuid) to authenticated;

create or replace function public.attendance_team_page(
  page_kind text default 'teams',
  team_offset integer default 0,
  team_limit integer default 12,
  selected_team_key text default null,
  member_offset integer default 0,
  member_limit integer default 24,
  search_text text default '',
  location_filter text default '',
  status_filter text default ''
)
returns jsonb
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  actor uuid := public.my_member();
  own_company uuid;
  own_team uuid;
  own_zone text;
  company_name text;
  company_summary jsonb;
  visible_to_all boolean;
  is_administrator boolean;
  selected_team uuid;
  team_rows jsonb := '[]'::jsonb;
  member_rows jsonb := '[]'::jsonb;
  team_total integer := 0;
  member_total integer := 0;
begin
  if actor is null then
    raise insufficient_privilege using message = 'only a current signed-in member reads attendance';
  end if;
  if page_kind is null or page_kind not in ('teams', 'members')
    or team_offset is null or team_offset not between 0 and 100000
    or team_limit is null or team_limit not between 1 and 24
    or member_offset is null or member_offset not between 0 and 100000
    or member_limit is null or member_limit not between 1 and 48
    or search_text is null or length(search_text) > 100
    or location_filter is null or length(location_filter) > 100
    or status_filter is null or status_filter not in ('', 'working', 'done', 'away', 'not_started') then
    raise invalid_parameter_value using message = 'invalid attendance page';
  end if;

  select company.id, internal.timezone_of_member(member.id), company.name, member.team_id,
      coalesce((company.rules ->> 'teamViewVisibleToAll')::boolean, true),
      public.is_company_admin()
    into own_company, own_zone, company_name, own_team, visible_to_all, is_administrator
    from public.member
    join public.company on company.id = member.company_id
    where member.id = actor;
  if own_company is null then
    raise insufficient_privilege using message = 'only a current signed-in member reads attendance';
  end if;
  if not is_administrator and not visible_to_all then
    raise insufficient_privilege using message = 'the team attendance view is restricted';
  end if;

  select jsonb_build_object('memberCount', count(*),
      'working', count(*) filter (where state = 'working'),
      'done', count(*) filter (where state = 'done'),
      'away', count(*) filter (where state = 'away'),
      'notStarted', count(*) filter (where state = 'not_started'),
      'needsCheckout', 0)
    into company_summary from internal.attendance_page_states(own_company);

  if page_kind = 'teams' then
    with states as materialized (
      select * from internal.attendance_page_states(own_company)
    ), available as (
      select team.id as team_id, team.id::text as team_key, team.name as team_name, team.position as team_position
        from public.team where team.company_id = own_company
      union all
      select null::uuid, 'unassigned', company_name, 2147483647
        where exists (select 1 from states where states.team_id is null)
    ), paged as (
      select available.*,
          row_number() over (order by (available.team_id is not distinct from own_team) desc,
            available.team_position, available.team_name, available.team_key) as page_position
      from available
      order by page_position
      offset team_offset limit team_limit
    ), ranked as (
      select states.*, row_number() over (partition by states.team_id, states.state order by
          case when states.state in ('working', 'done') then states.occurred_at end desc nulls last,
          states.display_name, states.member_id) as state_position
      from states
      where exists (select 1 from paged where paged.team_id is not distinct from states.team_id)
    ), team_cards as (
      select paged.page_position, jsonb_build_object(
          'teamKey', paged.team_key, 'name', paged.team_name,
          'isCallerTeam', paged.team_id is not distinct from own_team,
          'memberCount', count(ranked.member_id),
          'working', count(ranked.member_id) filter (where ranked.state = 'working'),
          'done', count(ranked.member_id) filter (where ranked.state = 'done'),
          'away', count(ranked.member_id) filter (where ranked.state = 'away'),
          'needsCheckout', 0,
          'notStarted', count(ranked.member_id) filter (where ranked.state = 'not_started'),
          'preview', jsonb_build_object(
            'working', coalesce(jsonb_agg(previewed.person order by ranked.state_position) filter (where ranked.state = 'working' and ranked.state_position <= 4), '[]'::jsonb),
            'done', coalesce(jsonb_agg(previewed.person order by ranked.state_position) filter (where ranked.state = 'done' and ranked.state_position <= 4), '[]'::jsonb),
            'away', coalesce(jsonb_agg(previewed.person order by ranked.state_position) filter (where ranked.state = 'away' and ranked.state_position <= 4), '[]'::jsonb),
            'notStarted', coalesce(jsonb_agg(previewed.person order by ranked.state_position) filter (where ranked.state = 'not_started' and ranked.state_position <= 4), '[]'::jsonb)),
          'recordedLocations', coalesce((
            select jsonb_agg(jsonb_build_object('name', located.location, 'count', located.recorded_count)
              order by located.recorded_count desc, located.location)
            from (
              select states.location, count(*) as recorded_count from states
              where states.team_id is not distinct from paged.team_id and states.state = 'working' and states.location is not null
              group by states.location
            ) located), '[]'::jsonb),
          'unknownLocationCount', count(ranked.member_id) filter (where ranked.state = 'working' and ranked.location is null)
        ) as card
      from paged
      left join ranked on ranked.team_id is not distinct from paged.team_id
      left join lateral (
        select jsonb_build_object('memberID', ranked.member_id, 'name', ranked.display_name,
          'email', ranked.email, 'occurredAt', ranked.occurred_at) as person
      ) previewed on true
      group by paged.page_position, paged.team_id, paged.team_key, paged.team_name
    )
    select (select count(*) from available),
        coalesce((select jsonb_agg(team_cards.card order by team_cards.page_position) from team_cards), '[]'::jsonb)
      into team_total, team_rows;
  else
    if selected_team_key is not null and selected_team_key <> 'unassigned' then
      selected_team := selected_team_key::uuid;
      if not exists (select 1 from public.team where id = selected_team and company_id = own_company) then
        raise insufficient_privilege using message = 'the selected team is outside this company';
      end if;
    end if;

    with matches as materialized (
      select states.* from internal.attendance_page_states(own_company) as states
      where (selected_team_key is null or states.team_id is not distinct from selected_team)
        and (search_text = '' or position(lower(search_text) in lower(states.display_name || ' ' || states.email)) > 0)
        and (location_filter = '' or states.location = location_filter)
        and (status_filter = '' or states.state = status_filter)
    ), ranked as (
      select matches.*,
          case matches.state when 'working' then 0 when 'done' then 1 when 'away' then 2 else 3 end as state_rank,
          case when matches.state in ('working', 'done') then matches.occurred_at end as recency
      from matches
    )
    select (select count(*) from matches),
        coalesce((select jsonb_agg(jsonb_build_object(
            'memberID', page.member_id, 'name', page.display_name, 'email', page.email,
            'teamKey', coalesce(page.team_id::text, 'unassigned'), 'status', page.state,
            'latestAt', page.occurred_at, 'location', page.location
          ) order by page.state_rank, page.recency desc nulls last, page.display_name, page.member_id)
          from (
            select * from ranked
            order by state_rank, recency desc nulls last, display_name, member_id
            offset member_offset limit member_limit
          ) page), '[]'::jsonb)
      into member_total, member_rows;
  end if;

  return jsonb_build_object(
    'companyID', own_company, 'companyName', company_name, 'companySummary', company_summary, 'timeZone', own_zone,
    'serverTime', public.attendance_server_time(),
    'authorization', jsonb_build_object('isAdmin', is_administrator,
      'teamViewVisibleToAll', visible_to_all),
    'teamOffset', team_offset, 'teamLimit', team_limit, 'teamTotal', team_total,
    'teams', team_rows, 'selectedTeamKey', selected_team_key,
    'memberOffset', member_offset, 'memberLimit', member_limit,
    'memberTotal', member_total, 'members', member_rows
  );
end;
$$;

create or replace function public.attendance_changes_page(
 from_timestamp timestamptz, to_timestamp timestamptz,
 page_offset integer default 0, page_limit integer default 24,
 team_search text default '', actor_search text default '',
 selected_members uuid[] default null, selected_team_key text default null, selected_actor uuid default null
) returns jsonb language plpgsql security invoker set search_path = public as $$
declare own_company uuid; answer jsonb;
begin
 select company_id into own_company from public.member where id = public.my_member();
 if own_company is null or not public.is_company_admin() then
  raise exception 'Only a company administrator can read attendance changes' using errcode = 'insufficient_privilege';
 end if;
 if page_offset is null or page_limit is null or page_offset < 0 or page_limit < 1 or page_limit > 100 or from_timestamp is null or to_timestamp is null or from_timestamp > to_timestamp then
  raise exception 'Invalid attendance changes page' using errcode = 'invalid_parameter_value';
 end if;
 with filtered as materialized (
  select event.*, subject.name as subject_name, subject.email as subject_email,
    coalesce(team.name, company.name) as team_name,
    coalesce(actor.name, actor.email) as actor_name, actor.email as actor_email,
    case when event.change_actor_recorded then 'observed' else 'legacy_subject' end as actor_source,
    internal.timezone_of_member(subject.id) as zone
  from public.attendance event
  join public.member subject on subject.id = event.member_id
  join public.company company on company.id = subject.company_id
  left join public.team team on team.id = subject.team_id and team.company_id = own_company
  left join public.member actor on actor.id = case when event.change_actor_recorded then event.changed_by else event.member_id end and actor.company_id = own_company
  where subject.company_id = own_company and event.deleted_at is null
   and (event.edit_reason is not null or event.original_occurred_at is not null)
   and event.occurred_at between from_timestamp and to_timestamp
   and (selected_members is null or event.member_id = any(selected_members))
   and (selected_team_key is null or (selected_team_key='unassigned' and subject.team_id is null) or subject.team_id::text=selected_team_key)
   and (selected_actor is null or (case when event.change_actor_recorded then event.changed_by else event.member_id end)=selected_actor)
   and (team_search = '' or position(lower(team_search) in lower(coalesce(team.name, company.name))) > 0)
   and (actor_search = '' or position(lower(actor_search) in lower(coalesce(actor.name,'') || ' ' || coalesce(actor.email,''))) > 0)
 ), page as (
  select * from filtered order by coalesce(changed_at, occurred_at) desc, id desc
  offset page_offset limit page_limit
 )
 select jsonb_build_object('totalCount',(select count(*) from filtered),
  'pageOffset',page_offset,'pageLimit',page_limit,
  'attendance',coalesce((select jsonb_agg(jsonb_build_object(
   'eventID',id,'personID',member_id,'person',coalesce(subject_name,subject_email,''),'personEmail',subject_email,
   'kind',kind,'date',to_char(occurred_at at time zone zone,'YYYY-MM-DD'),
   'time',to_char(occurred_at at time zone zone,'HH24:MI'),'occurredAt',occurred_at,
   'location',location,'wasCorrected',change_previous_recorded or original_occurred_at is not null,
   'originalDate',to_char(coalesce(change_previous_at,original_occurred_at) at time zone zone,'YYYY-MM-DD'),
   'originalTime',to_char(coalesce(change_previous_at,original_occurred_at) at time zone zone,'HH24:MI'),
   'originalOccurredAt',coalesce(change_previous_at,original_occurred_at),'originalLocation',change_previous_location,'previousRecorded',change_previous_recorded,'reason',edit_reason,
   'teamName',team_name,'changedByID',case when change_actor_recorded then changed_by else member_id end,'changedByName',actor_name,'changedByEmail',actor_email,
   'changedBySource',actor_source,'changedAt',changed_at
  ) order by coalesce(changed_at, occurred_at) desc,id desc) from page),'[]'::jsonb)) into answer;
 return answer;
end $$;

create or replace function public.attendance_change_undo(event_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare held public.attendance; zone text; previous_at timestamptz;
begin
 if public.my_member() is null or not public.is_company_admin() then
  raise exception 'Only a company administrator can undo attendance changes' using errcode = 'insufficient_privilege';
 end if;
 perform event.id from public.attendance event
 where event.member_id in (
  select target.member_id from public.attendance target
  join public.member subject on subject.id = target.member_id
  where target.id = event_id and target.deleted_at is null
   and subject.company_id = internal.company_of_member(public.my_member())
 )
 order by event.member_id, event.id
 for update;
 select event.* into held from public.attendance event
 join public.member subject on subject.id=event.member_id
 where event.id=event_id and event.deleted_at is null
 and subject.company_id=internal.company_of_member(public.my_member())
 for update of event;
 if not found or (held.edit_reason is null and held.original_occurred_at is null) then
  raise exception 'Attendance change not found' using errcode = 'insufficient_privilege';
 end if;
 if not held.change_previous_recorded and held.original_occurred_at is null and not held.change_actor_recorded then
  raise exception 'Previous attendance record is unknown; cannot infer a deletion' using errcode = 'check_violation';
 end if;
 previous_at := coalesce(held.change_previous_at,held.original_occurred_at);
 if previous_at is null then
  return public.attendance_remove(held.id,'추가 기록 되돌리기');
 end if;
 zone := internal.member_timezone(held.member_id);
 return public.attendance_correct(jsonb_build_array(jsonb_build_object(
  'event_id',held.id,
  'local_date',to_char(previous_at at time zone zone,'YYYY-MM-DD'),
  'local_time',to_char(previous_at at time zone zone,'HH24:MI:SS.US'),
  'location',case when held.change_previous_recorded then held.change_previous_location else held.location end
 )),'이전 기록 되돌리기');
end $$;
