import { browser } from '$app/environment';
import { preloadDataRoom } from './data-room-loader';
import type { PageLoad } from './$types';

export const ssr = false;

export const load: PageLoad = async ({ parent }) => {
	if (!browser) return {};
	const { session, workspaceScope } = await parent();
	if (session?.authenticated && workspaceScope) preloadDataRoom(workspaceScope);
	return {};
};
