<script lang="ts">
	import { Badge } from '$lib/components/ui/badge';
	import { Button } from '$lib/components/ui/button';
	import { Skeleton } from '$lib/components/ui/skeleton';
	import type { UnbilledSeatCharges } from '$lib/company/billing-contract';
	import type { CompanyCredits } from '$lib/company/credits';
	import { isSubscriptionPaying } from '$lib/company/credits-contract';
	import { currentLocale } from '$lib/i18n/locale.svelte';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import { isInsideTauriPhoneShell } from '$lib/native-shell/shell';
	import { creditCount, filled, invoiceAmount } from './billing-format';
	import { isTheKeyPayingDuringASubscription } from './billing-payer-change';
	import { BillingPlanState } from './billing-plan-state.svelte';
	import { billingText } from './billing-text';
	import SettingsBlock from './settings-block.svelte';
	import SettingsNote from './settings-note.svelte';
	import SettingsRow from './settings-row.svelte';
	import { shortDay } from './short-day';

	let {
		credits,
		isPayerChangeWaiting,
		unbilledSeats
	}: { credits: CompanyCredits; isPayerChangeWaiting: boolean | null | undefined; unbilledSeats: UnbilledSeatCharges | undefined } = $props();

	const text = createPageText(billingText);
	const plan = new BillingPlanState(text);
	const isInsideThePhoneApp = isInsideTauriPhoneShell();

	const isPaying = $derived(isSubscriptionPaying(credits.subscriptionStatus));
	const billsThroughStripe = $derived(isPaying && credits.subscriptionStore === null && !isInsideThePhoneApp);
	const managedElsewhere = $derived.by(() => {
		if (credits.subscriptionStore === 'google_play') return text.googlePlaySubscribedHere;
		if (credits.subscriptionStore === 'app_store') return text.appStoreSubscribedHere;
		return isInsideThePhoneApp ? text.planUnchangeableInTheApp : '';
	});
	const seats = $derived(
		filled(text.subscriptionSeats, {
			seats: String(credits.billedSeats ?? 0),
			credits: creditCount(credits.creditsPerSeat, currentLocale.value)
		})
	);
	const nextPayment = $derived(
		credits.periodEndsAt ? filled(text.subscriptionRenews, { date: shortDay(credits.periodEndsAt, currentLocale.value) }) : ''
	);
	const unbilledAmount = $derived.by(() => {
		if (!billsThroughStripe || !unbilledSeats || unbilledSeats.currency === null || unbilledSeats.amount <= 0) return '';
		return invoiceAmount({ amount: unbilledSeats.amount, currency: unbilledSeats.currency }, currentLocale.value);
	});
</script>

{#snippet standing()}
	{#if isPaying}<Badge>{text.subscriptionActive}</Badge>
	{:else}<Badge variant="destructive">{text.subscriptionPastDue}</Badge>{/if}
{/snippet}

{#snippet management()}
	<Button variant={isPaying ? 'outline' : 'default'} disabled={plan.isOpeningPortal} onclick={() => void plan.managePayment()}>
		{text.managePayment}
	</Button>
{/snippet}

<SettingsBlock title={text.subscription} tags={standing}>
	<SettingsRow
		title={isPaying ? seats : text.subscriptionNeedsPayment}
		description={isPaying ? nextPayment : text.subscriptionAfterPayment}
		control={managedElsewhere ? undefined : management}
	/>
	{#if managedElsewhere}<SettingsNote>{managedElsewhere}</SettingsNote>{/if}
	{#if isTheKeyPayingDuringASubscription(credits) && isPayerChangeWaiting !== null}
		{#if isPayerChangeWaiting === undefined}
			<div aria-hidden="true" class="flex h-10.5 items-center px-4"><Skeleton class="h-3 w-72 max-w-full" /></div>
		{:else}
			<SettingsNote>{isPayerChangeWaiting ? text.companyKeyPaysUntilNextStart : text.companyKeyPaysNow}</SettingsNote>
		{/if}
	{/if}
	{#if unbilledAmount}<SettingsNote>{filled(text.unbilledSeats, { amount: unbilledAmount })}</SettingsNote>{/if}
</SettingsBlock>
