drop trigger tasks_inserted_tell_the_app on public.task;
drop trigger tasks_updated_tell_the_app on public.task;
drop trigger tasks_deleted_tell_the_app on public.task;
drop function public.tell_the_app_tasks_were_written();

create function internal.tell_the_writer_the_record_changed()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  subjects text[];
  other_headers jsonb;
begin
  if not exists (select 1 from changed_rows) then
    return null;
  end if;
  subjects := array(
    select distinct subject
    from unnest(string_to_array(coalesce(current_setting('record.changed', true), ''), ',') || tg_argv[0]) as subject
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

revoke all on function internal.tell_the_writer_the_record_changed() from public, anon, authenticated;

create trigger tasks_inserted_tell_the_writer
after insert on public.task
referencing new table as changed_rows
for each statement execute function internal.tell_the_writer_the_record_changed('task');

create trigger tasks_updated_tell_the_writer
after update on public.task
referencing new table as changed_rows
for each statement execute function internal.tell_the_writer_the_record_changed('task');

create trigger tasks_deleted_tell_the_writer
after delete on public.task
referencing old table as changed_rows
for each statement execute function internal.tell_the_writer_the_record_changed('task');

create function public.task_delete(target_task_id uuid)
returns uuid
language sql
set search_path = ''
as $$
  delete from public.task where id = target_task_id returning id;
$$;

revoke execute on function public.task_delete(uuid) from public, anon;
grant execute on function public.task_delete(uuid) to authenticated;

create function public.task_crm_links_set(
  target_task_id uuid,
  target_organization_id uuid,
  target_opportunity_id uuid,
  target_contact_id uuid
)
returns uuid
language sql
set search_path = ''
as $$
  update public.task
  set organization_id = target_organization_id,
      opportunity_id = target_opportunity_id,
      contact_id = target_contact_id
  where id = target_task_id
  returning id;
$$;

revoke execute on function public.task_crm_links_set(uuid, uuid, uuid, uuid) from public, anon;
grant execute on function public.task_crm_links_set(uuid, uuid, uuid, uuid) to authenticated;

create function internal.tell_the_app_what_the_record_changed(subject text, companies uuid[])
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  app_url text;
  job_secret text;
begin
  if coalesce(cardinality(companies), 0) = 0 then
    return;
  end if;
  select decrypted_secret into app_url from vault.decrypted_secrets where name = 'day_digest_app_url';
  select decrypted_secret into job_secret from vault.decrypted_secrets where name = 'scheduled_job_secret';
  if coalesce(app_url, '') = '' or job_secret is null then
    return;
  end if;
  perform net.http_post(
    url := rtrim(app_url, '/') || '/api/agent/record-changed',
    headers := jsonb_build_object('Authorization', 'Bearer ' || job_secret, 'Content-Type', 'application/json'),
    body := jsonb_build_object('subjects', jsonb_build_array(subject), 'companyIDs', to_jsonb(companies)),
    timeout_milliseconds := 10000
  );
end;
$$;

revoke all on function internal.tell_the_app_what_the_record_changed(text, uuid[]) from public, anon, authenticated;

create or replace function public.advance_tasks_by_their_dates()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  completed uuid[];
  started uuid[];
begin
  with moved as (
    update public.task
    set status = 'completed'
    from public.company
    where company.id = task.company_id
      and public.task_is_work(task)
      and task.is_event
      and task.status in ('planned', 'in_progress')
      and task.ends_at is not null
      and public.task_last_day(task) < (now() at time zone company.timezone)::date
    returning task.company_id
  )
  select array_agg(distinct company_id) into completed from moved;

  with moved as (
    update public.task
    set status = 'in_progress'
    where public.task_is_work(task)
      and task.status = 'planned'
      and task.starts_at <= now()
    returning task.company_id
  )
  select array_agg(distinct company_id) into started from moved;

  perform internal.tell_the_app_what_the_record_changed(
    'task',
    array(select distinct unnest(coalesce(completed, '{}') || coalesce(started, '{}')))
  );
end;
$$;
