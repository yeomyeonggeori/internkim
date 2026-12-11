create or replace function internal.task_label_entry_is_well_formed(entry jsonb)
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
    and (not entry ? 'description' or jsonb_typeof(entry -> 'description') = 'string')
    and (
      not entry ? 'renamedFrom'
      or (jsonb_typeof(entry -> 'renamedFrom') = 'string' and btrim(entry ->> 'renamedFrom') <> '')
    )
    and not exists (
      select 1
      from jsonb_object_keys(entry) as property(key)
      where key not in ('name', 'color', 'description', 'renamedFrom')
    );
$$;
