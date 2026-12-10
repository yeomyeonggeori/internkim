drop function public.note_lease_seen_by_holder(text, bigint);

create function public.note_lease_seen_by_holder(box_key text, acknowledged bigint)
returns table (epoch bigint, transition bigint, is_bounded boolean, quiet_milliseconds bigint)
language plpgsql
security definer
set search_path = ''
as $$
declare
  holder public.box%rowtype;
  leased public.company_lease%rowtype;
  should_be_bounded boolean;
begin
  select * into holder from public.box where public_key = box_key and role = 'service';
  if not found then
    return;
  end if;
  perform pg_advisory_xact_lock(hashtextextended('box-of-company:' || holder.company_id::text, 0));
  leased := internal.lease_of(holder.company_id);
  if leased.holder_key is distinct from box_key then
    update public.company_lease
      set epoch = company_lease.epoch + 1, transition = company_lease.transition + 1, is_bounded = false,
          held_since = now(), holder_key = box_key
      where company_id = holder.company_id
      returning * into leased;
  end if;
  if acknowledged = leased.transition and leased.acknowledged_transition <> acknowledged then
    update public.company_lease set acknowledged_transition = acknowledged
      where company_id = holder.company_id
      returning * into leased;
  end if;
  should_be_bounded := leased.is_bounded or internal.company_has_a_standby(holder.company_id);
  if should_be_bounded <> leased.is_bounded then
    update public.company_lease
      set is_bounded = should_be_bounded, transition = company_lease.transition + 1
      where company_id = holder.company_id
      returning * into leased;
  end if;
  return query select leased.epoch, leased.transition, leased.is_bounded,
    greatest(0, ceil(extract(epoch from now() - internal.holder_last_wrote_at(leased)) * 1000))::bigint;
end
$$;

revoke all on function public.note_lease_seen_by_holder(text, bigint) from public, anon, authenticated;
grant execute on function public.note_lease_seen_by_holder(text, bigint) to service_role;

comment on function public.note_lease_seen_by_holder(text, bigint) is
  'records the transition the holder says it applies, bounds the lease once the company has a standby box and keeps it bounded for the rest of the epoch, and answers the lease with how long the holder has been quiet by internal.holder_last_wrote_at, counted after any change made here and rounded up. The holder counts its own deadline from no later than when it asked minus that quiet, so its deadline is never later than the record''s. Bounding raises the transition, and the bound holds only once the holder acknowledges it. A bound is never lifted within an epoch, so an acknowledgement stays true until the holder changes. Answers nothing for a box that does not hold the company';
