-- Compute internal.attendance_page_states once per attendance_team_page call,
-- add partial indexes for the hot directory/task/calendar/attendance/leave
-- queries, avoid redundant per-member work in leave_accrue_due, and wrap
-- repeated RLS/computed-column identity helpers in InitPlan scalar subqueries.

-- 1. attendance_team_page: materialize internal.attendance_page_states once
-- and derive both companySummary and the requested page from it.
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

  if page_kind = 'teams' then
    with states as materialized (
      select * from internal.attendance_page_states(own_company)
    ), summary as (
      select jsonb_build_object('memberCount', count(*),
          'working', count(*) filter (where state = 'working'),
          'done', count(*) filter (where state = 'done'),
          'away', count(*) filter (where state = 'away'),
          'notStarted', count(*) filter (where state = 'not_started'),
          'needsCheckout', 0) as body
      from states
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
    select (select body from summary),
        (select count(*) from available),
        coalesce((select jsonb_agg(team_cards.card order by team_cards.page_position) from team_cards), '[]'::jsonb)
      into company_summary, team_total, team_rows;
  else
    if selected_team_key is not null and selected_team_key <> 'unassigned' then
      selected_team := selected_team_key::uuid;
      if not exists (select 1 from public.team where id = selected_team and company_id = own_company) then
        raise insufficient_privilege using message = 'the selected team is outside this company';
      end if;
    end if;

    with states as materialized (
      select * from internal.attendance_page_states(own_company)
    ), summary as (
      select jsonb_build_object('memberCount', count(*),
          'working', count(*) filter (where state = 'working'),
          'done', count(*) filter (where state = 'done'),
          'away', count(*) filter (where state = 'away'),
          'notStarted', count(*) filter (where state = 'not_started'),
          'needsCheckout', 0) as body
      from states
    ), matches as materialized (
      select states.* from states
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
    select (select body from summary),
        (select count(*) from matches),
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
      into company_summary, member_total, member_rows;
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

-- 2. Stored work-task column and partial indexes for hot directory, task,
-- calendar, attendance, and leave reads.
-- public.task_is_work(public.task) carries SET search_path = '' so Postgres
-- cannot inline it against a partial index predicate. A stored generated column
-- keeps the function signature intact for existing SQL triggers and functions
-- while letting filtered reads hit the partial indexes directly.
alter table public.task
  add column if not exists is_work boolean
    generated always as (not is_event or organization_id is not null) stored;

comment on column public.task.is_work is
  'matches public.task_is_work(task) as a stored column so partial indexes on work tasks serve filtered reads directly';

create index if not exists member_company_in_record_name_idx
  on public.member (company_id, name)
  where is_in_the_record;

create index if not exists task_company_work_recent_idx
  on public.task (company_id, updated_at desc, id)
  where is_work;

create index if not exists task_company_work_active_parent_idx
  on public.task (company_id, parent_task_id)
  where is_work and status <> 'stopped';

create index if not exists task_company_work_title_created_idx
  on public.task (company_id, title, created_at desc)
  where is_work;

create index if not exists task_company_event_window_idx
  on public.task (company_id, ends_at, starts_at)
  where is_event and status <> 'rejected';

create index if not exists attendance_live_recent_idx
  on public.attendance (occurred_at desc, id desc)
  where deleted_at is null;

create index if not exists leave_approved_window_idx
  on public.leave (starts_at, ends_at)
  where status = 'approved';

-- 3. Leave balance refresh & accrual: record the local day leave_days was last
-- refreshed so leave_accrue_due skips same-day reads in O(1) while catching
-- every leave-year rollover, monthly/annual grant, and mid-year grant expiry.
alter table public.member
  add column if not exists leave_days_refreshed_on date;

create or replace function internal.member_leave_days_refresh(target_member uuid)
returns void
language sql
security definer
set search_path = public
as $$
  update public.member
  set leave_days = computed.fresh,
      leave_days_refreshed_on = computed.today
  from (
    select
      internal.member_leave_remaining(target_member, internal.member_leave_year(target_member)) as fresh,
      coalesce(internal.member_today(target_member), current_date) as today
  ) as computed
  where member.id = target_member
    and (
      member.leave_days is distinct from computed.fresh
      or member.leave_days_refreshed_on is distinct from computed.today
    );
$$;

create or replace function public.leave_accrue_due()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  own_company uuid;
  policy jsonb;
  annual jsonb;
  year_start_month integer;
  year_start_day integer;
  cadence text;
  amount numeric;
  carryover_enabled boolean;
  company_zone text;
  outcomes jsonb;
begin
  own_company := internal.company_of_member(public.my_member());
  if own_company is null then
    raise insufficient_privilege using message = 'only a member of a company accrues its leave';
  end if;

  select company.rules -> 'attendanceLeavePolicy', company.timezone
  into policy, company_zone
  from public.company
  where company.id = own_company;

  if policy is null or policy ->> 'balanceTrackingMode' <> 'managed' then
    perform internal.member_leave_days_refresh(member.id)
    from public.member
    where member.company_id = own_company
      and member.status is distinct from 'withdrawn'
      and member.leave_days is not null;

    return jsonb_build_object(
      'granted', 0,
      'restated', 0,
      'skipped_without_hire_date', '[]'::jsonb
    );
  end if;

  year_start_month := coalesce((policy ->> 'fiscalYearStartMonth')::integer, 1);
  year_start_day := coalesce((policy ->> 'fiscalYearStartDay')::integer, 1);

  select leave_type.value
  into annual
  from jsonb_array_elements(coalesce(policy -> 'leaveTypes', '[]'::jsonb)) as leave_type(value)
  where leave_type.value ->> 'id' = 'annual'
    and (leave_type.value ->> 'isActive')::boolean
    and leave_type.value ->> 'balanceMode' = 'annual'
    and leave_type.value ->> 'grantCadence' in ('annual', 'monthly');

  if annual is null then
    perform internal.member_leave_days_refresh(candidates.id)
    from (
      select
        member.id,
        member.leave_days_refreshed_on,
        coalesce((now() at time zone coalesce(nullif(trim(member.timezone), ''), company_zone))::date, current_date) as today
      from public.member
      where member.company_id = own_company
        and member.status is distinct from 'withdrawn'
    ) as candidates
    where candidates.leave_days_refreshed_on is distinct from candidates.today
      and (
        candidates.leave_days_refreshed_on is null
        or candidates.leave_days_refreshed_on > candidates.today
        or candidates.leave_days_refreshed_on
          < internal.leave_year_opening_on_or_before(candidates.today, year_start_month, year_start_day)
        or exists (
          select 1 from public.leave
          where leave.member_id = candidates.id
            and leave.days >= 0
            and leave.expires_on is not null
            and leave.expires_on >= candidates.leave_days_refreshed_on
            and leave.expires_on < candidates.today
        )
      );

    return jsonb_build_object(
      'granted', 0,
      'restated', 0,
      'skipped_without_hire_date', '[]'::jsonb
    );
  end if;

  cadence := annual ->> 'grantCadence';
  amount := (annual ->> 'grantAmountMilliDays')::numeric / 1000;
  carryover_enabled := coalesce((annual ->> 'carryoverEnabled')::boolean, false);

  with candidates as (
    select
      member.id,
      member.leave_days_refreshed_on,
      coalesce((now() at time zone coalesce(nullif(trim(member.timezone), ''), company_zone))::date, current_date) as today,
      (member.joined_at at time zone coalesce(nullif(trim(member.timezone), ''), company_zone))::date as hired,
      exists (
        select 1 from public.leave
        where leave.member_id = member.id
          and leave.kind = 'annual'
          and leave.status is null
          and leave.origin = 'manual'
      ) as has_manual
    from public.member
    where member.company_id = own_company
      and member.status is distinct from 'withdrawn'
  ), planned as (
    select
      candidates.*,
      internal.leave_year_opening_on_or_before(candidates.today, year_start_month, year_start_day) as leave_year_opening,
      case
        when candidates.has_manual then null
        when cadence = 'monthly' and (candidates.hired is null or candidates.hired > candidates.today) then null
        when cadence = 'monthly' then internal.monthly_opening_on_or_before(candidates.today, extract(day from candidates.hired)::integer)
        else internal.leave_year_opening_on_or_before(candidates.today, year_start_month, year_start_day)
      end as running_opening
    from candidates
  ), classified as (
    select
      planned.id,
      planned.today,
      (
        not planned.has_manual
        and (
          (cadence = 'monthly' and planned.hired is null)
          or (
            planned.running_opening is not null
            and (
              not exists (
                select 1 from public.leave
                where leave.member_id = planned.id
                  and leave.kind = 'annual'
                  and leave.status is null
                  and leave.origin = 'accrual'
                  and leave.granted_on = planned.running_opening
                  and leave.days = amount
              )
              or exists (
                select 1 from public.leave
                where leave.member_id = planned.id
                  and leave.kind = 'annual'
                  and leave.status is null
                  and leave.origin = 'accrual'
                  and (leave.expires_on is null or leave.expires_on >= planned.today)
                  and leave.expires_on is distinct from
                    internal.leave_accrual_expires_on(annual, leave.granted_on, year_start_month, year_start_day)
              )
              or (
                carryover_enabled
                and exists (
                  select 1 from public.leave
                  where leave.member_id = planned.id
                    and leave.kind = 'annual'
                    and leave.status is null
                    and leave.origin = 'accrual'
                    and leave.expires_on is not null
                    and leave.expires_on < planned.today
                    and not exists (
                      select 1 from public.leave as carried_row
                      where carried_row.carried_from_id = leave.id
                    )
                )
              )
            )
          )
        )
      ) as needs_accrual,
      (
        planned.leave_days_refreshed_on is distinct from planned.today
        and (
          planned.leave_days_refreshed_on is null
          or planned.leave_days_refreshed_on > planned.today
          or planned.leave_days_refreshed_on < planned.leave_year_opening
          or exists (
            select 1 from public.leave
            where leave.member_id = planned.id
              and leave.days >= 0
              and leave.expires_on is not null
              and leave.expires_on >= planned.leave_days_refreshed_on
              and leave.expires_on < planned.today
          )
        )
      ) as needs_refresh
    from planned
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'member_id', classified.id,
    'outcome', case
      when classified.needs_accrual then internal.leave_accrue_member(classified.id, classified.today)
      else (select 'refreshed' from internal.member_leave_days_refresh(classified.id))
    end
  )), '[]'::jsonb)
  into outcomes
  from classified
  where classified.needs_accrual or classified.needs_refresh;

  return jsonb_build_object(
    'granted', (select count(*) from jsonb_array_elements(outcomes) as o where o ->> 'outcome' = 'granted'),
    'restated', (select count(*) from jsonb_array_elements(outcomes) as o where o ->> 'outcome' = 'restated'),
    'skipped_without_hire_date', coalesce((
      select jsonb_agg(o ->> 'member_id')
      from jsonb_array_elements(outcomes) as o
      where o ->> 'outcome' = 'skipped:no-hire-date'
    ), '[]'::jsonb)
  );
end;
$$;

-- 4. Wrap repeated zero-arg identity helpers in InitPlan scalar subqueries
-- across task computed columns and core read RLS policies.
create or replace function public.task_deletable(task public.task)
returns boolean
language sql
stable
set search_path = ''
as $$
  select coalesce(
    task.company_id = (select internal.company_of_member((select public.my_member())))
    and (
      (task.is_event and task.is_open_to_company)
      or (select public.is_company_admin())
      or task.requester_id = (select public.my_member())
      or exists (
        select 1
        from public.task_participant
        where task_participant.task_id = task.id
          and task_participant.member_id = (select public.my_member())
      )
    ),
    false
  );
$$;

create or replace function public.task_updatable(task public.task)
returns boolean
language sql
stable
set search_path = ''
as $$
  select coalesce(
    task.company_id = (select internal.company_of_member((select public.my_member())))
    and (
      (task.is_event and task.is_open_to_company)
      or (select public.is_company_admin())
      or task.requester_id = (select public.my_member())
      or exists (
        select 1
        from public.task_participant
        where task_participant.task_id = task.id
          and task_participant.member_id = (select public.my_member())
      )
    ),
    false
  );
$$;

create or replace function public.task_last_day(task public.task)
returns date
language sql
stable
set search_path = ''
as $$
  select case
    when task.ends_at is null then null::date
    else ((case when task.is_whole_day then task.ends_at - interval '1 microsecond' else task.ends_at end)
      at time zone (select company.timezone from public.company where company.id = task.company_id))::date
  end;
$$;

create or replace function internal.my_company_task_ids()
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select task.id
  from public.task
  where task.company_id = (select internal.company_of_member((select public.my_member())));
$$;

alter policy task_readable_by_colleague on public.task
  using (
    company_id = (select internal.company_of_member((select public.my_member())))
    and (
      opportunity_id is null
      or requester_id = (select public.my_member())
      or exists (
        select 1
        from public.task_participant
        where task_participant.task_id = task.id
          and task_participant.member_id = (select public.my_member())
      )
      or exists (
        select 1
        from public.opportunity
        where opportunity.id = task.opportunity_id
      )
    )
  );

alter policy leave_readable_by_colleague on public.leave
  using (
    days < 0
    and internal.company_of_member(member_id) = (select internal.company_of_member((select public.my_member())))
    and (status = 'approved' or member_id = (select public.my_member()) or (select public.is_company_admin()))
  );

alter policy attendance_readable_by_colleague on public.attendance
  using (
    internal.company_of_member(member_id) = (select internal.company_of_member((select public.my_member())))
    and deleted_at is null
  );

alter policy company_readable_by_member on public.company
  using (id = (select internal.company_of_member((select public.my_member()))));

alter policy member_readable_by_colleague on public.member
  using (company_id = (select internal.company_of_member((select public.my_member()))));

alter policy contact_readable_by_colleague on public.contact
  using (company_id = (select internal.company_of_member((select public.my_member()))));

alter policy team_readable_by_colleague on public.team
  using (company_id = (select internal.company_of_member((select public.my_member()))));

alter policy organization_readable_by_colleague on public.organization
  using (company_id = (select internal.company_of_member((select public.my_member()))));

alter policy opportunity_readable_by_its_team on public.opportunity
  using (
    company_id = (select internal.company_of_member((select public.my_member())))
    and internal.opportunity_visible_to_caller(owner_id, created_by)
  );

alter policy credential_readable_by_colleague on public.credential
  using (
    public.is_public_identity_credential(kind)
    and internal.company_of_member(member_id) = (select internal.company_of_member((select public.my_member())))
  );

alter policy credential_readable_by_holder on public.credential
  using (member_id = (select public.my_member()));

alter policy company_metric_readable_by_colleague on public.company_metric
  using (company_id = (select internal.company_of_member((select public.my_member()))));

alter policy company_record_readable_by_colleague on public.company_record
  using (company_id = (select internal.company_of_member((select public.my_member()))));

alter policy company_field_readable_by_colleague on public.company_field
  using (company_id = (select internal.company_of_member((select public.my_member()))));
