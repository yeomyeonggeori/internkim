alter table public.credential
  add constraint credential_secret_is_one_named_persons
  check (kind <> 'secret' or (member_id is not null and name <> ''));

comment on constraint credential_secret_is_one_named_persons on public.credential is
  'a secret is a value a member entered for the agent to use and the model never sees; it belongs to that one member, who tells it from their others by its name';
