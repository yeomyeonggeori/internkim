begin;
create extension if not exists pgtap with schema extensions;
select plan(14);

insert into auth.users (id, email) values
  ('56100000-0000-0000-0000-000000000001', 'plugin-admin@example.com'),
  ('56100000-0000-0000-0000-000000000002', 'plugin-member@example.com'),
  ('56100000-0000-0000-0000-000000000003', 'plugin-elsewhere@example.com');
insert into public.company (id, name, slug, country, locale, timezone, currency_code) values
  ('56100000-0000-0000-0000-0000000000a0', 'Plugin Sample', 'plugin-sample', 'KR', 'ko', 'Asia/Seoul', 'KRW'),
  ('56100000-0000-0000-0000-0000000000a1', 'Plugin Elsewhere', 'plugin-elsewhere', 'KR', 'ko', 'Asia/Seoul', 'KRW');
insert into public.member (id, company_id, email, user_id, status, is_admin, name) values
  ('56100000-0000-0000-0000-0000000000b1', '56100000-0000-0000-0000-0000000000a0', 'plugin-admin@example.com',
   '56100000-0000-0000-0000-000000000001', 'active', true, '이샘플'),
  ('56100000-0000-0000-0000-0000000000b2', '56100000-0000-0000-0000-0000000000a0', 'plugin-member@example.com',
   '56100000-0000-0000-0000-000000000002', 'active', false, '박예시'),
  ('56100000-0000-0000-0000-0000000000b3', '56100000-0000-0000-0000-0000000000a1', 'plugin-elsewhere@example.com',
   '56100000-0000-0000-0000-000000000003', 'active', true, '최견본');

select throws_ok($$insert into public.company_plugin (company_id, name, repository, commit)
  values ('56100000-0000-0000-0000-0000000000a0', 'short commit', 'https://example.com/plugins.git', 'abc1234')$$, '23514', null,
  'a plugin names the full commit it was read at');
select throws_ok($$insert into public.company_plugin (company_id, name, repository, commit, path)
  values ('56100000-0000-0000-0000-0000000000a0', 'rooted path', 'https://example.com/plugins.git',
          '0123456789abcdef0123456789abcdef01234567', '/plugins/sample')$$, '23514', null,
  'a plugin''s directory is written without a leading or trailing slash');

set local role authenticated;
select set_config('request.jwt.claim.sub', '56100000-0000-0000-0000-000000000001', true);
select lives_ok($$insert into public.company_plugin (company_id, name, repository, commit, path, servers, installed_by) values
  ('56100000-0000-0000-0000-0000000000a0', 'sample-calendar', 'https://example.com/plugins.git',
   '0123456789abcdef0123456789abcdef01234567', 'plugins/sample-calendar',
   '[{"name": "samplecalendar", "url": "https://calendar.example.com/mcp", "scopes": []}]',
   '56100000-0000-0000-0000-0000000000b1')$$,
  'an administrator installs a plugin');
select throws_ok($$insert into public.company_plugin (company_id, name, repository, commit, installed_by) values
  ('56100000-0000-0000-0000-0000000000a0', 'installed in another''s name', 'https://example.com/plugins.git',
   '0123456789abcdef0123456789abcdef01234567', '56100000-0000-0000-0000-0000000000b2')$$, '42501', null,
  'an administrator installs a plugin only in their own name');
update public.company_plugin set commit = '89abcdef0123456789abcdef0123456789abcdef' where name = 'sample-calendar';
select is((select commit from public.company_plugin where name = 'sample-calendar'), '89abcdef0123456789abcdef0123456789abcdef',
  'an administrator moves a plugin to another commit');

select set_config('request.jwt.claim.sub', '56100000-0000-0000-0000-000000000002', true);
select is((select count(*)::integer from public.company_plugin), 1, 'a member reads the plugins their company installed');
select throws_ok($$insert into public.company_plugin (company_id, name, repository, commit, installed_by) values
  ('56100000-0000-0000-0000-0000000000a0', '몰래', 'https://example.com/plugins.git',
   '0123456789abcdef0123456789abcdef01234567', '56100000-0000-0000-0000-0000000000b2')$$, '42501', null,
  'a member who is not an administrator installs no plugin');
update public.company_plugin set commit = '0123456789abcdef0123456789abcdef01234567';
delete from public.company_plugin;

select set_config('request.jwt.claim.sub', '56100000-0000-0000-0000-000000000003', true);
select is((select count(*)::integer from public.company_plugin), 0, 'another company''s administrator sees no plugin of this one');
select throws_ok($$insert into public.company_plugin (company_id, name, repository, commit, installed_by) values
  ('56100000-0000-0000-0000-0000000000a0', 'planted', 'https://example.com/plugins.git',
   '0123456789abcdef0123456789abcdef01234567', '56100000-0000-0000-0000-0000000000b3')$$, '42501', null,
  'another company''s administrator installs no plugin here');
delete from public.company_plugin;
reset role;

select is((select commit from public.company_plugin where name = 'sample-calendar'), '89abcdef0123456789abcdef0123456789abcdef',
  'a member who is not an administrator moves no plugin');
select is((select count(*)::integer from public.company_plugin), 1,
  'neither a member nor another company removes a plugin');

set local role authenticated;
select set_config('request.jwt.claim.sub', '56100000-0000-0000-0000-000000000001', true);
delete from public.company_plugin where name = 'sample-calendar';
reset role;
select is((select count(*)::integer from public.company_plugin), 0, 'an administrator removes a plugin');

insert into public.company_plugin (company_id, name, repository, commit, installed_by) values
  ('56100000-0000-0000-0000-0000000000a0', 'sample-calendar', 'https://example.com/plugins.git',
   '0123456789abcdef0123456789abcdef01234567', '56100000-0000-0000-0000-0000000000b1');
select throws_ok($$insert into public.company_plugin (company_id, name, repository, commit) values
  ('56100000-0000-0000-0000-0000000000a0', 'sample-calendar', 'https://example.com/other.git',
   '0123456789abcdef0123456789abcdef01234567')$$, '23505', null,
  'a company installs one plugin by a name');
delete from public.member where id = '56100000-0000-0000-0000-0000000000b1';
select is((select installed_by from public.company_plugin where name = 'sample-calendar'), null,
  'a plugin outlives the administrator who installed it');

select * from finish();
rollback;
