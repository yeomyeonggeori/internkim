import { browser } from '$app/environment';
import { loadCompanyBaseCurrency } from '$lib/company/base-currency';
import { loadCurrencyCatalogue } from '$lib/currency/currency-catalogue';
import { isSupabaseConfigured, supabaseMemberRole } from '$lib/supabase-session';
import { loadCRMData, loadCRMOrganizationDirectory } from './crm-data-source';
import { rememberCRMData, rememberedCRMData, rememberCRMRole } from './crm-data-cache';
import type { PageLoad } from './$types';

const inFlightPreloads = new Map<string, Promise<void>>();

function preloadCRM(email: string): void {
	if (!email || rememberedCRMData(email) || inFlightPreloads.has(email)) return;
	const request = (async () => {
		try {
			const [data, catalogue, baseCurrency, directory, role] = await Promise.all([
				loadCRMData(),
				loadCurrencyCatalogue(),
				loadCompanyBaseCurrency(),
				loadCRMOrganizationDirectory().catch(() => null),
				isSupabaseConfigured() ? supabaseMemberRole().catch(() => null) : Promise.resolve(null)
			]);
			if (role !== null) rememberCRMRole(email, role === 'admin');
			if (rememberedCRMData(email)) return;
			rememberCRMData({
				email,
				data,
				currencyCatalogue: catalogue,
				companyBaseCurrency: baseCurrency,
				people: directory?.records ?? [],
				groups: directory?.availableGroups ?? [],
				isDirectoryReady: directory !== null
			});
		} catch {
			// Best-effort hover preload; mount-time controller.load handles visible errors.
		}
	})();
	inFlightPreloads.set(email, request);
	void request.finally(() => {
		if (inFlightPreloads.get(email) === request) inFlightPreloads.delete(email);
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
