<script lang="ts">
	import PageNotice from '$lib/components/page-notice.svelte';
	import { holdsAnOpenSubscription, isSubscriptionPaying } from '$lib/company/credits-contract';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import TriangleAlertIcon from '@lucide/svelte/icons/triangle-alert';
	import { onMount } from 'svelte';
	import BillingCreditsCard from './billing-credits-card.svelte';
	import BillingFileStorageCard from './billing-file-storage-card.svelte';
	import BillingInvoicesCard from './billing-invoices-card.svelte';
	import BillingMemberUsageCard from './billing-member-usage-card.svelte';
	import BillingPlanCard from './billing-plan-card.svelte';
	import { BillingState } from './billing-state.svelte';
	import { billingText } from './billing-text';
	import SettingsBlock from './settings-block.svelte';
	import SettingsNote from './settings-note.svelte';
	import SettingsRow from './settings-row.svelte';

	const text = createPageText(billingText);
	const billing = new BillingState();

	const credits = $derived(billing.credits);

	onMount(() => billing.load());
</script>

{#if billing.hasLoadFailed}<PageNotice icon={TriangleAlertIcon} title={text.loadFailed} />{/if}

{#if credits}
	<BillingPlanCard {credits} isPayerChangeWaiting={billing.isPayerChangeWaiting} unbilledSeats={billing.unbilledSeats} />
	{#if credits.paidBy === 'subscription' || isSubscriptionPaying(credits.subscriptionStatus)}
		<BillingCreditsCard {credits} />
		<BillingMemberUsageCard {credits} onchange={() => billing.reload()} />
	{/if}
	<BillingFileStorageCard storage={billing.fileStorage} hasFailed={billing.hasFileStorageFailed} />
	<BillingInvoicesCard
		invoices={billing.invoices}
		hasFailed={billing.haveInvoicesFailed}
		showsWhenEmpty={credits.paidBy === 'subscription' || holdsAnOpenSubscription(credits.subscriptionStatus)}
	/>
{:else}
	<SettingsBlock title={text.subscription}>
		{#if billing.hasLoadFailed}<SettingsNote>{text.loadFailed}</SettingsNote>
		{:else}<SettingsRow title={text.subscription} isPending />{/if}
	</SettingsBlock>
{/if}
