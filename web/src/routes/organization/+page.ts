import { browser } from '$app/environment';
import { supabaseOrganizationDirectory } from '$lib/organization/supabase-directory';
import { isSupabaseConfigured } from '$lib/supabase-session';
import { fetchOrganizationPeople } from './organization-api';
import type { PageLoad } from './$types';

export const load: PageLoad = async ({ parent }) => {
	if (!browser || !isSupabaseConfigured()) return { peopleRead: null };
	const { session } = await parent();
	if (!session?.authenticated) return { peopleRead: null };
	void supabaseOrganizationDirectory().catch(() => {});
	return { peopleRead: fetchOrganizationPeople().catch(() => []) };
};
