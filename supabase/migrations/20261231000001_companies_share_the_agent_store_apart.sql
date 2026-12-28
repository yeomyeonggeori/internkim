create extension if not exists citext with schema extensions;
create extension if not exists pg_trgm with schema extensions;

create schema agent_store;
revoke all on schema agent_store from public;

create role agent_store_writer nologin noinherit;
alter role agent_store_writer set search_path = agent_store, extensions;
grant agent_store_writer to postgres with inherit false, set true;
grant usage on schema agent_store, extensions to agent_store_writer;

create function agent_store.company() returns uuid
language sql stable
set search_path = ''
as $$ select nullif(current_setting('agent_store.company', true), '')::uuid $$;

comment on function agent_store.company() is
  'the company a connection to the agent store speaks for, named in agent_store.company when it connects. Null reads nothing and writes nothing';

revoke all on function agent_store.company() from public;
grant execute on function agent_store.company() to agent_store_writer;

create table agent_store.schema_migration (
  file_name text primary key,
  applied_at timestamptz not null default now()
);

alter table agent_store.schema_migration enable row level security;
create policy "every company runs on the same tables" on agent_store.schema_migration
  for select to agent_store_writer using (true);
grant select on agent_store.schema_migration to agent_store_writer;

create function internal.keep_companies_apart_in_the_agent_store() returns void
language plpgsql
set search_path = ''
as $$
declare
  kept regclass;
  distinguished record;
begin
  for kept in
    select class.oid from pg_catalog.pg_class class
    where class.relnamespace = 'agent_store'::regnamespace
      and class.relkind = 'r'
      and class.relname <> 'schema_migration'
      and not exists (
        select 1 from pg_catalog.pg_policy policy where policy.polrelid = class.oid
      )
    order by class.relname
  loop
    execute format(
      'alter table %s add column company_id uuid not null default agent_store.company() references public.company(id) on delete cascade',
      kept
    );
    execute format('create index on %s (company_id)', kept);
    for distinguished in
      select quote_ident(claimed.conname) as name, string_agg(quote_ident(attribute.attname), ', ' order by position) as columns
      from pg_catalog.pg_constraint claimed
      cross join unnest(claimed.conkey) with ordinality as part(number, position)
      join pg_catalog.pg_attribute attribute on attribute.attrelid = claimed.conrelid and attribute.attnum = part.number
      where claimed.conrelid = kept and claimed.contype = 'u'
      group by claimed.conname
    loop
      execute format(
        'alter table %s drop constraint %s, add constraint %s unique (company_id, %s)',
        kept, distinguished.name, distinguished.name, distinguished.columns
      );
    end loop;
    execute format('alter table %s enable row level security', kept);
    execute format(
      'create policy "a company reaches only its own rows" on %s for all to agent_store_writer using (company_id = (select agent_store.company())) with check (company_id = (select agent_store.company()))',
      kept
    );
    execute format('grant select, insert, update, delete on %s to agent_store_writer', kept);
  end loop;
end;
$$;

comment on function internal.keep_companies_apart_in_the_agent_store() is
  'gives every table blueclaw keeps in the agent store its company and the policy that hides other companies. Each migration that carries blueclaw tables ends by calling it';

revoke all on function internal.keep_companies_apart_in_the_agent_store() from public, anon, authenticated;
