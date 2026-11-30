create table public.company_key_seal (
  company_id uuid not null references public.company on delete cascade,
  member_id uuid not null references public.member on delete cascade,
  recipient text not null check (recipient ~ '^[A-Za-z0-9_-]{43}$'),
  credential_id text not null check (credential_id ~ '^[A-Za-z0-9_-]+$' and char_length(credential_id) between 16 and 1400),
  sealed jsonb,
  asked_at timestamptz not null default now(),
  sealed_at timestamptz,
  primary key (company_id, recipient),
  check ((sealed is null) = (sealed_at is null))
);

create index company_key_seal_of_member on public.company_key_seal (member_id);

alter table public.company_key_seal enable row level security;

create policy company_key_seal_kept_by_its_administrator on public.company_key_seal
  for all to authenticated
  using (
    public.is_company_admin()
    and member_id = public.my_member()
    and company_id = internal.company_of_member(public.my_member())
  )
  with check (
    public.is_company_admin()
    and member_id = public.my_member()
    and company_id = internal.company_of_member(public.my_member())
    and sealed is null
  );

revoke all on public.company_key_seal from public, anon, authenticated;
grant select on public.company_key_seal to authenticated;
grant insert (company_id, member_id, recipient, credential_id) on public.company_key_seal to authenticated;
grant select, insert, update, delete on public.company_key_seal to service_role;

comment on table public.company_key_seal is
  'the company key kept off every box, sealed to a key an administrator''s passkey derives through its PRF extension, so the company outlives its last box and the record cannot open it. The administrator asks for a seal with the public half; a box that holds the company key seals it to that half. Each seal is read only by the administrator it belongs to';
comment on column public.company_key_seal.recipient is
  'the X25519 public key the administrator''s browser derives from the passkey''s PRF output; the company key is sealed to it';
comment on column public.company_key_seal.credential_id is
  'the passkey credential whose PRF output derives the recipient, so a browser that has never held it can ask for that passkey';
comment on column public.company_key_seal.sealed is
  'the company key sealed to the recipient by a box that holds it; null while the seal waits for such a box';

create or replace function public.keep_claimed_box(
  claiming_company uuid,
  box_key text,
  box_encryption_key text,
  box_host_name text,
  is_replacing boolean
)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  given_role text;
  holds_company_key boolean;
  is_kept_under_a_passkey boolean;
begin
  perform pg_advisory_xact_lock(hashtextextended('box-of-company:' || claiming_company::text, 0));
  if is_replacing then
    delete from public.box where company_id = claiming_company and public_key <> box_key;
  end if;
  delete from public.box where public_key = box_key and company_id <> claiming_company;

  select case when exists (
      select 1 from public.box
      where company_id = claiming_company and role = 'service' and public_key <> box_key
    ) then 'standby' else 'service' end
    into given_role;

  insert into public.box (public_key, company_id, encryption_key, role, host_name)
  values (box_key, claiming_company, box_encryption_key, given_role, box_host_name)
  on conflict (public_key) do update
    set encryption_key = excluded.encryption_key,
        role = excluded.role,
        host_name = coalesce(excluded.host_name, public.box.host_name);

  select exists (
      select 1
      from public.box as held
      join public.box_keyring as keyring on keyring.company_id = held.company_id
      where held.company_id = claiming_company
        and (held.encryption_key = keyring.sealing_key or held.sealed_company_key is not null)
    )
    into holds_company_key;

  select exists (
      select 1 from public.company_key_seal
      where company_id = claiming_company and sealed is not null
    )
    into is_kept_under_a_passkey;

  if not holds_company_key and not is_kept_under_a_passkey then
    insert into public.box_keyring (company_id, sealing_key, sealed_model_key)
    values (claiming_company, box_encryption_key, null)
    on conflict (company_id) do update
      set sealing_key = excluded.sealing_key, sealed_model_key = null;
    update public.box set sealed_company_key = null where company_id = claiming_company;
    delete from public.company_key_seal where company_id = claiming_company;
  end if;

  return given_role;
end
$$;

comment on function public.keep_claimed_box(uuid, text, text, text, boolean) is
  'puts a claimed box into its company and answers the role it was given: standby when another box already serves the company, service otherwise. Replacing lets every other box of the company go first. When no box left in the company holds the company key and no administrator''s passkey keeps a seal of it, the claimed box''s own key becomes the sealing key, and what was sealed to the old one is forgotten, since nothing could open it. When a passkey keeps a seal, the company key stays, and the box waits for that administrator to unseal it';
