import { refuse } from './http.ts';
import { serviceClient, type SupabaseClient } from './service-client.ts';

export async function callingScheduledJob(request: Request): Promise<SupabaseClient> {
	const signature = request.headers.get('webhook-signature');
	if (!signature) refuse(401, 'no scheduled job signature');

	const client = serviceClient();
	const { data, error } = await client.rpc('is_signed_by_a_scheduled_job', {
		job: new URL(request.url).pathname.split('/').at(-1),
		message_id: request.headers.get('webhook-id') ?? '',
		sent_at: request.headers.get('webhook-timestamp') ?? '',
		signature,
		body: await request.clone().text()
	});
	if (error) refuse(500, `scheduled job signature: ${error.message}`);
	if (data !== true) refuse(403, 'refused');
	return client;
}
