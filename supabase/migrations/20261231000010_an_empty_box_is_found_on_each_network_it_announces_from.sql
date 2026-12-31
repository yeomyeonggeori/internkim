create table public.empty_box_network (
  public_key text not null references public.empty_box (public_key) on delete cascade,
  family text not null check (family in ('ipv4', 'ipv6')),
  network text not null,
  announced_at timestamptz not null default now(),
  primary key (public_key, family)
);

create index empty_box_network_at_network on public.empty_box_network (network, announced_at desc);

alter table public.empty_box_network enable row level security;

revoke all on public.empty_box_network from public, anon, authenticated;
grant select, insert, update, delete on public.empty_box_network to service_role;

comment on table public.empty_box_network is
  'the network an empty box last announced from over IPv4 and over IPv6: a whole IPv4 address, or the /64 every device in one office shares; an administrator is listed the boxes on the network their own request comes from';

drop index public.empty_box_at_address;
