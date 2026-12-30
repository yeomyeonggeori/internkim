begin;
create extension if not exists pgtap with schema extensions;
select plan(4);

insert into public.company (id, name, slug, country, locale, timezone) values
	('77800000-0000-0000-0000-0000000000a0', 'Sample Org Sync', 'sample-org-sync', 'KR', 'ko', 'Asia/Seoul');

select set_config('record.changed', '', true);
select set_config('response.headers', '[{"Cache-Control": "no-store"}]', true);

insert into public.member (id, company_id, email, name, status) values
	('77800000-0000-0000-0000-000000000011', '77800000-0000-0000-0000-0000000000a0',
	 'sample@example.com', '이샘플', 'active');

select is(
	current_setting('response.headers', true)::jsonb,
	'[{"Cache-Control": "no-store"}, {"Record-Changed": "organization"}]'::jsonb,
	'inserting a member tells the writer organization changed'
);

select set_config('record.changed', '', true);
select set_config('response.headers', '', true);

update public.member
set preferences = '{"muted": ["ch-1"]}'::jsonb
where id = '77800000-0000-0000-0000-000000000011';

select is(
	nullif(current_setting('response.headers', true), ''),
	null,
	'updating non-profile member columns says nothing'
);

select set_config('record.changed', '', true);
select set_config('response.headers', '', true);

update public.member
set job_title = '리드'
where id = '77800000-0000-0000-0000-000000000011';

select is(
	current_setting('response.headers', true)::jsonb,
	'[{"Record-Changed": "organization"}]'::jsonb,
	'updating a profile member column tells the writer organization changed'
);

select set_config('record.changed', '', true);
select set_config('response.headers', '', true);

insert into public.team (id, company_id, name, position) values
	('77800000-0000-0000-0000-000000000021', '77800000-0000-0000-0000-0000000000a0', '샘플팀', 0);

select is(
	current_setting('response.headers', true)::jsonb,
	'[{"Record-Changed": "organization"}]'::jsonb,
	'writing a team tells the writer organization changed'
);

select * from finish();
rollback;
