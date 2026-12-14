import { browser } from '$app/environment';
import { isSupabaseConfigured, supabaseMemberRole } from '$lib/supabase-session';
import { answering } from './crm-answers';
import { loadCRMOrganizationDirectory } from './crm-data-source';
import { rememberCRMData, rememberedCRMData, rememberCRMRole, startCRMPreload, type CRMDataSnapshot } from './crm-data-cache';
import { readWholeCRM } from './crm-first-read';
import type { PageLoad } from './$types';

function preloadCRM(email: string): void {
	if (!email || rememberedCRMData(email)) return;
	startCRMPreload(email, async (answers) => {
		try {
			const [whole, directory, role] = await Promise.all([
				readWholeCRM(answers.add),
				answering(loadCRMOrganizationDirectory(), ({ records = [], availableGroups = [] }) =>
					answers.add({ people: records, groups: availableGroups })
				).catch(() => null),
				isSupabaseConfigured() ? supabaseMemberRole().catch(() => null) : Promise.resolve(null)
			]);
			if (role !== null) rememberCRMRole(email, role === 'admin');
			const snapshot: CRMDataSnapshot = {
				email,
				...whole,
				people: directory?.records ?? [],
				groups: directory?.availableGroups ?? [],
				isDirectoryReady: directory !== null
			};
			if (!rememberedCRMData(email)) rememberCRMData(snapshot);
			return snapshot;
		} catch {
			return null;
		}
	});
}

export const load: PageLoad = async ({ parent }) => {
	if (!browser) return {};
	const { session } = await parent();
	if (session?.authenticated && session.email) {
		preloadCRM(session.email);
	}
	return {};
};
