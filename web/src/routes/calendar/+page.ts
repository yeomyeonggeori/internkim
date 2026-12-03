import { browser } from '$app/environment';
import type { Load } from '@sveltejs/kit';
import { companyTimeZone } from '$lib/company/company-settings';
import { companyDirectory } from '$lib/record/person-directory';

export const load: Load = async ({ parent }) => {
	const { session } = await parent();
	if (browser && session?.authenticated) {
		void companyTimeZone().catch(() => undefined);
		void companyDirectory().catch(() => undefined);
	}
	return {};
};
