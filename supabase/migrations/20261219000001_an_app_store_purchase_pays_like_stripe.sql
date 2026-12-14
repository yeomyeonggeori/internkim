-- The iPhone app sells the same subscription and credits through the App
-- Store, because Apple lets an app sell digital goods only through in-app
-- purchase. A company still holds one subscription and one balance, whichever
-- store took the money, so the web and the phone show the same plan.
--
-- subscription_store says where the subscription was bought: null for Stripe
-- or none, 'app_store' for Apple. Apple cannot bill per seat, so the phone sells
-- one product per seat count and store_subscribed_seats records which one was
-- bought. store_subscription_id is Apple's original transaction, which every
-- renewal and upgrade of that subscription carries.
--
-- Every App Store transaction the server confirms with Apple is written once:
-- company_credit_entry.store_event_id carries it, as stripe_event_id carries a
-- Stripe event. A transaction that opens a subscription period (the first, a
-- renewal or an upgrade) expires what was left and grants the new period, as a
-- Stripe invoice that opens a period does.
--
-- A company whose Stripe subscription is still open is refused an App Store
-- subscription, and Stripe checkout already refuses a company whose
-- subscription_status is open, so one company never pays twice.
--
-- To go back, drop the four functions, restore
-- internal.company_billing_is_written_by_the_server() as
-- 20261117000001_the_subscription_decides_who_pays_for_models.sql defines it,
-- and drop the added columns and constraint.

alter table public.company
  add column subscription_store text check (subscription_store in ('app_store')),
  add column store_subscription_id text,
  add column store_subscribed_seats integer check (store_subscribed_seats > 0),
  add constraint company_store_subscription_is_one_company unique (subscription_store, store_subscription_id);

comment on column public.company.subscription_store is
  'where the subscription was bought: null for Stripe or no subscription, app_store for an App Store in-app purchase';
comment on column public.company.store_subscription_id is
  'the store''s identifier of the subscription, Apple''s original transaction for app_store';
comment on column public.company.store_subscribed_seats is
  'how many seats the store subscription pays for; a store sells one product per seat count';

alter table public.company_credit_entry add column store_event_id text unique;

comment on column public.company_credit_entry.store_event_id is
  'the store transaction this line records, as store:kind:transaction, so a transaction confirmed twice is written once';

create function public.company_store_subscription_paid(
  target_company uuid,
  target_store text,
  target_subscription text,
  target_transaction text,
  subscribed_seats integer,
  granted_credits bigint,
  period_ends_at timestamptz,
  paid_at timestamptz
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  event_id text := target_store || ':period:' || target_transaction;
  paying public.company;
begin
  if target_store not in ('app_store') then
    raise exception 'no store is called %', target_store using errcode = '22023';
  end if;
  if exists (select 1 from public.company_credit_entry where store_event_id = event_id) then
    return;
  end if;

  select * into paying from public.company where id = target_company for update;
  if not found then
    raise exception 'no company % for store transaction %', target_company, target_transaction
      using errcode = 'P0002';
  end if;
  if paying.stripe_subscription_id is not null
    and paying.subscription_store is null
    and paying.subscription_status not in ('canceled', 'incomplete_expired') then
    raise exception 'company % already pays through Stripe', target_company
      using hint = 'subscription_held_by_stripe';
  end if;
  if paying.subscription_store = target_store
    and paying.store_subscription_id <> target_subscription
    and paying.subscription_status in ('active', 'trialing', 'past_due') then
    raise exception 'company % already pays through another % subscription', target_company, target_store
      using hint = 'subscription_held_by_another_account';
  end if;

  if paying.subscription_credits > 0 then
    insert into public.company_credit_entry (company_id, credit_kind, entry_kind, credits)
    values (target_company, 'subscription', 'expiry', -paying.subscription_credits);
  end if;
  if granted_credits > 0 then
    insert into public.company_credit_entry (company_id, credit_kind, entry_kind, credits, store_event_id)
    values (target_company, 'subscription', 'grant', granted_credits, event_id);
  end if;

  update public.company
  set subscription_store = target_store,
      store_subscription_id = target_subscription,
      store_subscribed_seats = subscribed_seats,
      subscription_status = 'active',
      subscription_status_at = greatest(subscription_status_at, paid_at),
      subscription_ends_at = greatest(subscription_ends_at, period_ends_at)
  where id = target_company;
end;
$$;

create function public.company_store_subscription_changed(
  target_company uuid,
  target_store text,
  target_subscription text,
  target_status text,
  status_at timestamptz
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  left_over bigint;
begin
  if target_status not in ('past_due', 'canceled') then
    raise exception 'a store subscription becomes past_due or canceled, not %', target_status
      using errcode = '22023';
  end if;

  update public.company
  set subscription_status = target_status,
      subscription_status_at = status_at
  where id = target_company
    and subscription_store = target_store
    and store_subscription_id = target_subscription
    and (subscription_status_at is null or subscription_status_at <= status_at)
  returning subscription_credits into left_over;

  if target_status = 'canceled' and left_over > 0 then
    insert into public.company_credit_entry (company_id, credit_kind, entry_kind, credits)
    values (target_company, 'subscription', 'expiry', -left_over);
  end if;
end;
$$;

create function public.company_store_credits_bought(
  target_company uuid,
  target_store text,
  target_transaction text,
  bought_credits bigint
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  event_id text := target_store || ':purchase:' || target_transaction;
begin
  if target_store not in ('app_store') then
    raise exception 'no store is called %', target_store using errcode = '22023';
  end if;
  if exists (select 1 from public.company_credit_entry where store_event_id = event_id) then
    return;
  end if;
  if not exists (select 1 from public.company where id = target_company) then
    raise exception 'no company % for store transaction %', target_company, target_transaction
      using errcode = 'P0002';
  end if;

  insert into public.company_credit_entry (company_id, credit_kind, entry_kind, credits, store_event_id)
  values (target_company, 'permanent', 'purchase', bought_credits, event_id);
end;
$$;

create function public.company_store_purchase_refunded(
  target_company uuid,
  target_store text,
  target_transaction text,
  refunded_kind text,
  refunded_credits bigint
)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  event_id text := target_store || ':refund:' || target_transaction;
  balance bigint;
  taken bigint;
begin
  if refunded_kind not in ('subscription', 'permanent') then
    raise exception 'credits of kind % cannot be refunded', refunded_kind
      using errcode = '22023';
  end if;
  if exists (select 1 from public.company_credit_entry where store_event_id = event_id) then
    return 0;
  end if;

  select case refunded_kind when 'subscription' then subscription_credits else permanent_credits end
  into balance
  from public.company
  where id = target_company
  for update;
  if not found then
    raise exception 'no company % for store transaction %', target_company, target_transaction
      using errcode = 'P0002';
  end if;

  taken := least(greatest(refunded_credits, 0), balance);
  if taken > 0 then
    insert into public.company_credit_entry (company_id, credit_kind, entry_kind, credits, store_event_id)
    values (target_company, refunded_kind, 'refund', -taken, event_id);
  end if;
  return taken;
end;
$$;

create or replace function internal.company_billing_is_written_by_the_server()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if current_user not in ('anon', 'authenticated') then
    return new;
  end if;
  if (new.stripe_customer_id, new.stripe_subscription_id, new.subscription_status, new.subscription_status_at,
      new.subscription_ends_at, new.subscription_credits, new.permanent_credits,
      new.subscription_store, new.store_subscription_id, new.store_subscribed_seats)
    is distinct from
     (case when tg_op = 'UPDATE' then
        (old.stripe_customer_id, old.stripe_subscription_id, old.subscription_status, old.subscription_status_at,
         old.subscription_ends_at, old.subscription_credits, old.permanent_credits,
         old.subscription_store, old.store_subscription_id, old.store_subscribed_seats)
      else (null::text, null::text, null::text, null::timestamptz, null::timestamptz, 0::bigint, 0::bigint,
         null::text, null::text, null::integer) end) then
    raise exception 'a company''s subscription and credits are written by the server'
      using errcode = '42501';
  end if;
  if tg_op = 'UPDATE' and new.uses_own_model_key is distinct from old.uses_own_model_key then
    raise exception 'who pays for a company''s model calls is written by the server'
      using errcode = '42501';
  end if;
  return new;
end;
$$;

revoke execute on function public.company_store_subscription_paid(uuid, text, text, text, integer, bigint, timestamptz, timestamptz)
  from public, anon, authenticated;
grant execute on function public.company_store_subscription_paid(uuid, text, text, text, integer, bigint, timestamptz, timestamptz)
  to service_role;
revoke execute on function public.company_store_subscription_changed(uuid, text, text, text, timestamptz)
  from public, anon, authenticated;
grant execute on function public.company_store_subscription_changed(uuid, text, text, text, timestamptz)
  to service_role;
revoke execute on function public.company_store_credits_bought(uuid, text, text, bigint)
  from public, anon, authenticated;
grant execute on function public.company_store_credits_bought(uuid, text, text, bigint)
  to service_role;
revoke execute on function public.company_store_purchase_refunded(uuid, text, text, text, bigint)
  from public, anon, authenticated;
grant execute on function public.company_store_purchase_refunded(uuid, text, text, text, bigint)
  to service_role;
