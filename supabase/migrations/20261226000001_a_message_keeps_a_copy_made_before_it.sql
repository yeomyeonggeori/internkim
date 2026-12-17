create function internal.file_admit_a_copy(company uuid, admitted_digest text)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  newest text;
begin
  if exists (select 1 from public.file kept
    join storage.objects stored on stored.bucket_id = 'asset' and stored.name = kept.path
    where kept.company_id = company and kept.digest = admitted_digest and kept.fits_the_capacity) then
    return;
  end if;
  select kept.path into newest from public.file kept
    join storage.objects stored on stored.bucket_id = 'asset' and stored.name = kept.path
    where kept.company_id = company and kept.digest = admitted_digest
      and internal.file_kept_until(stored.name, stored.created_at) > now()
    order by stored.created_at desc
    limit 1;
  if newest is null or not internal.file_fits(company, newest) then return; end if;
  update public.file set fits_the_capacity = true, kept_at = now() where path = newest;
end;
$$;

comment on function internal.file_admit_a_copy(uuid, text) is
  'admits the newest stored copy of these bytes within the company''s capacity, unless a copy of them is admitted already; whichever way the copy was made, a message naming its bytes then keeps it';

create or replace function public.file_keep(object_path text, object_digest text, reader uuid default null, is_messenger_attachment boolean default false)
returns table (path text, size_bytes bigint)
language plpgsql security definer set search_path = ''
as $$
declare
  company uuid := public.asset_company(object_path);
begin
  if not public.my_box_holds_the_company() or company is distinct from public.my_app_company() then
    raise insufficient_privilege using message = 'only the computer that holds the company keeps its files';
  end if;
  insert into public.file (path, digest) values (object_path, object_digest);
  if is_messenger_attachment or exists (select 1 from public.file_message_name name
    where name.company_id = company and name.digest = object_digest) then
    perform internal.file_admit_a_copy(company, object_digest);
  end if;
  return query select * from public.file_copy_of(object_digest, reader);
end;
$$;

create or replace function public.file_message_names(conversation text, message text, named_digests text[])
returns void language plpgsql security definer set search_path = ''
as $$
declare
  company uuid := public.my_app_company();
  named text;
begin
  if not coalesce(public.my_box_holds_the_company(), false) then
    raise insufficient_privilege using message = 'only the computer that holds the company says what its messages name';
  end if;
  delete from public.file_message_name name
    where name.company_id = company and name.message_id = message
      and name.digest <> all(coalesce(named_digests, '{}'));
  for named in
    select distinct candidate from unnest(coalesce(named_digests, '{}')) candidate where candidate ~ '^[0-9a-f]{64}$'
  loop
    insert into public.file_message_name (company_id, digest, message_id, conversation_id)
      values (company, named, message, conversation)
      on conflict do nothing;
    perform internal.file_admit_a_copy(company, named);
  end loop;
end;
$$;

comment on function public.file_keep(text, text, uuid, boolean) is
  'called by the computer that holds the company, for an object it stored and whose bytes it hashed; a messenger attachment, or a copy of bytes a live message names, is admitted within the company''s capacity and kept while a message names it, anything else stays seven days. Naming a reader opens it as file_copy_of does';

comment on function public.file_message_names(text, text, text[]) is
  'called by the computer that holds the company with the files a message names once it was posted, edited or deleted, a deleted one naming none; a copy of those bytes made before the message, such as a seven-day one, is admitted then, and a kept file no message names any more is a seven-day copy again';

select internal.file_admit_a_copy(named.company_id, named.digest)
  from (select distinct name.company_id, name.digest from public.file_message_name name) named;

revoke all on function internal.file_admit_a_copy(uuid, text) from public, anon, authenticated;
