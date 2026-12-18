create function public.my_speech_settings()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(member.preferences -> 'speechSettings', '{}'::jsonb)
  from public.member
  where member.id = public.my_member();
$$;

create function public.speech_settings_set(chosen jsonb)
returns jsonb
language sql
security definer
set search_path = ''
as $$
  update public.member
  set preferences = jsonb_set(member.preferences, '{speechSettings}', coalesce(chosen, '{}'::jsonb))
  where member.id = public.my_member()
  returning member.preferences -> 'speechSettings';
$$;

revoke execute on function public.my_speech_settings() from public, anon;
revoke execute on function public.speech_settings_set(jsonb) from public, anon;
grant execute on function public.my_speech_settings() to authenticated, service_role;
grant execute on function public.speech_settings_set(jsonb) to authenticated, service_role;
