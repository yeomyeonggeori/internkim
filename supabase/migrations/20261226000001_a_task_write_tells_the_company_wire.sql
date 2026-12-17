drop trigger task_write_announced on public.task;
drop function public.announce_task_write();

create function public.tell_the_app_tasks_were_written()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  written_companies uuid[];
  app_url text;
  job_secret text;
begin
  select array_agg(distinct company_id) into written_companies from written_tasks;
  if written_companies is null then
    return null;
  end if;
  select decrypted_secret into app_url from vault.decrypted_secrets where name = 'day_digest_app_url';
  select decrypted_secret into job_secret from vault.decrypted_secrets where name = 'scheduled_job_secret';
  if coalesce(app_url, '') = '' or job_secret is null then
    return null;
  end if;
  perform net.http_post(
    url := rtrim(app_url, '/') || '/api/agent/tasks-written',
    headers := jsonb_build_object('Authorization', 'Bearer ' || job_secret, 'Content-Type', 'application/json'),
    body := jsonb_build_object('companyIDs', to_jsonb(written_companies)),
    timeout_milliseconds := 10000
  );
  return null;
end;
$$;

revoke execute on function public.tell_the_app_tasks_were_written() from public, anon, authenticated;

create trigger tasks_inserted_tell_the_app
after insert on public.task
referencing new table as written_tasks
for each statement execute function public.tell_the_app_tasks_were_written();

create trigger tasks_updated_tell_the_app
after update on public.task
referencing new table as written_tasks
for each statement execute function public.tell_the_app_tasks_were_written();

create trigger tasks_deleted_tell_the_app
after delete on public.task
referencing old table as written_tasks
for each statement execute function public.tell_the_app_tasks_were_written();
