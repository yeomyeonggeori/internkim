begin;
create extension if not exists pgtap with schema extensions;
select plan(4);

insert into auth.users (id, email) values
  ('54000000-0000-0000-0000-000000000001', 'voice-one@example.test'),
  ('54000000-0000-0000-0000-000000000002', 'voice-two@example.test');

insert into public.company (id, name, slug, country, locale, timezone) values
  ('54000000-0000-0000-0000-0000000000a0', '샘플회사', 'sample-company-voice', 'KR', 'ko', 'Asia/Seoul');

insert into public.member (id, company_id, email, user_id, status) values
  ('54000000-0000-0000-0000-0000000000b1', '54000000-0000-0000-0000-0000000000a0',
   'voice-one@example.test', '54000000-0000-0000-0000-000000000001', 'active'),
  ('54000000-0000-0000-0000-0000000000b2', '54000000-0000-0000-0000-0000000000a0',
   'voice-two@example.test', '54000000-0000-0000-0000-000000000002', 'active');

do $$
begin
  set local role authenticated;
  perform set_config('request.jwt.claims', '{"sub":"54000000-0000-0000-0000-000000000001"}', true);
  perform set_config('voice.before', public.my_speech_settings()::text, true);
  perform public.channel_pin('channel-a');
  perform set_config('voice.answered', public.speech_settings_set('{"voice": "F1"}'::jsonb)::text, true);
  perform set_config('voice.read', public.my_speech_settings()::text, true);
end $$;
reset role;

select is(current_setting('voice.before')::jsonb, '{}'::jsonb, 'a member who never chose a voice reads nothing back');

select is(current_setting('voice.read')::jsonb, '{"voice": "F1"}'::jsonb, 'a member reads back the voice they chose');

select is(
  (select preferences -> 'pinnedChannels' from public.member where id = '54000000-0000-0000-0000-0000000000b1'),
  '["channel-a"]'::jsonb,
  'choosing a voice keeps the pinned channels'
);

select is(
  (select preferences -> 'speechSettings' from public.member where id = '54000000-0000-0000-0000-0000000000b2'),
  null,
  'one member choosing a voice leaves another member untouched'
);

select * from finish();
rollback;
