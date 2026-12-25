<script lang="ts">
	import { Button } from '$lib/components/ui/button';
	import { isCompanyAppRunning } from '$lib/host-bridge';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import RefreshCwIcon from '@lucide/svelte/icons/refresh-cw';
	import SettingsBlock from '../settings-block.svelte';
	import SettingsNote from '../settings-note.svelte';
	import BoxConnection from './box-connection.svelte';
	import type { BoxList } from './box-list-state.svelte';
	import OtherComputer from './other-computer.svelte';
	import { stepHeading } from './step-heading';
	import { hostSetupText } from './text';

	let { list, step }: { list: BoxList; step?: number } = $props();

	const text = createPageText(hostSetupText);
	const isFirstStart = $derived(step !== undefined);
	const isWithoutABox = $derived(!list.isServed && (list.hasRead || isFirstStart));
	let isChecking = $state(false);
	let connection = $state<'unchecked' | 'connected' | 'offline' | 'unavailable'>('unchecked');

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

{#snippet check()}
	<Button variant="outline" onclick={() => void checkConnection()} disabled={isChecking}>
		<RefreshCwIcon />{isChecking ? text.checking : text.check}
	</Button>
{/snippet}

<SettingsBlock title={stepHeading(text.computer, step)} description={isWithoutABox ? text.computerDescription : undefined} actions={check}>
	{#if connection !== 'unchecked'}
		<SettingsNote><span role="status">{text[connection]}</span></SettingsNote>
	{/if}
	<BoxConnection {list} {isFirstStart} />
	<OtherComputer />
</SettingsBlock>
