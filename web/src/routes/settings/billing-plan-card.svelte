<script lang="ts">
	import { userFacingFailure } from '$lib/user-facing-failure';
	import { Badge } from '$lib/components/ui/badge';
	import { Button, buttonVariants } from '$lib/components/ui/button';
	import * as Card from '$lib/components/ui/card';
	import { Skeleton } from '$lib/components/ui/skeleton';
	import type { CompanyCredits } from '$lib/company/credits';
	import { billingPortalURL, subscriptionCheckoutURL, unbilledSeatCharges, type UnbilledSeatCharges } from '$lib/company/credits';
	import { holdsAnOpenSubscription, isSubscriptionPaying } from '$lib/company/credits-contract';
	import { currentLocale } from '$lib/i18n/locale.svelte';
	import { goToPageOutsideTheApp, openPageOutsideTheAppInNewTab } from '$lib/native-shell/external-links';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import { isInsideTauriPhoneShell } from '$lib/native-shell/shell';
	import { toast } from 'svelte-sonner';
	import { billingText } from './billing-text';
	import { billingDay, creditCount, filled, invoiceAmount } from './billing-format';
	import { isTheKeyPayingDuringASubscription } from './billing-payer-change';

	let { credits, isPayerChangeWaiting }: { credits: CompanyCredits; isPayerChangeWaiting: boolean | null | undefined } = $props();

	const text = createPageText(billingText);
	let isOpeningCheckout = $state(false);
	let isOpeningPortal = $state(false);
	const isInsideThePhoneApp = isInsideTauriPhoneShell();
	const subscriptionStore = $derived(credits.subscriptionStore);

	const perSeat = $derived(creditCount(credits.creditsPerSeat, currentLocale.value));
	const billsThroughStripe = $derived(isSubscriptionPaying(credits.subscriptionStatus) && credits.subscriptionStore === null && !isInsideThePhoneApp);
	let unbilledSeats = $state<UnbilledSeatCharges | null>(null);

	$effect(() => {
		if (!billsThroughStripe) return;
		unbilledSeatCharges()
			.then((charges) => (unbilledSeats = charges))
			.catch((error: unknown) => toast.error(error instanceof Error ? error.message : text.loadFailed));
	});

	async function subscribe() {
		isOpeningCheckout = true;
		try {
			if ((await openPageOutsideTheAppInNewTab(subscriptionCheckoutURL())) === 'blocked') toast.error(text.subscribeFailed);
		} catch (error) {
			toast.error(userFacingFailure('settings billing plan card request failed', error, { failed: text.subscribeFailed }));
		} finally {
			isOpeningCheckout = false;
		}
	}

	async function managePayment() {
		isOpeningPortal = true;
		try {
			if ((await goToPageOutsideTheApp(await billingPortalURL())) === 'opened-in-browser') isOpeningPortal = false;
		} catch (error) {
			toast.error(userFacingFailure('settings billing plan card request failed', error, { failed: text.managePaymentFailed }));
			isOpeningPortal = false;
		}
	}
</script>

{#snippet managePaymentButton(variant: 'default' | 'outline')}
	{#if subscriptionStore !== null}
		<span class="text-sm text-muted-foreground">
			{subscriptionStore === 'google_play' ? text.googlePlaySubscribedHere : text.appStoreSubscribedHere}
		</span>
	{:else if isInsideThePhoneApp}
		<span class="text-sm text-muted-foreground">{text.planUnchangeableInTheApp}</span>
	{:else}
		<Button {variant} onclick={managePayment} disabled={isOpeningPortal}>{text.managePayment}</Button>
	{/if}
{/snippet}

{#snippet subscriptionOffer(variant: 'default' | 'outline')}
	<Card.Root>
		<Card.Header>
			<Card.Title>{text.subscription}</Card.Title>
			<Card.Description>
				{isInsideThePhoneApp ? text.planUnchangeableInTheApp : filled(text.subscriptionOffer, { credits: perSeat })}
			</Card.Description>
		</Card.Header>
		{#if !isInsideThePhoneApp}
			<Card.Footer class="flex flex-wrap items-center justify-between gap-3">
				<span class="text-sm text-muted-foreground">{isOpeningCheckout ? text.subscribing : ''}</span>
				<Button {variant} onclick={subscribe} disabled={isOpeningCheckout}>{text.subscribe}</Button>
			</Card.Footer>
		{/if}
	</Card.Root>
{/snippet}

{#if isSubscriptionPaying(credits.subscriptionStatus)}
	<Card.Root>
		<Card.Header>
			<Card.Title class="flex items-center gap-2">
				{text.subscription}
				<Badge>{text.subscriptionActive}</Badge>
			</Card.Title>
			<Card.Description>
				{filled(text.subscriptionSeats, { seats: String(credits.billedSeats ?? 0), credits: perSeat })}
			</Card.Description>
		</Card.Header>
		{#if isTheKeyPayingDuringASubscription(credits) && isPayerChangeWaiting !== null}
			<Card.Content>
				{#if isPayerChangeWaiting === undefined}
					<div class="flex h-5 items-center"><Skeleton aria-hidden="true" class="h-3.5 w-72 max-w-full" /></div>
				{:else}
					<p class="text-sm text-muted-foreground">
						{isPayerChangeWaiting ? text.companyKeyPaysUntilNextStart : text.companyKeyPaysNow}
					</p>
				{/if}
			</Card.Content>
		{/if}
		{#if billsThroughStripe && unbilledSeats && unbilledSeats.currency !== null && unbilledSeats.amount > 0}
			<Card.Content>
				<p class="text-sm text-muted-foreground">
					{filled(text.unbilledSeats, {
						amount: invoiceAmount({ amount: unbilledSeats.amount, currency: unbilledSeats.currency }, currentLocale.value)
					})}
				</p>
			</Card.Content>
		{/if}
		<Card.Footer class="flex flex-wrap items-center justify-between gap-3">
			<span class="text-sm text-muted-foreground">
				{filled(text.subscriptionRenews, { date: billingDay(credits.periodEndsAt, currentLocale.value) })}
			</span>
			{@render managePaymentButton('outline')}
		</Card.Footer>
	</Card.Root>
{:else if holdsAnOpenSubscription(credits.subscriptionStatus)}
	<Card.Root>
		<Card.Header>
			<Card.Title class="flex items-center gap-2">
				{text.subscription}
				<Badge variant="destructive">{text.subscriptionPastDue}</Badge>
			</Card.Title>
			<Card.Description>{text.subscriptionNeedsPayment}</Card.Description>
		</Card.Header>
		<Card.Footer class="justify-end">
			{@render managePaymentButton('default')}
		</Card.Footer>
	</Card.Root>
{:else if credits.paidBy === 'company_key'}
	<Card.Root>
		<Card.Header>
			<Card.Title class="flex items-center gap-2">
				{text.companyKey}
				<Badge>{text.companyKeyInUse}</Badge>
			</Card.Title>
			<Card.Description>{text.companyKeyDescription}</Card.Description>
		</Card.Header>
		<Card.Footer class="flex flex-wrap items-center justify-between gap-3">
			<span class="text-sm text-muted-foreground">{text.companyKeyUsage}</span>
			<a href="/settings/setup" class={buttonVariants({ variant: 'outline' })}>{text.companyKeyChange}</a>
		</Card.Footer>
	</Card.Root>
	{@render subscriptionOffer('outline')}
{:else}
	{@render subscriptionOffer('default')}
	<p class="text-sm text-muted-foreground">
		{text.companyKeyOffer}
		<a href="/settings/setup" class="underline">{text.companyKeyChange}</a>
	</p>
{/if}
