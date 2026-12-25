<script lang="ts">
	import type { CompanyCredits } from '$lib/company/credits';
	import { holdsAnOpenSubscription } from '$lib/company/credits-contract';
	import BillingCompanyKey from './billing-company-key.svelte';
	import BillingOffer from './billing-offer.svelte';
	import BillingSubscription from './billing-subscription.svelte';

	let { credits, isPayerChangeWaiting }: { credits: CompanyCredits; isPayerChangeWaiting: boolean | null | undefined } = $props();

	const isPaidWithTheKey = $derived(credits.paidBy === 'company_key');
</script>

{#if holdsAnOpenSubscription(credits.subscriptionStatus)}
	<BillingSubscription {credits} {isPayerChangeWaiting} />
{:else}
	{#if isPaidWithTheKey}<BillingCompanyKey />{/if}
	<BillingOffer creditsPerSeat={credits.creditsPerSeat} {isPaidWithTheKey} />
{/if}
