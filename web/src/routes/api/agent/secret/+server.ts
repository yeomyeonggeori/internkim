import { error, json } from '@sveltejs/kit';
import { callingAgent, environmentOf } from '$lib/server/agent-request';
import { hostSecretQuerySchema, hostSecretWriteSchema, keepSecretForHost, secretsForHost } from '$lib/server/agent-secret';
import { Refusal } from '$lib/server/public-api/refusal';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ request, url, platform }) => {
	const { client, companyID } = await callingAgent(request, environmentOf(platform));
	const asked = hostSecretQuerySchema.safeParse(Object.fromEntries(url.searchParams));
	if (!asked.success) error(400, 'a secret is asked for by the requester\'s email, its owner (requester or company), and its name or its bindingKind and bindingTarget');
	return json(await secretsForHost(client, companyID, asked.data).catch(answerRefusal));
};

export const PUT: RequestHandler = async ({ request, platform }) => {
	const { client, companyID } = await callingAgent(request, environmentOf(platform));
	const asked = hostSecretWriteSchema.safeParse(await request.json().catch(() => ({})));
	if (!asked.success) error(400, 'a secret is written with the requester\'s email, its owner, its name, its binding, and its fields with the withheld ones sealed to the company key');
	return json(await keepSecretForHost(client, companyID, asked.data, new Date()).catch(answerRefusal));
};

function answerRefusal(refusal: unknown): never {
	if (refusal instanceof Refusal) error(refusal.status, refusal.message);
	throw refusal;
}
