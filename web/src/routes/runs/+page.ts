import { browser } from '$app/environment';
import { withReturnPath } from '$lib/return-path';
import { isSupabaseConfigured, supabaseMemberRole } from '$lib/supabase-session';
import { z } from 'zod';
import type { PageLoad } from './$types';

const deviceSessionSchema = z.object({ isAdmin: z.boolean().optional() });

async function isDeviceAdmin(read: typeof fetch, returnPath: string): Promise<boolean> {
	const response = await read(withReturnPath('/auth/session', returnPath), { credentials: 'include' });
	if (!response.ok) return false;
	return deviceSessionSchema.parse(await response.json()).isAdmin === true;
}

export const load: PageLoad = async ({ parent, fetch, url }): Promise<{ isAdmin?: boolean }> => {
	if (!browser) return {};
	const { session } = await parent();
	if (!session?.authenticated) return { isAdmin: false };
	if (isSupabaseConfigured()) return { isAdmin: (await supabaseMemberRole()) === 'admin' };
	return { isAdmin: await isDeviceAdmin(fetch, url.pathname + url.search).catch(() => false) };
};
