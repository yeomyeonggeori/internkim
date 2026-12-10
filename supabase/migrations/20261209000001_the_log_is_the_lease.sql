-- A holder is alive as long as the store accepts its writes. The holder keeps one
-- heartbeat object, <company>/lease/<epoch>, in box_backup, which RLS already
-- lets only the service box write, and the record decides a take-over from that
-- object's metadata, in the same database, under the company's lock.

create table public.company_lease (
  company_id uuid primary key references public.company on delete cascade,
  epoch bigint not null default 1 check (epoch >= 1),
  transition bigint not null default 0 check (transition >= 0),
  is_bounded boolean not null default false,
  acknowledged_transition bigint not null default 0 check (acknowledged_transition >= 0),
  held_since timestamptz not null default now(),
  holder_key text
);

alter table public.company_lease enable row level security;
grant select, insert, update, delete on public.company_lease to service_role;

comment on table public.company_lease is
  'the lease on the company piece: the holder is the box whose role is service, epoch rises each time the holder changes, and the heartbeat the holder keeps under <company>/lease/<epoch> in box_backup is what shows it still writes. is_bounded says the holder stops by itself once its writes fail, which it does only after it acknowledged the transition that bounded it. The lease is bounded from the first time its holder checks in while the company has a standby box until the holder changes. The record hands the company on only once the holder has provably stopped: it acknowledged a bound of the current epoch, a bound holder stops five seconds after its last accepted write was sent, and the store has accepted no heartbeat from it for internal.company_lease_lapse()';

insert into public.company_lease (company_id, holder_key)
select company_id, min(public_key) filter (where role = 'service') from public.box
group by company_id
on conflict (company_id) do nothing;

comment on column public.company_lease.holder_key is
  'the box the current epoch belongs to. A box made the service box any other way than internal.switch_the_service_box, as a claim that replaces every box does, starts a new epoch at its first check-in, so it never inherits a bound or an acknowledgement another box gave';

create function internal.company_lease_lapse()
returns interval
language sql
immutable
set search_path = ''
as $$
  select interval '10 seconds';
$$;

revoke all on function internal.company_lease_lapse() from public, anon, authenticated;

comment on function internal.company_lease_lapse() is
  'how long the holder''s heartbeat may go unwritten before a ready standby may take the company. The holder stops writing five seconds after its last accepted write was sent, so it has stopped before this passes';

create function internal.lease_of(leased_company uuid)
returns public.company_lease
language sql
security definer
set search_path = ''
as $$
  insert into public.company_lease (company_id, holder_key)
  values (
    leased_company,
    (select public_key from public.box where company_id = leased_company and role = 'service' order by public_key limit 1)
  )
  on conflict (company_id) do update set company_id = excluded.company_id
  returning *;
$$;

revoke all on function internal.lease_of(uuid) from public, anon, authenticated;

comment on function internal.lease_of(uuid) is
  'the company''s lease row, made on first use';

create function internal.holder_last_wrote_at(leased public.company_lease)
returns timestamptz
language sql
stable
security definer
set search_path = ''
as $$
  select greatest(
    leased.held_since,
    (
      select max(coalesce(kept.updated_at, kept.created_at))
      from storage.objects as kept
      where kept.bucket_id = 'box_backup'
        and kept.name = leased.company_id::text || '/lease/' || leased.epoch::text
    )
  );
$$;

revoke all on function internal.holder_last_wrote_at(public.company_lease) from public, anon, authenticated;

comment on function internal.holder_last_wrote_at(public.company_lease) is
  'when the store last accepted the holder''s heartbeat under the current epoch, or when the holder took the lease if it has written none yet';

create or replace function internal.live_standbys(standing_company uuid)
returns setof public.box
language sql
stable
set search_path = ''
as $$
  select candidate.*
  from public.box as candidate
  join public.box_keyring as keyring on keyring.company_id = candidate.company_id
  where candidate.company_id = standing_company
    and candidate.role = 'standby'
    and candidate.last_seen_at >= now() - interval '3 minutes'
    and internal.box_holds_the_company_key(candidate, keyring);
$$;

comment on function internal.live_standbys(uuid) is
  'the company''s standby boxes that hold the company key and checked in within three minutes, three of the minute-long intervals they check in at: the boxes that may take the company over, and the boxes its log is placed on';

create or replace function internal.box_is_ready(held public.box)
returns boolean
language sql
stable
set search_path = ''
as $$
  select case held.role
    when 'service' then exists (
      select 1
      from public.box_keyring as keyring
      where keyring.company_id = held.company_id
        and internal.box_holds_the_company_key(held, keyring)
        and held.last_seen_at >= now() - interval '3 minutes'
    )
    else coalesce(
      internal.company_keeps_a_base_backup(held.company_id)
        and exists (select 1 from internal.live_standbys(held.company_id) as standby where standby.public_key = held.public_key)
        and held.share_ranked_against = internal.standbys_digest(held.company_id)
        and held.held_pieces = held.share_pieces
        and coalesce(held.share_kept_through, '-infinity') >= coalesce(internal.newest_log_piece_a_standby_must_hold(held.company_id), '-infinity'),
      false
    )
  end;
$$;

comment on function internal.box_is_ready(public.box) is
  'whether a box would carry the company: the service box when it holds the company key and checked in within three minutes; a standby when the company''s log holds a base backup, it is one of internal.live_standbys, placed its share against the list as it stands, holds its whole share through every piece kept 30 seconds ago or earlier, and holds no piece of another standby''s share';

create function internal.company_has_a_standby(leased_company uuid)
returns boolean
language sql
stable
set search_path = ''
as $$
  select exists (
    select 1 from public.box where company_id = leased_company and role = 'standby'
  );
$$;

revoke all on function internal.company_has_a_standby(uuid) from public, anon, authenticated;

create function internal.seeding_standby_lapse()
returns interval
language sql
immutable
set search_path = ''
as $$
  select interval '1 minute';
$$;

revoke all on function internal.seeding_standby_lapse() from public, anon, authenticated;

comment on function internal.seeding_standby_lapse() is
  'how long the holder''s heartbeat may go unwritten before a standby still seeding may take the company from the store. A ready standby, or the box a move was asked to, may take it after internal.company_lease_lapse(), and asks every two seconds while the holder writes, so one that is alive takes the company within about twelve seconds; a minute is several times that, so whichever of those is alive goes first, and no standby needs to know whether the others are';

comment on function internal.company_has_a_standby(uuid) is
  'whether another box could ever take the company, which is when the holder''s lease is bounded. Readiness is not asked: a holder that dies before a standby is ready can be taken from once that standby is ready only if it acknowledged its bound while it still ran';

create or replace function internal.switch_the_service_box(switching_company uuid, box_key text)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.box set role = 'standby'
    where company_id = switching_company and role = 'service' and public_key <> box_key;
  update public.box set role = 'service'
    where company_id = switching_company and public_key = box_key;
  delete from public.box_move where company_id = switching_company;
  select internal.lease_of(switching_company);
  update public.company_lease
    set epoch = epoch + 1, transition = transition + 1, is_bounded = false, held_since = now(), holder_key = box_key
    where company_id = switching_company;
$$;

comment on function internal.switch_the_service_box(uuid, text) is
  'makes one box the company''s service box and every other a standby, ends any move and gives the lease a new epoch, unbounded until the new holder acknowledges otherwise, in the caller''s transaction and under its lock';

create function public.note_lease_seen_by_holder(box_key text, acknowledged bigint)
returns table (epoch bigint, transition bigint, is_bounded boolean)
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
  return query select leased.epoch, leased.transition, leased.is_bounded;
end
$$;

revoke all on function public.note_lease_seen_by_holder(text, bigint) from public, anon, authenticated;
grant execute on function public.note_lease_seen_by_holder(text, bigint) to service_role;

comment on function public.note_lease_seen_by_holder(text, bigint) is
  'records the transition the holder says it applies, bounds the lease once the company has a standby box and keeps it bounded for the rest of the epoch, and answers the lease. Bounding raises the transition, and the bound holds only once the holder acknowledges it. A bound is never lifted within an epoch, so an acknowledgement stays true until the holder changes. Answers nothing for a box that does not hold the company';

create function public.take_the_company_if_its_holder_stopped(box_key text)
returns table (outcome text, epoch bigint)
language plpgsql
security definer
set search_path = ''
as $$
declare
  claimant public.box%rowtype;
  leased public.company_lease%rowtype;
begin
  select * into claimant from public.box where public_key = box_key;
  if not found or claimant.role <> 'standby' then
    return query select 'not_a_standby'::text, null::bigint;
    return;
  end if;
  perform pg_advisory_xact_lock(hashtextextended('box-of-company:' || claimant.company_id::text, 0));
  leased := internal.lease_of(claimant.company_id);
  if exists (select 1 from public.box where company_id = claimant.company_id and role = 'service') then
    if not leased.is_bounded
      or leased.acknowledged_transition <> leased.transition
      or not exists (
        select 1 from public.box
        where company_id = claimant.company_id and role = 'service' and public_key = leased.holder_key
      ) then
      return query select 'unbounded'::text, leased.epoch;
      return;
    end if;
    if internal.holder_last_wrote_at(leased) > now() - internal.company_lease_lapse() then
      return query select 'holder_writes'::text, leased.epoch;
      return;
    end if;
    if not internal.box_is_ready(claimant)
      and not exists (select 1 from public.box_move where company_id = claimant.company_id and to_box = box_key)
      and internal.holder_last_wrote_at(leased) > now() - internal.seeding_standby_lapse() then
      return query select 'not_ready'::text, leased.epoch;
      return;
    end if;
  end if;
  if not exists (select 1 from internal.live_standbys(claimant.company_id) as standby where standby.public_key = box_key) then
    return query select 'not_ready'::text, leased.epoch;
    return;
  end if;
  if not public.company_keeps_a_backup(claimant.company_id) then
    return query select 'no_backup'::text, leased.epoch;
    return;
  end if;
  perform internal.switch_the_service_box(claimant.company_id, box_key);
  return query select 'taken'::text, l.epoch from public.company_lease as l where l.company_id = claimant.company_id;
end
$$;

revoke all on function public.take_the_company_if_its_holder_stopped(text) from public, anon, authenticated;
grant execute on function public.take_the_company_if_its_holder_stopped(text) to service_role;

comment on function public.take_the_company_if_its_holder_stopped(text) is
  'a standby takes the company, in one transaction under the company''s lock, when the lease is bounded and acknowledged and the store has accepted no heartbeat from the holder under the current epoch for internal.company_lease_lapse(), or when no box holds the company, as after an administrator removed it. The standby must be live and hold the company key. A ready standby, or the box a move was asked to, takes it after internal.company_lease_lapse(); one still seeding takes it from the store after internal.seeding_standby_lapse(). The company must keep a backup. Answers taken with the new epoch, or why not';

create or replace function internal.role_after_seen(seen public.box)
returns text
language sql
stable
set search_path = ''
as $$
  select seen.role;
$$;

comment on function internal.role_after_seen(public.box) is
  'the role a box that was just seen holds now, which a check-in never changes: a standby takes the company only through public.take_the_company_if_its_holder_stopped, and a move ends through public.note_box_move';

create or replace function public.make_box_serve(serving_company uuid, box_key text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  serving text;
begin
  perform pg_advisory_xact_lock(hashtextextended('box-of-company:' || serving_company::text, 0));
  if not exists (
    select 1 from public.box where company_id = serving_company and public_key = box_key
  ) then
    return 'not_its_box';
  end if;
  select public_key into serving from public.box
    where company_id = serving_company and role = 'service'
    order by public_key
    limit 1;
  if serving = box_key then
    delete from public.box_move where company_id = serving_company;
    return 'serving';
  end if;
  if serving is not null and not public.company_keeps_a_backup(serving_company) then
    return 'no_backup';
  end if;
  if serving is not null
    and internal.holder_last_wrote_at(internal.lease_of(serving_company)) > now() - internal.company_lease_lapse() then
    delete from public.box_move where company_id = serving_company and from_box <> serving;
    insert into public.box_move (company_id, from_box, to_box)
    values (serving_company, serving, box_key)
    on conflict (company_id) do update set to_box = excluded.to_box, asked_at = now();
    return 'moving';
  end if;
  perform internal.switch_the_service_box(serving_company, box_key);
  return 'serving';
end
$$;

comment on function public.make_box_serve(uuid, text) is
  'asks for one of the company''s boxes to serve it. Answers serving when it serves now: it already did, no box served, or the service box''s heartbeat has gone unwritten for internal.company_lease_lapse(), in which case the box takes the company over from the store. Answers moving when the service box still writes: a public.box_move is kept, and the roles change once the new box has replayed what the old one reports it kept. Asking for the serving box ends a move. Answers not_its_box when the box is not the company''s, or no_backup when another box serves and the company keeps no backup the new one could take over from';

drop function public.seconds_until_the_service_box_lapses(uuid);
drop function internal.service_box_lapses_at(uuid, integer);
drop function public.take_over_of(uuid);
drop table public.box_take_over;
