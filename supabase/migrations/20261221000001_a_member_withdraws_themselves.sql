create function public.member_withdraw_self()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  withdrawing public.member;
begin
  select member.* into withdrawing
  from public.member
  where member.id = public.my_member()
  for update;

  if withdrawing.id is null then
    raise exception 'the requester has no member to withdraw' using errcode = 'no_data_found';
  end if;

  if not exists (
    select 1 from public.member colleague
    where colleague.company_id = withdrawing.company_id
      and colleague.id <> withdrawing.id
      and colleague.kind = 'human'
      and colleague.can_read_the_company
  ) then
    raise exception 'the last member of a company does not withdraw: the company is deleted instead'
      using hint = 'person_is_last_member';
  end if;

  if withdrawing.is_admin and not exists (
    select 1 from public.member colleague
    where colleague.company_id = withdrawing.company_id
      and colleague.id <> withdrawing.id
      and colleague.is_admin
      and colleague.can_read_the_company
  ) then
    raise exception 'the last administrator of a company does not withdraw until another member administers it'
      using hint = 'person_is_last_administrator';
  end if;

  update public.member
  set status = 'departed',
      departed_on = least(coalesce(member.departed_on, internal.member_today(member.id)), internal.member_today(member.id)),
      is_admin = false,
      is_representative = false,
      email = 'withdrawn-' || member.id || '@member.invalid',
      profile_image = null,
      phone_number = null,
      consented_at = null,
      preferences = default
  where member.id = withdrawing.id;

  delete from vault.secrets
  where secrets.id in (
    select credential.vault_secret_id from public.credential
    where credential.member_id = withdrawing.id
      and credential.vault_secret_id is not null
      and not public.is_public_identity_credential(credential.kind)
  );

  delete from public.credential
  where credential.member_id = withdrawing.id
    and not public.is_public_identity_credential(credential.kind);

  delete from public.push_device
  where push_device.member_id = withdrawing.id;

  return jsonb_build_object('account', withdrawing.user_id, 'picture', withdrawing.profile_image);
end;
$$;

comment on function public.member_withdraw_self() is
  'The requester leaves their company for good. They become departed, so their name stays on what they did while every list of current people drops them. Their address becomes withdrawn-<member id>@member.invalid, a reserved domain no mail reaches, which frees the real address for a later invitation as a new member. Their picture, phone number, consent, preferences, devices and private credentials are erased. Answers the account the caller then deletes and the picture it then removes from storage. The last member of a company, and its last administrator, are refused.';

revoke execute on function public.member_withdraw_self() from public, anon;

grant execute on function public.member_withdraw_self() to authenticated, service_role;
