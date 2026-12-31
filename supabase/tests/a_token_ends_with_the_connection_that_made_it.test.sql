begin;
create extension if not exists pgtap with schema extensions;
select plan(4);

insert into public.company (id, name, slug, country, locale, timezone) values
  ('7a500000-0000-0000-0000-0000000000c1', 'Connection Company', 'connection-company', 'KR', 'ko', 'Asia/Seoul');

insert into public.member (id, company_id, email, status) values
  ('7a500000-0000-0000-0000-0000000000a1', '7a500000-0000-0000-0000-0000000000c1', 'holder@example.test', 'active');

insert into public.credential (id, member_id, kind, name, permission) values
  ('7a500000-0000-0000-0000-0000000000d1', '7a500000-0000-0000-0000-0000000000a1', 'oauth_client', 'client-one', 'write'),
  ('7a500000-0000-0000-0000-0000000000d2', '7a500000-0000-0000-0000-0000000000a1', 'oauth_client', 'client-two', 'write');

insert into public.credential (member_id, kind, name, external_id, issued_by, settings) values
  ('7a500000-0000-0000-0000-0000000000a1', 'api_key', 'by-the-first', 'hash-first', '7a500000-0000-0000-0000-0000000000d1', '{"expiresAt": "2027-01-01T00:00:00.000Z"}'),
  ('7a500000-0000-0000-0000-0000000000a1', 'api_key', 'by-the-second', 'hash-second', '7a500000-0000-0000-0000-0000000000d2', '{"expiresAt": "2027-01-01T00:00:00.000Z"}'),
  ('7a500000-0000-0000-0000-0000000000a1', 'api_key', 'by-the-person', 'hash-person', null, '{"expiresAt": "2027-01-01T00:00:00.000Z"}');

select throws_ok(
  $$insert into public.credential (member_id, kind, name, issued_by)
    values ('7a500000-0000-0000-0000-0000000000a1', 'mail', '', '7a500000-0000-0000-0000-0000000000d1')$$,
  '23514',
  null,
  'nothing but a personal access token is made through a connection'
);

delete from public.credential where id = '7a500000-0000-0000-0000-0000000000d1';

select results_eq(
  $$select name from public.credential where member_id = '7a500000-0000-0000-0000-0000000000a1' and kind = 'api_key' order by name$$,
  $$values ('by-the-person'), ('by-the-second')$$,
  'disconnecting an app deletes the token it made, and leaves the ones another app or the person made'
);

select throws_ok(
  $$insert into public.credential (member_id, kind, name, external_id, issued_by, settings)
    values ('7a500000-0000-0000-0000-0000000000a1', 'api_key', 'too-late', 'hash-late', '7a500000-0000-0000-0000-0000000000d1',
            '{"expiresAt": "2027-01-01T00:00:00.000Z"}')$$,
  '23503',
  null,
  'an app that was disconnected while it asked makes no token'
);

update public.credential set permission = 'read' where id = '7a500000-0000-0000-0000-0000000000d2';

select is(
  (select count(*)::integer from public.credential where name = 'by-the-second'),
  1,
  'changing what an app may do keeps the token it made'
);

select * from finish();
rollback;
