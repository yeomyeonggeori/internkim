<script lang="ts">
	import type { VerifiedBoxAnswer } from '$lib/company/box';
	import { Button } from '$lib/components/ui/button';
	import { Spinner } from '$lib/components/ui/spinner';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import SettingsFold from '../settings-fold.svelte';
	import SettingsNote from '../settings-note.svelte';
	import SettingsRow from '../settings-row.svelte';
	import type { BoxList } from './box-list-state.svelte';
	import { shortBoxName } from './box-step';
	import RowLine from './row-line.svelte';
	import { hostSetupText } from './text';
	import WaitingBox from './waiting-box.svelte';

	let { list }: { list: BoxList } = $props();

	const text = createPageText(hostSetupText);
	let pairingCodes = $state<Record<string, string>>({});
	const waiting = $derived(list.boxes.empty);
	const isBusy = $derived(list.connectingKey !== '');
</script>

{#snippet waitingBoxes()}
	{#each waiting as box (box.publicKey)}
		<WaitingBox
			{box}
			isConnecting={list.connectingKey === box.publicKey}
			{isBusy}
			bind:typedCode={() => pairingCodes[box.publicKey] ?? '', (typed) => (pairingCodes[box.publicKey] = typed)}
			onCodeTyped={(publicKey, code) => list.verify(publicKey, code)}
		/>
	{/each}
{/snippet}

{#snippet question(verified: VerifiedBoxAnswer)}
	<SettingsRow title={text.confirmBox.replace('{company}', verified.companyName)}>
		{#snippet details()}
			<RowLine>{verified.hostName ?? text.foundBox} · <code class="font-mono text-xs">{shortBoxName(verified.publicKey)}</code></RowLine>
			<RowLine>{text.confirmNetwork.replace('{address}', verified.publicAddress)}</RowLine>
			<RowLine>{text.confirmMatch.replace('{fingerprint}', shortBoxName(verified.publicKey))}</RowLine>
			{#if list.isServed}<RowLine>{text.confirmAddOrReplace}</RowLine>{/if}
		{/snippet}
		{#snippet control()}
			<Button variant="outline" onclick={() => (list.verified = null)} disabled={isBusy}>{text.cancel}</Button>
			{#if list.isServed}
				<Button variant="outline" onclick={() => void list.confirm('replace')} disabled={isBusy}>{text.confirmReplace}</Button>
			{/if}
			<Button onclick={() => void list.confirm('add')} disabled={isBusy}>
				{list.connectingKey === verified.publicKey ? text.connecting : list.isServed ? text.confirmAdd : text.confirmConnect}
			</Button>
		{/snippet}
	</SettingsRow>
{/snippet}

{#if list.verified}
	{@render question(list.verified)}
{:else if list.step === 'searching'}
	<div role="status">
		<SettingsRow title={text.searching} description={text.searchingHint}>
			{#snippet lead()}<Spinner />{/snippet}
		</SettingsRow>
	</div>
{:else if waiting.length > 0 && list.isServed}
	<SettingsFold label={text.showWaitingBoxes.replace('{count}', String(waiting.length))}>
		{@render waitingBoxes()}
		<SettingsNote>{text.addBoxDescription}</SettingsNote>
	</SettingsFold>
{:else if waiting.length > 0}
	<SettingsNote>{text.waitingBoxes}</SettingsNote>
	{@render waitingBoxes()}
{/if}
{#if list.errorMessage}<SettingsNote><span role="alert" class="text-destructive">{list.errorMessage}</span></SettingsNote>{/if}
