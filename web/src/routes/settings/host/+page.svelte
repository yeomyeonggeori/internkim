<script lang="ts">
	import type { HostSetupStatus } from '$lib/company/host-setup';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import SkillsSection from '../../admin/skills-section.svelte';
	import CompanyHost from '../company-host.svelte';
	import SettingsSectionPage from '../settings-section-page.svelte';
	import { settingsRole } from '../settings-role.svelte';
	import CompanyComputerCard from '../setup/company-computer-card.svelte';
	import FirstMessage from '../setup/first-message.svelte';
	import { hostSetupText } from '../setup/text';
	import { hostSetupStatusRead } from '../settings-reads';

	const setupText = createPageText(hostSetupText);
	const role = settingsRole();
	let status = $state<HostSetupStatus | null>(hostSetupStatusRead.value ?? null);
	let isLoading = $state(true);
	let errorMessage = $state('');

	$effect(() => {
		if (role.isAdmin) void loadStatus();
	});

	async function loadStatus() {
		try {
			status = await hostSetupStatusRead.read();
		} catch (error) {
			errorMessage = error instanceof Error ? error.message : setupText.failed;
		} finally {
			isLoading = false;
		}
	}
</script>

<SettingsSectionPage section="host">
	{#if role.isAdmin}
		{#if errorMessage}<p role="alert" class="text-sm text-destructive">{errorMessage}</p>{/if}
		{#if status || isLoading}<CompanyComputerCard bind:status bind:errorMessage />{/if}
	{/if}
	<CompanyHost isAdmin={role.isAdmin} />
	{#if role.isAdmin && (status || isLoading)}
		<FirstMessage companySlug={status?.company.slug} bind:errorMessage />
	{/if}
	{#if role.isAdmin}<SkillsSection />{/if}
</SettingsSectionPage>
