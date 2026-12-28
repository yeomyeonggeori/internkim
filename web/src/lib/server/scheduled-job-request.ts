import { error } from '@sveltejs/kit';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Environment } from './agent-request';
import { controlPlane } from './control-plane';

export async function callingScheduledJob(request: Request, environment: Environment): Promise<SupabaseClient> {
	const credentials = {
		projectURL: environment.SUPABASE_URL ?? '',
		serviceRoleKey: environment.SUPABASE_SECRET_KEY ?? '',
	};
	if (!credentials.projectURL || !credentials.serviceRoleKey) error(500, 'the control plane is not configured');

	const signature = request.headers.get('webhook-signature');
	if (!signature) error(401, 'no scheduled job signature');

	const client = controlPlane(credentials);
	const { data, error: refusal } = await client.rpc('is_signed_by_a_scheduled_job', {
		job: new URL(request.url).pathname.split('/').at(-1),
		message_id: request.headers.get('webhook-id') ?? '',
		sent_at: request.headers.get('webhook-timestamp') ?? '',
		signature,
		body: await request.clone().text(),
	});
	if (refusal) error(500, `scheduled job signature: ${refusal.message}`);
	if (data !== true) error(403, 'refused');
	return client;
}
