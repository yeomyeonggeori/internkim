begin;
create extension if not exists pgtap with schema extensions;
select plan(19);

insert into public.company (id, name, slug, country, locale, timezone)
values
  ('a9e00000-0000-4000-8000-000000000001', 'First', 'agent-store-first', 'KR', 'ko', 'Asia/Seoul'),
  ('a9e00000-0000-4000-8000-000000000002', 'Second', 'agent-store-second', 'KR', 'ko', 'Asia/Seoul');

insert into public.box (public_key, company_id, encryption_key, site)
values
  ('first-box', 'a9e00000-0000-4000-8000-000000000001', rpad('first-box-encryption', 43, 'A'), 'office'),
  ('first-follower', 'a9e00000-0000-4000-8000-000000000001', rpad('first-follower-encryption', 43, 'A'), 'office'),
  ('second-box', 'a9e00000-0000-4000-8000-000000000002', rpad('second-box-encryption', 43, 'A'), 'office');
insert into public.company_lease (company_id, holder_key)
values
  ('a9e00000-0000-4000-8000-000000000001', 'first-box'),
  ('a9e00000-0000-4000-8000-000000000002', 'second-box')
on conflict (company_id) do update set holder_key = excluded.holder_key;

create function pg_temp.arrives_with(token text, company text, box text) returns void language sql as $$
  select
    set_config('request.headers', jsonb_build_object('authorization', 'Bearer ' || token)::text, true),
    set_config('request.jwt.claims', jsonb_build_object(
      'role', 'authenticated',
      'exp', extract(epoch from now() + interval '1 hour')::bigint,
      'app_metadata', jsonb_build_object('company_id', company, 'fleet_id', box)
    )::text, true);
$$;

select pg_temp.arrives_with('first-token', 'a9e00000-0000-4000-8000-000000000001', 'first-box');
select ok(public.open_agent_store() > now(), 'the computer that holds a company opens its agent store');
select pg_temp.arrives_with('second-token', 'a9e00000-0000-4000-8000-000000000002', 'second-box');
select ok(public.open_agent_store() > now(), 'and so does the computer of another company');

select pg_temp.arrives_with('follower-token', 'a9e00000-0000-4000-8000-000000000001', 'first-follower');
select throws_ok('select public.open_agent_store()', '42501', null, 'a computer that follows the holder is refused');
select pg_temp.arrives_with('member-token', 'a9e00000-0000-4000-8000-000000000001', null);
select throws_ok('select public.open_agent_store()', '42501', null, 'a session that names no computer is refused');

select is_empty(
  $$select class.relname from pg_class class
    where class.relnamespace = 'agent_store'::regnamespace and class.relkind = 'r'
      and (not class.relrowsecurity or not exists (select 1 from pg_policy where polrelid = class.oid))$$,
  'every table of the agent store hides other companies'
);

select is_empty(
  $$select class.relname from pg_class class
    where class.relnamespace = 'agent_store'::regnamespace and class.relkind = 'r'
      and class.relname <> 'schema_migration'
      and not exists (
        select 1 from pg_attribute
        where attrelid = class.oid and attname = 'company_id' and attnotnull
      )$$,
  'every row of the agent store names its company'
);

select ok(
  not has_schema_privilege('anon', 'agent_store', 'usage')
    and not has_schema_privilege('authenticated', 'agent_store', 'usage')
    and not has_schema_privilege('service_role', 'agent_store', 'usage'),
  'nobody reaches the agent store through the API'
);

select is_empty(
  $$select class.relname from pg_class class
    where class.relnamespace in ('public'::regnamespace, 'auth'::regnamespace, 'vault'::regnamespace, 'internal'::regnamespace)
      and class.relkind in ('r', 'v', 'p')
      and has_table_privilege('agent_store_writer', class.oid, 'select')$$,
  'the agent store writer reads nothing of the record'
);

select ok(
  not rolsuper and not rolbypassrls and not rolcreaterole and not rolcreatedb,
  'the agent store writer cannot step around a policy'
) from pg_roles where rolname = 'agent_store_writer';

set local role agent_store_writer;

set local agent_store.login = 'first-token';
insert into agent_store.person (person_id, display_name, created_at, updated_at) values ('first-member', '이샘플', now(), now());
insert into agent_store.person_email (person_email_id, person_id, email, is_primary, created_at)
values ('first-email', 'first-member', 'moved@example.com', true, now());

set local agent_store.login = 'second-token';
select is_empty('select * from agent_store.person', 'a company does not see the people of another');

insert into agent_store.person (person_id, display_name, created_at, updated_at) values ('second-member', '박예시', now(), now());
select lives_ok(
  $$insert into agent_store.person_email (person_email_id, person_id, email, is_primary, created_at)
    values ('second-email', 'second-member', 'moved@example.com', true, now())$$,
  'an address one company keeps does not stop another from keeping it'
);

select throws_ok(
  $$insert into agent_store.person (person_id, display_name, created_at, updated_at, company_id)
    values ('forged-member', '최견본', now(), now(), 'a9e00000-0000-4000-8000-000000000001')$$,
  '42501',
  null,
  'a company cannot write into another'
);

update agent_store.person set display_name = 'changed' where person_id = 'first-member';
delete from agent_store.person where person_id = 'first-member';

set local agent_store.login = '';
select throws_ok('select * from agent_store.person', '28000', null, 'a query that names no login is told so');

select throws_ok(
  $$insert into agent_store.person (person_id, display_name, created_at, updated_at) values ('nobodys-member', '최견본', now(), now())$$,
  '28000',
  null,
  'and writes nothing'
);

set local agent_store.login = 'follower-token';
select throws_ok('select * from agent_store.person', '28000', null, 'a login the database did not accept reaches nothing');

set local agent_store.login = 'first-token';
select results_eq(
  'select display_name from agent_store.person',
  $$values ('이샘플')$$,
  'a company cannot change or delete the rows of another'
);

reset role;

update public.company_lease set holder_key = 'first-follower' where company_id = 'a9e00000-0000-4000-8000-000000000001';
set local role agent_store_writer;
select throws_ok('select * from agent_store.person', '28000', null, 'a computer another has taken over from reaches the store no more');
reset role;

delete from public.box where public_key = 'second-box';
select is_empty(
  $$select 1 from internal.agent_store_login where box_key = 'second-box'$$,
  'letting a computer go ends its logins'
);

delete from public.company where id = 'a9e00000-0000-4000-8000-000000000001';
select is_empty(
  $$select 1 from agent_store.person where person_id = 'first-member'$$,
  'removing a company removes what its agent kept'
);

select * from finish();
rollback;
