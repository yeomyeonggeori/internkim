import { json } from '@sveltejs/kit';
import { callingAgent, environmentOf } from '$lib/server/agent-request';
import type { RequestHandler } from './$types';

type InstalledPlugin = { name: string; repository: string; commit: string; path: string };

export const GET: RequestHandler = async ({ request, platform }) => {
	const { client, companyID } = await callingAgent(request, environmentOf(platform));
	const { data, error } = await client
		.from('company_plugin')
		.select('name, repository, commit, path')
		.eq('company_id', companyID)
		.order('name')
		.returns<InstalledPlugin[]>();
	if (error) throw new Error(error.message);
	return json({ plugins: data });
};
