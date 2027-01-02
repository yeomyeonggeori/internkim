create table public.channel_webhook (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.company (id) on delete cascade,
  channel_id text not null check (char_length(channel_id) between 1 and 256),
  name text not null check (name = btrim(name) and char_length(name) between 1 and 64 and name !~ '[[:cntrl:]]'),
  holder_id uuid references public.member (id) on delete set null,
  address_hash text not null unique check (address_hash ~ '^[0-9a-f]{64}$'),
  created_at timestamptz not null default now(),
  last_used_at timestamptz,
  paced_until timestamptz,
  unique (company_id, channel_id, name)
);

create index channel_webhook_holder_id_idx on public.channel_webhook (holder_id);

comment on table public.channel_webhook is
  'an address an outside service posts to one messenger channel with; only the server reads or writes it, and no message is kept here';
comment on column public.channel_webhook.channel_id is
  'the messenger''s own name for the channel; the messenger on the company''s computer says whether it still takes a post';
comment on column public.channel_webhook.holder_id is
  'the member who took the address in use; the webhook belongs to its channel and outlives their leaving';
comment on column public.channel_webhook.address_hash is
  'the SHA-256 of the address''s secret, which is shown once and kept nowhere';
comment on column public.channel_webhook.paced_until is
  'when everything posted so far would have gone out at an even pace; a post is refused while this is a minute ahead';

alter table public.channel_webhook enable row level security;
revoke all on public.channel_webhook from anon, authenticated, service_role;
grant select, insert, update, delete on public.channel_webhook to service_role;

create function public.channel_webhook_take_post(target_address_hash text, posts_a_minute integer)
returns table (webhook_id uuid, company_id uuid, channel_id text, name text, retry_after_second integer)
language sql
set search_path = ''
as $$
  with pace as (
    select interval '1 minute' / posts_a_minute as between_posts
  ),
  taken as (
    update public.channel_webhook as webhook
    set last_used_at = now(),
        paced_until = greatest(webhook.paced_until, now()) + pace.between_posts
    from pace
    where webhook.address_hash = target_address_hash
      and greatest(webhook.paced_until, now()) + pace.between_posts <= now() + interval '1 minute'
    returning webhook.id, webhook.company_id, webhook.channel_id, webhook.name
  )
  select taken.id, taken.company_id, taken.channel_id, taken.name, null::integer
  from taken
  union all
  select webhook.id, webhook.company_id, webhook.channel_id, webhook.name,
    greatest(1, ceil(extract(epoch from webhook.paced_until + pace.between_posts - interval '1 minute' - now())))::integer
  from public.channel_webhook as webhook, pace
  where webhook.address_hash = target_address_hash
    and not exists (select 1 from taken);
$$;

comment on function public.channel_webhook_take_post(text, integer) is
  'the webhook an address belongs to, with one post counted against its pace; no row for an address nobody holds, and retry_after_second when it posts too often';

revoke execute on function public.channel_webhook_take_post(text, integer) from public, anon, authenticated;
grant execute on function public.channel_webhook_take_post(text, integer) to service_role;
