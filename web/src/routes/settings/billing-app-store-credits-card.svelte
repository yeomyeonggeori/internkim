<script lang="ts">
	import { Button } from '$lib/components/ui/button';
	import * as Card from '$lib/components/ui/card';
	import { creditPackProductIDs } from '$lib/company/app-store-products';
	import { appStorePackCredits, buyThroughTheAppStore } from '$lib/company/app-store-purchase';
	import { currentLocale } from '$lib/i18n/locale.svelte';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import { storeProductsOf, type StoreProduct } from '$lib/native-shell/store-purchase';
	import { onMount } from 'svelte';
	import { toast } from 'svelte-sonner';
	import { creditCount, filled } from './billing-format';
	import { billingText } from './billing-text';

	let { onbought }: { onbought: () => void } = $props();

	const text = createPageText(billingText);

	let packs = $state<StoreProduct[]>([]);
	let packCredits = $state<Record<string, number>>({});
	let buying = $state<string | null>(null);

	onMount(async () => {
		try {
			const [sold, credits] = await Promise.all([storeProductsOf(creditPackProductIDs), appStorePackCredits()]);
			packCredits = credits;
			packs = creditPackProductIDs.flatMap((productID) => sold.filter((product) => product.productID === productID));
		} catch (error) {
			toast.error(error instanceof Error ? error.message : text.appStoreProductsFailed);
		}
	});

	async function buy(productID: string) {
		buying = productID;
		try {
			const outcome = await buyThroughTheAppStore(productID);
			if (outcome === 'settled') {
				toast.success(text.appStorePurchased);
				onbought();
			}
			if (outcome === 'pending') toast.info(text.appStorePurchasePending);
		} catch (error) {
			toast.error(error instanceof Error ? error.message : text.appStorePurchaseFailed);
		} finally {
			buying = null;
		}
	}
</script>

{#if packs.length > 0}
	<Card.Root>
		<Card.Header>
			<Card.Title>{text.appStoreCredits}</Card.Title>
			<Card.Description>{text.appStoreCreditsDescription}</Card.Description>
		</Card.Header>
		<Card.Content class="grid grid-cols-2 gap-2 sm:grid-cols-4">
			{#each packs as pack (pack.productID)}
				<Button variant="outline" class="h-auto flex-col py-3" onclick={() => buy(pack.productID)} disabled={buying !== null}>
					<span>{pack.displayPrice}</span>
					{#if packCredits[pack.productID] !== undefined}
						<span class="text-sm text-muted-foreground">{filled(text.creditsBought, { credits: creditCount(packCredits[pack.productID] ?? 0, currentLocale.value) })}</span>
					{/if}
				</Button>
			{/each}
		</Card.Content>
	</Card.Root>
{/if}
