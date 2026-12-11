import { env } from '$env/dynamic/private';
import { error } from '@sveltejs/kit';
import type { SupabaseClient } from '@supabase/supabase-js';
import { controlPlane, HostRefused, planeCredentialsOf, sessionForHost } from './control-plane';

export type Environment = Record<string, string | undefined>;

export type CallingAgent = {
	client: SupabaseClient;
	companyID: string;
};

export function environmentOf(platform: App.Platform | undefined): Environment {
	return { ...env, ...((platform?.env ?? {}) as Environment) };
}

export async function callingAgent(request: Request, environment: Environment): Promise<CallingAgent> {
	const credentials = planeCredentialsOf(environment);
	if (!credentials) error(500, 'the control plane is not configured');

	const presented = bearerTokenOf(request);
	if (!presented) error(401, 'no company computer credential');

	const { companyID } = await sessionForHost(credentials, presented).catch(answerHostRefused);
	return { client: controlPlane(credentials), companyID };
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
