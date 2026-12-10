begin;
create extension if not exists pgtap with schema extensions;
select plan(6);

insert into auth.users (id, email) values
  ('53000000-0000-0000-0000-000000000001', 'consent-one@example.test'),
  ('53000000-0000-0000-0000-000000000002', 'consent-two@example.test');

insert into public.company (id, name, slug, country, locale, timezone) values
  ('53000000-0000-0000-0000-0000000000a0', '샘플회사', 'sample-company-consent', 'KR', 'ko', 'Asia/Seoul');

insert into public.member (id, company_id, email, user_id, status) values
  ('53000000-0000-0000-0000-0000000000b1', '53000000-0000-0000-0000-0000000000a0',
   'consent-one@example.test', '53000000-0000-0000-0000-000000000001', 'active'),
  ('53000000-0000-0000-0000-0000000000b2', '53000000-0000-0000-0000-0000000000a0',
   'consent-two@example.test', '53000000-0000-0000-0000-000000000002', 'active');

do $$
begin
  set local role authenticated;
  perform set_config('request.jwt.claims', '{"sub":"53000000-0000-0000-0000-000000000001"}', true);
  perform set_config('consent.before', coalesce(public.member_consent_get()::text, 'none'), true);
  perform set_config('consent.added', public.member_consent_add()::text, true);
  perform set_config('consent.read', public.member_consent_get()::text, true);
end $$;
reset role;

select is(current_setting('consent.before'), 'none', 'a member who never agreed reads no agreement');

select is(
  (select consented_at from public.member where id = '53000000-0000-0000-0000-0000000000b1'),
  current_setting('consent.added')::timestamptz,
  'a member records their own agreement'
);

select is(
  current_setting('consent.read')::timestamptz,
  current_setting('consent.added')::timestamptz,
  'a member reads back the agreement they recorded'
);

select is(
  (select consented_at from public.member where id = '53000000-0000-0000-0000-0000000000b2'),
  null,
  'recording an agreement leaves every other member as they were'
);

do $$
begin
  set local role authenticated;
  perform set_config('request.jwt.claims', '{"sub":"53000000-0000-0000-0000-000000000001"}', true);
  begin
    update public.member set consented_at = now()
    where id = '53000000-0000-0000-0000-0000000000b2';
    perform set_config('consent.other', 'written', true);
  exception when insufficient_privilege then
    perform set_config('consent.other', 'refused', true);
  end;
end $$;
reset role;

select is(
  (select consented_at from public.member where id = '53000000-0000-0000-0000-0000000000b2'),
  null,
  'a member cannot record an agreement for another member'
);

select ok(
  not has_column_privilege('authenticated', 'public.member', 'consented_at', 'select'),
  'a colleague reading the directory does not read when somebody agreed'
);

select * from finish();
rollback;
