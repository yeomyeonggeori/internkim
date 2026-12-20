import { env } from '$env/dynamic/private';
import { error } from '@sveltejs/kit';
import type { SupabaseClient } from '@supabase/supabase-js';
import { controlPlane, HostRefused, planeCredentialsOf, refuseUnlessItsBoxHoldsTheCompany, signedHostSession } from './control-plane';

export type Environment = Record<string, string | undefined>;

export type CallingAgent = {
	client: SupabaseClient;
	companyID: string;
};

export function environmentOf(platform: App.Platform | undefined): Environment {
	return { ...env, ...((platform?.env ?? {}) as Environment) };
}

export async function callingAgent(request: Request, environment: Environment): Promise<CallingAgent> {
	const { agent } = await callingAgentAlongside(request, environment, async () => undefined);
	return agent;
}

export async function callingAgentAlongside<Read>(
	request: Request,
	environment: Environment,
	readFor: (agent: CallingAgent) => Promise<Read>
): Promise<{ agent: CallingAgent; read: Read }> {
	const credentials = planeCredentialsOf(environment);
	if (!credentials) error(500, 'the control plane is not configured');

	const presented = bearerTokenOf(request);
	if (!presented) error(401, 'no company computer credential');

	const { companyID } = await signedHostSession(credentials, presented).catch(answerHostRefused);
	const agent = { client: controlPlane(credentials), companyID };
	const [holding, reading] = await Promise.allSettled([refuseUnlessItsBoxHoldsTheCompany(credentials, presented), readFor(agent)]);
	if (holding.status === 'rejected') answerHostRefused(holding.reason);
	if (reading.status === 'rejected') throw reading.reason;
	return { agent, read: reading.value };
}

export function answerHostRefused(refusal: unknown): never {
	if (refusal instanceof HostRefused) error(refusal.status, refusal.message);
	throw refusal;
}

export function bearerTokenOf(request: Request): string {
	const authorization = request.headers.get('authorization') ?? '';
	return authorization.startsWith('Bearer ') ? authorization.slice('Bearer '.length) : '';
}

export function environmentOfPlatform(platformEnvironment: unknown): Environment {
	const held: Environment = {};
	for (const [name, value] of Object.entries((platformEnvironment ?? {}) as Record<string, unknown>)) {
		if (typeof value === 'string') held[name] = value;
	}
	return { ...env, ...held };
}
