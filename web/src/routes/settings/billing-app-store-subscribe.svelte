<script lang="ts">
	import { Button } from '$lib/components/ui/button';
	import { Input } from '$lib/components/ui/input';
	import { Label } from '$lib/components/ui/label';
	import { mostSeatsTheAppSells, seatSubscriptionProductID } from '$lib/company/app-store-products';
	import { privacyPolicyPath, termsOfServicePath } from '$lib/company-path';
	import { buyThroughTheAppStore } from '$lib/company/app-store-purchase';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import { currentLocale } from '$lib/i18n/locale.svelte';
	import { privacyLabel } from '$lib/i18n/privacy-label';
	import { termsLabel } from '$lib/i18n/terms-label';
	import { goToPageOutsideTheApp } from '$lib/native-shell/external-links';
	import { storeProductsOf, type StoreProduct } from '$lib/native-shell/store-purchase';
	import { onMount } from 'svelte';
	import { toast } from 'svelte-sonner';
	import { billingText } from './billing-text';
	import { filled } from './billing-format';

	let { initialSeats, onsubscribed }: { initialSeats: number; onsubscribed: () => void } = $props();

	const text = createPageText(billingText);
	const fieldID = $props.id();
	const everySeatCount = Array.from({ length: mostSeatsTheAppSells }, (_, index) => index + 1);

	let seats = $state(Math.min(Math.max(initialSeats, 1), mostSeatsTheAppSells));
	let products = $state<StoreProduct[]>([]);
	let isBuying = $state(false);

	const isValid = $derived(Number.isInteger(seats) && seats >= 1 && seats <= mostSeatsTheAppSells);
	const chosen = $derived(isValid ? products.find((product) => product.productID === seatSubscriptionProductID(seats)) : undefined);

	onMount(async () => {
		try {
			products = await storeProductsOf(everySeatCount.map(seatSubscriptionProductID));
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
			const outcome = await buyThroughTheAppStore(chosen.productID);
			if (outcome === 'settled') {
				toast.success(text.appStorePurchased);
				onsubscribed();
			}
			if (outcome === 'pending') toast.info(text.appStorePurchasePending);
		} catch (error) {
			toast.error(error instanceof Error ? error.message : text.appStorePurchaseFailed);
		} finally {
			isBuying = false;
		}
	}
</script>

<div class="grid w-full gap-3">
	<div class="grid gap-2">
		<Label for="{fieldID}-seats">{text.appStoreSeats}</Label>
		<Input id="{fieldID}-seats" type="number" min="1" max={mostSeatsTheAppSells} bind:value={seats} disabled={isBuying} />
		<p class="text-sm text-muted-foreground">{text.appStoreSeatsLimit}</p>
	</div>
	<Button onclick={subscribe} disabled={isBuying || !chosen}>
		{chosen ? filled(text.appStoreSubscribe, { price: chosen.displayPrice }) : text.subscribe}
	</Button>
	<p class="text-sm text-muted-foreground">{text.appStoreRenewalNotice}</p>
	<p class="flex gap-3 text-sm">
		<a href={termsOfServicePath} class="underline underline-offset-4 hover:text-foreground" onclick={(event) => openLegalPage(event, termsOfServicePath)}>{termsLabel[currentLocale.value]}</a>
		<a href={privacyPolicyPath} class="underline underline-offset-4 hover:text-foreground" onclick={(event) => openLegalPage(event, privacyPolicyPath)}>{privacyLabel[currentLocale.value]}</a>
	</p>
</div>
