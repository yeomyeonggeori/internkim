<script lang="ts">
	import { Button } from '$lib/components/ui/button';
	import { mostSeatsGooglePlaySells, mostSeatsTheAppSells, seatSubscriptionProductID } from '$lib/company/store-products';
	import { privacyPolicyPath, termsOfServicePath } from '$lib/company-path';
	import { buyThroughTheStore } from '$lib/company/store-purchase';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import { currentLocale } from '$lib/i18n/locale.svelte';
	import { privacyLabel } from '$lib/i18n/privacy-label';
	import { termsLabel } from '$lib/i18n/terms-label';
	import { goToPageOutsideTheApp } from '$lib/native-shell/external-links';
	import { storeOfTheShell, storeProductsOf, type StoreProduct } from '$lib/native-shell/store-purchase';
	import { onMount } from 'svelte';
	import { toast } from 'svelte-sonner';
	import { billingText } from './billing-text';
	import { filled } from './billing-format';

	let { seats, onsubscribed }: { seats: number; onsubscribed: () => void } = $props();

	const text = createPageText(billingText);
	const companySeats = $derived(Math.max(seats, 1));
	const isGooglePlay = storeOfTheShell() === 'google_play';
	const isSoldInTheApp = $derived(companySeats <= (isGooglePlay ? mostSeatsGooglePlaySells : mostSeatsTheAppSells));
	const renewalNotice = $derived(isGooglePlay ? text.googlePlayRenewalNotice : text.appStoreRenewalNotice);

	let products = $state<StoreProduct[]>([]);
	let isBuying = $state(false);

	const chosen = $derived(products.find((product) => product.productID === seatSubscriptionProductID(companySeats)));

	onMount(async () => {
		if (!isSoldInTheApp) return;
		try {
			products = await storeProductsOf([seatSubscriptionProductID(companySeats)]);
		} catch (error) {
			toast.error(error instanceof Error ? error.message : text.appStoreProductsFailed);
		}
	});

	function openLegalPage(event: MouseEvent, path: string) {
		event.preventDefault();
		void goToPageOutsideTheApp(new URL(path, window.location.origin).href);
	}

	async function subscribe() {
		if (!chosen) return;
		isBuying = true;
		try {
			const outcome = await buyThroughTheStore(chosen.productID);
			if (outcome === 'settled') {
				toast.success(text.appStorePurchased);
				onsubscribed();
			}
			if (outcome === 'pending') toast.info(text.appStorePurchasePending);
			if (outcome === 'held_by_another_company') toast.error(text.googlePlayHeldByAnotherCompany);
		} catch (error) {
			toast.error(error instanceof Error ? error.message : text.appStorePurchaseFailed);
		} finally {
			isBuying = false;
		}
	}
</script>

<div class="grid w-full gap-3">
	{#if isSoldInTheApp}
		<Button onclick={subscribe} disabled={isBuying || !chosen}>
			{chosen ? filled(text.appStoreSubscribe, { price: chosen.displayPrice }) : text.subscribe}
		</Button>
		<p class="text-sm text-muted-foreground">{renewalNotice}</p>
	{:else}
		<p class="text-sm text-muted-foreground">{isGooglePlay ? text.googlePlaySeatsLimit : text.appStoreSeatsLimit}</p>
	{/if}
	<p class="flex gap-3 text-sm">
		<a href={termsOfServicePath} class="underline underline-offset-4 hover:text-foreground" onclick={(event) => openLegalPage(event, termsOfServicePath)}>{termsLabel[currentLocale.value]}</a>
		<a href={privacyPolicyPath} class="underline underline-offset-4 hover:text-foreground" onclick={(event) => openLegalPage(event, privacyPolicyPath)}>{privacyLabel[currentLocale.value]}</a>
	</p>
</div>
