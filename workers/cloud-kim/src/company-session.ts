import { z } from 'zod';
import { boxAssertionOf } from './box-assertion';
import type { BoxIdentity } from './box-identity';

const companySessionSchema = z.object({
	configuration: z.object({
		company: z.object({ id: z.string(), name: z.string() }),
		centralPlane: z.object({ projectURL: z.string(), publishableKey: z.string() })
	}),
	session: z.object({ accessToken: z.string(), expiresAt: z.number() }),
	holdsTheCompany: z.boolean(),
	sealingKey: z.string()
});

export type CompanySession = z.infer<typeof companySessionSchema>;

export async function companySessionOf(appURL: string, identity: BoxIdentity): Promise<CompanySession> {
	const response = await fetch(`${appURL}/api/box/session`, {
		method: 'POST',
		headers: {
			Authorization: `Bearer ${await boxAssertionOf(identity, Date.now())}`,
			'Content-Type': 'application/json'
		},
		body: '{}'
	});
	if (!response.ok) throw new Error(`${appURL} answered ${response.status} to a box asking for its session: ${await response.text()}`);
	return companySessionSchema.parse(await response.json());
}

export async function openAgentStore({ configuration, session }: CompanySession): Promise<void> {
	const { projectURL, publishableKey } = configuration.centralPlane;
	const response = await fetch(`${projectURL}/rest/v1/rpc/open_agent_store`, {
		method: 'POST',
		headers: { apikey: publishableKey, Authorization: `Bearer ${session.accessToken}`, 'Content-Type': 'application/json' },
		body: '{}'
	});
	if (!response.ok) throw new Error(`the record answered ${response.status} to opening the agent store: ${await response.text()}`);
}
