drop trigger box_role_follows_the_lease on public.box;
drop trigger box_role_follows_the_lease on public.company_lease;
drop function internal.box_role_follows_the_lease();
drop function internal.box_roles_follow_the_lease();
alter table public.box drop column role;

drop function public.note_box_seen(text, text);
drop function public.aim_standby_boxes_at(text, text);
drop function public.standbys_digest_of(uuid);

create or replace function public.my_app_box_role()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select case public.my_box_holds_the_company() when true then 'service' when false then 'standby' end;
$$;

comment on function public.my_app_box_role() is
  'the role relays released before public.my_box_holds_the_company() ask for: service where it answers true, standby where it answers false';

drop function internal.role_earlier_callers_read(boolean);

drop function public.claim_empty_box(uuid, text, text, timestamptz, boolean);
drop function public.keep_claimed_box(uuid, text, text, text, boolean);

create function public.keep_claimed_box(
  claiming_company uuid,
  box_key text,
  box_encryption_key text,
  box_host_name text,
  is_replacing boolean
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  holds_company_key boolean;
  is_kept_under_a_passkey boolean;
begin
  perform pg_advisory_xact_lock(hashtextextended('box-of-company:' || claiming_company::text, 0));
  if is_replacing then
    delete from public.box where company_id = claiming_company and public_key <> box_key;
  end if;
  delete from public.box where public_key = box_key and company_id <> claiming_company;

  insert into public.box (public_key, company_id, encryption_key, host_name)
  values (box_key, claiming_company, box_encryption_key, box_host_name)
  on conflict (public_key) do update
    set encryption_key = excluded.encryption_key,
        host_name = coalesce(excluded.host_name, public.box.host_name);

  if not exists (select 1 from public.company_lease where company_id = claiming_company and holder_key is not null) then
    perform internal.hand_the_company_to(claiming_company, box_key);
  end if;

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
end
$$;

revoke all on function public.keep_claimed_box(uuid, text, text, text, boolean) from public, anon, authenticated;
grant execute on function public.keep_claimed_box(uuid, text, text, text, boolean) to service_role;

comment on function public.keep_claimed_box(uuid, text, text, text, boolean) is
  'keeps a box the company claimed, letting every other box of the company go when it replaces them, and hands the company to it when no box holds the company. When no box left in the company holds the company key and no passkey keeps it, the claimed box''s own key becomes the sealing key and what was sealed to the old one is forgotten, since nothing could open it';

create function public.claim_empty_box(
  claiming_company uuid,
  box_key text,
  ticket_hash text,
  fresh_since timestamptz,
  is_replacing boolean
)
returns table (outcome text)
language plpgsql
security definer
set search_path = ''
as $$
declare
  claimed public.empty_box%rowtype;
begin
  if not public.box_pairing_attempts_remain(claiming_company) then
    return query select 'too_many_attempts'::text;
    return;
  end if;

  select * into claimed
    from public.empty_box
    where empty_box.public_key = box_key
      and empty_box.announced_at >= fresh_since
      and empty_box.pairing_code_hash = ticket_hash
      and empty_box.pairing_code_expires_at > now()
    for update;

  if not found then
    insert into public.box_pairing_refusal (company_id) values (claiming_company);
    return query select 'no_live_ticket'::text;
    return;
  end if;

  delete from public.empty_box where empty_box.public_key = box_key;
  perform public.keep_claimed_box(claiming_company, box_key, claimed.encryption_key, claimed.host_name, is_replacing);
  return query select 'claimed'::text;
end;
$$;

revoke all on function public.claim_empty_box(uuid, text, text, timestamptz, boolean) from public, anon, authenticated;
grant execute on function public.claim_empty_box(uuid, text, text, timestamptz, boolean) to service_role;

comment on function public.claim_empty_box(uuid, text, text, timestamptz, boolean) is
  'spends a verified claim ticket and keeps the box for the claiming company by public.keep_claimed_box in the same transaction';

comment on function public.claim_box_with_connection_file(text, text, text, text) is
  'claims a box with the agent key of a connection file and answers the company, or null when no such key still stands. The key is a one-time ticket: it is spent and the box kept by public.keep_claimed_box in one transaction, as a box added by its pairing code would be';

create or replace function public.take_the_company_if_its_holder_stopped(box_key text)
returns table (outcome text, epoch bigint)
language plpgsql
security definer
set search_path = ''
as $$
declare
  claimant public.box%rowtype;
  leased public.company_lease%rowtype;
  lapse interval;
begin
  select * into claimant from public.box where public_key = box_key;
  if not found then
    return query select 'not_a_follower'::text, null::bigint;
    return;
  end if;
  perform pg_advisory_xact_lock(hashtextextended('box-of-company:' || claimant.company_id::text, 0));
  leased := internal.lease_of(claimant.company_id);
  if leased.holder_key = box_key then
    return query select 'not_a_follower'::text, null::bigint;
    return;
  end if;
  if leased.holder_key is not null
    and (not leased.is_bounded or leased.acknowledged_transition <> leased.transition) then
    return query select 'unbounded'::text, leased.epoch;
    return;
  end if;
  lapse := case
    when leased.is_bounded and leased.acknowledged_transition = leased.transition then internal.company_lease_lapse()
    else internal.seeding_follower_lapse()
  end;
  if internal.holder_last_wrote_at(leased) > now() - lapse then
    return query select 'holder_writes'::text, leased.epoch;
    return;
  end if;
  if not internal.box_is_ready(claimant)
    and internal.holder_last_wrote_at(leased) > now() - internal.seeding_follower_lapse() then
    return query select 'not_ready'::text, leased.epoch;
    return;
  end if;
  if not exists (select 1 from internal.live_followers(claimant.company_id) as follower where follower.public_key = box_key) then
    return query select 'not_ready'::text, leased.epoch;
    return;
  end if;
  if not public.company_keeps_a_backup(claimant.company_id) then
    return query select 'no_backup'::text, leased.epoch;
    return;
  end if;
  leased := internal.hand_the_company_to(claimant.company_id, box_key);
  return query select 'taken'::text, leased.epoch;
end
$$;

drop function public.box_readiness_of(uuid);

create function public.box_readiness_of(ready_company uuid)
returns table (public_key text, is_ready boolean, share double precision)
language sql
stable
security definer
set search_path = ''
as $$
  select
    held.public_key,
    internal.box_is_ready(held),
    case when not internal.box_holds_the_company(held) then held.share_pieces::double precision / nullif(held.log_pieces, 0) end
  from public.box as held
  where held.company_id = ready_company;
$$;

revoke all on function public.box_readiness_of(uuid) from public, anon, authenticated;
grant execute on function public.box_readiness_of(uuid) to service_role;

comment on table public.box_release is
  'the release the box that holds the company is updating to. The company''s other boxes take it first, and the holder installs it only once every other box seen in the last ten minutes says it runs it';

comment on function public.company_keeps_a_backup(uuid) is
  'whether the box that holds the company has kept an off-site backup of it: a snapshot, or the base backup its database''s kept WAL starts from. A company that keeps one is never started fresh on another box: it is taken over from a backup or not at all';

comment on function public.company_model_key_report(uuid) is
  'what the box that holds the company said when its services last started: whether it held a key and whether it was told to use it; no row until that box has said';

comment on function public.box_readiness_of(uuid) is
  'each box of the company: whether it would carry the company by internal.box_is_ready, and the share of the log a follower holds';
