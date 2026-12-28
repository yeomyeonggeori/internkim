<script lang="ts">
	import { Button } from '$lib/components/ui/button';
	import { isCompanyAppRunning } from '$lib/host-bridge';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import PlusIcon from '@lucide/svelte/icons/plus';
	import RefreshCwIcon from '@lucide/svelte/icons/refresh-cw';
	import SettingsBlock from '../settings-block.svelte';
	import SettingsNote from '../settings-note.svelte';
	import BoxConnectDialog from './box-connect-dialog.svelte';
	import BoxConnection from './box-connection.svelte';
	import type { BoxList } from './box-list-state.svelte';
	import OtherComputer from './other-computer.svelte';
	import { stepHeading } from './step-heading';
	import { hostSetupText } from './text';

	let { list, step, isConnectOpen = $bindable(false) }: { list: BoxList; step?: number; isConnectOpen?: boolean } = $props();

	const text = createPageText(hostSetupText);
	const isFirstStart = $derived(step !== undefined);
	const isWithoutABox = $derived(!list.isServed && (list.hasRead || isFirstStart));
	const waitingCount = $derived(list.boxes.empty.length);
	let isChecking = $state(false);
	let connection = $state<'unchecked' | 'connected' | 'offline' | 'unavailable'>('unchecked');

	$effect(() => {
		if (list.verified !== null) isConnectOpen = true;
	});

	async function checkConnection() {
		isChecking = true;
		try {
			connection = (await isCompanyAppRunning()) ? 'connected' : 'offline';
		} catch {
			connection = 'unavailable';
		} finally {
			isChecking = false;
		}
	}
</script>

{#snippet actions()}
	<Button variant="outline" onclick={() => void checkConnection()} disabled={isChecking}>
		<RefreshCwIcon />{isChecking ? text.checking : text.check}
	</Button>
	<Button onclick={() => (isConnectOpen = true)}>
		<PlusIcon />{text.connectModalButton}{#if waitingCount > 0}<span class="text-xs opacity-80">({waitingCount})</span>{/if}
	</Button>
{/snippet}

<SettingsBlock title={stepHeading(text.computer, step)} description={isWithoutABox ? text.computerDescription : undefined} {actions}>
	{#if connection !== 'unchecked'}
		<SettingsNote><span role="status">{text[connection]}</span></SettingsNote>
	{/if}
	{#if !isConnectOpen && list.errorMessage}
		<SettingsNote><span role="alert" class="text-destructive">{list.errorMessage}</span></SettingsNote>
	{/if}
	<BoxConnection {list} {isFirstStart} />
	<OtherComputer />
</SettingsBlock>

<BoxConnectDialog bind:open={isConnectOpen} {list} />
