create table public.task_label_decision (
  task_id uuid primary key references public.task on delete cascade,
  business text,
  type text,
  decided_at timestamptz not null default now()
);

alter table public.task_label_decision enable row level security;

create policy task_label_decision_readable_by_colleague on public.task_label_decision
  for select to authenticated
  using (internal.company_of_task(task_id) = internal.company_of_member(public.my_member()));

create policy task_label_decision_insertable_by_colleague on public.task_label_decision
  for insert to authenticated
  with check (internal.company_of_task(task_id) = internal.company_of_member(public.my_member()));

grant select, insert on public.task_label_decision to authenticated;
grant all on public.task_label_decision to service_role;

create function public.task_label_decision_record(target_task uuid, decided_business text, decided_type text)
returns void
language sql
security invoker
set search_path = ''
as $$
  insert into public.task_label_decision (task_id, business, type)
  values (target_task, decided_business, decided_type)
  on conflict (task_id) do nothing;
$$;

revoke execute on function public.task_label_decision_record(uuid, text, text) from public, anon;
grant execute on function public.task_label_decision_record(uuid, text, text) to authenticated, service_role;

create function public.task_label_examples(per_label integer)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  with chosen_by_people as (
    select task.title, task.created_at,
      case when decision.business is distinct from task.business then task.business end as business,
      case when decision.type is distinct from task.type then task.type end as type
    from public.task
    left join public.task_label_decision as decision on decision.task_id = task.id
    where task.company_id = internal.company_of_member(public.my_member())
      and not task.is_event
  ),
  by_business as (
    select business as label, title,
      row_number() over (partition by business order by created_at desc) as recency
    from chosen_by_people
    where business is not null
  ),
  by_type as (
    select type as label, title,
      row_number() over (partition by type order by created_at desc) as recency
    from chosen_by_people
    where type is not null
  )
  select jsonb_build_object(
    'businesses', coalesce((
      select jsonb_object_agg(label, titles)
      from (select label, jsonb_agg(title order by recency) as titles from by_business where recency <= per_label group by label) as grouped
    ), '{}'::jsonb),
    'types', coalesce((
      select jsonb_object_agg(label, titles)
      from (select label, jsonb_agg(title order by recency) as titles from by_type where recency <= per_label group by label) as grouped
    ), '{}'::jsonb)
  );
$$;

revoke execute on function public.task_label_examples(integer) from public, anon;
grant execute on function public.task_label_examples(integer) to authenticated, service_role;

create or replace function internal.task_labels_renamed(target_company uuid, business_entries jsonb, type_entries jsonb)
returns void
language plpgsql
set search_path = ''
as $$
begin
  update public.task_label_decision as decision
  set business = renamed.name
  from internal.task_label_renames(business_entries) as renamed, public.task
  where task.id = decision.task_id
    and task.company_id = target_company
    and decision.business = renamed.was;

  update public.task_label_decision as decision
  set type = renamed.name
  from internal.task_label_renames(type_entries) as renamed, public.task
  where task.id = decision.task_id
    and task.company_id = target_company
    and decision.type = renamed.was;

  update public.task
  set business = renamed.name
  from internal.task_label_renames(business_entries) as renamed
  where task.company_id = target_company
    and task.business = renamed.was;

  update public.task
  set type = renamed.name
  from internal.task_label_renames(type_entries) as renamed
  where task.company_id = target_company
    and task.type = renamed.was;

  update public.opportunity
  set business = renamed.name
  from internal.task_label_renames(business_entries) as renamed
  where opportunity.company_id = target_company
    and opportunity.business = renamed.was;

  update public.task_invitation
  set businesses = array(
    select coalesce(renamed.name, invited.business)
    from unnest(task_invitation.businesses) with ordinality as invited(business, position)
    left join internal.task_label_renames(business_entries) as renamed
      on renamed.was = invited.business
    group by coalesce(renamed.name, invited.business)
    order by min(invited.position)
  )
  where task_invitation.company_id = target_company
    and task_invitation.businesses && array(
      select renamed.was from internal.task_label_renames(business_entries) as renamed
    );
end;
$$;
