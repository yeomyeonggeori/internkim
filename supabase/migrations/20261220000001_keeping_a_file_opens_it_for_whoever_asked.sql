drop function public.file_keep(text, text);

create function public.file_keep(object_path text, object_digest text, reader uuid default null)
returns table (path text, size_bytes bigint)
language plpgsql security definer set search_path = ''
as $$
begin
  if not public.my_box_holds_the_company()
    or public.asset_company(object_path) is distinct from public.my_app_company() then
    raise insufficient_privilege using message = 'only the computer that holds the company keeps its files';
  end if;
  insert into public.file (path, digest) values (object_path, object_digest);
  return query select * from public.file_copy_of(object_digest, reader);
end;
$$;

comment on function public.file_keep(text, text, uuid) is
  'called by the computer that holds the company, for an object it stored and whose bytes it hashed; naming a reader opens it as file_copy_of does';

revoke all on function public.file_keep(text, text, uuid) from public, anon;
grant execute on function public.file_keep(text, text, uuid) to authenticated;
