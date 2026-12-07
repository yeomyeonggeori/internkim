create table public.company_model_rule (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.company (id) on delete cascade,
  name text not null check (name = btrim(name) and char_length(name) between 1 and 64),
  matcher text not null check (matcher in ('regex', 'jev')),
  pattern text check (char_length(pattern) between 1 and 512),
  description text check (char_length(description) between 1 and 500),
  action text not null check (action in ('mask', 'block', 'log')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint company_model_rule_name_key unique (company_id, name),
  constraint company_model_rule_matcher_shape check (
    (matcher = 'regex' and pattern is not null and description is null and action = 'mask')
    or (matcher = 'jev' and description is not null and pattern is null and action in ('block', 'log'))
  )
);

comment on table public.company_model_rule is
  'what must not reach a model provider: a regex rule names a pattern the host masks as a token before a model call and restores in the answer; a jev rule describes what the decision model looks for at message intake, and either blocks the message or only logs the probability';

alter table public.company_model_rule enable row level security;

create policy company_model_rule_kept_by_admin on public.company_model_rule
  for all to authenticated
  using (company_id = internal.company_of_member(public.my_member()) and public.is_company_admin())
  with check (company_id = internal.company_of_member(public.my_member()) and public.is_company_admin());

grant select, insert, update, delete on public.company_model_rule to authenticated, service_role;
