drop function public.make_box_serve(uuid, text);
drop function public.note_box_move(text, integer, pg_lsn, bigint);
drop table public.box_move;
drop function public.seconds_until_the_service_box_lapses(uuid);
drop function public.take_over_of(uuid);
drop function internal.service_box_lapses_at(uuid, integer);
drop table public.box_take_over;
drop function internal.switch_the_service_box(uuid, text);
drop function internal.role_after_seen(public.box);

insert into public.company_lease (company_id, holder_key)
select company_id, min(public_key) filter (where role = 'service') from public.box
group by company_id
on conflict (company_id) do nothing;

update public.company_lease as leased
set epoch = leased.epoch + 1, transition = leased.transition + 1, is_bounded = false,
    held_since = now(), holder_key = serving.public_key
from (
  select lease.company_id,
    (select box.public_key from public.box where box.company_id = lease.company_id and box.role = 'service') as public_key
  from public.company_lease as lease
) as serving
where serving.company_id = leased.company_id
  and leased.holder_key is distinct from serving.public_key;

alter table public.box add constraint box_of_its_company unique (company_id, public_key);
drop index public.box_of_company;
drop index public.box_serves_its_company;

alter table public.company_lease
  add constraint company_lease_held_by_a_box_of_the_company
  foreign key (company_id, holder_key) references public.box (company_id, public_key)
  on delete set null (holder_key);

comment on table public.box is
  'a computer the company runs on. The box company_lease names holds the company and runs its services; every other box follows it, holding what it needs to take the company. A host session names its box, and holds while that box is in this table for its company';

comment on column public.box.share_ranked_against is
  'the digest of the followers, internal.followers_digest, that the box placed the company''s log against when it last reported its share';

comment on table public.company_lease is
  'the lease on the company piece, and the one place that says which box holds the company. epoch rises each time the holder changes, and the heartbeat the holder keeps under <company>/lease/<epoch> in box_backup is what shows it still writes. is_bounded says the holder stops by itself once its writes fail, which it does only after it acknowledged the transition that bounded it. The lease is bounded from the first time its holder checks in while the company has another box until the holder changes. The record hands the company on only once the holder has provably stopped: it acknowledged a bound of the current epoch, a bound holder stops five seconds after its last accepted write was sent, and the store has accepted no heartbeat from it for internal.company_lease_lapse()';

comment on column public.company_lease.holder_key is
  'the box that holds the company, null while none does. Removing that box leaves it null, and only internal.hand_the_company_to names a holder, each time under a new epoch, so a holder never inherits a bound or an acknowledgement another box gave';

create function internal.box_holds_the_company(held public.box)
returns boolean
language sql
stable
set search_path = ''
as $$
  select exists (
    select 1 from public.company_lease as leased
    where leased.company_id = held.company_id and leased.holder_key = held.public_key
  );
$$;

revoke all on function internal.box_holds_the_company(public.box) from public, anon, authenticated;

comment on function internal.box_holds_the_company(public.box) is
  'whether company_lease names this box the holder of its company';

create function internal.hand_the_company_to(handed_company uuid, box_key text)
returns public.company_lease
language sql
security definer
set search_path = ''
as $$
  insert into public.company_lease (company_id, holder_key)
  values (handed_company, box_key)
  on conflict (company_id) do update
    set epoch = company_lease.epoch + 1, transition = company_lease.transition + 1, is_bounded = false,
        held_since = now(), holder_key = excluded.holder_key
  returning *;
$$;

revoke all on function internal.hand_the_company_to(uuid, text) from public, anon, authenticated;

comment on function internal.hand_the_company_to(uuid, text) is
  'names a box the holder of its company under a new epoch, unbounded until the new holder acknowledges otherwise, in the caller''s transaction and under its lock. The first lease a company has starts at epoch 1';

create or replace function internal.lease_of(leased_company uuid)
returns public.company_lease
language sql
security definer
set search_path = ''
as $$
  insert into public.company_lease (company_id)
  values (leased_company)
  on conflict (company_id) do update set company_id = excluded.company_id
  returning *;
$$;

comment on function internal.lease_of(uuid) is
  'the company''s lease row, made with no holder on first use';

create function internal.live_followers(followed_company uuid)
returns setof public.box
language sql
stable
set search_path = ''
as $$
  select candidate.*
  from public.box as candidate
  join public.box_keyring as keyring on keyring.company_id = candidate.company_id
  where candidate.company_id = followed_company
    and not internal.box_holds_the_company(candidate)
    and candidate.last_seen_at >= now() - interval '3 minutes'
    and internal.box_holds_the_company_key(candidate, keyring);
$$;

revoke all on function internal.live_followers(uuid) from public, anon, authenticated;

comment on function internal.live_followers(uuid) is
  'the company''s boxes other than its holder that hold the company key and checked in within three minutes, three of the minute-long intervals they check in at: the boxes that may take the company, and the boxes its log is placed on';

create function internal.followers_digest(followed_company uuid)
returns text
language sql
stable
set search_path = ''
as $$
  select encode(sha256(convert_to(coalesce(string_agg(follower.public_key, ',' order by follower.public_key), ''), 'UTF8')), 'hex')
  from internal.live_followers(followed_company) as follower;
$$;

revoke all on function internal.followers_digest(uuid) from public, anon, authenticated;

comment on function internal.followers_digest(uuid) is
  'a digest of internal.live_followers, which a follower names when it reports the share of the log it placed against them';

create function internal.company_has_another_box(leased_company uuid)
returns boolean
language sql
stable
set search_path = ''
as $$
  select exists (
    select 1 from public.box as other
    where other.company_id = leased_company and not internal.box_holds_the_company(other)
  );
$$;

revoke all on function internal.company_has_another_box(uuid) from public, anon, authenticated;

comment on function internal.company_has_another_box(uuid) is
  'whether a box other than the holder could ever take the company, which is when the holder''s lease is bounded. Readiness is not asked: a holder that dies before a follower is ready can be taken from once that follower is ready only if it acknowledged its bound while it still ran';

alter function internal.newest_log_piece_a_standby_must_hold(uuid) rename to newest_log_piece_a_follower_must_hold;
alter function internal.seeding_standby_lapse() rename to seeding_follower_lapse;

comment on function internal.seeding_follower_lapse() is
  'how long the holder''s heartbeat may go unwritten before a follower still seeding may take the company from the store. A ready follower may take it after internal.company_lease_lapse(), and asks every two seconds while the holder writes, so one that is alive takes the company within about twelve seconds; a minute is several times that, so whichever of those is alive goes first, and no follower needs to know whether the others are';

comment on function internal.company_lease_lapse() is
  'how long the holder''s heartbeat may go unwritten before a ready follower may take the company. The holder stops writing five seconds after its last accepted write was sent, so it has stopped before this passes';

create or replace function internal.box_is_ready(held public.box)
returns boolean
language sql
stable
set search_path = ''
as $$
  select case when internal.box_holds_the_company(held)
    then exists (
      select 1
      from public.box_keyring as keyring
      where keyring.company_id = held.company_id
        and internal.box_holds_the_company_key(held, keyring)
        and held.last_seen_at >= now() - interval '3 minutes'
    )
    else coalesce(
      internal.company_keeps_a_base_backup(held.company_id)
        and exists (select 1 from internal.live_followers(held.company_id) as follower where follower.public_key = held.public_key)
        and held.share_ranked_against = internal.followers_digest(held.company_id)
        and held.held_pieces = held.share_pieces
        and coalesce(held.share_kept_through, '-infinity') >= coalesce(internal.newest_log_piece_a_follower_must_hold(held.company_id), '-infinity'),
      false
    )
  end;
$$;

comment on function internal.box_is_ready(public.box) is
  'whether a box would carry the company: the holder when it holds the company key and checked in within three minutes; a follower when the company''s log holds a base backup, it is one of internal.live_followers, placed its share against the followers as they stand, holds its whole share through every piece kept 30 seconds ago or earlier, and holds no piece of another follower''s share';

drop function public.box_readiness_of(uuid);

create function public.box_readiness_of(ready_company uuid)
returns table (public_key text, holds_the_company boolean, is_ready boolean, share double precision)
language sql
stable
security definer
set search_path = ''
as $$
  select
    held.public_key,
    internal.box_holds_the_company(held),
    internal.box_is_ready(held),
    case when not internal.box_holds_the_company(held) then held.share_pieces::double precision / nullif(held.log_pieces, 0) end
  from public.box as held
  where held.company_id = ready_company;
$$;

revoke all on function public.box_readiness_of(uuid) from public, anon, authenticated;
grant execute on function public.box_readiness_of(uuid) to service_role;

comment on function public.box_readiness_of(uuid) is
  'each box of the company: whether it holds the company, whether it would carry the company by internal.box_is_ready, and the share of the log a follower holds';

create or replace function public.share_placement_of(placed_company uuid)
returns table (public_key text, kept_through timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select
    follower.public_key,
    case when follower.share_ranked_against = internal.followers_digest(placed_company) then follower.share_kept_through end
  from internal.live_followers(placed_company) as follower
  order by follower.public_key;
$$;

create function public.followers_digest_of(followed_company uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select internal.followers_digest(followed_company);
$$;

revoke all on function public.followers_digest_of(uuid) from public, anon, authenticated;
grant execute on function public.followers_digest_of(uuid) to service_role;

comment on function public.followers_digest_of(uuid) is
  'the digest a follower places the company''s log against, internal.followers_digest';

create or replace function public.company_model_key_report(target_company uuid)
returns table (holds_model_key boolean, uses_own_model_key_at_start boolean)
language sql
stable
security definer
set search_path = ''
as $$
  select holder.holds_model_key, holder.uses_own_model_key_at_start
  from public.company_lease as leased
  join public.box as holder on holder.company_id = leased.company_id and holder.public_key = leased.holder_key
  where leased.company_id = target_company
    and holder.model_key_reported_at is not null;
$$;

create function public.my_box_holds_the_company()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select internal.box_holds_the_company(connected)
  from public.box as connected
  where connected.company_id = nullif(auth.jwt() -> 'app_metadata' ->> 'company_id', '')::uuid
    and connected.public_key = auth.jwt() -> 'app_metadata' ->> 'fleet_id';
$$;

revoke all on function public.my_box_holds_the_company() from public, anon;
grant execute on function public.my_box_holds_the_company() to authenticated, service_role;

comment on function public.my_box_holds_the_company() is
  'whether the box the calling host session names holds its company; null when the session names no box of the company';

drop policy box_backup_written_by_the_serving_box on storage.objects;
drop policy box_backup_replaced_by_the_serving_box on storage.objects;
drop policy box_backup_pruned_by_the_serving_box on storage.objects;

create policy box_backup_written_by_the_holder on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'box_backup'
    and (select public.my_box_holds_the_company())
    and name collate "C" >= (select public.my_app_company())::text || '/'
    and name collate "C" < (select public.my_app_company())::text || '0'
  );

create policy box_backup_replaced_by_the_holder on storage.objects
  for update to authenticated
  using (
    bucket_id = 'box_backup'
    and (select public.my_box_holds_the_company())
    and name collate "C" >= (select public.my_app_company())::text || '/'
    and name collate "C" < (select public.my_app_company())::text || '0'
  )
  with check (
    bucket_id = 'box_backup'
    and (select public.my_box_holds_the_company())
    and name collate "C" >= (select public.my_app_company())::text || '/'
    and name collate "C" < (select public.my_app_company())::text || '0'
  );

create policy box_backup_pruned_by_the_holder on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'box_backup'
    and (select public.my_box_holds_the_company())
    and name collate "C" >= (select public.my_app_company())::text || '/'
    and name collate "C" < (select public.my_app_company())::text || '0'
  );

create function public.note_box_checked_in(box_key text, seen_version text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  seen public.box%rowtype;
begin
  update public.box
    set last_seen_at = now(), package_version = coalesce(seen_version, package_version)
    where public_key = box_key
    returning * into seen;
  if not found then
    return null;
  end if;
  return internal.box_holds_the_company(seen);
end
$$;

revoke all on function public.note_box_checked_in(text, text) from public, anon, authenticated;
grant execute on function public.note_box_checked_in(text, text) to service_role;

comment on function public.note_box_checked_in(text, text) is
  'notes that a box checked in, and the release it says it runs, and answers whether it holds its company; null for a box no company has';

create function public.aim_the_other_boxes_at(box_key text, target text)
returns table (public_key text, host_name text, package_version text)
language plpgsql
security definer
set search_path = ''
as $$
declare
  holder public.box%rowtype;
begin
  select * into holder from public.box where box.public_key = box_key;
  if not found or not internal.box_holds_the_company(holder) then
    raise exception 'only the box that holds a company aims its other boxes at a release'
      using errcode = '42501';
  end if;
  insert into public.box_release (company_id, target_version)
  values (holder.company_id, target)
  on conflict (company_id) do update
    set target_version = excluded.target_version,
        aimed_at = case when public.box_release.target_version = excluded.target_version
          then public.box_release.aimed_at else now() end;
  return query
    select other.public_key, other.host_name, other.package_version
    from public.box as other
    where other.company_id = holder.company_id
      and other.public_key <> holder.public_key
      and other.last_seen_at >= now() - interval '10 minutes'
      and other.package_version is distinct from target
    order by other.public_key;
end
$$;

revoke all on function public.aim_the_other_boxes_at(text, text) from public, anon, authenticated;
grant execute on function public.aim_the_other_boxes_at(text, text) to service_role;

comment on function public.aim_the_other_boxes_at(text, text) is
  'the holder names the release it is about to install, and is answered the company''s other boxes seen in the last ten minutes that do not run it yet. They take it first, so the company is never held by a box older than the one that follows it';

create or replace function public.note_lease_seen_by_holder(box_key text, acknowledged bigint)
returns table (epoch bigint, transition bigint, is_bounded boolean, quiet_milliseconds bigint)
language plpgsql
security definer
set search_path = ''
as $$
declare
  checking public.box%rowtype;
  leased public.company_lease%rowtype;
begin
  select * into checking from public.box where public_key = box_key;
  if not found then
    return;
  end if;
  perform pg_advisory_xact_lock(hashtextextended('box-of-company:' || checking.company_id::text, 0));
  leased := internal.lease_of(checking.company_id);
  if leased.holder_key is distinct from box_key then
    return;
  end if;
  if acknowledged = leased.transition and leased.acknowledged_transition <> acknowledged then
    update public.company_lease set acknowledged_transition = acknowledged
      where company_id = checking.company_id
      returning * into leased;
  end if;
  if not leased.is_bounded and internal.company_has_another_box(checking.company_id) then
    update public.company_lease
      set is_bounded = true, transition = company_lease.transition + 1
      where company_id = checking.company_id
      returning * into leased;
  end if;
  return query select leased.epoch, leased.transition, leased.is_bounded,
    greatest(0, ceil(extract(epoch from now() - internal.holder_last_wrote_at(leased)) * 1000))::bigint;
end
$$;

comment on function public.note_lease_seen_by_holder(text, bigint) is
  'records the transition the holder says it applies, bounds the lease once the company has another box and keeps it bounded for the rest of the epoch, and answers the lease with how long the holder has been quiet by internal.holder_last_wrote_at, counted after any change made here and rounded up. The holder counts its own deadline from no later than when it asked minus that quiet, so its deadline is never later than the record''s. Bounding raises the transition, and the bound holds only once the holder acknowledges it. A bound is never lifted within an epoch, so an acknowledgement stays true until the holder changes. Answers nothing for a box that does not hold the company';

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
    return query select 'not_a_standby'::text, null::bigint;
    return;
  end if;
  perform pg_advisory_xact_lock(hashtextextended('box-of-company:' || claimant.company_id::text, 0));
  leased := internal.lease_of(claimant.company_id);
  if leased.holder_key = box_key then
    return query select 'not_a_standby'::text, null::bigint;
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

comment on function public.take_the_company_if_its_holder_stopped(text) is
  'a follower takes the company, in one transaction under the company''s lock, when the lease is bounded and acknowledged and the store has accepted no heartbeat under the current epoch for internal.company_lease_lapse(), or when no box holds the company, as after an administrator removed the holder. The lease row keeps the removed holder''s epoch, bound and acknowledgement, and its writes are refused from the moment it is removed: one that acknowledged its bound stops by its own clock five seconds after its last accepted write, so internal.company_lease_lapse() covers it; one that never did stops only when it next checks in, within a minute, so the follower waits internal.seeding_follower_lapse(). The follower must be live and hold the company key. A ready follower takes it after internal.company_lease_lapse(); one still seeding takes it from the store after internal.seeding_follower_lapse(). The company must keep a backup. Answers taken with the new epoch, or why not';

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
  claimed public.box%rowtype;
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

  select * into claimed from public.box where public_key = box_key;
  return internal.role_earlier_callers_read(internal.box_holds_the_company(claimed));
end
$$;

comment on function public.keep_claimed_box(uuid, text, text, text, boolean) is
  'keeps a box the company claimed, letting every other box of the company go when it replaces them, and hands the company to it when no box holds the company. Answers the role earlier callers read, internal.role_earlier_callers_read';

create function internal.role_earlier_callers_read(holds_the_company boolean)
returns text
language sql
immutable
set search_path = ''
as $$
  select case holds_the_company when true then 'service' when false then 'standby' end;
$$;

revoke all on function internal.role_earlier_callers_read(boolean) from public, anon, authenticated;

comment on function internal.role_earlier_callers_read(boolean) is
  'the role a box was named by before company_lease alone said which box holds the company: service for the holder, standby for every other box. Only box.role and the functions that still answer a role read it';

create function internal.box_role_follows_the_lease()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.role := internal.role_earlier_callers_read(internal.box_holds_the_company(new));
  return new;
end
$$;

revoke all on function internal.box_role_follows_the_lease() from public, anon, authenticated;

create trigger box_role_follows_the_lease
  before insert or update on public.box
  for each row execute function internal.box_role_follows_the_lease();

create function internal.box_roles_follow_the_lease()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  update public.box as projected
    set role = internal.role_earlier_callers_read(internal.box_holds_the_company(projected))
    where projected.company_id = new.company_id
      and projected.role is distinct from internal.role_earlier_callers_read(internal.box_holds_the_company(projected));
  return null;
end
$$;

revoke all on function internal.box_roles_follow_the_lease() from public, anon, authenticated;

create trigger box_role_follows_the_lease
  after insert or update of holder_key on public.company_lease
  for each row execute function internal.box_roles_follow_the_lease();

comment on column public.box.role is
  'internal.role_earlier_callers_read of whether company_lease names this box, written only by the box_role_follows_the_lease triggers. Nothing in the record reads it';

create or replace function public.my_app_box_role()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select internal.role_earlier_callers_read(public.my_box_holds_the_company());
$$;

comment on function public.my_app_box_role() is
  'internal.role_earlier_callers_read of public.my_box_holds_the_company()';

create or replace function public.note_box_seen(box_key text, seen_version text)
returns text
language sql
security definer
set search_path = ''
as $$
  select internal.role_earlier_callers_read(public.note_box_checked_in(box_key, seen_version));
$$;

comment on function public.note_box_seen(text, text) is
  'internal.role_earlier_callers_read of public.note_box_checked_in';

create or replace function public.aim_standby_boxes_at(box_key text, target text)
returns table (public_key text, host_name text, package_version text)
language sql
security definer
set search_path = ''
as $$
  select * from public.aim_the_other_boxes_at(box_key, target);
$$;

comment on function public.aim_standby_boxes_at(text, text) is
  'public.aim_the_other_boxes_at under the name earlier callers use';

create or replace function public.standbys_digest_of(standing_company uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select public.followers_digest_of(standing_company);
$$;

comment on function public.standbys_digest_of(uuid) is
  'public.followers_digest_of under the name earlier callers use';

drop function internal.company_has_a_standby(uuid);
drop function internal.standbys_digest(uuid);
drop function internal.live_standbys(uuid);
