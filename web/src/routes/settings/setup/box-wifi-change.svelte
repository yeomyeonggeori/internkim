<script lang="ts">
	import type { ConnectedBox } from '$lib/company/box';
	import { Button } from '$lib/components/ui/button';
	import * as Dialog from '$lib/components/ui/dialog';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import { onMount } from 'svelte';
	import SettingsRow from '../settings-row.svelte';
	import { BoxWifiChangeState } from './box-wifi-change-state.svelte';
	import BoxWifiForm from './box-wifi-form.svelte';
	import RowLine from './row-line.svelte';
	import { hostSetupText } from './text';

	let { box, changeLabel }: { box: ConnectedBox; changeLabel: string } = $props();

	const text = createPageText(hostSetupText);
	const wifi = new BoxWifiChangeState(() => box, text);
	let isDialogOpen = $state(false);
	const progress = $derived(wifi.isApplying ? text.wifiApplying : wifi.hasFailed ? text.wifiFailed : '');
	const words = $derived([wifi.connection, progress].filter((part) => part !== '').join(' · '));

	onMount(() => wifi.keepFresh());
</script>

{#snippet change()}
	<Button variant="outline" aria-label={changeLabel} onclick={() => (isDialogOpen = true)}>{text.change}</Button>
{/snippet}

{#if wifi.status === null || wifi.isOffered}
	<SettingsRow title={text.wifi} control={wifi.isOffered ? change : undefined} isPending={wifi.status === null && wifi.loadError === ''}>
		{#snippet details()}
			{#if words}<RowLine role="status">{words}</RowLine>{/if}
			{#if wifi.loadError}<RowLine role="alert">{wifi.loadError}</RowLine>{/if}
		{/snippet}
	</SettingsRow>
{/if}

<Dialog.Root bind:open={isDialogOpen}>
	<Dialog.Content class="break-keep sm:max-w-md">
		<BoxWifiForm {wifi} onClose={() => (isDialogOpen = false)} />
	</Dialog.Content>
</Dialog.Root>
