begin;
create extension if not exists pgtap with schema extensions;
select plan(12);

insert into public.company (id, name, slug, country, locale, timezone)
values
  ('a9e00000-0000-4000-8000-000000000001', 'First', 'agent-store-first', 'KR', 'ko', 'Asia/Seoul'),
  ('a9e00000-0000-4000-8000-000000000002', 'Second', 'agent-store-second', 'KR', 'ko', 'Asia/Seoul');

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

set local agent_store.company = 'a9e00000-0000-4000-8000-000000000001';
insert into agent_store.person (person_id, display_name, created_at, updated_at) values ('first-member', '이샘플', now(), now());
insert into agent_store.person_email (person_email_id, person_id, email, is_primary, created_at)
values ('first-email', 'first-member', 'moved@example.com', true, now());

set local agent_store.company = 'a9e00000-0000-4000-8000-000000000002';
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

set local agent_store.company = '';
select is_empty('select * from agent_store.person', 'a connection that names no company sees nothing');

select throws_ok(
  $$insert into agent_store.person (person_id, display_name, created_at, updated_at) values ('nobodys-member', '최견본', now(), now())$$,
  null,
  null,
  'a connection that names no company writes nothing'
);

set local agent_store.company = 'a9e00000-0000-4000-8000-000000000001';
select results_eq(
  'select display_name from agent_store.person',
  $$values ('이샘플')$$,
  'a company cannot change or delete the rows of another'
);

reset role;

delete from public.company where id = 'a9e00000-0000-4000-8000-000000000001';
select is_empty(
  $$select 1 from agent_store.person where person_id = 'first-member'$$,
  'removing a company removes what its agent kept'
);

select * from finish();
rollback;
