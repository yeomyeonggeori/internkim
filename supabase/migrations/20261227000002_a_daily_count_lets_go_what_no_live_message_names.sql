create function public.file_messages_name_exactly(named_digests text[])
returns table (released integer, named integer)
language plpgsql security definer set search_path = ''
as $$
declare
  company uuid := public.my_app_company();
  live_digest text;
begin
  if not coalesce(public.my_box_holds_the_company(), false) then
    raise insufficient_privilege using message = 'only the computer that holds the company says what its messages name';
  end if;
  if named_digests is null or exists (select 1 from unnest(named_digests) candidate
    where candidate is null or candidate !~ '^[0-9a-f]{64}$') then
    raise invalid_parameter_value using message = 'a count of what live messages name carries every digest they name and nothing else';
  end if;
  with gone as (
    delete from public.file_message_name name
      where name.company_id = company and name.named_at < now() - interval '10 minutes'
        and name.digest not in (select unnest(named_digests))
      returning name.digest
  )
  select count(distinct gone.digest)::integer into released from gone;
  named := 0;
  for live_digest in select distinct candidate from unnest(named_digests) candidate loop
    if not exists (select 1 from public.file_message_name name where name.company_id = company and name.digest = live_digest) then
      insert into public.file_message_name (company_id, digest) values (company, live_digest);
      named := named + 1;
    end if;
    perform internal.file_admit_a_copy(company, live_digest);
  end loop;
  return next;
end;
$$;

comment on function public.file_messages_name_exactly(text[]) is
  'called once a day by the computer that holds the company with every attachment digest its live messages name, read whole from the messenger: bytes no live message names any more are let go, except those named in the last ten minutes, and bytes a message names that the record missed are named';

comment on table public.file_message_name is
  'which live messenger message names the bytes of a file, by their digest, as the company computer heard it; a null message marks bytes the daily count of live messages found named, or a file kept before messages were named, and the daily count lets it go once no live message names those bytes';

revoke all on function public.file_messages_name_exactly(text[]) from public, anon;
grant execute on function public.file_messages_name_exactly(text[]) to authenticated;
