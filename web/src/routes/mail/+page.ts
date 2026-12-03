import { browser } from '$app/environment';
import type { Load } from '@sveltejs/kit';
import { preloadMailScope } from './mail-page-controller.svelte';

export const load: Load = async ({ parent }) => {
	const { session, workspaceScope } = await parent();
	if (browser && session?.authenticated && typeof workspaceScope === 'string' && workspaceScope) {
		void preloadMailScope(workspaceScope);
	}
	return {};
};
