import { environmentOf } from '$lib/server/agent-request';
import { callingMember } from '$lib/server/member-request';
import { challengingTheUnauthenticated } from './protected-resource';
import { answerMCP } from './mcp';
import type { RequestHandler } from '@sveltejs/kit';

export function serveMemberMCP(access: 'full' | 'read-only'): RequestHandler {
	return async ({ request, url, platform }) => {
		const environment = environmentOf(platform);
		const member = await callingMember(request, environment).catch(challengingTheUnauthenticated(url));
		if (member instanceof Response) return member;
		return answerMCP(request, environment, member, access === 'read-only');
	};
}
