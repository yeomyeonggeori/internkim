create or replace function internal.headers_of_a_scheduled_job(job text, body jsonb)
returns jsonb
language sql
volatile
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'Content-Type', 'application/json',
    'webhook-id', message.id,
    'webhook-timestamp', message.sent_at,
    'webhook-signature', internal.signature_of_a_scheduled_job(message.id, message.sent_at, body::text)
  )
  from (
    select job || '.' || gen_random_uuid() as id, extract(epoch from clock_timestamp())::bigint::text as sent_at
  ) as message;
$$;

comment on function internal.headers_of_a_scheduled_job(text, jsonb) is
  'the headers a scheduled job sends with this body, signed the way Standard Webhooks describes. net.http_request_queue is open to every database role, so a request carries a signature that is good for one body, one job and five minutes, and never the secret';

drop function public.is_a_scheduled_job(text);
