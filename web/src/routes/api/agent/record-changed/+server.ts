import { error, json } from '@sveltejs/kit';
import { z } from 'zod';
import { recordSubjects } from '$lib/company-event';
import { environmentOf } from '$lib/server/agent-request';
import { announceRecordChanged } from '$lib/server/public-api/company-call';
import { callingScheduledJob } from '$lib/server/scheduled-job-request';
import type { RequestHandler } from './$types';

const recordChangedSchema = z.object({
	companyIDs: z.array(z.string().uuid()).min(1),
	subjects: z.array(z.enum(recordSubjects)).min(1)
});

export const POST: RequestHandler = async ({ request, platform }) => {
	const environment = environmentOf(platform);
	await callingScheduledJob(request, environment);
	const changed = recordChangedSchema.safeParse(await request.json().catch(() => null));
	if (!changed.success) error(400, 'a change names the companies and what in them changed');
	const { companyIDs, subjects } = changed.data;
	await Promise.all(companyIDs.map((companyID) => announceRecordChanged(environment, companyID, subjects)));
	return json({ told: companyIDs.length });
};
