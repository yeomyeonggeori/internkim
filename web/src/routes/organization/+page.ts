import { browser } from '$app/environment';
import { supabaseOrganizationDirectory } from '$lib/organization/supabase-directory';
import { isSupabaseConfigured } from '$lib/supabase-session';
import type { PageLoad } from './$types';

export const load: PageLoad = async ({ parent }) => {
	if (!browser || !isSupabaseConfigured()) return {};
	const { session } = await parent();
	if (session?.authenticated) {
		void supabaseOrganizationDirectory().catch(() => {});
	}
	return {};
};
