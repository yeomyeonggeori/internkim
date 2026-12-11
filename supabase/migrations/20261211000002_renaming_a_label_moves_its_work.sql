create function internal.task_label_entry_is_well_formed(entry jsonb)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select jsonb_typeof(entry) = 'object'
    and entry ? 'name'
    and jsonb_typeof(entry -> 'name') = 'string'
    and btrim(entry ->> 'name') <> ''
    and (not entry ? 'color' or jsonb_typeof(entry -> 'color') = 'string')
    and (
      not entry ? 'renamedFrom'
      or (jsonb_typeof(entry -> 'renamedFrom') = 'string' and btrim(entry ->> 'renamedFrom') <> '')
    )
    and not exists (
      select 1
      from jsonb_object_keys(entry) as property(key)
      where key not in ('name', 'color', 'renamedFrom')
    );
$$;

create function internal.task_label_renames(entries jsonb)
returns table (was text, name text)
language sql
immutable
set search_path = ''
as $$
  select item.value ->> 'renamedFrom', item.value ->> 'name'
  from jsonb_array_elements(coalesce(entries, '[]'::jsonb)) as item(value)
  where item.value ? 'renamedFrom'
    and item.value ->> 'renamedFrom' <> item.value ->> 'name';
$$;

create function internal.task_label_renames_are_sound(current_entries jsonb, target_entries jsonb)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select not exists (
    select 1
    from internal.task_label_renames(target_entries) as renamed
    where not exists (
        select 1
        from jsonb_array_elements(coalesce(current_entries, '[]'::jsonb)) as item(value)
        where item.value ->> 'name' = renamed.was
      )
      or exists (
        select 1
        from jsonb_array_elements(target_entries) as item(value)
        where item.value ->> 'name' = renamed.was
      )
  ) and not exists (
    select renamed.was
    from internal.task_label_renames(target_entries) as renamed
    group by renamed.was
    having count(*) > 1
  );
$$;

create function internal.task_labels_as_stored(entries jsonb)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select coalesce(jsonb_agg(item.value - 'renamedFrom' order by item.position), '[]'::jsonb)
  from jsonb_array_elements(entries) with ordinality as item(value, position);
$$;

create function internal.task_labels_renamed(target_company uuid, business_entries jsonb, type_entries jsonb)
returns void
language plpgsql
set search_path = ''
as $$
begin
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

revoke execute on function internal.task_labels_renamed(uuid, jsonb, jsonb) from public, anon, authenticated;
revoke execute on function internal.task_label_entry_is_well_formed(jsonb) from public, anon, authenticated;
revoke execute on function internal.task_label_renames(jsonb) from public, anon, authenticated;
revoke execute on function internal.task_label_renames_are_sound(jsonb, jsonb) from public, anon, authenticated;
revoke execute on function internal.task_labels_as_stored(jsonb) from public, anon, authenticated;

create or replace function public.task_vocabulary_save(target_vocabulary jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_company uuid;
  actor_admin boolean;
  current_vocabulary jsonb;
  stored_vocabulary jsonb;
begin
  select company_id, is_admin
  into actor_company, actor_admin
  from public.member
  where user_id = auth.uid()
    and status = 'active';

  if actor_company is null or not coalesce(actor_admin, false) then
    raise insufficient_privilege using
      message = 'only an active company admin can save task definitions';
  end if;

  select task_vocabulary
  into current_vocabulary
  from public.company
  where id = actor_company
  for update;

  if target_vocabulary is null
    or jsonb_typeof(target_vocabulary) <> 'object'
    or not target_vocabulary ?& array['businesses', 'types']
    or exists (
      select 1
      from jsonb_object_keys(target_vocabulary) as top_level(key)
      where key not in ('businesses', 'types', 'etcBusinessColor', 'etcTypeColor')
    )
    or jsonb_typeof(target_vocabulary -> 'businesses') <> 'array'
    or jsonb_typeof(target_vocabulary -> 'types') <> 'array'
    or (
      target_vocabulary ? 'etcBusinessColor'
      and (
        jsonb_typeof(target_vocabulary -> 'etcBusinessColor') <> 'string'
        or btrim(target_vocabulary ->> 'etcBusinessColor') = ''
      )
    )
    or (
      target_vocabulary ? 'etcTypeColor'
      and (
        jsonb_typeof(target_vocabulary -> 'etcTypeColor') <> 'string'
        or btrim(target_vocabulary ->> 'etcTypeColor') = ''
      )
    )
  then
    raise invalid_parameter_value using
      message = 'task vocabulary must contain businesses and types arrays, and optional etc color strings';
  end if;

  if exists (
    select 1
    from jsonb_array_elements(target_vocabulary -> 'businesses') as item(value)
    where not internal.task_label_entry_is_well_formed(value)
  ) or exists (
    select value ->> 'name'
    from jsonb_array_elements(target_vocabulary -> 'businesses') as item(value)
    group by value ->> 'name'
    having count(*) > 1
  ) then
    raise invalid_parameter_value using
      message = 'businesses must have unique non-empty name values';
  end if;

  if exists (
    select 1
    from jsonb_array_elements(target_vocabulary -> 'types') as item(value)
    where not internal.task_label_entry_is_well_formed(value)
  ) or exists (
    select value ->> 'name'
    from jsonb_array_elements(target_vocabulary -> 'types') as item(value)
    group by value ->> 'name'
    having count(*) > 1
  ) then
    raise invalid_parameter_value using
      message = 'types must have unique non-empty name values';
  end if;

  if not internal.task_label_renames_are_sound(current_vocabulary -> 'businesses', target_vocabulary -> 'businesses') then
    raise invalid_parameter_value using
      message = 'a business is renamed from one the company files work under, at most once, and its old name does not stay on the list';
  end if;

  if not internal.task_label_renames_are_sound(current_vocabulary -> 'types', target_vocabulary -> 'types') then
    raise invalid_parameter_value using
      message = 'a type is renamed from one the company files work under, at most once, and its old name does not stay on the list';
  end if;

  perform internal.task_labels_renamed(actor_company, target_vocabulary -> 'businesses', target_vocabulary -> 'types');

  stored_vocabulary := target_vocabulary
    || jsonb_build_object(
      'businesses', internal.task_labels_as_stored(target_vocabulary -> 'businesses'),
      'types', internal.task_labels_as_stored(target_vocabulary -> 'types')
    );

  if exists (
    select 1
    from public.task
    where company_id = actor_company
      and business is not null
      and not exists (
        select 1
        from jsonb_array_elements(stored_vocabulary -> 'businesses') as item(value)
        where value ->> 'name' = task.business
      )
  ) or exists (
    select 1
    from public.opportunity
    where company_id = actor_company
      and business is not null
      and not exists (
        select 1
        from jsonb_array_elements(stored_vocabulary -> 'businesses') as item(value)
        where value ->> 'name' = opportunity.business
      )
  ) then
    raise dependent_objects_still_exist using
      message = 'a business still used by a task or opportunity cannot be deleted';
  end if;

  if exists (
    select 1
    from public.task
    where company_id = actor_company
      and type is not null
      and not exists (
        select 1
        from jsonb_array_elements(stored_vocabulary -> 'types') as item(value)
        where value ->> 'name' = task.type
      )
  ) then
    raise dependent_objects_still_exist using
      message = 'a type still used by a task cannot be deleted';
  end if;

  update public.company
  set task_vocabulary = stored_vocabulary
  where id = actor_company;

  return stored_vocabulary;
end;
$$;
