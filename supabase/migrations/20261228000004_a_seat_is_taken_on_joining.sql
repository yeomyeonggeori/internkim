-- A person takes a seat on the day they join, when their status becomes
-- active. An invitation nobody accepted, or a row an administrator added and
-- never invited, was billed until now; it no longer is.
--
-- company_billed_seats, the seats trigger and company_credit_usage all read
-- this one function, so the three change together.
--
-- Rollback: restore the body
--   select member_kind = 'human' and member_status not in ('departed', 'withdrawn');

create or replace function public.member_takes_a_seat(member_kind public.member_kind, member_status public.member_status)
returns boolean
language sql
immutable
as $$
  select member_kind = 'human' and member_status = 'active';
$$;
