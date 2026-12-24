<script lang="ts">
	import PageNotice from '$lib/components/page-notice.svelte';
	import { Button } from '$lib/components/ui/button';
	import { currentLocale } from '$lib/i18n/locale.svelte';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import TriangleAlertIcon from '@lucide/svelte/icons/triangle-alert';
	import { onMount } from 'svelte';
	import { creditCount, filled, invoiceAmount } from './billing-format';
	import { billingText } from './billing-text';
	import BillingTopUpDialog from './billing-top-up-dialog.svelte';
	import { BillingTopUpState } from './billing-top-up-state.svelte';
	import SettingsRow from './settings-row.svelte';

	const text = createPageText(billingText);
	const topUp = new BillingTopUpState(text);

	let isDialogOpen = $state(false);

	const isOn = $derived(topUp.saved?.enabled ?? false);
	const summary = $derived.by(() => {
		if (topUp.isUnread) return topUp.hasLoadFailed ? text.topUpLoadFailed : '';
		if (!topUp.saved?.enabled) return text.topUpOff;
		if (topUp.currency === null) return '';
		return filled(text.topUpSummary, {
			credits: creditCount(topUp.saved.thresholdCredits, currentLocale.value),
			amount: invoiceAmount({ amount: topUp.saved.amount, currency: topUp.currency }, currentLocale.value)
		});
	});

	onMount(() => void topUp.load());
</script>

{#snippet setting()}
	<Button
		variant="outline"
		aria-label={isOn ? text.topUpSettingsNamed : text.topUpTurnOnNamed}
		disabled={!topUp.isFresh}
		onclick={() => (isDialogOpen = true)}
	>
		{isOn ? text.topUpSettings : text.topUpTurnOn}
	</Button>
{/snippet}

{#if topUp.hasLoadFailed}<PageNotice icon={TriangleAlertIcon} title={text.topUpLoadFailed} />{/if}

{#if topUp.currency !== null && topUp.offers.length > 0}
	<SettingsRow title={text.topUp} description={summary} control={setting} />
	<BillingTopUpDialog bind:open={isDialogOpen} {topUp} currency={topUp.currency} />
{:else}
	<SettingsRow title={text.topUp} description={summary} isPending={topUp.isUnread && !topUp.hasLoadFailed} />
{/if}
