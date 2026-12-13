create table public.file (
  path text primary key,
  company_id uuid not null generated always as (public.asset_company(path)) stored
    references public.company (id) on delete cascade,
  digest text not null check (digest ~ '^[0-9a-f]{64}$'),
  is_only_copy boolean not null default false,
  created_at timestamptz not null default now(),
  constraint file_sits_in_the_file_folder check (path ~ '^[0-9a-f-]{36}/file/[0-9a-f-]{36}$')
);

create index file_of_a_digest on public.file (company_id, digest);

comment on table public.file is
  'a stored object somebody other than its uploader may read; is_only_copy says the bytes exist nowhere else';

create table public.file_reader (
  path text not null references public.file (path) on delete cascade,
  company_id uuid not null generated always as (public.asset_company(path)) stored,
  circle_id text,
  member_id uuid references public.member (id) on delete cascade,
  expires_at timestamptz not null default 'infinity',
  constraint file_reader_is_one_reader check (num_nonnulls(circle_id, member_id) <= 1),
  constraint file_reader_is_named_once unique nulls not distinct (path, circle_id, member_id),
  foreign key (company_id, circle_id) references public.circle (company_id, id) on delete cascade
);

create index file_reader_of_a_member on public.file_reader (member_id);

comment on table public.file_reader is
  'who reads a file: a member, a circle, or the whole company when neither is named';

alter table public.file enable row level security;
alter table public.file_reader enable row level security;
revoke all on public.file, public.file_reader from anon, authenticated;
grant select, insert, update, delete on public.file, public.file_reader to service_role;

create or replace function public.asset_scope(object_name text)
returns text language sql immutable set search_path = public
as $$
  select case public.asset_segment(object_name, 2)
    when 'file' then 'file'
    when 'person' then 'person'
    when 'dataroom' then 'dataroom'
  end;
$$;

create function internal.file_kept_until(object_name text, put_at timestamptz)
returns timestamptz language sql stable security definer set search_path = ''
as $$
  select case
    when exists (select 1 from public.file where path = object_name and is_only_copy) then 'infinity'
    when public.asset_scope(object_name) = 'file' then put_at + interval '7 days'
    when public.asset_scope(object_name) = 'person'
      and public.asset_segment(object_name, 4) in ('transfer', 'upload') then put_at + interval '7 days'
    else 'infinity'
  end;
$$;

comment on function internal.file_kept_until(text, timestamptz) is
  'the one place that says how long an object stays; an object it does not recognise stays';

create function internal.file_names_an_object_that_stays()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' and not new.is_only_copy then return new; end if;
  if not exists (select 1 from storage.objects stored
    where stored.bucket_id = 'asset' and stored.name = new.path
      and internal.file_kept_until(stored.name, stored.created_at) > now()) then
    raise no_data_found using message = format('nothing that stays is stored at %s', new.path);
  end if;
  return new;
end;
$$;

create trigger file_names_an_object_that_stays
  before insert or update on public.file
  for each row execute function internal.file_names_an_object_that_stays();

create function public.file_keep(object_path text, object_digest text)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  if not public.my_box_holds_the_company()
    or public.asset_company(object_path) is distinct from public.my_app_company() then
    raise insufficient_privilege using message = 'only the computer that holds the company keeps its files';
  end if;
  insert into public.file (path, digest) values (object_path, object_digest);
end;
$$;

comment on function public.file_keep(text, text) is
  'called by the computer that holds the company, for an object it stored and whose bytes it hashed';

create function public.file_copy_of(object_digest text, reader uuid default null)
returns table (path text, size_bytes bigint)
language plpgsql security definer set search_path = ''
as $$
declare
  company uuid := public.my_app_company();
begin
  if not public.my_box_holds_the_company() then
    raise insufficient_privilege using message = 'only the computer that holds the company opens its files for others';
  end if;
  if reader is not null and not exists (select 1 from public.member where id = reader and company_id = company) then
    raise insufficient_privilege using message = 'a file is opened for a member of the company';
  end if;
  select kept.path, (stored.metadata ->> 'size')::bigint into path, size_bytes
    from public.file kept
    join storage.objects stored on stored.bucket_id = 'asset' and stored.name = kept.path
    where kept.company_id = company and kept.digest = object_digest
      and internal.file_kept_until(stored.name, stored.created_at) > now()
    order by stored.created_at desc
    limit 1;
  if not found then return; end if;
  if reader is not null then
    insert into public.file_reader (path, member_id, expires_at)
      values (file_copy_of.path, reader, now() + interval '10 minutes')
      on conflict on constraint file_reader_is_named_once
      do update set expires_at = greatest(file_reader.expires_at, excluded.expires_at);
  end if;
  return next;
end;
$$;

comment on function public.file_copy_of(text, uuid) is
  'the kept copy of these bytes; naming a reader lets that member open it for ten minutes, so the caller asks the original first';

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
    where reader.path = object_name and reader.expires_at > now()
      and (reader.member_id = caller
        or exists (select 1 from public.circle_member membership
          where membership.company_id = company and membership.circle_id = reader.circle_id
            and membership.member_id = caller)
        or num_nonnulls(reader.member_id, reader.circle_id) = 0));
end;
$$;

drop policy asset_company_picture_written_by_an_admin on storage.objects;

drop trigger company_abandons_its_profile_image on public.company;
drop trigger member_abandons_its_profile_image on public.member;
drop trigger contact_abandons_its_profile_image on public.contact;
drop function public.abandon_the_profile_image();
drop table public.abandoned_asset;

alter table public.company drop constraint company_profile_image_is_its_own_shared_asset;
alter table public.member drop constraint member_profile_image_is_its_companys_shared_asset;
alter table public.contact drop constraint contact_profile_image_is_its_companys_shared_asset;

alter table public.company
  add constraint company_profile_image_is_a_file foreign key (profile_image) references public.file (path) not valid;
alter table public.member
  add constraint member_profile_image_is_a_file foreign key (profile_image) references public.file (path) not valid;
alter table public.contact
  add constraint contact_profile_image_is_a_file foreign key (profile_image) references public.file (path) not valid;

create function internal.profile_image_is_the_companys()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
  shown text := case when tg_op <> 'DELETE' then new.profile_image end;
  replaced text := case when tg_op <> 'INSERT' then old.profile_image end;
  company uuid := case when tg_op = 'DELETE' then null
    when tg_table_name = 'company' then (to_jsonb(new) ->> 'id')::uuid
    else (to_jsonb(new) ->> 'company_id')::uuid end;
begin
  if shown is not distinct from replaced then return coalesce(new, old); end if;
  if shown is not null then
    if public.asset_company(shown) is distinct from company then
      raise exception 'a picture is a file of the same company, not %', shown using errcode = '22023';
    end if;
    if exists (select 1 from public.file_reader where path = shown) then
      raise exception 'a picture is a file kept for it, and somebody already reads %', shown using errcode = '22023';
    end if;
    update public.file set is_only_copy = true where path = shown;
    insert into public.file_reader (path) values (shown);
  end if;
  if replaced is not null then
    update public.file set is_only_copy = false where path = replaced;
    delete from public.file_reader where path = replaced;
  end if;
  return coalesce(new, old);
end;
$$;

create trigger company_profile_image_is_the_companys
  after insert or update of profile_image or delete on public.company
  for each row execute function internal.profile_image_is_the_companys();
create trigger member_profile_image_is_the_companys
  after insert or update of profile_image or delete on public.member
  for each row execute function internal.profile_image_is_the_companys();
create trigger contact_profile_image_is_the_companys
  after insert or update of profile_image or delete on public.contact
  for each row execute function internal.profile_image_is_the_companys();

create or replace function public.member_picture_keep(picture_path text)
returns boolean language plpgsql security definer set search_path = ''
as $$
declare
  own uuid := public.my_member();
begin
  if own is null then
    raise insufficient_privilege using message = 'a kept picture belongs to someone who is signed in';
  end if;
  update public.member set profile_image = picture_path
    where id = own and profile_image is distinct from picture_path;
  return found;
end;
$$;

drop function public.expired_transfer_copies(integer);
drop function public.asset_is_transfer_copy(text);

create function public.files_past_their_time()
returns setof text language plpgsql security definer set search_path = ''
as $$
begin
  delete from public.file kept
    where not kept.is_only_copy
      and not exists (select 1 from storage.objects stored where stored.bucket_id = 'asset' and stored.name = kept.path);
  return query select stored.name from storage.objects stored
    where stored.bucket_id = 'asset'
      and internal.file_kept_until(stored.name, stored.created_at) < now() - interval '1 hour'
    order by stored.created_at
    limit 1000;
end;
$$;

comment on function public.files_past_their_time() is
  'the objects let-files-go removes: an hour behind file_kept_until, so an address signed at the last moment still opens';

create function public.let_files_go()
returns void language plpgsql security definer set search_path = ''
as $$
declare
  project_url text;
  job_secret text;
begin
  select decrypted_secret into project_url from vault.decrypted_secrets where name = 'project_url';
  select decrypted_secret into job_secret from vault.decrypted_secrets where name = 'scheduled_job_secret';
  if coalesce(project_url, '') = '' or job_secret is null then
    raise notice 'no file past its time is let go: project_url or scheduled_job_secret is unset';
    return;
  end if;
  perform net.http_post(
    url := rtrim(project_url, '/') || '/functions/v1/let-files-go',
    headers := jsonb_build_object('Authorization', 'Bearer ' || job_secret, 'Content-Type', 'application/json'),
    body := '{}'::jsonb,
    timeout_milliseconds := 30000
  );
end;
$$;

select cron.schedule('let-files-go', '23 * * * *', 'select public.let_files_go()');

revoke all on function internal.file_kept_until(text, timestamptz), internal.file_names_an_object_that_stays(),
  internal.profile_image_is_the_companys() from public, anon, authenticated;
revoke all on function public.let_files_go(), public.files_past_their_time() from public, anon, authenticated;
grant execute on function public.files_past_their_time() to service_role;
revoke all on function public.file_keep(text, text), public.file_copy_of(text, uuid) from public, anon;
grant execute on function public.file_keep(text, text), public.file_copy_of(text, uuid) to authenticated;
