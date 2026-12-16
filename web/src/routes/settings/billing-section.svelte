<script lang="ts">
	import * as Card from '$lib/components/ui/card';
	import { Skeleton } from '$lib/components/ui/skeleton';
	import { holdsAnOpenSubscription, isSubscriptionPaying } from '$lib/company/credits-contract';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import { settleUnfinishedStorePurchases } from '$lib/company/store-purchase';
	import { sellsThroughTheStore } from '$lib/native-shell/store-purchase';
	import { onMount } from 'svelte';
	import { toast } from 'svelte-sonner';
	import BillingStoreCreditsCard from './billing-store-credits-card.svelte';
	import BillingCreditsCard from './billing-credits-card.svelte';
	import BillingFileStorageCard from './billing-file-storage-card.svelte';
	import BillingInvoicesCard from './billing-invoices-card.svelte';
	import BillingMemberUsageCard from './billing-member-usage-card.svelte';
	import BillingPlanCard from './billing-plan-card.svelte';
	import BillingTopUpRow from './billing-top-up-row.svelte';
	import { isTheKeyPayingDuringASubscription } from './billing-payer-change';
	import { billingText } from './billing-text';
	import { boxesRead, companyCreditsRead, companyFileStorageRead, companyInvoicesRead } from './settings-reads';

	const text = createPageText(billingText);

	const credits = $derived(companyCreditsRead.value);
	let hasFailed = $state(false);
	const sellsInTheApp = sellsThroughTheStore();
	let hasPayerChangeFailed = $state(false);
	const isPayerChangeWaiting = $derived(boxesRead.value?.isPayerChangeWaiting ?? (hasPayerChangeFailed ? null : undefined));
	let haveInvoicesFailed = $state(false);
	let hasFileStorageFailed = $state(false);

	async function load(isAfterChange = false) {
		try {
			const loaded = await (isAfterChange ? companyCreditsRead.refresh() : companyCreditsRead.read());
			hasFailed = false;
			if (isTheKeyPayingDuringASubscription(loaded)) void loadPayerChange();
		} catch {
			hasFailed = true;
		}
	}

	async function reload(): Promise<void> {
		await load(true);
	}

	async function settleUnfinishedPurchases() {
		try {
			if ((await settleUnfinishedStorePurchases()) > 0) await reload();
		} catch (error) {
			toast.error(error instanceof Error ? error.message : text.appStorePurchaseFailed);
		}
	}

	async function loadPayerChange() {
		try {
			await boxesRead.read();
		} catch (failure) {
			console.warn('whether the company computer waits to change what pays for AI could not be read', failure);
			hasPayerChangeFailed = true;
		}
	}

	async function loadInvoices() {
		try {
			await companyInvoicesRead.read();
		} catch {
			haveInvoicesFailed = true;
		}
	}

	async function loadFileStorage() {
		try {
			await companyFileStorageRead.read();
		} catch (failure) {
			console.warn('what the company keeps in file storage could not be read', failure);
			hasFileStorageFailed = true;
		}
	}

	onMount(() => {
		void load();
		void loadInvoices();
		void loadFileStorage();
		if (sellsInTheApp) void settleUnfinishedPurchases();
	});
</script>

<header class="grid gap-1 pt-2 max-sm:pt-0">
	<h2 class="text-xl font-semibold max-sm:sr-only">{text.title}</h2>
	<p class="text-sm text-muted-foreground">{text.description}</p>
</header>
{#if hasFailed}
	<p class="text-sm text-muted-foreground">{text.loadFailed}</p>
{:else if !credits}
	<Card.Root>
		<Card.Header>
			<p role="status" aria-busy="true" aria-label={text.title} class="sr-only"></p>
			<div aria-hidden="true" class="flex h-5.5 items-center"><Skeleton class="h-4 w-32" /></div>
			<div aria-hidden="true" class="flex h-5 items-center"><Skeleton class="h-3.5 w-56 max-w-full" /></div>
		</Card.Header>
		<Card.Footer aria-hidden="true">
			<div class="flex h-8 items-center"><Skeleton class="h-3.5 w-36" /></div>
		</Card.Footer>
	</Card.Root>
{/if}
{#if credits}
	<BillingPlanCard {credits} {isPayerChangeWaiting} onchange={reload} />
	{#if credits.paidBy === 'subscription' || isSubscriptionPaying(credits.subscriptionStatus)}
		{#if sellsInTheApp || credits.subscriptionStore !== null}
			<BillingCreditsCard {credits} />
		{:else}
			<BillingCreditsCard {credits}>
				{#snippet topUp()}<BillingTopUpRow />{/snippet}
			</BillingCreditsCard>
		{/if}
		{#if sellsInTheApp}
			<BillingStoreCreditsCard onbought={reload} />
		{:else if credits.subscriptionStore !== null}
			<p class="text-sm text-muted-foreground">
				{credits.subscriptionStore === 'google_play' ? text.googlePlayCreditsElsewhere : text.appStoreCreditsElsewhere}
			</p>
		{/if}
		<BillingMemberUsageCard {credits} onchange={reload} />
	{/if}
	{#if companyFileStorageRead.value}
		<BillingFileStorageCard storage={companyFileStorageRead.value} />
	{:else if hasFileStorageFailed}
		<p class="text-sm text-muted-foreground">{text.fileStorageLoadFailed}</p>
	{/if}
	<BillingInvoicesCard
		invoices={companyInvoicesRead.value}
		hasFailed={haveInvoicesFailed}
		showsWhenEmpty={credits.paidBy === 'subscription' || holdsAnOpenSubscription(credits.subscriptionStatus)}
	/>
{/if}
