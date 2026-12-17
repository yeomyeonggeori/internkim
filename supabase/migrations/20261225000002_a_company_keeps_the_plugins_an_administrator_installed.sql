create table public.company_plugin (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.company (id) on delete cascade,
  name text not null check (name = btrim(name) and char_length(name) between 1 and 64),
  version text check (char_length(version) between 1 and 64),
  repository text not null check (char_length(repository) between 1 and 512),
  commit text not null check (commit ~ '^[0-9a-f]{40}([0-9a-f]{24})?$'),
  path text not null default '' check (path = btrim(path, '/') and char_length(path) <= 512),
  servers jsonb not null default '[]' check (jsonb_typeof(servers) = 'array'),
  accepted_tools jsonb not null default '[]' check (jsonb_typeof(accepted_tools) = 'array'),
  skills jsonb not null default '[]' check (jsonb_typeof(skills) = 'array'),
  installed_by uuid references public.member (id) on delete set null,
  installed_at timestamptz not null default now(),
  constraint company_plugin_name_key unique (company_id, name)
);

comment on table public.company_plugin is
  'a plugin an administrator installed from a repository at one commit: the external servers it reaches, the tools accepted from them with the descriptor generated for each and the schema it was copied from, and its skills';
comment on column public.company_plugin.commit is
  'the full commit hash the plugin was read at, so the record names exactly what was reviewed';
comment on column public.company_plugin.path is
  'the directory inside the repository that holds the plugin, empty for its root; a marketplace repository keeps several';

alter table public.company_plugin enable row level security;

create policy company_plugin_read_by_members on public.company_plugin
  for select to authenticated
  using (company_id = internal.company_of_member(public.my_member()));

create policy company_plugin_installed_by_admin on public.company_plugin
  for insert to authenticated
  with check (
    company_id = internal.company_of_member(public.my_member())
    and public.is_company_admin()
    and installed_by = public.my_member()
  );

create policy company_plugin_reinstalled_by_admin on public.company_plugin
  for update to authenticated
  using (company_id = internal.company_of_member(public.my_member()) and public.is_company_admin())
  with check (
    company_id = internal.company_of_member(public.my_member())
    and public.is_company_admin()
    and installed_by = public.my_member()
  );

create policy company_plugin_removed_by_admin on public.company_plugin
  for delete to authenticated
  using (company_id = internal.company_of_member(public.my_member()) and public.is_company_admin());

grant select, insert, update, delete on public.company_plugin to authenticated, service_role;
