-- The Android app sells the same subscription and credits through Google Play,
-- as the iPhone app does through the App Store. A Google Play purchase is
-- recorded by the same four functions with target_store 'google_play':
-- store_subscription_id is the subscription's purchase token, a period is
-- keyed by the order id of its latest successful payment, and a credit pack is
-- keyed by its purchase token.
--
-- Two rules change for every store.
--
-- A company whose subscription is open through one store is refused a
-- subscription through another, as it already was a second subscription
-- through the same store and one through Stripe, so one company never pays
-- twice. Google Play replaces a subscription by issuing a new purchase token
-- that links the old one; the server cancels the old token first, so the
-- replacement is not refused.
--
-- A refund takes back permanent credits only when the purchase it refunds was
-- recorded. Google Play reports a pending purchase that was never paid as
-- cancelled, the same state a refunded one reaches, and taking credits for a
-- purchase that granted none would take what other purchases paid for.
--
-- To go back, put the check constraint back to ('app_store') once no company
-- holds a google_play subscription, and restore company_store_subscription_paid,
-- company_store_credits_bought and company_store_purchase_refunded as
-- 20261219000001_an_app_store_purchase_pays_like_stripe.sql defines them.

alter table public.company drop constraint company_subscription_store_check;
alter table public.company
  add constraint company_subscription_store_check check (subscription_store in ('app_store', 'google_play'));

comment on column public.company.subscription_store is
  'where the subscription was bought: null for Stripe or no subscription, app_store for an App Store in-app purchase, google_play for a Google Play purchase';
comment on column public.company.store_subscription_id is
  'the store''s identifier of the subscription: Apple''s original transaction for app_store, the purchase token for google_play';

create or replace function public.company_store_subscription_paid(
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
  if target_store not in ('app_store', 'google_play') then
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
  if paying.subscription_store is not null
    and (paying.subscription_store <> target_store or paying.store_subscription_id <> target_subscription)
    and paying.subscription_status in ('active', 'trialing', 'past_due') then
    raise exception 'company % already pays through another % subscription', target_company, paying.subscription_store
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

create or replace function public.company_store_credits_bought(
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
  if target_store not in ('app_store', 'google_play') then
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

create or replace function public.company_store_purchase_refunded(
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
  if refunded_kind = 'permanent' and not exists (
    select 1 from public.company_credit_entry
    where company_id = target_company and store_event_id = target_store || ':purchase:' || target_transaction
  ) then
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

revoke execute on function public.company_store_subscription_paid(uuid, text, text, text, integer, bigint, timestamptz, timestamptz)
  from public, anon, authenticated;
grant execute on function public.company_store_subscription_paid(uuid, text, text, text, integer, bigint, timestamptz, timestamptz)
  to service_role;
revoke execute on function public.company_store_credits_bought(uuid, text, text, bigint)
  from public, anon, authenticated;
grant execute on function public.company_store_credits_bought(uuid, text, text, bigint)
  to service_role;
revoke execute on function public.company_store_purchase_refunded(uuid, text, text, text, bigint)
  from public, anon, authenticated;
grant execute on function public.company_store_purchase_refunded(uuid, text, text, text, bigint)
  to service_role;
