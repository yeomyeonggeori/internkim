create or replace function public.asset_reader_may_read(object_name text)
returns boolean language plpgsql stable security definer set search_path = ''
as $$
declare
  company uuid := public.asset_company(object_name);
  document public.company_document;
  caller uuid;
begin
  if public.asset_scope(object_name) = 'dataroom' then
    select * into document from public.company_document
      where id = internal.data_room_document_of(object_name) and company_id = company;
    return found and public.data_room_document_readable(document)
      and (object_name is distinct from document.storage_path
        or document.public_since is not null
        or public.data_room_may_read(company, document.category_code, true)
        or coalesce(document.requester_id = public.data_room_member(company), false)
        or internal.data_room_service_file_for_member(document));
  end if;
  caller := public.data_room_member(company);
  if caller is null then return false; end if;
  if public.asset_scope(object_name) = 'person' then return public.asset_uuid(object_name, 3) = caller; end if;
  return exists (select 1 from public.file_reader reader
    where reader.path = object_name
      and (reader.member_id = caller
        or exists (select 1 from public.circle_member membership
          where membership.company_id = company and membership.circle_id = reader.circle_id
            and membership.member_id = caller)
        or num_nonnulls(reader.member_id, reader.circle_id) = 0));
end;
$$;

delete from public.file_reader where expires_at < 'infinity';
alter table public.file_reader drop column expires_at;

drop function public.file_keep(text, text, uuid, boolean);
drop function public.file_copy_of(text, uuid);

create function public.file_copy_of(object_digest text)
returns table (path text, size_bytes bigint)
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not coalesce(public.my_box_holds_the_company(), false) then
    raise insufficient_privilege using message = 'only the computer that holds the company opens its files for others';
  end if;
  return query select kept.path, (stored.metadata ->> 'size')::bigint
    from public.file kept
    join storage.objects stored on stored.bucket_id = 'asset' and stored.name = kept.path
    where kept.company_id = public.my_app_company() and kept.digest = object_digest
      and internal.file_kept_until(stored.name, stored.created_at) > now()
    order by stored.created_at desc
    limit 1;
end;
$$;

comment on function public.file_copy_of(text) is
  'the kept copy of these bytes, for the computer that holds the company to sign an address of once the original let whoever asks read it';

create function public.file_keep(object_path text, object_digest text, is_messenger_attachment boolean default false)
returns table (path text, size_bytes bigint)
language plpgsql security definer set search_path = ''
as $$
declare
  company uuid := public.asset_company(object_path);
begin
  if not coalesce(public.my_box_holds_the_company(), false) or company is distinct from public.my_app_company() then
    raise insufficient_privilege using message = 'only the computer that holds the company keeps its files';
  end if;
  insert into public.file (path, digest) values (object_path, object_digest);
  if is_messenger_attachment or exists (select 1 from public.file_message_name name
    where name.company_id = company and name.digest = object_digest) then
    perform internal.file_admit_a_copy(company, object_digest);
  end if;
  return query select * from public.file_copy_of(object_digest);
end;
$$;

comment on function public.file_keep(text, text, boolean) is
  'called by the computer that holds the company, for an object it stored and whose bytes it hashed; a messenger attachment, or a copy of bytes a live message names, is admitted within the company''s capacity and kept while a message names it, anything else stays seven days';

revoke all on function public.file_keep(text, text, boolean), public.file_copy_of(text) from public, anon;
grant execute on function public.file_keep(text, text, boolean), public.file_copy_of(text) to authenticated;
