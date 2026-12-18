<script lang="ts">
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import { routePathOf } from '$lib/company-path';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import { servesCompanies } from '$lib/supabase';
	import { isSupabaseConfigured } from '$lib/supabase-session';
	import { onMount, type Snippet } from 'svelte';
	import { pendingReportBadges, readPendingReportCount } from './pending-report-count';
	import SettingsSidebar from './settings-sidebar.svelte';
	import { createSettingsReadAhead } from './settings-reads';
	import { provideSettingsRole } from './settings-role.svelte';
	import { settingsAccessOf, settingsPath, settingsSectionAvailability, settingsSectionIDOf } from './settings-sections';
	import { companySettingsText } from './text';
	import { provideMyCredits } from './usage/my-credits.svelte';

	let { children }: { children: Snippet } = $props();

	const text = createPageText(companySettingsText);
	const role = provideSettingsRole();
	const credits = provideMyCredits();
	const access = $derived(settingsAccessOf(role, credits, servesCompanies()));
	const sectionID = $derived(settingsSectionIDOf(routePathOf(page.url.pathname)));
	const availability = $derived(sectionID ? settingsSectionAvailability(sectionID, access) : 'shown');
	const isRenderedByServer = typeof window === 'undefined';
	const isRoleSettled = $derived(isRenderedByServer || access.role !== 'unknown');
	const showsSection = $derived(availability === 'shown' || (availability === 'unknown' && isRoleSettled));
	const readAhead = createSettingsReadAhead();
	const badges = $derived(pendingReportBadges(text.pendingReportsBadge));

	$effect(() => readAhead(access, sectionID));
	$effect(() => readPendingReportCount(access));

	onMount(() => {
		void role.load();
		if (isSupabaseConfigured()) {
			credits.showStored(page.data.workspaceScope ?? '');
			void credits.load();
		}
		return () => readAhead.cancel();
	});

	$effect(() => {
		if (availability !== 'hidden') return;
		void goto(settingsPath(page.url.pathname), { replaceState: true });
	});
</script>

<svelte:head>
	<title>{text.title}</title>
</svelte:head>

<div class="flex h-full min-h-0 w-full flex-1">
	<SettingsSidebar {access} currentSectionID={sectionID} {badges} />
	<div class="flex min-h-0 min-w-0 flex-1 flex-col max-sm:-mt-[var(--app-safe-top)]">
		{#if showsSection}
			{@render children()}
		{/if}
	</div>
</div>
