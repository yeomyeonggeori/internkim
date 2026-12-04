import { browser } from '$app/environment';
import { loadCompanyBaseCurrency } from '$lib/company/base-currency';
import { loadCurrencyCatalogue } from '$lib/currency/currency-catalogue';
import { isSupabaseConfigured, supabaseMemberRole } from '$lib/supabase-session';
import { loadCRMData, loadCRMOrganizationDirectory } from './crm-data-source';
import { crmInFlightPreload, rememberCRMData, rememberedCRMData, rememberCRMRole, type CRMDataSnapshot } from './crm-data-cache';
import type { PageLoad } from './$types';

function preloadCRM(email: string): void {
	if (!email || rememberedCRMData(email)) return;
	void crmInFlightPreload.start(email, async (): Promise<CRMDataSnapshot | null> => {
		try {
			const [data, catalogue, baseCurrency, directory, role] = await Promise.all([
				loadCRMData(),
				loadCurrencyCatalogue(),
				loadCompanyBaseCurrency(),
				loadCRMOrganizationDirectory().catch(() => null),
				isSupabaseConfigured() ? supabaseMemberRole().catch(() => null) : Promise.resolve(null)
			]);
			if (role !== null) rememberCRMRole(email, role === 'admin');
			const snapshot: CRMDataSnapshot = {
				email,
				data,
				currencyCatalogue: catalogue,
				companyBaseCurrency: baseCurrency,
				people: directory?.records ?? [],
				groups: directory?.availableGroups ?? [],
				isDirectoryReady: directory !== null
			};
			if (!rememberedCRMData(email)) rememberCRMData(snapshot);
			return snapshot;
		} catch {
			// Best-effort hover preload; mount-time controller.load handles visible errors.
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
