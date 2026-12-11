drop function public.take_the_company_if_its_holder_stopped(text);

create function internal.milliseconds_until(moment timestamptz)
returns bigint
language sql
stable
set search_path = ''
as $$
  select greatest(0, ceil(extract(epoch from moment - now()) * 1000))::bigint;
$$;

revoke all on function internal.milliseconds_until(timestamptz) from public, anon, authenticated;

comment on function internal.milliseconds_until(timestamptz) is
  'how many milliseconds from now until a moment, rounded up so that asking again after them is never early, and none once it has passed';

create function public.take_the_company_if_its_holder_stopped(box_key text)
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
    and (not leased.is_bounded or leased.acknowledged_transition <> leased.transition) then
    return query select 'unbounded'::text, leased.epoch, null::bigint;
    return;
  end if;
  lapse := case
    when leased.is_bounded and leased.acknowledged_transition = leased.transition then internal.company_lease_lapse()
    else internal.seeding_follower_lapse()
  end;
  last_written := internal.holder_last_wrote_at(leased);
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

revoke all on function public.take_the_company_if_its_holder_stopped(text) from public, anon, authenticated;
grant execute on function public.take_the_company_if_its_holder_stopped(text) to service_role;

comment on function public.take_the_company_if_its_holder_stopped(text) is
  'a follower takes the company, in one transaction under the company''s lock, when the lease is bounded and acknowledged and the store has accepted no heartbeat under the current epoch for internal.company_lease_lapse(), or when no box holds the company, as after an administrator removed the holder. The lease row keeps the removed holder''s epoch, bound and acknowledgement, and its writes are refused from the moment it is removed: one that acknowledged its bound stops by its own clock five seconds after its last accepted write, so internal.company_lease_lapse() covers it; one that never did stops only when it next checks in, within a minute, so the follower waits internal.seeding_follower_lapse(). The follower must be live and hold the company key. A ready follower takes it after internal.company_lease_lapse(); one still seeding takes it from the store after internal.seeding_follower_lapse(). The company must keep a backup. Answers taken with the new epoch, or why not. With holder_writes and not_ready it also answers lapses_in_milliseconds, how long until the lapse after which this box could take the company if the holder writes nothing more, so the follower asks again then and not on a poll of its own; it is null with every other answer';
