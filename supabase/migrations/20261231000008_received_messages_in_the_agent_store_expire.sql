set search_path = agent_store, extensions;

-- blueclaw/migrations/049_received_messages_expire_after_two_weeks.sql
UPDATE raw_event
SET expires_at = ingested_at + interval '14 days'
WHERE expires_at > ingested_at + interval '14 days';

CREATE INDEX raw_event_expiry_idx ON raw_event(expires_at) WHERE NOT is_deleted;
-- end of blueclaw/migrations/049_received_messages_expire_after_two_weeks.sql
insert into schema_migration (file_name) values ('049_received_messages_expire_after_two_weeks.sql');

reset search_path;

select internal.keep_companies_apart_in_the_agent_store();
