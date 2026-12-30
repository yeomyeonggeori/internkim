<script lang="ts">
	import PageNotice from '$lib/components/page-notice.svelte';
	import { Skeleton } from '$lib/components/ui/skeleton';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import { userFacingFailure } from '$lib/user-facing-failure';
	import TriangleAlertIcon from '@lucide/svelte/icons/triangle-alert';
	import { onMount } from 'svelte';
	import CompanyMembers from '../company-members.svelte';
	import SettingsPage from '../settings-page.svelte';
	import { hostSetupStatusRead } from '../settings-reads';
	import { BoxList } from './box-list-state.svelte';
	import CompanyComputerCard from './company-computer-card.svelte';
	import FirstMessage from './first-message.svelte';
	import ModelPayer from './model-payer.svelte';
	import { stepHeading } from './step-heading';
	import { hostSetupText } from './text';

	const text = createPageText(hostSetupText);
	const list = new BoxList(text);
	const status = $derived(hostSetupStatusRead.value);
	let loadError = $state('');

	onMount(async () => {
		try {
			await hostSetupStatusRead.read();
		} catch (error) {
			loadError = userFacingFailure('host setup page failed', error, { failed: text.failed });
		}
	});
</script>

<svelte:head><title>{text.title}</title></svelte:head>

<SettingsPage title={text.title} description={text.description}>
	{#snippet summary()}
		{#if status || !loadError}
			<div class="flex items-center gap-1 text-sm">
				{#if status}
					<span>{status.company.name}</span>
				{:else}
					<span role="status" aria-busy="true" aria-label={text.loading} class="sr-only"></span>
					<Skeleton class="h-4 w-24" />
				{/if}
				<span>· {text.accountReady}</span>
			</div>
		{/if}
	{/snippet}
	{#if loadError}<PageNotice icon={TriangleAlertIcon} title={loadError} />{/if}
	{#if status || !loadError}
		<CompanyComputerCard {list} step={1} />
		{#if list.isServed}<ModelPayer {list} />{/if}
		<CompanyMembers title={stepHeading(text.invite, 2)} description={text.inviteDescription} />
		<FirstMessage step={3} />
	{/if}
</SettingsPage>
