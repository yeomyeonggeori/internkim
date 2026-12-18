import { error, json } from '@sveltejs/kit';
import { z } from 'zod';
import type { RequestHandler } from './$types';
import { callingAgent, environmentOf } from '$lib/server/agent-request';
import { memberBelongsToCompany } from '$lib/server/member-credential';

const memberBlocksSchema = z.strictObject({
	memberID: z.uuid()
});

export const POST: RequestHandler = async ({ request, platform }) => {
	const { client, companyID } = await callingAgent(request, environmentOf(platform));

	const asked = memberBlocksSchema.safeParse(await request.json().catch(() => ({})));
	if (!asked.success) error(400, 'a block lookup names the member whose blocks are read');
	if (!(await memberBelongsToCompany(client, asked.data.memberID, companyID))) {
		error(403, 'that member belongs to another company');
	}

	const counterparts = await client.rpc('member_block_counterparts_for', {
		target_member: asked.data.memberID
	});
	if (counterparts.error) return json({ error: counterparts.error.message }, { status: 502 });
	return json({ memberIDs: counterparts.data });
};
