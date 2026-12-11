begin;
create extension if not exists pgtap with schema extensions;
select plan(7);

delete from public.company;

insert into public.company (id, name, slug, country, locale, timezone) values
  ('7d000000-0000-0000-0000-0000000000e1', 'Company A', 'company-a', 'KR', 'ko', 'Asia/Seoul'),
  ('7d000000-0000-0000-0000-0000000000e2', 'Company B', 'company-b', 'KR', 'ko', 'Asia/Seoul');

insert into public.agent (company_id, name, api_key_hash, created_at, last_seen_at) values
  ('7d000000-0000-0000-0000-0000000000e1', 'company-computer', repeat('a', 64), now(), now()),
  ('7d000000-0000-0000-0000-0000000000e1', 'relay sample unit', repeat('b', 64), now() - interval '100 days', now() - interval '50 days'),
  ('7d000000-0000-0000-0000-0000000000e2', 'notify-config-sample', repeat('c', 64), now(), null);

select is(
  public.claim_box_with_connection_file(repeat('a', 64), 'company-computer', 'computer', repeat('k', 43)),
  '7d000000-0000-0000-0000-0000000000e1'::uuid,
  'the connection file claims the computer it is installed on, though the company holds another agent key'
);
select isnt(
  (select revoked_at from public.agent where api_key_hash = repeat('a', 64)),
  null,
  'and is spent by the claim'
);
select is(
  (select holder_key from public.company_lease where company_id = '7d000000-0000-0000-0000-0000000000e1'),
  'computer',
  'the computer holds the company it served on the file, since no box held it'
);
select is(
  (select sealing_key from public.box_keyring where company_id = '7d000000-0000-0000-0000-0000000000e1'),
  repeat('k', 43),
  'the company seals to the computer''s own key, as it does to a first box'
);
select is(
  (select sealed_company_key from public.box where public_key = 'computer'),
  null,
  'so the computer holds the company key without waiting for another box to hand it on'
);
select is(
  (select revoked_at from public.agent where api_key_hash = repeat('b', 64)),
  null,
  'the other agent key is not the claim''s to spend'
);

select public.keep_claimed_box('7d000000-0000-0000-0000-0000000000e2', 'first-box', repeat('m', 43), null, false);
select is((select holder_key from public.company_lease where company_id = '7d000000-0000-0000-0000-0000000000e2'), 'first-box', 'the first box claimed by its code holds a company whose only key a script holds');

select * from finish();
rollback;
