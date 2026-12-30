create function internal.tell_the_writer_organization_member_changed()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  subjects text[];
  other_headers jsonb;
begin
  if not exists (
    select 1
    from changed_rows n
    join previous_rows o on o.id = n.id
    where (
      n.name,
      n.email,
      n.status,
      n.is_admin,
      n.job_title,
      n.phone_number,
      n.joined_at,
      n.team_id,
      n.supervisor_id,
      n.profile_image,
      n.messenger,
      n.kind,
      n.is_representative,
      n.departed_on
    ) is distinct from (
      o.name,
      o.email,
      o.status,
      o.is_admin,
      o.job_title,
      o.phone_number,
      o.joined_at,
      o.team_id,
      o.supervisor_id,
      o.profile_image,
      o.messenger,
      o.kind,
      o.is_representative,
      o.departed_on
    )
  ) then
    return null;
  end if;
  subjects := array(
    select distinct subject
    from unnest(string_to_array(coalesce(current_setting('record.changed', true), ''), ',') || 'organization'::text) as subject
    where subject <> ''
    order by subject
  );
  perform set_config('record.changed', array_to_string(subjects, ','), true);
  select coalesce(jsonb_agg(header), '[]'::jsonb) into other_headers
  from jsonb_array_elements(coalesce(nullif(current_setting('response.headers', true), '')::jsonb, '[]'::jsonb)) as header
  where not header ? 'Record-Changed';
  perform set_config(
    'response.headers',
    (other_headers || jsonb_build_array(jsonb_build_object('Record-Changed', array_to_string(subjects, ','))))::text,
    true
  );
  return null;
end;
$$;

revoke all on function internal.tell_the_writer_organization_member_changed() from public, anon, authenticated;

create trigger member_inserted_tell_the_writer
after insert on public.member
referencing new table as changed_rows
for each statement execute function internal.tell_the_writer_the_record_changed('organization');

create trigger member_updated_tell_the_writer
after update on public.member
referencing old table as previous_rows new table as changed_rows
for each statement execute function internal.tell_the_writer_organization_member_changed();

create trigger member_deleted_tell_the_writer
after delete on public.member
referencing old table as changed_rows
for each statement execute function internal.tell_the_writer_the_record_changed('organization');

create trigger team_inserted_tell_the_writer
after insert on public.team
referencing new table as changed_rows
for each statement execute function internal.tell_the_writer_the_record_changed('organization');

create trigger team_updated_tell_the_writer
after update on public.team
referencing new table as changed_rows
for each statement execute function internal.tell_the_writer_the_record_changed('organization');

create trigger team_deleted_tell_the_writer
after delete on public.team
referencing old table as changed_rows
for each statement execute function internal.tell_the_writer_the_record_changed('organization');
