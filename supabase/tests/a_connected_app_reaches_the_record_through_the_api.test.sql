begin;
create extension if not exists pgtap with schema extensions;
select plan(5);

select is(
  (select setting from (
    select unnest(rolconfig) as setting from pg_roles where rolname = 'authenticator'
  ) settings where setting like 'pgrst.db_pre_request=%'),
  'pgrst.db_pre_request=public.refuse_a_connected_app',
  'every request PostgREST answers is asked about first'
);

set local request.jwt.claims = '{"sub":"79000000-0000-0000-0000-000000000011","role":"authenticated","client_id":"an-app"}';
select throws_ok('select public.refuse_a_connected_app()', 'PT403', null, 'an app a member connected is refused');

set local request.jwt.claims = '{"sub":"79000000-0000-0000-0000-000000000011","role":"authenticated"}';
select lives_ok('select public.refuse_a_connected_app()', 'the member signed in to the app is not');

set local request.jwt.claims = '';
select lives_ok('select public.refuse_a_connected_app()', 'nor is a request that names nobody');

select is(
  (select count(*)::integer from pg_policies
   where permissive = 'RESTRICTIVE' and cmd = 'ALL'
     and (schemaname, tablename) in (('storage', 'objects'), ('realtime', 'messages'))
     and policyname like '%_closed_to_a_connected_app'),
  2,
  'files and live channels, which PostgREST does not answer, are closed to an app too'
);

select * from finish();
rollback;
