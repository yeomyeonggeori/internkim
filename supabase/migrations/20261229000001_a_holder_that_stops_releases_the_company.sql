alter table public.company_lease add column released_at timestamptz;

comment on column public.company_lease.released_at is
  'when the holder said, under its epoch, that it had written its last write: it stopped the services that write, kept a base backup and stopped its heartbeat. A heartbeat after it means the holder came back and holds the company as before';

create function internal.holder_released_the_company(leased public.company_lease)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select leased.released_at is not null
    and leased.released_at >= internal.holder_last_wrote_at(leased);
$$;

revoke all on function internal.holder_released_the_company(public.company_lease) from public, anon, authenticated;

comment on function internal.holder_released_the_company(public.company_lease) is
  'whether the holder released the company and has written no heartbeat since, so a follower need not wait for the lease to lapse';

create function public.release_the_company(box_key text, released_epoch bigint)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  releasing public.box%rowtype;
begin
  select * into releasing from public.box where public_key = box_key;
  if not found then
    return false;
  end if;
  perform pg_advisory_xact_lock(hashtextextended('box-of-company:' || releasing.company_id::text, 0));
  update public.company_lease
    set released_at = now()
    where company_id = releasing.company_id
      and holder_key = box_key
      and epoch = released_epoch;
  return found;
end
$$;

revoke all on function public.release_the_company(text, bigint) from public, anon, authenticated;
grant execute on function public.release_the_company(text, bigint) to service_role;

comment on function public.release_the_company(text, bigint) is
  'the holder says, under the epoch it holds, that it has written its last write, as a machine that is shutting down does. True when the box holds the company under that epoch, false otherwise, in which case nothing changes. The holder stays the holder: a follower takes the company without waiting for the lease to lapse, and with no follower the same box takes up the company again when it next checks in';

create or replace function internal.hand_the_company_to(handed_company uuid, box_key text)
returns public.company_lease
language sql
security definer
set search_path = ''
as $$
  insert into public.company_lease (company_id, holder_key)
  values (handed_company, box_key)
  on conflict (company_id) do update
    set epoch = company_lease.epoch + 1, transition = company_lease.transition + 1, is_bounded = false,
        held_since = now(), holder_key = excluded.holder_key, released_at = null
  returning *;
$$;

create or replace function public.take_the_company_if_its_holder_stopped(box_key text)
returns table (outcome text, epoch bigint, lapses_in_milliseconds bigint)
language plpgsql
security definer
set search_path = ''
as $$
declare
  claimant public.box%rowtype;
  leased public.company_lease%rowtype;
  lapse interval;
  last_written timestamptz;
begin
  select * into claimant from public.box where public_key = box_key;
  if not found then
    return query select 'not_a_follower'::text, null::bigint, null::bigint;
    return;
  end if;
  perform pg_advisory_xact_lock(hashtextextended('box-of-company:' || claimant.company_id::text, 0));
  leased := internal.lease_of(claimant.company_id);
  if leased.holder_key = box_key then
    return query select 'not_a_follower'::text, null::bigint, null::bigint;
    return;
  end if;
  if leased.holder_key is not null
    and not internal.holder_released_the_company(leased)
    and (not leased.is_bounded or leased.acknowledged_transition <> leased.transition) then
    return query select 'unbounded'::text, leased.epoch, null::bigint;
    return;
  end if;
  lapse := case
    when leased.is_bounded and leased.acknowledged_transition = leased.transition then internal.company_lease_lapse()
    else internal.seeding_follower_lapse()
  end;
  last_written := case
    when internal.holder_released_the_company(leased) then '-infinity'::timestamptz
    else internal.holder_last_wrote_at(leased)
  end;
  if last_written > now() - lapse then
    return query select 'holder_writes'::text, leased.epoch, internal.milliseconds_until(last_written + lapse);
    return;
  end if;
  if not internal.box_is_ready(claimant)
    and last_written > now() - internal.seeding_follower_lapse() then
    return query select 'not_ready'::text, leased.epoch, internal.milliseconds_until(last_written + internal.seeding_follower_lapse());
    return;
  end if;
  if not exists (select 1 from internal.live_followers(claimant.company_id) as follower where follower.public_key = box_key) then
    return query select 'not_ready'::text, leased.epoch, null::bigint;
    return;
  end if;
  if not public.company_keeps_a_backup(claimant.company_id) then
    return query select 'no_backup'::text, leased.epoch, null::bigint;
    return;
  end if;
  leased := internal.hand_the_company_to(claimant.company_id, box_key);
  return query select 'taken'::text, leased.epoch, null::bigint;
end
$$;


comment on function public.take_the_company_if_its_holder_stopped(text) is
  'a follower takes the company, in one transaction under the company''s lock, when the lease is bounded and acknowledged and the store has accepted no heartbeat under the current epoch for internal.company_lease_lapse(), or when no box holds the company, as after an administrator removed the holder. The lease row keeps the removed holder''s epoch, bound and acknowledgement, and its writes are refused from the moment it is removed: one that acknowledged its bound stops by its own clock five seconds after its last accepted write, so internal.company_lease_lapse() covers it; one that never did stops only when it next checks in, within a minute, so the follower waits internal.seeding_follower_lapse(). The follower must be live and hold the company key. A ready follower takes it after internal.company_lease_lapse(); one still seeding takes it from the store after internal.seeding_follower_lapse(). The company must keep a backup. Answers taken with the new epoch, or why not. With holder_writes and not_ready it also answers lapses_in_milliseconds, how long until the lapse after which this box could take the company if the holder writes nothing more, so the follower asks again then and not on a poll of its own; it is null with every other answer. A holder that released the company (internal.holder_released_the_company) counts as one whose lease lapsed long ago, bounded or not, since it wrote its last write before it said so';
