import { error, json } from '@sveltejs/kit';
import { z } from 'zod';
import type { RequestHandler } from './$types';
import { callingAgent, environmentOf } from '$lib/server/agent-request';
import { hiddenValueMarker, residualPersonalDataModel, residualPersonalDataProbability } from '$lib/server/residual-personal-data';

const residualPersonalDataSchema = z.strictObject({
	text: z.string().trim().min(1).max(200_000)
});

export const POST: RequestHandler = async ({ request, platform }) => {
	await callingAgent(request, environmentOf(platform));

	const asked = residualPersonalDataSchema.safeParse(await request.json().catch(() => ({})));
	if (!asked.success) error(400, `a check carries the text a model would read, each removed value written as ${hiddenValueMarker}`);
	const ai = platform?.env.AI;
	if (!ai) error(503, 'Workers AI is not bound to this deployment');

	return json({ model: residualPersonalDataModel, probability: await residualPersonalDataProbability(ai, asked.data.text) });
};
