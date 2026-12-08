<script lang="ts">
	import { Badge } from '$lib/components/ui/badge';
	import { Button, buttonVariants } from '$lib/components/ui/button';
	import * as Card from '$lib/components/ui/card';
	import type { CompanyCredits } from '$lib/company/credits';
	import { billingPortalURL, subscriptionCheckoutURL } from '$lib/company/credits';
	import { holdsAnOpenSubscription, isSubscriptionPaying } from '$lib/company/credits-contract';
	import { currentLocale } from '$lib/i18n/locale.svelte';
	import { goToPageOutsideTheApp, openPageOutsideTheAppInNewTab } from '$lib/native-shell/external-links';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import { toast } from 'svelte-sonner';
	import { billingText } from './billing-text';
	import { billingDay, creditCount, filled } from './billing-format';

	let { credits, isPayerChangeWaiting }: { credits: CompanyCredits; isPayerChangeWaiting: boolean | null } = $props();

	const text = createPageText(billingText);
	let isOpeningCheckout = $state(false);
	let isOpeningPortal = $state(false);

	const perSeat = $derived(creditCount(credits.creditsPerSeat, currentLocale.value));

	async function subscribe() {
		isOpeningCheckout = true;
		try {
			if ((await openPageOutsideTheAppInNewTab(subscriptionCheckoutURL())) === 'blocked') toast.error(text.subscribeFailed);
		} catch (error) {
			toast.error(error instanceof Error ? error.message : text.subscribeFailed);
		} finally {
			isOpeningCheckout = false;
		}
	}

	async function managePayment() {
		isOpeningPortal = true;
		try {
			if ((await goToPageOutsideTheApp(await billingPortalURL())) === 'opened-in-browser') isOpeningPortal = false;
		} catch (error) {
			toast.error(error instanceof Error ? error.message : text.managePaymentFailed);
			isOpeningPortal = false;
		}
	}
</script>

{#snippet managePaymentButton(variant: 'default' | 'outline')}
	<Button {variant} onclick={managePayment} disabled={isOpeningPortal}>{text.managePayment}</Button>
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
		{#if credits.paidBy === 'company_key' && isPayerChangeWaiting !== null}
			<Card.Content>
				<p class="text-sm text-muted-foreground">
					{isPayerChangeWaiting ? text.companyKeyPaysUntilNextStart : text.companyKeyPaysNow}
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
	<Card.Root>
		<Card.Header>
			<Card.Title>{text.subscription}</Card.Title>
			<Card.Description>{filled(text.subscriptionOffer, { credits: perSeat })}</Card.Description>
		</Card.Header>
		<Card.Footer class="justify-end">
			<Button variant="outline" onclick={subscribe} disabled={isOpeningCheckout}>{text.subscribe}</Button>
		</Card.Footer>
	</Card.Root>
{:else}
	<Card.Root>
		<Card.Header>
			<Card.Title>{text.subscription}</Card.Title>
			<Card.Description>{filled(text.subscriptionOffer, { credits: perSeat })}</Card.Description>
		</Card.Header>
		<Card.Footer class="flex flex-wrap items-center justify-between gap-3">
			<span class="text-sm text-muted-foreground">{isOpeningCheckout ? text.subscribing : ''}</span>
			<Button onclick={subscribe} disabled={isOpeningCheckout}>{text.subscribe}</Button>
		</Card.Footer>
	</Card.Root>
	<p class="text-sm text-muted-foreground">
		{text.companyKeyOffer}
		<a href="/settings/setup" class="underline">{text.companyKeyChange}</a>
	</p>
{/if}
