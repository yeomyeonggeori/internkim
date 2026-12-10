alter table public.member add column consented_at timestamptz;

create function public.member_consent_get()
returns timestamptz
language sql
stable
security definer
set search_path = ''
as $$
  select member.consented_at
  from public.member
  where member.id = public.my_member();
$$;

create function public.member_consent_add()
returns timestamptz
language sql
security definer
set search_path = ''
as $$
  update public.member
  set consented_at = coalesce(member.consented_at, now())
  where member.id = public.my_member()
  returning member.consented_at;
$$;

revoke execute on function public.member_consent_get() from public, anon;
revoke execute on function public.member_consent_add() from public, anon;

grant execute on function public.member_consent_get() to authenticated, service_role;
grant execute on function public.member_consent_add() to authenticated, service_role;
