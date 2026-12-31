create function public.is_a_connected_app()
returns boolean language sql stable set search_path = ''
as $$
  select coalesce(auth.jwt() ->> 'client_id', '') <> '';
$$;

create function public.refuse_a_connected_app()
returns void language plpgsql stable set search_path = ''
as $$
begin
  if public.is_a_connected_app() then
    raise sqlstate 'PT403' using
      message = 'an app the member connected reaches the company through its public API',
      hint = 'the permission the member chose for the app is held there';
  end if;
end;
$$;

comment on function public.refuse_a_connected_app() is
  'PostgREST runs it before every request. A connected app''s token names the member and carries client_id; row level security sees the member alone, and only the public API knows what the member let the app do';

grant execute on function public.is_a_connected_app(), public.refuse_a_connected_app() to anon, authenticated, service_role;

alter role authenticator set pgrst.db_pre_request = 'public.refuse_a_connected_app';
notify pgrst, 'reload config';

create policy asset_closed_to_a_connected_app on storage.objects
  as restrictive for all to authenticated
  using (not (select public.is_a_connected_app()))
  with check (not (select public.is_a_connected_app()));

create policy channel_closed_to_a_connected_app on realtime.messages
  as restrictive for all to authenticated
  using (not (select public.is_a_connected_app()))
  with check (not (select public.is_a_connected_app()));
