begin;
create extension if not exists pgtap with schema extensions;
select plan(19);

insert into auth.users (id, email) values
  ('54000000-0000-0000-0000-000000000001', 'withdraw-admin-one@example.test'),
  ('54000000-0000-0000-0000-000000000002', 'withdraw-admin-two@example.test'),
  ('54000000-0000-0000-0000-000000000003', 'withdraw-member@example.test'),
  ('54000000-0000-0000-0000-000000000004', 'withdraw-alone@example.test'),
  ('54000000-0000-0000-0000-000000000005', 'withdraw-sole-admin@example.test'),
  ('54000000-0000-0000-0000-000000000006', 'withdraw-colleague@example.test');

insert into public.company (id, name, slug, country, locale, timezone) values
  ('54000000-0000-0000-0000-0000000000a1', '샘플회사', 'sample-company-withdraw', 'KR', 'ko', 'Asia/Seoul'),
  ('54000000-0000-0000-0000-0000000000a2', '예시회사', 'sample-company-withdraw-alone', 'KR', 'ko', 'Asia/Seoul'),
  ('54000000-0000-0000-0000-0000000000a3', '견본회사', 'sample-company-withdraw-admin', 'KR', 'ko', 'Asia/Seoul');

insert into public.member (id, company_id, email, user_id, name, status, is_admin, phone_number, consented_at) values
  ('54000000-0000-0000-0000-0000000000b1', '54000000-0000-0000-0000-0000000000a1',
   'withdraw-admin-one@example.test', '54000000-0000-0000-0000-000000000001', '이샘플', 'active', true, null, null),
  ('54000000-0000-0000-0000-0000000000b2', '54000000-0000-0000-0000-0000000000a1',
   'withdraw-admin-two@example.test', '54000000-0000-0000-0000-000000000002', '박예시', 'active', true, null, null),
  ('54000000-0000-0000-0000-0000000000b3', '54000000-0000-0000-0000-0000000000a1',
   'withdraw-member@example.test', '54000000-0000-0000-0000-000000000003', '최견본', 'active', false, '000-0000-0000', now()),
  ('54000000-0000-0000-0000-0000000000c1', '54000000-0000-0000-0000-0000000000a2',
   'withdraw-alone@example.test', '54000000-0000-0000-0000-000000000004', '김샘플', 'active', true, null, null),
  ('54000000-0000-0000-0000-0000000000d1', '54000000-0000-0000-0000-0000000000a3',
   'withdraw-sole-admin@example.test', '54000000-0000-0000-0000-000000000005', '정예시', 'active', true, null, null),
  ('54000000-0000-0000-0000-0000000000d2', '54000000-0000-0000-0000-0000000000a3',
   'withdraw-colleague@example.test', '54000000-0000-0000-0000-000000000006', '한견본', 'active', false, null, null);

insert into storage.objects (bucket_id, name) values ('asset', '54000000-0000-0000-0000-0000000000a1/file/54000000-0000-0000-0000-0000000000f1');
insert into public.file (path, digest) values ('54000000-0000-0000-0000-0000000000a1/file/54000000-0000-0000-0000-0000000000f1', repeat('a', 64));

update public.member
set profile_image = '54000000-0000-0000-0000-0000000000a1/file/54000000-0000-0000-0000-0000000000f1'
where id = '54000000-0000-0000-0000-0000000000b3';

insert into public.credential (member_id, kind, external_id, settings) values
  ('54000000-0000-0000-0000-0000000000b3', 'buzz-secret', 'withdraw-member-on-the-messenger', '{}'),
  ('54000000-0000-0000-0000-0000000000b3', 'api_key', 'withdraw-member-token', '{"expiresAt": "2099-01-01T00:00:00Z"}');

insert into public.push_device (member_id, kind, address) values
  ('54000000-0000-0000-0000-0000000000b3', 'web-push', 'https://push.example.test/withdraw-member');

create function pg_temp.withdrawal_refusal(account uuid) returns text
language plpgsql as $$
declare
  refusal text;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', account)::text, true);
  set local role authenticated;
  begin
    perform public.member_withdraw_self();
    refusal := 'withdrawn';
  exception when others then
    get stacked diagnostics refusal = pg_exception_hint;
    if refusal = '' then
      refusal := sqlstate;
    end if;
  end;
  reset role;
  return refusal;
end;
$$;

select is(
  pg_temp.withdrawal_refusal('54000000-0000-0000-0000-000000000004'),
  'person_is_last_member',
  'the last member of a company is refused and sent to deleting the company'
);

select is(
  (select status::text from public.member where id = '54000000-0000-0000-0000-0000000000c1'),
  'active',
  'a refused withdrawal leaves the last member where they were'
);

select is(
  pg_temp.withdrawal_refusal('54000000-0000-0000-0000-000000000005'),
  'person_is_last_administrator',
  'the last administrator is refused while colleagues remain'
);

do $$
begin
  perform set_config('request.jwt.claims', '{"sub":"54000000-0000-0000-0000-000000000003"}', true);
  set local role authenticated;
  perform set_config('withdrawal.account', public.member_withdraw_self()::text, true);
end $$;
reset role;

select is(
  current_setting('withdrawal.account'),
  '54000000-0000-0000-0000-000000000003',
  'a withdrawal answers the account the server then deletes'
);

select is(
  (select status::text from public.member where id = '54000000-0000-0000-0000-0000000000b3'),
  'departed',
  'a member who withdraws is departed'
);

select ok(
  (select is_in_the_record and not can_read_the_company and not is_working
   from public.member where id = '54000000-0000-0000-0000-0000000000b3'),
  'a departed member stays on the record and reads nothing of the company'
);

select is(
  (select departed_on from public.member where id = '54000000-0000-0000-0000-0000000000b3'),
  (now() at time zone 'Asia/Seoul')::date,
  'their last day is today on the company clock'
);

select is(
  (select name || ' ' || email from public.member where id = '54000000-0000-0000-0000-0000000000b3'),
  '최견본 withdrawn-54000000-0000-0000-0000-0000000000b3@member.invalid',
  'their name stays on what they did and their address is replaced by one no mail reaches'
);

select is(
  (select profile_image from public.member where id = '54000000-0000-0000-0000-0000000000b3'),
  null,
  'their picture is erased'
);

select ok(
  (select not is_only_copy from public.file where path = '54000000-0000-0000-0000-0000000000a1/file/54000000-0000-0000-0000-0000000000f1')
    and not exists (select 1 from public.file_reader where path = '54000000-0000-0000-0000-0000000000a1/file/54000000-0000-0000-0000-0000000000f1'),
  'nobody reads their picture any more, so it goes with the files past their time'
);

select lives_ok(
  $$insert into public.member (company_id, email, name, status)
    values ('54000000-0000-0000-0000-0000000000a1', 'withdraw-member@example.test', '최견본', 'pending')$$,
  'their real address can be invited again, as a new member'
);

delete from public.member where email = 'withdraw-member@example.test';

select ok(
  (select phone_number is null and consented_at is null
   from public.member where id = '54000000-0000-0000-0000-0000000000b3'),
  'their phone number and their consent are erased'
);

select is(
  (select array_agg(kind order by kind) from public.credential where member_id = '54000000-0000-0000-0000-0000000000b3'),
  array['buzz-secret'],
  'who they are on the messenger stays and their private credentials go'
);

select is(
  (select count(*) from public.push_device where member_id = '54000000-0000-0000-0000-0000000000b3'),
  0::bigint,
  'no notification reaches a device of theirs again'
);

select is(
  pg_temp.withdrawal_refusal('54000000-0000-0000-0000-000000000003'),
  'P0002',
  'a member who already withdrew has nothing left to withdraw'
);

delete from auth.users where id = '54000000-0000-0000-0000-000000000003';

select is(
  (select status::text from public.member where id = '54000000-0000-0000-0000-0000000000b3'),
  'departed',
  'deleting their account afterwards keeps them departed'
);

select is(
  pg_temp.withdrawal_refusal('54000000-0000-0000-0000-000000000001'),
  'withdrawn',
  'an administrator withdraws while another administrator remains'
);

select ok(
  (select not is_admin from public.member where id = '54000000-0000-0000-0000-0000000000b1'),
  'an administrator who withdraws administers nothing if invited back'
);

select is(
  pg_temp.withdrawal_refusal('54000000-0000-0000-0000-000000000002'),
  'person_is_last_member',
  'the administrator left behind is now the last member'
);

select * from finish();
rollback;
