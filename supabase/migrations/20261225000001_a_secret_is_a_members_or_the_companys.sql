alter table public.credential drop constraint credential_secret_is_one_named_persons;

alter table public.credential
  add constraint credential_secret_is_named
  check (kind <> 'secret' or name <> '');

comment on constraint credential_secret_is_named on public.credential is
  'a secret is a value entered for the agent to use and the model never sees; it belongs to one member, or to the company when an administrator keeps it, and its owner tells it from their others by its name';

alter table public.credential drop constraint credential_of_company;
alter table public.credential add constraint credential_of_company unique (company_id, kind, name);
