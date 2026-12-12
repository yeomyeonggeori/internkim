create table public.sent_email (
  id uuid primary key default gen_random_uuid(),
  member_id uuid not null references public.member on delete cascade,
  message_id text not null,
  sender text not null,
  to_addresses text[] not null,
  cc_addresses text[] not null default '{}',
  bcc_addresses text[] not null default '{}',
  reply_to_addresses text[] not null default '{}',
  subject text not null,
  tags jsonb not null default '[]' check (jsonb_typeof(tags) = 'array'),
  created_at timestamptz not null default now()
);

create index sent_email_member on public.sent_email (member_id);

alter table public.sent_email enable row level security;

create policy sent_email_read_by_its_sender on public.sent_email
  for select to authenticated
  using (member_id = (select public.my_member()));

create policy sent_email_recorded_by_its_sender on public.sent_email
  for insert to authenticated
  with check (member_id = (select public.my_member()));

revoke all on public.sent_email from anon;
grant select, insert on public.sent_email to authenticated;
grant all on public.sent_email to service_role;

create table public.email_idempotency_key (
  member_id uuid not null references public.member on delete cascade,
  key text not null check (char_length(key) between 1 and 256),
  request_digest text not null,
  response jsonb,
  created_at timestamptz not null default now(),
  primary key (member_id, key)
);

alter table public.email_idempotency_key enable row level security;

create policy email_idempotency_key_kept_by_its_member on public.email_idempotency_key
  for all to authenticated
  using (member_id = (select public.my_member()))
  with check (member_id = (select public.my_member()));

revoke all on public.email_idempotency_key from anon;
grant select, insert, update, delete on public.email_idempotency_key to authenticated;
grant all on public.email_idempotency_key to service_role;

create function public.email_idempotency_claim(claimed_key text, claimed_digest text)
returns table (held_digest text, held_response jsonb, is_claimed boolean)
language plpgsql
set search_path = public
as $$
begin
  delete from public.email_idempotency_key held
   where held.member_id = public.my_member()
     and held.key = claimed_key
     and held.created_at < now() - interval '24 hours';
  insert into public.email_idempotency_key (member_id, key, request_digest)
  values (public.my_member(), claimed_key, claimed_digest)
  on conflict do nothing;
  if found then
    return query select claimed_digest, null::jsonb, true;
    return;
  end if;
  return query
    select held.request_digest, held.response, false
      from public.email_idempotency_key held
     where held.member_id = public.my_member()
       and held.key = claimed_key;
end;
$$;

revoke execute on function public.email_idempotency_claim(text, text) from public, anon;
grant execute on function public.email_idempotency_claim(text, text) to authenticated, service_role;
