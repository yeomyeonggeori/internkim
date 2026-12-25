<script lang="ts">
	import { Badge } from '$lib/components/ui/badge';
	import { Button } from '$lib/components/ui/button';
	import { confirmDelete } from '$lib/components/ui/confirm-delete-dialog';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import { userFacingFailure } from '$lib/user-facing-failure';
	import { toast } from 'svelte-sonner';
	import SettingsBlock from '../settings-block.svelte';
	import SettingsRow from '../settings-row.svelte';
	import type { BoxList } from './box-list-state.svelte';
	import BoxModelKey from './box-model-key.svelte';
	import { forgetModelKey } from './host-setup-client';
	import RowLine from './row-line.svelte';
	import SubscribeInstead from './subscribe-instead.svelte';
	import { hostSetupText } from './text';

	let { list }: { list: BoxList } = $props();

	const text = createPageText(hostSetupText);
	let isChangingModelKey = $state(false);

	const boxes = $derived(list.boxes);
	const isSubscribed = $derived(boxes.paidBy === 'subscription');
	const canChangeModelKey = $derived(list.step === 'connected' && !isChangingModelKey);
	const hasKeyRow = $derived(list.isPending || list.step === 'connected' || boxes.isModelKeyOnlyOnTheComputer);
	const payingNow = $derived(
		{ company_key: text.paidByCompanyKey, subscription: text.paidBySubscription, nothing: text.paidByNothing, unknown: text.paidByUnknown }[boxes.paidBy]
	);
	const keyDescription = $derived.by(() => {
		if (boxes.hasModelKey) return isSubscribed ? text.modelKeyAfterSubscription : '';
		return boxes.isModelKeyOnlyOnTheComputer ? text.modelKeyOnTheComputer : text.noModelKey;
	});

	async function removeKey() {
		try {
			list.show(await forgetModelKey());
		} catch (error) {
			toast.error(userFacingFailure('settings setup model payer request failed', error, { failed: text.removeModelKeyFailed }));
		}
	}

	function askToRemoveKey() {
		confirmDelete({
			title: text.removeModelKeyTitle,
			description: text.removeModelKeyDescription,
			confirm: { text: text.removeModelKey },
			cancel: { text: text.cancel },
			onConfirm: removeKey
		});
	}
</script>

{#snippet subscriptionBadge()}<Badge variant="secondary">{text.subscriptionActive}</Badge>{/snippet}
{#snippet keyActions()}
	{#if boxes.hasModelKey}<Button variant="ghost" onclick={askToRemoveKey}>{text.removeModelKey}</Button>{/if}
	{#if canChangeModelKey}<Button variant="outline" onclick={() => (isChangingModelKey = true)}>{text.changeModelKey}</Button>{/if}
{/snippet}

<SettingsBlock title={text.modelPayer} description={text.payerRule}>
	<SettingsRow title={text.payingNow} control={isSubscribed ? subscriptionBadge : undefined} isPending={list.isPending}>
		{#snippet details()}
			<RowLine role="status">{payingNow}</RowLine>
			{#if boxes.isPayerChangeWaiting}<RowLine>{text.payerChangeWaiting}</RowLine>{/if}
		{/snippet}
	</SettingsRow>
	{#if hasKeyRow}
		<SettingsRow
			title={text.companyModelKey}
			description={keyDescription}
			control={boxes.hasModelKey || canChangeModelKey ? keyActions : undefined}
			isPending={list.isPending}
		/>
	{/if}
	{#if list.step === 'givingModelKey'}<SubscribeInstead />{/if}
	{#if list.step === 'givingModelKey' || isChangingModelKey}
		<BoxModelKey {list} onSent={() => (isChangingModelKey = false)} />
	{/if}
</SettingsBlock>
