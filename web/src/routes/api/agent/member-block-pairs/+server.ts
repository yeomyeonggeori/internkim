import { json } from '@sveltejs/kit';
import { z } from 'zod';
import type { RequestHandler } from './$types';
import { callingAgent, environmentOf } from '$lib/server/agent-request';

const memberBlockPairRowsSchema = z.array(z.object({ blocking_key: z.string(), blocked_key: z.string() }));

export const POST: RequestHandler = async ({ request, platform }) => {
	const { client, companyID } = await callingAgent(request, environmentOf(platform));

	const pairs = await client.rpc('member_block_pairs_of', { target_company: companyID });
	if (pairs.error) return json({ error: pairs.error.message }, { status: 502 });
	const rows = memberBlockPairRowsSchema.safeParse(pairs.data);
	if (!rows.success) return json({ error: 'the record answered the blocked pairs in a shape this route cannot read' }, { status: 502 });
	return json({ pairs: rows.data.map((row) => ({ blockingKey: row.blocking_key, blockedKey: row.blocked_key })) });
};
