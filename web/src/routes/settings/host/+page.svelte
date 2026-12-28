<script lang="ts">
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import PageNotice from '$lib/components/page-notice.svelte';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import { userFacingFailure } from '$lib/user-facing-failure';
	import TriangleAlertIcon from '@lucide/svelte/icons/triangle-alert';
	import CompanyHost from '../company-host.svelte';
	import { hostSetupStatusRead } from '../settings-reads';
	import { settingsRole } from '../settings-role.svelte';
	import SettingsSectionPage from '../settings-section-page.svelte';
	import { BoxList } from '../setup/box-list-state.svelte';
	import CompanyComputerCard from '../setup/company-computer-card.svelte';
	import FirstMessage from '../setup/first-message.svelte';
	import ModelPayer from '../setup/model-payer.svelte';
	import { hostSetupText } from '../setup/text';

	const text = createPageText(hostSetupText);
	const role = settingsRole();
	const list = new BoxList(text);
	let loadError = $state('');
	let isConnectOpen = $state(false);

	$effect(() => {
		if (role.isAdmin) void loadStatus();
	});

	$effect(() => {
		if (!role.isAdmin) return;
		if (page.url.searchParams.get('connect') !== '1') return;
		isConnectOpen = true;
		const next = new URL(page.url);
		next.searchParams.delete('connect');
		void goto(next.pathname + next.search + next.hash, { replaceState: true, noScroll: true, keepFocus: true });
	});

	async function loadStatus() {
		try {
			await hostSetupStatusRead.read();
		} catch (error) {
			loadError = userFacingFailure('host settings page failed', error, { failed: text.failed });
		}
	}
</script>

<SettingsSectionPage section="host">
	{#if role.isAdmin}
		{#if loadError}<PageNotice icon={TriangleAlertIcon} title={loadError} />{/if}
		<CompanyComputerCard {list} bind:isConnectOpen />
		{#if list.isServed || list.isPending}<ModelPayer {list} />{/if}
	{/if}
	<CompanyHost isAdmin={role.isAdmin} />
	{#if role.isAdmin}<FirstMessage />{/if}
</SettingsSectionPage>
