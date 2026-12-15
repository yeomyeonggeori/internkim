create or replace function internal.file_kept_until(object_name text, put_at timestamptz)
returns timestamptz language sql stable security definer set search_path = ''
as $$
  select case
    when exists (select 1 from public.file where path = object_name and is_only_copy) then 'infinity'
    when public.asset_scope(object_name) = 'file' then put_at + interval '7 days'
    when public.asset_scope(object_name) = 'person' and public.asset_segment(object_name, 4) = 'upload' then put_at + interval '1 day'
    when public.asset_scope(object_name) = 'person' and public.asset_segment(object_name, 4) = 'transfer' then put_at + interval '7 days'
    else 'infinity'
  end;
$$;

comment on function internal.file_kept_until(text, timestamptz) is
  'the one place that says how long an object stays; an object it does not recognise stays. An upload lasts a day, as long as the resumable upload address Supabase Storage gives it';
