begin;
create extension if not exists pgtap with schema extensions;
select plan(17);

delete from public.company;

insert into auth.users (id, email) values
  ('7f000000-0000-0000-0000-000000000011', 'admin-a@example.test'),
  ('7f000000-0000-0000-0000-000000000012', 'admin-b@example.test'),
  ('7f000000-0000-0000-0000-000000000013', 'member-a@example.test'),
  ('7f000000-0000-0000-0000-000000000014', 'admin-other@example.test');

insert into public.company (id, name, slug, country, locale, timezone) values
  ('7f000000-0000-0000-0000-0000000000c1', 'Company A', 'company-a', 'KR', 'ko', 'Asia/Seoul'),
  ('7f000000-0000-0000-0000-0000000000c2', 'Company B', 'company-b', 'KR', 'ko', 'Asia/Seoul');

insert into public.member (id, company_id, email, user_id, status, is_admin) values
  ('7f000000-0000-0000-0000-0000000000a1', '7f000000-0000-0000-0000-0000000000c1',
   'admin-a@example.test', '7f000000-0000-0000-0000-000000000011', 'active', true),
  ('7f000000-0000-0000-0000-0000000000a2', '7f000000-0000-0000-0000-0000000000c1',
   'admin-b@example.test', '7f000000-0000-0000-0000-000000000012', 'active', true),
  ('7f000000-0000-0000-0000-0000000000a3', '7f000000-0000-0000-0000-0000000000c1',
   'member-a@example.test', '7f000000-0000-0000-0000-000000000013', 'active', false),
  ('7f000000-0000-0000-0000-0000000000a4', '7f000000-0000-0000-0000-0000000000c2',
   'admin-other@example.test', '7f000000-0000-0000-0000-000000000014', 'active', true);

select public.keep_claimed_box('7f000000-0000-0000-0000-0000000000c1', 'box-one', repeat('1', 43), null, false);

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"7f000000-0000-0000-0000-000000000011"}', true);

select lives_ok(
  $$insert into public.company_key_seal (company_id, member_id, recipient, credential_id)
    values ('7f000000-0000-0000-0000-0000000000c1', '7f000000-0000-0000-0000-0000000000a1', repeat('r', 43), repeat('c', 22))$$,
  'an administrator asks for a seal to their own passkey'
);
select throws_ok(
  $$insert into public.company_key_seal (company_id, member_id, recipient, credential_id, sealed, sealed_at)
    values ('7f000000-0000-0000-0000-0000000000c1', '7f000000-0000-0000-0000-0000000000a1', repeat('s', 43), repeat('c', 22), '{"version": 1}', now())$$,
  '42501', null,
  'and cannot write the seal itself, which only a box holding the company key makes'
);
select throws_ok(
  $$insert into public.company_key_seal (company_id, member_id, recipient, credential_id)
    values ('7f000000-0000-0000-0000-0000000000c1', '7f000000-0000-0000-0000-0000000000a2', repeat('t', 43), repeat('c', 22))$$,
  '42501', null,
  'nor ask for one in another administrator''s name'
);
select throws_ok(
  $$insert into public.company_key_seal (company_id, member_id, recipient, credential_id)
    values ('7f000000-0000-0000-0000-0000000000c2', '7f000000-0000-0000-0000-0000000000a1', repeat('u', 43), repeat('c', 22))$$,
  '42501', null,
  'nor for another company'
);
select throws_ok(
  $$update public.company_key_seal set sealed = '{"version": 1}', sealed_at = now()$$,
  '42501', null,
  'an administrator never fills a seal in'
);
select is((select count(*)::integer from public.company_key_seal), 1, 'an administrator reads their own seal');

select set_config('request.jwt.claims', '{"sub":"7f000000-0000-0000-0000-000000000012"}', true);
select is((select count(*)::integer from public.company_key_seal), 0, 'another administrator of the company reads none of it');

select set_config('request.jwt.claims', '{"sub":"7f000000-0000-0000-0000-000000000013"}', true);
select is((select count(*)::integer from public.company_key_seal), 0, 'nor does a member who is no administrator');
select throws_ok(
  $$insert into public.company_key_seal (company_id, member_id, recipient, credential_id)
    values ('7f000000-0000-0000-0000-0000000000c1', '7f000000-0000-0000-0000-0000000000a3', repeat('v', 43), repeat('c', 22))$$,
  '42501', null,
  'and such a member asks for no seal'
);

select set_config('request.jwt.claims', '{"sub":"7f000000-0000-0000-0000-000000000014"}', true);
select is((select count(*)::integer from public.company_key_seal), 0, 'an administrator of another company reads none of it');

set local role anon;
select throws_ok($$select * from public.company_key_seal$$, '42501', null, 'nobody signed out reads a seal');

reset role;

select public.keep_claimed_box('7f000000-0000-0000-0000-0000000000c1', 'box-two', repeat('2', 43), null, true);
select is(
  (select sealing_key from public.box_keyring where company_id = '7f000000-0000-0000-0000-0000000000c1'),
  repeat('2', 43),
  'a seal still waiting for a box keeps nothing: the box that replaces every holder starts a new company key'
);
select is(
  (select count(*)::integer from public.company_key_seal where company_id = '7f000000-0000-0000-0000-0000000000c1'),
  0,
  'and the seal asked for the old key is forgotten'
);

insert into public.company_key_seal (company_id, member_id, recipient, credential_id, sealed, sealed_at)
values ('7f000000-0000-0000-0000-0000000000c1', '7f000000-0000-0000-0000-0000000000a1', repeat('r', 43), repeat('c', 22), '{"version": 1}', now());
update public.box_keyring set sealed_model_key = '{"version": 1}' where company_id = '7f000000-0000-0000-0000-0000000000c1';

select public.keep_claimed_box('7f000000-0000-0000-0000-0000000000c1', 'box-three', repeat('3', 43), null, true);
select is((select holder_key from public.company_lease where company_id = '7f000000-0000-0000-0000-0000000000c1'), 'box-three', 'a fresh box replacing every box of a company whose key a passkey keeps holds it');
select is(
  (select sealing_key from public.box_keyring where company_id = '7f000000-0000-0000-0000-0000000000c1'),
  repeat('2', 43),
  'and the company keeps its key, for an administrator to unseal'
);
select isnt(
  (select sealed_model_key from public.box_keyring where company_id = '7f000000-0000-0000-0000-0000000000c1'),
  null,
  'with what was sealed to that key'
);
select is(
  (select count(*)::integer from public.company_key_seal where company_id = '7f000000-0000-0000-0000-0000000000c1' and sealed is not null),
  1,
  'and the passkey''s seal'
);

select * from finish();
rollback;
