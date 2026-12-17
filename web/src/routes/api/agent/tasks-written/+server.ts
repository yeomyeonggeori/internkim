import { error, json } from '@sveltejs/kit';
import { z } from 'zod';
import { environmentOf } from '$lib/server/agent-request';
import { announceTasksWritten } from '$lib/server/public-api/company-call';
import { callingScheduledJob } from '$lib/server/scheduled-job-request';
import type { RequestHandler } from './$types';

const tasksWrittenSchema = z.object({ companyIDs: z.array(z.string().uuid()).min(1) });

export const POST: RequestHandler = async ({ request, platform }) => {
	const environment = environmentOf(platform);
	await callingScheduledJob(request, environment);
	const written = tasksWrittenSchema.safeParse(await request.json().catch(() => null));
	if (!written.success) error(400, 'tasks written name the companies they were written in');
	await Promise.all(written.data.companyIDs.map((companyID) => announceTasksWritten(environment, companyID)));
	return json({ told: written.data.companyIDs.length });
};
