<script lang="ts">
	import { Button } from '$lib/components/ui/button';
	import { creditTopUp, type CreditTopUpOffer, type CreditTopUpSetting } from '$lib/company/credits';
	import { currentLocale } from '$lib/i18n/locale.svelte';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import { onMount } from 'svelte';
	import { toast } from 'svelte-sonner';
	import { creditCount, filled, invoiceAmount } from './billing-format';
	import { billingText } from './billing-text';
	import BillingTopUpDialog from './billing-top-up-dialog.svelte';

	const text = createPageText(billingText);

	let saved = $state<CreditTopUpSetting | null>(null);
	let currency = $state<string | null>(null);
	let offers = $state<CreditTopUpOffer[]>([]);
	let isLoading = $state(true);
	let isDialogOpen = $state(false);

	onMount(async () => {
		try {
			({ setting: saved, currency, offers } = await creditTopUp());
		} catch {
			toast.error(text.loadFailed);
		} finally {
			isLoading = false;
		}
	});
</script>

{#if !isLoading}
	<div class="flex items-center justify-between gap-4 text-sm">
		<div class="grid gap-0.5">
			<span class="font-medium">{text.topUp}</span>
			{#if currency !== null && saved?.enabled}
				<span class="text-muted-foreground tabular-nums">
					{filled(text.topUpSummary, {
						credits: creditCount(saved.thresholdCredits, currentLocale.value),
						amount: invoiceAmount({ amount: saved.amount, currency }, currentLocale.value)
					})}
				</span>
			{:else if !saved?.enabled}
				<span class="text-muted-foreground">{text.topUpOff}</span>
			{/if}
		</div>
		{#if currency !== null && offers.length > 0}
			<Button variant="outline" size="sm" onclick={() => (isDialogOpen = true)}>
				{saved?.enabled ? text.topUpSettings : text.topUpTurnOn}
			</Button>
			<BillingTopUpDialog bind:open={isDialogOpen} {currency} {offers} {saved} onsaved={(setting) => (saved = setting)} />
		{/if}
	</div>
{/if}
