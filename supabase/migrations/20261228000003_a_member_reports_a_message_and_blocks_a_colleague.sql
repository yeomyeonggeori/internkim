create table public.message_report (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.company (id) on delete cascade,
  reporter_id uuid not null references public.member (id) on delete cascade,
  reported_kind text not null check (reported_kind in ('message', 'agent', 'member')),
  reported_member_id uuid references public.member (id) on delete cascade,
  conversation_id text not null check (char_length(conversation_id) <= 256),
  message_id text check (char_length(message_id) <= 256),
  message_text text check (char_length(message_text) <= 8000),
  reported_author_key text check (char_length(reported_author_key) between 1 and 256),
  reason text not null check (reason in ('abuse', 'sexual', 'dangerous', 'other')),
  comment text check (char_length(comment) <= 1000),
  reported_at timestamptz not null default now(),
  resolution text check (resolution in ('removed', 'dismissed')),
  resolved_at timestamptz,
  resolved_by uuid references public.member (id) on delete set null,
  removal_started_at timestamptz,
  constraint message_report_agent_names_no_member check ((reported_kind = 'agent') = (reported_member_id is null)),
  constraint message_report_member_names_no_message check ((reported_kind = 'member') = (message_id is null)),
  constraint message_report_message_keeps_its_text check ((reported_kind = 'member') = (message_text is null)),
  constraint message_report_message_keeps_its_author_key check ((reported_kind = 'member') = (reported_author_key is null)),
  constraint message_report_member_takes_no_resolution check (reported_kind <> 'member' or resolution is null),
  constraint message_report_resolution_is_dated check (resolution is null or resolved_at is not null),
  constraint message_report_reporter_is_not_reported check (reporter_id <> reported_member_id)
);

create unique index message_report_reporter_id_message_id_key
  on public.message_report (reporter_id, message_id) where message_id is not null;
create unique index message_report_reporter_id_reported_member_id_pending_key
  on public.message_report (reporter_id, reported_member_id) where reported_kind = 'member' and resolved_at is null;
create index message_report_company_id_resolved_at_idx
  on public.message_report (company_id, resolved_at);

comment on table public.message_report is
  'a member''s report of a message, an agent answer or a person, read by the company''s administrators and pending until one of them resolves it';
comment on column public.message_report.message_text is
  'the reported message as the reporter saw it, so the report stands after the message is edited or deleted';
comment on column public.message_report.reported_author_key is
  'the messenger key the company host named as the author when the message was reported, so the message can be removed after its author leaves or changes address';
comment on column public.message_report.removal_started_at is
  'when the server began deleting the reported message on the company host; for two minutes nobody else resolves the report';
comment on column public.message_report.resolution is
  'what the administrator did with a reported message; a report about a person is resolved without one';

create table public.member_block (
  member_id uuid not null references public.member (id) on delete cascade,
  blocked_member_id uuid not null references public.member (id) on delete cascade,
  blocked_at timestamptz not null default now(),
  primary key (member_id, blocked_member_id),
  check (member_id <> blocked_member_id)
);

create index member_block_blocked_member_id_idx on public.member_block (blocked_member_id);

comment on table public.member_block is
  'a colleague a member blocked, kept by that member alone';

create function internal.company_has_another_administrator()
returns boolean
language sql
security definer
stable
set search_path = ''
as $$
  select exists (
    select 1
    from public.member
    where member.company_id = internal.company_of_member(public.my_member())
      and member.is_admin
      and member.is_working
      and member.id <> public.my_member()
  );
$$;

comment on function internal.company_has_another_administrator() is
  'whether the caller''s company has a working administrator besides the caller, who then reads the reports about the caller instead';

alter table public.message_report enable row level security;
alter table public.member_block enable row level security;

create policy message_report_read_by_admin on public.message_report
  for select to authenticated
  using (
    company_id = internal.company_of_member(public.my_member())
    and public.is_company_admin()
    and (reported_member_id is distinct from public.my_member() or not internal.company_has_another_administrator())
  );

create policy message_report_resolved_by_admin on public.message_report
  for update to authenticated
  using (
    company_id = internal.company_of_member(public.my_member())
    and public.is_company_admin()
    and (reported_member_id is distinct from public.my_member() or not internal.company_has_another_administrator())
    and resolved_at is null
  )
  with check (resolved_at is not null and resolved_by = public.my_member());

create policy member_block_read_by_its_member on public.member_block
  for select to authenticated
  using (member_id = public.my_member());

create policy member_block_made_by_its_member on public.member_block
  for insert to authenticated
  with check (
    member_id = public.my_member()
    and internal.company_of_member(blocked_member_id) = internal.company_of_member(public.my_member())
  );

create policy member_block_lifted_by_its_member on public.member_block
  for delete to authenticated
  using (member_id = public.my_member());

revoke all on public.message_report from anon, authenticated, service_role;
revoke all on public.member_block from anon, authenticated, service_role;
grant select on public.message_report to authenticated;
grant update (resolution, resolved_at, resolved_by) on public.message_report to authenticated;
grant all on public.message_report to service_role;
grant select, insert, delete on public.member_block to authenticated;
grant all on public.member_block to service_role;

create function internal.message_report_is_filed_pending()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if exists (
    select 1
    from public.member
    where member.id in (new.reporter_id, new.reported_member_id)
      and member.company_id <> new.company_id
  ) then
    raise exception 'report % names a member outside company %', new.id, new.company_id
      using errcode = '23514';
  end if;
  new.reported_at := now();
  new.resolution := null;
  new.resolved_at := null;
  new.resolved_by := null;
  new.removal_started_at := null;
  return new;
end;
$$;

comment on function internal.message_report_is_filed_pending() is
  'a report is filed now and pending, by and about members of its company, whatever the insert said about when or how it was resolved';

create trigger message_report_is_filed_pending
before insert on public.message_report
for each row execute function internal.message_report_is_filed_pending();

create function internal.message_report_is_resolved_once()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  is_the_server boolean := current_user = 'service_role';
  removal_is_under_way boolean := coalesce(old.removal_started_at > now() - interval '2 minutes', false);
begin
  if old.resolved_at is not null and new.resolved_by is null
    and to_jsonb(new) - 'resolved_by' = to_jsonb(old) - 'resolved_by' then
    return new;
  end if;
  if old.resolved_at is not null then
    raise exception 'report % was resolved at % and is not resolved again', old.id, old.resolved_at
      using errcode = '55000';
  end if;
  if to_jsonb(new) - 'removal_started_at' = to_jsonb(old) - 'removal_started_at'
    and (new.removal_started_at is distinct from old.removal_started_at
      or (is_the_server and new.removal_started_at is not null)) then
    if not is_the_server then
      raise exception 'report % is claimed for removal only by the server', old.id
        using errcode = '42501';
    end if;
    if new.removal_started_at is null then
      return new;
    end if;
    if removal_is_under_way then
      raise exception 'report % is being removed since %', old.id, old.removal_started_at
        using errcode = '55000';
    end if;
    new.removal_started_at := now();
    return new;
  end if;
  if removal_is_under_way and not is_the_server then
    raise exception 'report % is being removed since % and is resolved by that removal', old.id, old.removal_started_at
      using errcode = '55000';
  end if;
  if new.resolution = 'removed' and not is_the_server then
    raise exception 'report % is recorded as removed only by the server, once the company host deleted the message', old.id
      using errcode = '42501';
  end if;
  if (new.reported_kind = 'member') <> (new.resolution is null) then
    raise exception 'report % of a % does not take the resolution %', old.id, new.reported_kind, coalesce(new.resolution, 'none')
      using errcode = '23514';
  end if;
  new.resolved_at := now();
  if not is_the_server then
    new.resolved_by := public.my_member();
  end if;
  return new;
end;
$$;

comment on function internal.message_report_is_resolved_once() is
  'a report is resolved once, now, by the member who decided, and forgets the resolver only when they leave; removed is written only by the server after the company host deleted the message, and while the server is removing it, for two minutes at most, nobody else resolves it';

create trigger message_report_is_resolved_once
before update on public.message_report
for each row execute function internal.message_report_is_resolved_once();

create function public.member_block_counterparts_for(target_member uuid)
returns setof uuid
language sql
security definer
stable
set search_path = ''
as $$
  select member_block.blocked_member_id
  from public.member_block
  where member_block.member_id = target_member
  union
  select member_block.member_id
  from public.member_block
  where member_block.blocked_member_id = target_member;
$$;

comment on function public.member_block_counterparts_for(uuid) is
  'every member the target blocked and every member who blocked the target, for the company host refusing a direct message between them';

create function public.forget_resolved_message_reports()
returns void
language sql
security definer
set search_path = ''
as $$
  delete from public.message_report where message_report.resolved_at < now() - interval '90 days';
$$;

comment on function public.forget_resolved_message_reports() is
  'removes the reports resolved more than ninety days ago';

select cron.schedule('forget-resolved-message-reports', '41 3 * * *', 'select public.forget_resolved_message_reports()');

revoke all on function internal.company_has_another_administrator() from public, anon;
grant execute on function internal.company_has_another_administrator() to authenticated;
revoke all on function public.member_block_counterparts_for(uuid) from public, anon, authenticated;
grant execute on function public.member_block_counterparts_for(uuid) to service_role;
revoke all on function public.forget_resolved_message_reports() from public, anon, authenticated;
revoke all on function internal.message_report_is_filed_pending() from public, anon, authenticated;
revoke all on function internal.message_report_is_resolved_once() from public, anon, authenticated;

create function internal.tell_the_operator_of_an_agent_report()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  project_url text;
  job_secret text;
begin
  select decrypted_secret into project_url from vault.decrypted_secrets where name = 'project_url';
  select decrypted_secret into job_secret from vault.decrypted_secrets where name = 'scheduled_job_secret';
  if coalesce(project_url, '') = '' or job_secret is null then
    raise warning 'the operator is not told of agent answer report %: the vault holds no %', new.id,
      concat_ws(' and ',
        case when coalesce(project_url, '') = '' then 'project_url' end,
        case when job_secret is null then 'scheduled_job_secret' end);
    return null;
  end if;
  perform net.http_post(
    url := rtrim(project_url, '/') || '/functions/v1/tell-the-operator-of-an-agent-report',
    headers := jsonb_build_object('Authorization', 'Bearer ' || job_secret, 'Content-Type', 'application/json'),
    body := jsonb_build_object('reportID', new.id),
    timeout_milliseconds := 10000
  );
  return null;
end;
$$;

comment on function internal.tell_the_operator_of_an_agent_report() is
  'asks tell-the-operator-of-an-agent-report to mail the operator about a report of an agent answer; the request leaves after the report is written, so a mail that fails never refuses the report';

revoke all on function internal.tell_the_operator_of_an_agent_report() from public, anon, authenticated;

create trigger message_report_agent_answer_tells_the_operator
after insert on public.message_report
for each row when (new.reported_kind = 'agent')
execute function internal.tell_the_operator_of_an_agent_report();

create function public.member_block_pairs_of(target_company uuid)
returns table (blocking_key text, blocked_key text)
language sql
security definer
stable
set search_path = ''
as $$
  select blocking.messenger ->> 'buzz', blocked.messenger ->> 'buzz'
  from public.member_block
  join public.member as blocking on blocking.id = member_block.member_id
  join public.member as blocked on blocked.id = member_block.blocked_member_id
  where blocking.company_id = target_company
    and blocked.company_id = target_company
    and blocking.messenger ? 'buzz'
    and blocked.messenger ? 'buzz';
$$;

comment on function public.member_block_pairs_of(uuid) is
  'every block in the company as the two members'' messenger keys, for the company host copying them to its messenger; a block where either member has no messenger key is left out';

revoke all on function public.member_block_pairs_of(uuid) from public, anon, authenticated;
grant execute on function public.member_block_pairs_of(uuid) to service_role;
