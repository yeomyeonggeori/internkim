alter table public.credential
  add column issued_by uuid references public.credential (id) on delete cascade,
  add constraint only_a_personal_access_token_is_issued_by_a_connection
    check (issued_by is null or kind = 'api_key');

create index credential_issued_by on public.credential (issued_by) where issued_by is not null;

comment on column public.credential.issued_by is
  'the connected app a personal access token was made through, by the app itself or by a token it made; disconnecting the app deletes its credential and this one with it, and null is a token the person made themselves';
