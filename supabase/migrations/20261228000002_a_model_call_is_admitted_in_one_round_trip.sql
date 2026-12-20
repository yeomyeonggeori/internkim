create function public.company_model_call_admission(
  target_company uuid,
  target_member uuid,
  requester_email text,
  default_usage_limit bigint
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  admitted_member uuid := target_member;
begin
  if admitted_member is null and coalesce(btrim(requester_email), '') <> '' then
    select id into admitted_member
    from public.member
    where company_id = target_company
      and is_in_the_record
      and lower(email) = lower(btrim(requester_email))
    limit 1;
  end if;
  return jsonb_build_object(
    'memberID', admitted_member,
    'refusal', public.company_member_credit_refusal(target_company, admitted_member, default_usage_limit),
    'rules', (select rules from public.company where id = target_company)
  );
end;
$$;

revoke all on function public.company_model_call_admission(uuid, uuid, text, bigint) from public, anon, authenticated;
grant execute on function public.company_model_call_admission(uuid, uuid, text, bigint) to service_role;

comment on function public.company_model_call_admission(uuid, uuid, text, bigint) is
  'everything the model gateway reads before a call, in one round trip: the member a requester address names, whether credits pay, and the company rules';
