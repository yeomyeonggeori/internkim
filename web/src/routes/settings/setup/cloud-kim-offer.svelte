<script lang="ts">
	import * as AlertDialog from '$lib/components/ui/alert-dialog';
	import { Button } from '$lib/components/ui/button';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import { userFacingFailure } from '$lib/user-facing-failure';
	import CloudIcon from '@lucide/svelte/icons/cloud';
	import { toast } from 'svelte-sonner';
	import SettingsRow from '../settings-row.svelte';
	import type { BoxList } from './box-list-state.svelte';
	import { startCloudKim } from './host-setup-client';
	import { hostSetupText } from './text';

	let { list }: { list: BoxList } = $props();

	const text = createPageText(hostSetupText);
	let isConfirming = $state(false);
	let isStarting = $state(false);

	async function start() {
		isStarting = true;
		try {
			list.show(await startCloudKim());
		} catch (error) {
			toast.error(userFacingFailure('starting Cloud Kim failed', error, { failed: text.cloudKimStartFailed }));
		} finally {
			isStarting = false;
		}
	}
</script>

<SettingsRow icon={CloudIcon} title={text.cloudKim} description={text.cloudKimDescription}>
	{#snippet control()}
		<Button variant="outline" disabled={isStarting} onclick={() => (isConfirming = true)}>
			{isStarting ? text.cloudKimStarting : text.cloudKimStart}
		</Button>
	{/snippet}
</SettingsRow>

<AlertDialog.Root bind:open={isConfirming}>
	<AlertDialog.Content>
		<AlertDialog.Header>
			<AlertDialog.Title>{text.cloudKimStartTitle}</AlertDialog.Title>
			<AlertDialog.Description>{text.cloudKimStartDescription}</AlertDialog.Description>
		</AlertDialog.Header>
		<AlertDialog.Footer>
			<AlertDialog.Cancel>{text.cancel}</AlertDialog.Cancel>
			<AlertDialog.Action onclick={() => void start()}>{text.cloudKimStart}</AlertDialog.Action>
		</AlertDialog.Footer>
	</AlertDialog.Content>
</AlertDialog.Root>
