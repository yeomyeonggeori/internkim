<script lang="ts">
	import { Button } from '$lib/components/ui/button';
	import { Skeleton } from '$lib/components/ui/skeleton';
	import type { CreditTopUpSetting } from '$lib/company/credits';
	import { currentLocale } from '$lib/i18n/locale.svelte';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import { onMount } from 'svelte';
	import { toast } from 'svelte-sonner';
	import { creditCount, filled, invoiceAmount } from './billing-format';
	import { billingText } from './billing-text';
	import BillingTopUpDialog from './billing-top-up-dialog.svelte';
	import { creditTopUpRead } from './settings-reads';

	const text = createPageText(billingText);

	const saved = $derived(creditTopUpRead.value?.setting ?? null);
	const currency = $derived(creditTopUpRead.value?.currency ?? null);
	const offers = $derived(creditTopUpRead.value?.offers ?? []);
	const isPending = $derived(creditTopUpRead.value === undefined);
	let isFresh = $state(false);
	let hasFailed = $state(false);
	let isDialogOpen = $state(false);

	onMount(async () => {
		try {
			await creditTopUpRead.read();
			isFresh = true;
		} catch {
			hasFailed = true;
			toast.error(text.loadFailed);
		}
	});

	function rememberSetting(setting: CreditTopUpSetting): void {
		if (creditTopUpRead.value) creditTopUpRead.remember({ ...creditTopUpRead.value, setting });
	}
</script>

{#if !isPending || !hasFailed}
	<div class="flex items-center justify-between gap-4 text-sm">
		<div class="grid gap-0.5">
			<span class="font-medium">{text.topUp}</span>
			{#if isPending}
				<span role="status" aria-busy="true" aria-label={text.topUp} class="sr-only"></span>
				<span aria-hidden="true" class="flex h-5 items-center"><Skeleton class="h-3.5 w-48" /></span>
			{:else if currency !== null && saved?.enabled}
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
			<Button variant="outline" size="sm" disabled={!isFresh} onclick={() => (isDialogOpen = true)}>
				{saved?.enabled ? text.topUpSettings : text.topUpTurnOn}
			</Button>
			<BillingTopUpDialog bind:open={isDialogOpen} {currency} {offers} {saved} onsaved={rememberSetting} />
		{/if}
	</div>
{/if}
