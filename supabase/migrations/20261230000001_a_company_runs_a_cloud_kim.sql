create table public.cloud_kim (
  company_id uuid primary key references public.company(id) on delete cascade,
  offered_at timestamptz not null default now(),
  box_key text unique,
  started_at timestamptz,
  constraint cloud_kim_box_key_is_a_key check (box_key ~ '^[A-Za-z0-9_-]{43}$'),
  constraint cloud_kim_starts_with_its_box check ((box_key is null) = (started_at is null))
);

alter table public.cloud_kim enable row level security;

revoke all on table public.cloud_kim from public, anon, authenticated;
grant select, insert, update, delete on table public.cloud_kim to service_role;

comment on table public.cloud_kim is
  'the companies that may run their box in our cloud. A row is the offer; box_key is the box of the company that runs there since started_at, and null while none does. The container and the private keys of the box are kept by the cloud-kim worker under the company ID';
