set search_path = agent_store, extensions;

-- blueclaw/migrations/001_extension.sql
CREATE EXTENSION IF NOT EXISTS citext;
-- end of blueclaw/migrations/001_extension.sql
insert into schema_migration (file_name) values ('001_extension.sql');

-- blueclaw/migrations/002_policy_projection.sql
CREATE TABLE IF NOT EXISTS person (
  person_id text PRIMARY KEY,
  display_name text NOT NULL,
  security_level_name text NOT NULL,
  security_level_rank smallint NOT NULL,
  granted_classes text[] NOT NULL DEFAULT '{}',
  is_admin boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL
);

CREATE TABLE IF NOT EXISTS person_email (
  person_email_id text PRIMARY KEY,
  person_id text NOT NULL REFERENCES person(person_id) ON DELETE CASCADE,
  email citext NOT NULL UNIQUE,
  is_primary boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL
);

CREATE TABLE IF NOT EXISTS policy_channel_rule (
  policy_channel_rule_id text PRIMARY KEY,
  platform text NOT NULL,
  external_conversation_id text NOT NULL,
  conversation_type text NOT NULL,
  display_name text NOT NULL,
  default_security_level_rank smallint NOT NULL,
  default_required_classes text[] NOT NULL DEFAULT '{}',
  is_collect_enabled boolean NOT NULL DEFAULT true,
  is_reply_enabled boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL,
  UNIQUE (platform, external_conversation_id)
);
-- end of blueclaw/migrations/002_policy_projection.sql
insert into schema_migration (file_name) values ('002_policy_projection.sql');

-- blueclaw/migrations/003_identity_and_conversation.sql
CREATE TABLE IF NOT EXISTS platform_account (
  platform_account_id text PRIMARY KEY,
  platform text NOT NULL,
  external_user_id text NOT NULL,
  email citext,
  display_name text NOT NULL,
  person_id text REFERENCES person(person_id),
  is_approved_internal boolean NOT NULL DEFAULT false,
  last_seen_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL,
  UNIQUE (platform, external_user_id)
);

CREATE TABLE IF NOT EXISTS conversation (
  conversation_id text PRIMARY KEY,
  platform text NOT NULL,
  external_conversation_id text NOT NULL,
  conversation_type text NOT NULL,
  display_name text,
  last_seen_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL,
  UNIQUE (platform, external_conversation_id)
);
-- end of blueclaw/migrations/003_identity_and_conversation.sql
insert into schema_migration (file_name) values ('003_identity_and_conversation.sql');

-- blueclaw/migrations/004_raw_event_and_attachment.sql
CREATE TABLE IF NOT EXISTS raw_event (
  raw_event_id text PRIMARY KEY,
  platform text NOT NULL,
  conversation_id text NOT NULL REFERENCES conversation(conversation_id),
  sender_platform_account_id text REFERENCES platform_account(platform_account_id),
  sender_person_id text REFERENCES person(person_id),
  external_message_id text NOT NULL,
  external_thread_root_message_id text,
  event_type text NOT NULL,
  content_ciphertext bytea NOT NULL,
  encryption_key_version smallint NOT NULL,
  content_sha256 bytea NOT NULL,
  security_level_rank smallint NOT NULL,
  required_classes text[] NOT NULL DEFAULT '{}',
  occurred_at timestamptz NOT NULL,
  ingested_at timestamptz NOT NULL,
  expires_at timestamptz NOT NULL,
  is_deleted boolean NOT NULL DEFAULT false,
  UNIQUE (platform, conversation_id, external_message_id)
);

CREATE TABLE IF NOT EXISTS attachment (
  attachment_id text PRIMARY KEY,
  raw_event_id text NOT NULL REFERENCES raw_event(raw_event_id) ON DELETE CASCADE,
  external_file_id text,
  file_name text,
  mime_type text,
  file_size_bytes bigint,
  object_storage_provider text NOT NULL,
  object_storage_key text NOT NULL,
  object_sha256 bytea NOT NULL,
  extraction_engine text NOT NULL,
  extraction_status text NOT NULL,
  extracted_text_ciphertext bytea,
  extracted_description_ciphertext bytea,
  encryption_key_version smallint,
  extracted_sha256 bytea,
  security_level_rank smallint NOT NULL,
  required_classes text[] NOT NULL DEFAULT '{}',
  occurred_at timestamptz NOT NULL,
  extracted_at timestamptz,
  expires_at timestamptz NOT NULL
);
-- end of blueclaw/migrations/004_raw_event_and_attachment.sql
insert into schema_migration (file_name) values ('004_raw_event_and_attachment.sql');

-- blueclaw/migrations/005_content_segment_and_memory_record.sql
CREATE TABLE IF NOT EXISTS content_segment (
  content_segment_id text PRIMARY KEY,
  source_kind text NOT NULL,
  raw_event_id text REFERENCES raw_event(raw_event_id) ON DELETE CASCADE,
  attachment_id text REFERENCES attachment(attachment_id) ON DELETE CASCADE,
  conversation_id text NOT NULL REFERENCES conversation(conversation_id),
  owner_person_id text REFERENCES person(person_id),
  sequence_number integer NOT NULL,
  content_ciphertext bytea NOT NULL,
  encryption_key_version smallint NOT NULL,
  content_sha256 bytea NOT NULL,
  embedding_model text NOT NULL,
  embedding real[] NOT NULL,
  security_level_rank smallint NOT NULL,
  required_classes text[] NOT NULL DEFAULT '{}',
  occurred_at timestamptz NOT NULL,
  expires_at timestamptz NOT NULL
);

CREATE TABLE IF NOT EXISTS memory_record (
  memory_record_id text PRIMARY KEY,
  scope_type text NOT NULL,
  scope_person_id text REFERENCES person(person_id),
  scope_conversation_id text REFERENCES conversation(conversation_id),
  memory_type text NOT NULL,
  title text,
  content_ciphertext bytea NOT NULL,
  encryption_key_version smallint NOT NULL,
  content_sha256 bytea NOT NULL,
  embedding_model text NOT NULL,
  embedding real[] NOT NULL,
  security_level_rank smallint NOT NULL,
  required_classes text[] NOT NULL DEFAULT '{}',
  source_conversation_id text,
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL,
  superseded_at timestamptz
);

CREATE TABLE IF NOT EXISTS memory_source (
  memory_source_id text PRIMARY KEY,
  memory_record_id text NOT NULL REFERENCES memory_record(memory_record_id) ON DELETE CASCADE,
  raw_event_id text REFERENCES raw_event(raw_event_id) ON DELETE CASCADE,
  attachment_id text REFERENCES attachment(attachment_id) ON DELETE CASCADE,
  content_segment_id text REFERENCES content_segment(content_segment_id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL
);
-- end of blueclaw/migrations/005_content_segment_and_memory_record.sql
insert into schema_migration (file_name) values ('005_content_segment_and_memory_record.sql');

-- blueclaw/migrations/006_task_runtime.sql
CREATE TABLE IF NOT EXISTS task_run (
  task_run_id text PRIMARY KEY,
  requester_person_id text,
  origin_conversation_id text,
  current_agent_profile_name text NOT NULL,
  status text NOT NULL,
  prompt text NOT NULL,
  result text,
  failure_reason text,
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL
);

CREATE TABLE IF NOT EXISTS task_step (
  task_step_id text PRIMARY KEY,
  task_run_id text NOT NULL REFERENCES task_run(task_run_id) ON DELETE CASCADE,
  parent_task_step_id text,
  assigned_agent_profile_name text NOT NULL,
  instruction text NOT NULL,
  status text NOT NULL,
  output text
);

CREATE TABLE IF NOT EXISTS task_event (
  task_event_id text PRIMARY KEY,
  task_run_id text NOT NULL REFERENCES task_run(task_run_id) ON DELETE CASCADE,
  name text NOT NULL,
  body text NOT NULL,
  created_at timestamptz NOT NULL
);

CREATE TABLE IF NOT EXISTS task_artifact (
  task_artifact_id text PRIMARY KEY,
  task_run_id text NOT NULL REFERENCES task_run(task_run_id) ON DELETE CASCADE,
  name text NOT NULL,
  body text NOT NULL
);

CREATE TABLE IF NOT EXISTS task_wait_token (
  task_wait_token_id text PRIMARY KEY,
  person_id text REFERENCES person(person_id),
  task_run_id text NOT NULL REFERENCES task_run(task_run_id) ON DELETE CASCADE,
  token_hash text NOT NULL,
  expires_at timestamptz NOT NULL
);

CREATE TABLE IF NOT EXISTS task_session (
  task_session_id text PRIMARY KEY,
  person_id text REFERENCES person(person_id),
  expires_at timestamptz NOT NULL
);
-- end of blueclaw/migrations/006_task_runtime.sql
insert into schema_migration (file_name) values ('006_task_runtime.sql');

-- blueclaw/migrations/007_admin_audit.sql
CREATE TABLE IF NOT EXISTS policy_revision (
  policy_revision_id text PRIMARY KEY,
  policy_sha256 bytea NOT NULL UNIQUE,
  backup_file_path text NOT NULL,
  changed_by_person_id text REFERENCES person(person_id),
  changed_at timestamptz NOT NULL
);

CREATE TABLE IF NOT EXISTS admin_audit_log (
  admin_audit_log_id text PRIMARY KEY,
  actor_person_id text REFERENCES person(person_id),
  action_name text NOT NULL,
  target_type text NOT NULL,
  target_identifier text NOT NULL,
  before_sha256 bytea,
  after_sha256 bytea,
  metadata_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL
);
-- end of blueclaw/migrations/007_admin_audit.sql
insert into schema_migration (file_name) values ('007_admin_audit.sql');

-- blueclaw/migrations/008_task_schedule.sql
CREATE TABLE IF NOT EXISTS task_schedule (
  task_schedule_id text PRIMARY KEY,
  creator_person_id text REFERENCES person(person_id),
  name text NOT NULL,
  prompt text NOT NULL,
  execution_mode text NOT NULL DEFAULT 'agent' CHECK (execution_mode IN ('agent', 'message')),
  agent_profile_name text NOT NULL,
  schedule_kind text NOT NULL CHECK (schedule_kind IN ('once', 'interval', 'cron')),
  run_at timestamptz,
  interval_second integer,
  cron_expression text,
  next_run_at timestamptz,
  last_run_at timestamptz,
  last_task_run_id text REFERENCES task_run(task_run_id),
  is_paused boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL,
  CHECK (
    (schedule_kind = 'once' AND run_at IS NOT NULL AND interval_second IS NULL AND cron_expression IS NULL) OR
    (schedule_kind = 'interval' AND interval_second IS NOT NULL AND interval_second > 0 AND cron_expression IS NULL) OR
    (schedule_kind = 'cron' AND cron_expression IS NOT NULL AND interval_second IS NULL)
  )
);

CREATE INDEX IF NOT EXISTS task_schedule_next_run_at_index
  ON task_schedule (next_run_at)
  WHERE is_paused = false;
-- end of blueclaw/migrations/008_task_schedule.sql
insert into schema_migration (file_name) values ('008_task_schedule.sql');

-- blueclaw/migrations/009_minimal_conversation_contract.sql
ALTER TABLE raw_event
  ADD COLUMN IF NOT EXISTS reply_target_id text,
  ADD COLUMN IF NOT EXISTS visible_context_ciphertext bytea,
  ADD COLUMN IF NOT EXISTS visible_context_sha256 bytea,
  ADD COLUMN IF NOT EXISTS has_more_before boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS history_cursor text;
-- end of blueclaw/migrations/009_minimal_conversation_contract.sql
insert into schema_migration (file_name) values ('009_minimal_conversation_contract.sql');

-- blueclaw/migrations/010_backup_runtime_contract.sql
ALTER TABLE raw_event
  ADD COLUMN IF NOT EXISTS connector_result_json jsonb NOT NULL DEFAULT '{}'::jsonb;

CREATE TABLE IF NOT EXISTS backup_lock (
  lock_id text PRIMARY KEY,
  holder text NOT NULL,
  acquired_at timestamptz NOT NULL,
  expires_at timestamptz NOT NULL
);
-- end of blueclaw/migrations/010_backup_runtime_contract.sql
insert into schema_migration (file_name) values ('010_backup_runtime_contract.sql');

-- blueclaw/migrations/011_scoped_memory_source_metadata.sql
ALTER TABLE memory_record
  ADD COLUMN IF NOT EXISTS source_platform text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS source_message_id text NOT NULL DEFAULT '';

CREATE INDEX IF NOT EXISTS memory_record_scope_lookup_idx
  ON memory_record (scope_type, scope_person_id, scope_conversation_id, superseded_at, updated_at DESC);
-- end of blueclaw/migrations/011_scoped_memory_source_metadata.sql
insert into schema_migration (file_name) values ('011_scoped_memory_source_metadata.sql');

-- blueclaw/migrations/012_graphiti_memory_metadata.sql
CREATE TABLE IF NOT EXISTS graphiti_namespace (
  namespace_id text PRIMARY KEY,
  scope_type text NOT NULL,
  scope_person_id text REFERENCES person(person_id),
  scope_conversation_id text,
  security_level_rank smallint NOT NULL,
  required_classes text[] NOT NULL DEFAULT '{}',
  updated_at timestamptz NOT NULL
);

CREATE TABLE IF NOT EXISTS graphiti_episode (
  episode_id text PRIMARY KEY,
  source_platform text NOT NULL,
  source_message_id text NOT NULL,
  conversation_id text NOT NULL,
  sender_person_id text NOT NULL REFERENCES person(person_id),
  namespace_document jsonb NOT NULL,
  ingestion_status text NOT NULL,
  ingestion_error text NOT NULL DEFAULT '',
  occurred_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL,
  UNIQUE (source_platform, source_message_id)
);

CREATE INDEX IF NOT EXISTS graphiti_episode_conversation_lookup_idx
  ON graphiti_episode (conversation_id, updated_at DESC);
-- end of blueclaw/migrations/012_graphiti_memory_metadata.sql
insert into schema_migration (file_name) values ('012_graphiti_memory_metadata.sql');

-- blueclaw/migrations/013_connector_queue.sql
ALTER TABLE raw_event
  ADD COLUMN IF NOT EXISTS connector_event_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS connector_status text NOT NULL DEFAULT 'succeeded',
  ADD COLUMN IF NOT EXISTS connector_attempt_count integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS connector_next_attempt_at timestamptz NOT NULL DEFAULT now(),
  ADD COLUMN IF NOT EXISTS connector_started_at timestamptz,
  ADD COLUMN IF NOT EXISTS connector_completed_at timestamptz,
  ADD COLUMN IF NOT EXISTS connector_error text NOT NULL DEFAULT '';

CREATE TABLE IF NOT EXISTS connector_outbox (
  outbox_id text PRIMARY KEY,
  raw_event_id text NOT NULL REFERENCES raw_event(raw_event_id) ON DELETE CASCADE,
  platform text NOT NULL,
  reply_target_id text NOT NULL,
  reply_target_json jsonb NOT NULL,
  reply_json jsonb NOT NULL,
  status text NOT NULL DEFAULT 'pending',
  attempt_count integer NOT NULL DEFAULT 0,
  next_attempt_at timestamptz NOT NULL DEFAULT now(),
  started_at timestamptz,
  completed_at timestamptz,
  dispatch_id text NOT NULL DEFAULT '',
  last_error text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (raw_event_id)
);
-- end of blueclaw/migrations/013_connector_queue.sql
insert into schema_migration (file_name) values ('013_connector_queue.sql');

-- blueclaw/migrations/014_circle_access.sql
ALTER TABLE person
  ADD COLUMN IF NOT EXISTS circles text[] NOT NULL DEFAULT '{}';

CREATE TABLE IF NOT EXISTS circle (
  circle_id text PRIMARY KEY,
  display_name text NOT NULL,
  mattermost_channel_id text NOT NULL DEFAULT '',
  is_mattermost_managed boolean NOT NULL DEFAULT false,
  workspace_directory_path text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL
);

CREATE TABLE IF NOT EXISTS person_circle (
  person_circle_id text PRIMARY KEY,
  person_id text NOT NULL REFERENCES person(person_id) ON DELETE CASCADE,
  circle_id text NOT NULL REFERENCES circle(circle_id) ON DELETE CASCADE,
  source text NOT NULL,
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL,
  UNIQUE (person_id, circle_id)
);

CREATE TABLE IF NOT EXISTS resource_access_rule (
  resource_access_rule_id text PRIMARY KEY,
  resource text NOT NULL,
  actions text[] NOT NULL DEFAULT '{}',
  circles text[] NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL,
  UNIQUE (resource, actions, circles)
);

CREATE TABLE IF NOT EXISTS mattermost_circle_link (
  circle_id text PRIMARY KEY REFERENCES circle(circle_id) ON DELETE CASCADE,
  channel_name text NOT NULL UNIQUE,
  channel_id text NOT NULL DEFAULT '',
  last_synced_at timestamptz
);

ALTER TABLE graphiti_namespace
  ADD COLUMN IF NOT EXISTS scope_circle_id text;

CREATE INDEX IF NOT EXISTS graphiti_namespace_circle_lookup_idx
  ON graphiti_namespace (scope_type, scope_circle_id, updated_at DESC);
-- end of blueclaw/migrations/014_circle_access.sql
insert into schema_migration (file_name) values ('014_circle_access.sql');

-- blueclaw/migrations/015_task_schedule_delivery.sql
ALTER TABLE task_schedule
  ADD COLUMN IF NOT EXISTS platform text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS delivery_conversation_id text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS reply_target_id text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS time_zone text NOT NULL DEFAULT 'Asia/Seoul',
  ADD COLUMN IF NOT EXISTS lease_owner text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS leased_until timestamptz,
  ADD COLUMN IF NOT EXISTS failure_count integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS last_error text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS next_attempt_at timestamptz NOT NULL DEFAULT now();

CREATE INDEX IF NOT EXISTS task_schedule_due_claim_index
  ON task_schedule (next_run_at, next_attempt_at)
  WHERE is_paused = false;
-- end of blueclaw/migrations/015_task_schedule_delivery.sql
insert into schema_migration (file_name) values ('015_task_schedule_delivery.sql');

-- blueclaw/migrations/016_drop_legacy_memory_records.sql
DROP TABLE IF EXISTS memory_source;
DROP TABLE IF EXISTS memory_record;
DROP TABLE IF EXISTS content_segment;
-- end of blueclaw/migrations/016_drop_legacy_memory_records.sql
insert into schema_migration (file_name) values ('016_drop_legacy_memory_records.sql');

-- blueclaw/migrations/017_task_schedule_run_limit.sql
ALTER TABLE task_schedule
  ADD COLUMN IF NOT EXISTS max_run_count integer,
  ADD COLUMN IF NOT EXISTS completed_run_count integer NOT NULL DEFAULT 0;
-- end of blueclaw/migrations/017_task_schedule_run_limit.sql
insert into schema_migration (file_name) values ('017_task_schedule_run_limit.sql');

-- blueclaw/migrations/018_task_schedule_execution_mode.sql
ALTER TABLE task_schedule
  ADD COLUMN IF NOT EXISTS execution_mode text NOT NULL DEFAULT 'agent';

DO $$
BEGIN
  ALTER TABLE task_schedule
    ADD CONSTRAINT task_schedule_execution_mode_check
    CHECK (execution_mode IN ('agent', 'message'));
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;
-- end of blueclaw/migrations/018_task_schedule_execution_mode.sql
insert into schema_migration (file_name) values ('018_task_schedule_execution_mode.sql');

-- blueclaw/migrations/019_task_schedule_expires_at.sql
ALTER TABLE task_schedule
  ADD COLUMN IF NOT EXISTS expires_at timestamptz NOT NULL DEFAULT '9999-12-31 23:59:59+00';

CREATE INDEX IF NOT EXISTS task_schedule_active_due_index
  ON task_schedule (next_run_at, next_attempt_at, expires_at)
  WHERE next_run_at IS NOT NULL;
-- end of blueclaw/migrations/019_task_schedule_expires_at.sql
insert into schema_migration (file_name) values ('019_task_schedule_expires_at.sql');

-- blueclaw/migrations/020_task_schedule_nullable_expires_at.sql
ALTER TABLE task_schedule
  ALTER COLUMN expires_at DROP DEFAULT,
  ALTER COLUMN expires_at DROP NOT NULL;

UPDATE task_schedule
SET expires_at = NULL
WHERE expires_at = '9999-12-31 23:59:59+00';
-- end of blueclaw/migrations/020_task_schedule_nullable_expires_at.sql
insert into schema_migration (file_name) values ('020_task_schedule_nullable_expires_at.sql');

-- blueclaw/migrations/021_connector_outbox_multiple_replies.sql
ALTER TABLE connector_outbox
  DROP CONSTRAINT IF EXISTS connector_outbox_raw_event_id_key;
-- end of blueclaw/migrations/021_connector_outbox_multiple_replies.sql
insert into schema_migration (file_name) values ('021_connector_outbox_multiple_replies.sql');

-- blueclaw/migrations/022_task_run_origin_scope.sql
ALTER TABLE task_run ADD COLUMN IF NOT EXISTS origin_reply_target_id text;
ALTER TABLE task_run ADD COLUMN IF NOT EXISTS origin_is_thread boolean NOT NULL DEFAULT false;
-- end of blueclaw/migrations/022_task_run_origin_scope.sql
insert into schema_migration (file_name) values ('022_task_run_origin_scope.sql');

-- blueclaw/migrations/023_canonical_person_references.sql
DO $$
BEGIN
  ALTER TABLE task_schedule
    ADD CONSTRAINT task_schedule_creator_person_id_present
    CHECK (creator_person_id IS NOT NULL) NOT VALID;
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$
BEGIN
  ALTER TABLE task_run
    ADD CONSTRAINT task_run_requester_person_id_fkey
    FOREIGN KEY (requester_person_id) REFERENCES person(person_id) NOT VALID;
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;
-- end of blueclaw/migrations/023_canonical_person_references.sql
insert into schema_migration (file_name) values ('023_canonical_person_references.sql');

-- blueclaw/migrations/024_task_attempt.sql
CREATE TABLE IF NOT EXISTS task_attempt (
  task_attempt_id text PRIMARY KEY,
  task_run_id text NOT NULL REFERENCES task_run(task_run_id) ON DELETE CASCADE,
  runner_id text NOT NULL,
  status text NOT NULL,
  started_at timestamptz NOT NULL,
  finished_at timestamptz,
  failure_reason text
);

ALTER TABLE task_run ADD COLUMN IF NOT EXISTS current_attempt_id text;

CREATE INDEX IF NOT EXISTS task_attempt_task_run_id_idx ON task_attempt(task_run_id);
CREATE INDEX IF NOT EXISTS task_attempt_status_idx ON task_attempt(status);
-- end of blueclaw/migrations/024_task_attempt.sql
insert into schema_migration (file_name) values ('024_task_attempt.sql');

-- blueclaw/migrations/025_task_event_index.sql
CREATE INDEX IF NOT EXISTS task_event_task_run_id_idx ON task_event(task_run_id);
-- end of blueclaw/migrations/025_task_event_index.sql
insert into schema_migration (file_name) values ('025_task_event_index.sql');

-- blueclaw/migrations/026_task_wait_record.sql
DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'task_wait_token'
      AND column_name = 'task_wait_token_id'
  ) AND NOT EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'task_wait_token'
      AND column_name = 'wait_id'
  ) THEN
    ALTER TABLE task_wait_token RENAME COLUMN task_wait_token_id TO wait_id;
  END IF;
END $$;

ALTER TABLE task_wait_token
  ADD COLUMN IF NOT EXISTS platform text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS conversation_id text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS reply_target_id text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS thread_root_id text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS dispatch_id text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS interaction_id text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS kind text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS state text NOT NULL DEFAULT 'open',
  ADD COLUMN IF NOT EXISTS created_at timestamptz NOT NULL DEFAULT now(),
  ADD COLUMN IF NOT EXISTS resolved_at timestamptz;

ALTER TABLE task_wait_token
  ALTER COLUMN token_hash DROP NOT NULL;

CREATE INDEX IF NOT EXISTS task_wait_token_open_reply_target_idx
  ON task_wait_token(person_id, platform, conversation_id, reply_target_id)
  WHERE state = 'open';

CREATE INDEX IF NOT EXISTS task_wait_token_open_thread_root_idx
  ON task_wait_token(person_id, platform, conversation_id, thread_root_id)
  WHERE state = 'open';

CREATE INDEX IF NOT EXISTS task_wait_token_open_dispatch_idx
  ON task_wait_token(person_id, platform, conversation_id, dispatch_id)
  WHERE state = 'open';

CREATE INDEX IF NOT EXISTS task_wait_token_open_interaction_idx
  ON task_wait_token(person_id, task_run_id, interaction_id)
  WHERE state = 'open';
-- end of blueclaw/migrations/026_task_wait_record.sql
insert into schema_migration (file_name) values ('026_task_wait_record.sql');

-- blueclaw/migrations/027_live_reply_post.sql
CREATE TABLE IF NOT EXISTS live_reply_post (
  task_run_id text NOT NULL,
  conversation_id text NOT NULL,
  post_id text NOT NULL,
  last_seq timestamptz NOT NULL,
  outbox_id text NOT NULL DEFAULT '',
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (task_run_id, conversation_id)
);
-- end of blueclaw/migrations/027_live_reply_post.sql
insert into schema_migration (file_name) values ('027_live_reply_post.sql');

-- blueclaw/migrations/028_graphiti_episode_prompt.sql
ALTER TABLE graphiti_episode
  ADD COLUMN IF NOT EXISTS prompt text NOT NULL DEFAULT '';
-- end of blueclaw/migrations/028_graphiti_episode_prompt.sql
insert into schema_migration (file_name) values ('028_graphiti_episode_prompt.sql');

-- blueclaw/migrations/029_backfill_graphiti_episode_prompt.sql
UPDATE graphiti_episode episode
SET prompt = convert_from(raw_event.content_ciphertext, 'UTF8')
FROM raw_event
WHERE episode.prompt = ''
  AND raw_event.platform = episode.source_platform
  AND raw_event.external_message_id = episode.source_message_id
  AND length(raw_event.content_ciphertext) > 0;
-- end of blueclaw/migrations/029_backfill_graphiti_episode_prompt.sql
insert into schema_migration (file_name) values ('029_backfill_graphiti_episode_prompt.sql');

-- blueclaw/migrations/030_task_schedule_time_zone_no_default.sql
ALTER TABLE task_schedule
  ALTER COLUMN time_zone DROP DEFAULT;
-- end of blueclaw/migrations/030_task_schedule_time_zone_no_default.sql
insert into schema_migration (file_name) values ('030_task_schedule_time_zone_no_default.sql');

-- blueclaw/migrations/031_morning_briefing.sql
CREATE TABLE IF NOT EXISTS morning_briefing_schedule (
  person_id text PRIMARY KEY REFERENCES person(person_id) ON DELETE RESTRICT,
  task_schedule_id text NOT NULL UNIQUE REFERENCES task_schedule(task_schedule_id) ON DELETE RESTRICT
);
-- end of blueclaw/migrations/031_morning_briefing.sql
insert into schema_migration (file_name) values ('031_morning_briefing.sql');

-- blueclaw/migrations/032_drop_the_circle_tables_nobody_reads.sql
DROP TABLE IF EXISTS mattermost_circle_link;
DROP TABLE IF EXISTS person_circle;
DROP TABLE IF EXISTS circle;
DROP TABLE IF EXISTS resource_access_rule;
-- end of blueclaw/migrations/032_drop_the_circle_tables_nobody_reads.sql
insert into schema_migration (file_name) values ('032_drop_the_circle_tables_nobody_reads.sql');

-- blueclaw/migrations/033_memory_store.sql
CREATE EXTENSION IF NOT EXISTS pg_trgm;

CREATE TABLE IF NOT EXISTS memory_episode (
  episode_id text PRIMARY KEY,
  source_kind text NOT NULL CHECK (source_kind IN ('task_run', 'explicit', 'import')),
  source_id text NOT NULL,
  requester_person_id text NOT NULL,
  conversation_id text NOT NULL DEFAULT '',
  content text NOT NULL,
  occurred_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (source_kind, source_id)
);

CREATE TABLE IF NOT EXISTS memory_fact (
  fact_id text PRIMARY KEY,
  episode_id text NOT NULL REFERENCES memory_episode (episode_id),
  owner_person_id text NOT NULL CHECK (owner_person_id <> ''),
  subject_person_id text NOT NULL DEFAULT '',
  kind text NOT NULL CHECK (kind IN ('identity', 'preference', 'fact', 'episode', 'temporary')),
  content text NOT NULL CHECK (char_length(content) BETWEEN 1 AND 240),
  embedding_model text NOT NULL DEFAULT '',
  security_level_rank smallint NOT NULL DEFAULT 0,
  required_classes text[] NOT NULL DEFAULT '{}',
  valid_from timestamptz NOT NULL,
  valid_until timestamptz,
  superseded_by text REFERENCES memory_fact (fact_id),
  reinforcement_count integer NOT NULL DEFAULT 1,
  last_recalled_at timestamptz,
  forgotten_at timestamptz,
  forget_reason text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS memory_fact_circle (
  fact_id text NOT NULL REFERENCES memory_fact (fact_id) ON DELETE CASCADE,
  circle_id text NOT NULL,
  PRIMARY KEY (fact_id, circle_id)
);

CREATE INDEX IF NOT EXISTS memory_fact_circle_circle_idx
  ON memory_fact_circle (circle_id);
CREATE INDEX IF NOT EXISTS memory_fact_content_trgm_idx
  ON memory_fact USING gin (content gin_trgm_ops);
CREATE INDEX IF NOT EXISTS memory_fact_owner_idx
  ON memory_fact (owner_person_id)
  WHERE superseded_by IS NULL AND forgotten_at IS NULL;
CREATE INDEX IF NOT EXISTS memory_fact_subject_idx
  ON memory_fact (subject_person_id)
  WHERE subject_person_id <> '';

CREATE TABLE IF NOT EXISTS memory_profile (
  person_id text PRIMARY KEY,
  identity_lines text[] NOT NULL DEFAULT '{}',
  current_lines text[] NOT NULL DEFAULT '{}',
  built_from_fact_count integer NOT NULL DEFAULT 0,
  built_at timestamptz NOT NULL
);

CREATE TABLE IF NOT EXISTS memory_job (
  job_id text PRIMARY KEY,
  kind text NOT NULL CHECK (kind IN ('extract', 'profile', 'reembed', 'import')),
  subject_id text NOT NULL,
  attempts integer NOT NULL DEFAULT 0,
  run_after timestamptz NOT NULL DEFAULT now(),
  locked_until timestamptz,
  last_error text,
  created_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz
);

CREATE UNIQUE INDEX IF NOT EXISTS memory_job_pending_idx
  ON memory_job (kind, subject_id)
  WHERE finished_at IS NULL;
CREATE INDEX IF NOT EXISTS memory_job_due_idx
  ON memory_job (run_after)
  WHERE finished_at IS NULL;
-- end of blueclaw/migrations/033_memory_store.sql
insert into schema_migration (file_name) values ('033_memory_store.sql');

-- blueclaw/migrations/034_drop_graphiti_memory.sql
DROP TABLE IF EXISTS graphiti_episode;
DROP TABLE IF EXISTS graphiti_namespace;
-- end of blueclaw/migrations/034_drop_graphiti_memory.sql
insert into schema_migration (file_name) values ('034_drop_graphiti_memory.sql');

-- blueclaw/migrations/035_schedule.sql
ALTER TABLE task_schedule RENAME TO schedule;
ALTER TABLE schedule RENAME COLUMN task_schedule_id TO schedule_id;
ALTER TABLE morning_briefing_schedule RENAME COLUMN task_schedule_id TO schedule_id;

DO $$
DECLARE
  renamed record;
BEGIN
  FOR renamed IN
    SELECT conrelid::regclass AS table_name, conname AS old_name
    FROM pg_constraint
    WHERE conrelid IN ('schedule'::regclass, 'morning_briefing_schedule'::regclass)
      AND conname LIKE '%task\_schedule%'
  LOOP
    EXECUTE format(
      'ALTER TABLE %s RENAME CONSTRAINT %I TO %I',
      renamed.table_name, renamed.old_name, replace(renamed.old_name, 'task_schedule', 'schedule')
    );
  END LOOP;

  FOR renamed IN
    SELECT indexname AS old_name
    FROM pg_indexes
    WHERE schemaname = current_schema()
      AND tablename IN ('schedule', 'morning_briefing_schedule')
      AND indexname LIKE '%task\_schedule%'
  LOOP
    EXECUTE format(
      'ALTER INDEX %I RENAME TO %I',
      renamed.old_name, replace(renamed.old_name, 'task_schedule', 'schedule')
    );
  END LOOP;
END $$;
-- end of blueclaw/migrations/035_schedule.sql
insert into schema_migration (file_name) values ('035_schedule.sql');

-- blueclaw/migrations/036_llm_call.sql
CREATE TABLE IF NOT EXISTS ledger_part (
  part_hash text PRIMARY KEY,
  body text NOT NULL
);

CREATE TABLE IF NOT EXISTS llm_call (
  llm_call_id text PRIMARY KEY,
  task_run_id text REFERENCES task_run(task_run_id) ON DELETE CASCADE,
  subjects text[] NOT NULL DEFAULT '{}',
  record text NOT NULL,
  request_part text,
  response_part text,
  input_part text,
  part_hashes text[] NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL
);

CREATE INDEX IF NOT EXISTS llm_call_task_run_id_idx ON llm_call(task_run_id);
CREATE INDEX IF NOT EXISTS llm_call_subjects_idx ON llm_call USING gin(subjects);
CREATE INDEX IF NOT EXISTS llm_call_taskless_created_at_idx ON llm_call(created_at) WHERE task_run_id IS NULL;
CREATE INDEX IF NOT EXISTS llm_call_part_hashes_idx ON llm_call USING gin(part_hashes);

ALTER TABLE task_event ADD COLUMN IF NOT EXISTS part_hashes text[];
CREATE INDEX IF NOT EXISTS task_event_part_hashes_idx ON task_event USING gin(part_hashes) WHERE part_hashes IS NOT NULL;

INSERT INTO llm_call (llm_call_id, task_run_id, record, created_at)
SELECT task_event_id, task_run_id, body, created_at
FROM task_event
WHERE name = 'llm.call'
ON CONFLICT (llm_call_id) DO NOTHING;

DELETE FROM task_event WHERE name = 'llm.call';
-- end of blueclaw/migrations/036_llm_call.sql
insert into schema_migration (file_name) values ('036_llm_call.sql');

-- blueclaw/migrations/037_drop_the_retired_memory_store.sql
DROP TABLE IF EXISTS memory_fact_trigger_embedding;
DROP TABLE IF EXISTS memory_fact_trigger;
DROP TABLE IF EXISTS memory_schema_migration;
DROP TABLE IF EXISTS memory_fact_embedding;
DROP TABLE IF EXISTS memory_fact_circle;
DROP TABLE IF EXISTS memory_job;
DROP TABLE IF EXISTS memory_profile;
DROP TABLE IF EXISTS memory_fact;
DROP TABLE IF EXISTS memory_episode;
-- end of blueclaw/migrations/037_drop_the_retired_memory_store.sql
insert into schema_migration (file_name) values ('037_drop_the_retired_memory_store.sql');

-- blueclaw/migrations/038_schedule_approved_call.sql
ALTER TABLE schedule ADD COLUMN approved_call jsonb;

ALTER TABLE schedule ADD CONSTRAINT schedule_approved_call_runs_once
  CHECK (approved_call IS NULL OR schedule_kind = 'once');
-- end of blueclaw/migrations/038_schedule_approved_call.sql
insert into schema_migration (file_name) values ('038_schedule_approved_call.sql');

-- blueclaw/migrations/039_retire_security_levels.sql
ALTER TABLE person
  DROP COLUMN IF EXISTS security_level_name,
  DROP COLUMN IF EXISTS security_level_rank,
  DROP COLUMN IF EXISTS granted_classes;

ALTER TABLE policy_channel_rule
  DROP COLUMN IF EXISTS default_security_level_rank,
  DROP COLUMN IF EXISTS default_required_classes;

ALTER TABLE raw_event
  DROP COLUMN IF EXISTS security_level_rank,
  DROP COLUMN IF EXISTS required_classes;

ALTER TABLE attachment
  DROP COLUMN IF EXISTS security_level_rank,
  DROP COLUMN IF EXISTS required_classes;
-- end of blueclaw/migrations/039_retire_security_levels.sql
insert into schema_migration (file_name) values ('039_retire_security_levels.sql');

-- blueclaw/migrations/040_one_hold_vocabulary.sql
CREATE OR REPLACE FUNCTION hold_vocabulary_json(document text) RETURNS jsonb
LANGUAGE plpgsql IMMUTABLE AS $$
BEGIN
  RETURN document::jsonb;
EXCEPTION WHEN others THEN
  RETURN NULL;
END
$$;

WITH offered AS (
  SELECT task_event_id, task_run_id, created_at, hold_vocabulary_json(body) AS record
  FROM task_event
  WHERE name = 'approval.choices_offered'
),
offered_hold AS (
  SELECT offered.record -> 'choices' AS choices, hold.task_event_id AS hold_event_id
  FROM offered
  JOIN LATERAL (
    SELECT hold_event.task_event_id, hold_vocabulary_json(hold_event.body) AS record
    FROM task_event hold_event
    WHERE hold_event.task_run_id = offered.task_run_id
      AND hold_event.name IN ('approval.pending_call', 'approval.hold_opened')
      AND (hold_event.created_at, hold_event.task_event_id) < (offered.created_at, offered.task_event_id)
    ORDER BY hold_event.created_at DESC, hold_event.task_event_id DESC
    LIMIT 1
  ) hold ON true
  WHERE offered.record ? 'choices'
    AND btrim(coalesce(hold.record ->> 'toolName', '')) = btrim(coalesce(offered.record ->> 'toolName', ''))
    AND coalesce(hold.record -> 'toolInput', '{}'::jsonb) = coalesce(offered.record -> 'toolInput', '{}'::jsonb)
)
UPDATE task_event
SET body = (hold_vocabulary_json(task_event.body) || jsonb_build_object('choices', offered_hold.choices))::text
FROM offered_hold
WHERE task_event.task_event_id = offered_hold.hold_event_id;

DELETE FROM task_event WHERE name = 'approval.choices_offered';

UPDATE task_event
SET name = 'approval.hold_opened'
WHERE name = 'approval.held_call'
  AND EXISTS (
    SELECT 1
    FROM task_run
    WHERE task_run.task_run_id = task_event.task_run_id
      AND task_run.status = 'waiting_approval'
  )
  AND NOT EXISTS (
    SELECT 1
    FROM task_event other_hold
    WHERE other_hold.task_run_id = task_event.task_run_id
      AND other_hold.name IN ('approval.pending_call', 'approval.hold_opened')
  );

DELETE FROM task_event WHERE name = 'approval.held_call';

UPDATE task_event SET name = 'approval.hold_opened' WHERE name = 'approval.pending_call';
UPDATE task_event SET name = 'approval.hold_spent' WHERE name = 'approval.executed';

UPDATE task_event
SET body = (
  (hold_vocabulary_json(body) - 'approvalToken')
  || jsonb_build_object('holdID', coalesce(
    nullif(hold_vocabulary_json(body) ->> 'holdID', ''),
    nullif(hold_vocabulary_json(body) ->> 'approvalToken', ''),
    task_event_id
  ))
)::text
WHERE name = 'approval.hold_opened'
  AND hold_vocabulary_json(body) IS NOT NULL
  AND (
    hold_vocabulary_json(body) ? 'approvalToken'
    OR coalesce(hold_vocabulary_json(body) ->> 'holdID', '') = ''
  );

UPDATE task_event
SET body = (
  (hold_vocabulary_json(body) - 'approvalToken')
  || jsonb_build_object('holdID', coalesce(
    nullif(hold_vocabulary_json(body) ->> 'holdID', ''),
    hold_vocabulary_json(body) ->> 'approvalToken',
    ''
  ))
)::text
WHERE name IN ('approval.decided', 'approval.hold_spent')
  AND hold_vocabulary_json(body) ? 'approvalToken';

UPDATE task_event
SET body = jsonb_set(
  hold_vocabulary_json(body),
  '{decision}',
  to_jsonb(CASE hold_vocabulary_json(body) ->> 'decision'
    WHEN 'cancel' THEN 'reject'
    ELSE 'approve'
  END)
)::text
WHERE name = 'approval.decided'
  AND hold_vocabulary_json(body) ->> 'decision' IN ('confirm', 'confirm_task', 'cancel');

UPDATE task_event
SET body = (
  (hold_vocabulary_json(body) - 'presentedToken' - 'awaitingHeldCallIDs')
  || jsonb_build_object('presentedHoldID', coalesce(hold_vocabulary_json(body) -> 'presentedToken', to_jsonb(''::text)))
)::text
WHERE name = 'approval.unheld_call_carried_out'
  AND (
    hold_vocabulary_json(body) ? 'presentedToken'
    OR hold_vocabulary_json(body) ? 'awaitingHeldCallIDs'
  );

DO $$
DECLARE
  legacy record;
  paired_hold_id text;
BEGIN
  FOR legacy IN
    SELECT task_event_id, task_run_id, name, created_at, hold_vocabulary_json(body) AS record
    FROM task_event
    WHERE name IN ('approval.decided', 'approval.hold_spent')
      AND hold_vocabulary_json(body) IS NOT NULL
      AND coalesce(hold_vocabulary_json(body) ->> 'holdID', '') = ''
    ORDER BY created_at, task_event_id
  LOOP
    paired_hold_id := NULL;
    IF legacy.name = 'approval.decided' THEN
      SELECT hold.record ->> 'holdID' INTO paired_hold_id
      FROM (
        SELECT task_event_id, created_at, hold_vocabulary_json(body) AS record
        FROM task_event
        WHERE name = 'approval.hold_opened'
          AND task_run_id = legacy.task_run_id
          AND (created_at, task_event_id) < (legacy.created_at, legacy.task_event_id)
      ) hold
      WHERE NOT EXISTS (
        SELECT 1
        FROM task_event earlier
        WHERE earlier.name = 'approval.decided'
          AND earlier.task_run_id = legacy.task_run_id
          AND (earlier.created_at, earlier.task_event_id) < (legacy.created_at, legacy.task_event_id)
          AND hold_vocabulary_json(earlier.body) ->> 'holdID' = hold.record ->> 'holdID'
      )
      ORDER BY hold.created_at DESC, hold.task_event_id DESC
      LIMIT 1;
    ELSE
      SELECT hold.record ->> 'holdID' INTO paired_hold_id
      FROM (
        SELECT task_event_id, created_at, hold_vocabulary_json(body) AS record
        FROM task_event
        WHERE name = 'approval.hold_opened'
          AND task_run_id = legacy.task_run_id
          AND (created_at, task_event_id) < (legacy.created_at, legacy.task_event_id)
      ) hold
      WHERE btrim(coalesce(hold.record ->> 'toolName', '')) = btrim(coalesce(legacy.record ->> 'toolName', ''))
        AND EXISTS (
          SELECT 1
          FROM task_event approval
          WHERE approval.name = 'approval.decided'
            AND approval.task_run_id = legacy.task_run_id
            AND hold_vocabulary_json(approval.body) ->> 'holdID' = hold.record ->> 'holdID'
            AND hold_vocabulary_json(approval.body) ->> 'decision' = 'approve'
        )
        AND NOT EXISTS (
          SELECT 1
          FROM task_event spent
          WHERE spent.name = 'approval.hold_spent'
            AND spent.task_run_id = legacy.task_run_id
            AND hold_vocabulary_json(spent.body) ->> 'holdID' = hold.record ->> 'holdID'
        )
      ORDER BY hold.created_at DESC, hold.task_event_id DESC
      LIMIT 1;
    END IF;
    IF paired_hold_id IS NOT NULL THEN
      UPDATE task_event
      SET body = (hold_vocabulary_json(body) || jsonb_build_object('holdID', paired_hold_id))::text
      WHERE task_event_id = legacy.task_event_id;
    END IF;
  END LOOP;
END
$$;

DROP FUNCTION hold_vocabulary_json(text);
-- end of blueclaw/migrations/040_one_hold_vocabulary.sql
insert into schema_migration (file_name) values ('040_one_hold_vocabulary.sql');

-- blueclaw/migrations/041_one_writer_per_event_name.sql
CREATE OR REPLACE FUNCTION one_writer_json(document text) RETURNS jsonb
LANGUAGE plpgsql IMMUTABLE AS $$
BEGIN
  RETURN document::jsonb;
EXCEPTION WHEN others THEN
  RETURN NULL;
END
$$;

UPDATE task_event
SET name = 'blueclaw.connector.files_undelivered'
WHERE name = 'agent.failure_report'
  AND one_writer_json(body) ->> 'phase' = 'delivery';

UPDATE task_event
SET name = 'blueclaw.connector.stop_outbox_suppressed'
WHERE name = 'task.stop.outbox_suppressed'
  AND one_writer_json(body) IS NOT NULL
  AND jsonb_typeof(one_writer_json(body)) = 'object';

DROP FUNCTION one_writer_json(text);
-- end of blueclaw/migrations/041_one_writer_per_event_name.sql
insert into schema_migration (file_name) values ('041_one_writer_per_event_name.sql');

-- blueclaw/migrations/042_one_ask_interaction_shape.sql
CREATE OR REPLACE FUNCTION ask_shape_json(document text) RETURNS jsonb
LANGUAGE plpgsql IMMUTABLE AS $$
BEGIN
  RETURN document::jsonb;
EXCEPTION WHEN others THEN
  RETURN NULL;
END
$$;

CREATE OR REPLACE FUNCTION ask_one_shape(document jsonb) RETURNS jsonb
LANGUAGE plpgsql IMMUTABLE AS $$
DECLARE
  stored_kind text := btrim(coalesce(document ->> 'kind', ''));
  current_kind text;
  result jsonb := document;
  options jsonb := CASE WHEN jsonb_typeof(document -> 'options') = 'array' THEN document -> 'options' ELSE '[]'::jsonb END;
  question text := btrim(coalesce(document ->> 'question', ''));
  message text := btrim(coalesce(document ->> 'message', ''));
BEGIN
  current_kind := CASE stored_kind
    WHEN 'confirm' THEN 'ask_confirm'
    WHEN 'choice_single' THEN 'ask_input'
    WHEN 'choice_multiple' THEN 'ask_input'
    WHEN 'input' THEN 'ask_input'
    WHEN 'input_choice' THEN 'ask_input'
    ELSE stored_kind
  END;
  IF current_kind <> '' AND current_kind <> coalesce(document ->> 'kind', '') THEN
    result := result || jsonb_build_object('kind', current_kind);
  END IF;
  IF jsonb_array_length(options) = 0 AND jsonb_typeof(document -> 'choices') = 'array' THEN
    options := coalesce((
      SELECT jsonb_agg(jsonb_build_object('key', position::text, 'label', btrim(choice), 'value', btrim(choice)) ORDER BY position)
      FROM jsonb_array_elements(document -> 'choices') WITH ORDINALITY AS listed(element, position),
           LATERAL (SELECT element #>> '{}' AS choice) AS text_choice
      WHERE jsonb_typeof(element) = 'string' AND btrim(choice) <> ''
    ), '[]'::jsonb);
    IF jsonb_array_length(options) > 0 THEN
      result := result || jsonb_build_object('options', options);
    END IF;
  END IF;
  result := result - 'choices';
  IF current_kind = 'ask_input' AND jsonb_array_length(options) > 0 AND btrim(coalesce(document ->> 'selectionMode', '')) = '' THEN
    result := result || jsonb_build_object('selectionMode', CASE stored_kind WHEN 'choice_multiple' THEN 'multiple' ELSE 'single' END);
  END IF;
  IF question = '' AND message <> '' THEN
    result := result || jsonb_build_object('question', message);
  END IF;
  IF message = '' AND question <> '' THEN
    result := result || jsonb_build_object('message', question);
  END IF;
  RETURN result;
END
$$;

UPDATE task_event
SET body = ask_one_shape(ask_shape_json(body))::text
WHERE name IN ('ask.requested', 'agent.input_requested')
  AND ask_shape_json(body) IS NOT NULL
  AND jsonb_typeof(ask_shape_json(body)) = 'object'
  AND ask_one_shape(ask_shape_json(body)) IS DISTINCT FROM ask_shape_json(body);

DROP FUNCTION ask_one_shape(jsonb);
DROP FUNCTION ask_shape_json(text);
-- end of blueclaw/migrations/042_one_ask_interaction_shape.sql
insert into schema_migration (file_name) values ('042_one_ask_interaction_shape.sql');

-- blueclaw/migrations/043_schedule_approved_at.sql
ALTER TABLE schedule ADD COLUMN approved_at timestamptz;

UPDATE schedule
SET approved_at = (approved_call ->> 'approvedAt')::timestamptz
WHERE approved_call IS NOT NULL;
-- end of blueclaw/migrations/043_schedule_approved_at.sql
insert into schema_migration (file_name) values ('043_schedule_approved_at.sql');

-- blueclaw/migrations/044_briefing_schedule.sql
ALTER TABLE morning_briefing_schedule RENAME TO briefing_schedule;
ALTER TABLE briefing_schedule ADD COLUMN briefing_kind text NOT NULL DEFAULT 'morning';
ALTER TABLE briefing_schedule ALTER COLUMN briefing_kind DROP DEFAULT;
ALTER TABLE briefing_schedule DROP CONSTRAINT morning_briefing_schedule_pkey;
ALTER TABLE briefing_schedule ADD CONSTRAINT briefing_schedule_pkey PRIMARY KEY (person_id, briefing_kind);

DO $$
DECLARE
  renamed record;
BEGIN
  FOR renamed IN
    SELECT conname AS old_name
    FROM pg_constraint
    WHERE conrelid = 'briefing_schedule'::regclass
      AND conname LIKE 'morning\_briefing\_schedule%'
  LOOP
    EXECUTE format(
      'ALTER TABLE briefing_schedule RENAME CONSTRAINT %I TO %I',
      renamed.old_name, replace(renamed.old_name, 'morning_briefing_schedule', 'briefing_schedule')
    );
  END LOOP;
END $$;
-- end of blueclaw/migrations/044_briefing_schedule.sql
insert into schema_migration (file_name) values ('044_briefing_schedule.sql');

-- blueclaw/migrations/045_withheld_message.sql
CREATE TABLE withheld_message (
  platform text NOT NULL,
  message_id text NOT NULL,
  conversation_id text NOT NULL,
  rule_names text[] NOT NULL DEFAULT '{}',
  withheld_at timestamptz NOT NULL,
  PRIMARY KEY (platform, message_id)
);
-- end of blueclaw/migrations/045_withheld_message.sql
insert into schema_migration (file_name) values ('045_withheld_message.sql');

-- blueclaw/migrations/046_a_schedule_outlives_its_last_run.sql
ALTER TABLE schedule DROP CONSTRAINT schedule_last_task_run_id_fkey;
ALTER TABLE schedule
  ADD CONSTRAINT schedule_last_task_run_id_fkey
  FOREIGN KEY (last_task_run_id) REFERENCES task_run(task_run_id) ON DELETE SET NULL;
-- end of blueclaw/migrations/046_a_schedule_outlives_its_last_run.sql
insert into schema_migration (file_name) values ('046_a_schedule_outlives_its_last_run.sql');

-- blueclaw/migrations/047_drop_schedule_approved_at.sql
ALTER TABLE schedule DROP COLUMN approved_at;
-- end of blueclaw/migrations/047_drop_schedule_approved_at.sql
insert into schema_migration (file_name) values ('047_drop_schedule_approved_at.sql');

-- blueclaw/migrations/048_open_connector_queue_index.sql
CREATE INDEX IF NOT EXISTS raw_event_open_connector_idx
  ON raw_event(ingested_at)
  WHERE connector_status IN ('pending', 'running');

CREATE INDEX IF NOT EXISTS connector_outbox_open_idx
  ON connector_outbox(created_at)
  WHERE status IN ('pending', 'running');
-- end of blueclaw/migrations/048_open_connector_queue_index.sql
insert into schema_migration (file_name) values ('048_open_connector_queue_index.sql');

reset search_path;

select internal.keep_companies_apart_in_the_agent_store();
