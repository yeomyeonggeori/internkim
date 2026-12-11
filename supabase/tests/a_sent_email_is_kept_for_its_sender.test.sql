begin;
create extension if not exists pgtap with schema extensions;
select plan(12);

insert into auth.users (id, email) values
  ('5e700000-0000-0000-0000-000000000001', 'sender@example.com'),
  ('5e700000-0000-0000-0000-000000000002', 'colleague@example.com');
insert into public.company (id, name, slug, country, locale, timezone) values
  ('5e700000-0000-0000-0000-000000000000', 'Sent Mail Sample', 'sent-mail-sample', 'KR', 'ko', 'Asia/Seoul');
insert into public.member (id, company_id, email, user_id, status, name) values
  ('5e700000-0000-0000-0000-000000000011', '5e700000-0000-0000-0000-000000000000', 'sender@example.com',
   '5e700000-0000-0000-0000-000000000001', 'active', '이샘플'),
  ('5e700000-0000-0000-0000-000000000012', '5e700000-0000-0000-0000-000000000000', 'colleague@example.com',
   '5e700000-0000-0000-0000-000000000002', 'active', '박예시');

set local role authenticated;
select set_config('request.jwt.claim.sub', '5e700000-0000-0000-0000-000000000001', true);

select is((select is_claimed from public.email_idempotency_claim('order-1', 'digest-a')), true,
  'a new key is claimed');
select is((select row(held_digest, held_response, is_claimed)::text from public.email_idempotency_claim('order-1', 'digest-a')),
  '(digest-a,,f)', 'the same key in flight answers its digest and no response');
update public.email_idempotency_key set response = '{"id": "kept"}' where key = 'order-1';
select is((select held_response from public.email_idempotency_claim('order-1', 'digest-b')), '{"id": "kept"}'::jsonb,
  'a finished key answers the response it kept, whatever digest asks');

select lives_ok($$insert into public.sent_email (member_id, message_id, sender, to_addresses, subject, tags)
  values ('5e700000-0000-0000-0000-000000000011', '<one@example.com>', 'sender@example.com',
          '{to@example.com}', 'Hello', '[{"name": "category", "value": "welcome"}]')$$,
  'a sender records an email it sent');
select throws_ok($$insert into public.sent_email (member_id, message_id, sender, to_addresses, subject)
  values ('5e700000-0000-0000-0000-000000000012', '<two@example.com>', 'colleague@example.com', '{to@example.com}', 'Forged')$$,
  '42501', null, 'nobody records an email for another member');
select throws_ok($$insert into public.sent_email (member_id, message_id, sender, to_addresses, subject, tags)
  values ('5e700000-0000-0000-0000-000000000011', '<three@example.com>', 'sender@example.com', '{to@example.com}', 'Tagged', '{"name": "x"}')$$,
  '23514', null, 'tags are a list');

select set_config('request.jwt.claim.sub', '5e700000-0000-0000-0000-000000000002', true);
select is((select count(*)::integer from public.sent_email), 0, 'a colleague reads none of the sender''s email');
select is((select count(*)::integer from public.email_idempotency_key), 0, 'a colleague reads none of the sender''s keys');
select is((select is_claimed from public.email_idempotency_claim('order-1', 'digest-c')), true,
  'the same key is a different claim for another member');
reset role;

update public.email_idempotency_key set created_at = now() - interval '25 hours'
 where member_id = '5e700000-0000-0000-0000-000000000011' and key = 'order-1';
set local role authenticated;
select set_config('request.jwt.claim.sub', '5e700000-0000-0000-0000-000000000001', true);
select is((select row(held_digest, is_claimed)::text from public.email_idempotency_claim('order-1', 'digest-d')),
  '(digest-d,t)', 'a key older than a day is claimed afresh');
reset role;

select ok(not has_table_privilege('anon', 'public.sent_email', 'select')
  and not has_table_privilege('anon', 'public.email_idempotency_key', 'select'),
  'an anonymous caller reads neither table');
select ok(not has_function_privilege('anon', 'public.email_idempotency_claim(text, text)', 'execute'),
  'an anonymous caller claims no key');

select * from finish();
rollback;
