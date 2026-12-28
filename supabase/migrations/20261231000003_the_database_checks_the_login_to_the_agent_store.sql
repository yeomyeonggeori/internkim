create table internal.agent_store_login (
  token_digest bytea primary key,
  box_key text not null references public.box(public_key) on delete cascade,
  expires_at timestamptz not null
);

create index on internal.agent_store_login (box_key);
create index on internal.agent_store_login (expires_at);
alter table internal.agent_store_login enable row level security;

comment on table internal.agent_store_login is
  'the logins of company computers that opened the agent store. A login is the session the computer already holds, kept as its digest beside the box it names, and it ends when the session does or the box is let go';

create function public.open_agent_store()
returns timestamptz
language plpgsql
security definer
set search_path = ''
as $$
declare
  presented text := substring(current_setting('request.headers', true)::jsonb ->> 'authorization' from '(?i)^bearer (.+)$');
  ends_at timestamptz := to_timestamp((auth.jwt() ->> 'exp')::bigint);
begin
  if presented is null or public.my_box_holds_the_company() is not true then
    raise exception 'only the computer that holds a company opens its agent store' using errcode = '42501';
  end if;
  delete from internal.agent_store_login where expires_at <= now();
  insert into internal.agent_store_login (token_digest, box_key, expires_at)
  values (sha256(convert_to(presented, 'utf8')), auth.jwt() -> 'app_metadata' ->> 'fleet_id', ends_at)
  on conflict (token_digest) do nothing;
  return ends_at;
end;
$$;

revoke all on function public.open_agent_store() from public, anon;
grant execute on function public.open_agent_store() to authenticated;

comment on function public.open_agent_store() is
  'lets the session this request carries reach the agent store until it ends. The API has verified the session before this runs, and only the box that holds its company is let in';

create or replace function agent_store.company() returns uuid
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  company uuid;
begin
  select connected.company_id into company
  from internal.agent_store_login as opened
  join public.box as connected on connected.public_key = opened.box_key
  where opened.token_digest = sha256(convert_to(current_setting('agent_store.login', true), 'utf8'))
    and opened.expires_at > now()
    and internal.box_holds_the_company(connected);
  if company is null then
    raise exception 'the agent store was not opened with this login' using
      errcode = '28000',
      hint = 'call public.open_agent_store() with the session of the computer that holds the company';
  end if;
  return company;
end;
$$;

comment on function agent_store.company() is
  'the company whose computer opened the agent store with the login in agent_store.login. Any other login, an ended one or none raises, so a query never mistakes a refused login for an empty store';
