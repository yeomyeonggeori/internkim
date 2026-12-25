<script lang="ts">
	import type { AdminPasswordStatus, ConnectedBox } from '$lib/company/box';
	import { Button } from '$lib/components/ui/button';
	import * as Dialog from '$lib/components/ui/dialog';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import { userFacingFailure } from '$lib/user-facing-failure';
	import { onMount } from 'svelte';
	import SettingsRow from '../settings-row.svelte';
	import { fetchAdminPasswordStatus } from './box-admin-password-client';
	import BoxAdminPasswordForm from './box-admin-password-form.svelte';
	import RowLine from './row-line.svelte';
	import { hostSetupText } from './text';

	let { box, changeLabel }: { box: ConnectedBox; changeLabel: string } = $props();

	const text = createPageText(hostSetupText);
	const refreshMilliseconds = 5000;

	let status = $state<AdminPasswordStatus | null>(null);
	let hasSeenAChange = $state(false);
	let loadError = $state('');
	let isDialogOpen = $state(false);

	const hasAccount = $derived(status?.hasAdminAccount ?? box.hasAdminAccount);
	const isWaitingForTheBox = $derived(Boolean(status?.pendingSettingID));
	const progress = $derived(status ? progressOf(status) : '');

	onMount(() => {
		void refresh();
		const timer = setInterval(() => {
			if (!status?.hasAdminAccount || isWaitingForTheBox) void refresh();
		}, refreshMilliseconds);
		return () => clearInterval(timer);
	});

	function show(changed: AdminPasswordStatus) {
		status = changed;
		if (changed.pendingSettingID) hasSeenAChange = true;
	}

	function progressOf({ pendingSettingID, outcome }: AdminPasswordStatus): string {
		if (pendingSettingID) return text.adminPasswordApplying;
		if (!outcome) return text.adminPasswordNotSet;
		if (outcome.result === 'failed') return text.adminPasswordFailed;
		return hasSeenAChange ? text.adminPasswordApplied : '';
	}

	async function refresh() {
		try {
			show(await fetchAdminPasswordStatus(box));
			loadError = '';
		} catch (error) {
			loadError = userFacingFailure('settings setup box admin password request failed', error, { failed: text.boxFailed });
		}
	}
</script>

{#if hasAccount}
	<SettingsRow title={text.adminPasswordTitle} description={text.adminPasswordDescription}>
		{#snippet details()}
			{#if progress}<RowLine role="status">{progress}</RowLine>{/if}
			{#if loadError}<RowLine role="alert">{loadError}</RowLine>{/if}
		{/snippet}
		{#snippet control()}
			<Button variant="outline" aria-label={changeLabel} onclick={() => (isDialogOpen = true)}>{text.change}</Button>
		{/snippet}
	</SettingsRow>
{/if}

<Dialog.Root bind:open={isDialogOpen}>
	<Dialog.Content class="break-keep sm:max-w-md">
		<BoxAdminPasswordForm {box} onSent={show} onClose={() => (isDialogOpen = false)} />
	</Dialog.Content>
</Dialog.Root>
