<script lang="ts">
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import { IsMobile } from '$lib/hooks/is-mobile.svelte';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import { servesCompanies } from '$lib/supabase';
	import { pendingReportBadges } from './pending-report-count';
	import SettingsMobileList from './settings-mobile-list.svelte';
	import { settingsRole } from './settings-role.svelte';
	import { firstSettingsSectionID, settingsAccessOf, settingsPath } from './settings-sections';
	import { companySettingsText } from './text';
	import { myCredits } from './usage/my-credits.svelte';

	const text = createPageText(companySettingsText);
	const isMobile = new IsMobile();
	const role = settingsRole();
	const credits = myCredits();
	const access = $derived(settingsAccessOf(role, credits, servesCompanies()));
	const badges = $derived(pendingReportBadges(text.pendingReportsBadge));

	$effect(() => {
		if (isMobile.current) return;
		void goto(settingsPath(page.url.pathname, firstSettingsSectionID(access)), { replaceState: true });
	});
</script>

<SettingsMobileList {access} {badges} />
