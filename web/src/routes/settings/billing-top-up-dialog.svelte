<script lang="ts">
	import { Button } from '$lib/components/ui/button';
	import * as Dialog from '$lib/components/ui/dialog';
	import * as Field from '$lib/components/ui/field';
	import * as InputGroup from '$lib/components/ui/input-group';
	import * as ToggleGroup from '$lib/components/ui/toggle-group';
	import { currentLocale } from '$lib/i18n/locale.svelte';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import { creditCount, filled, invoiceAmount } from './billing-format';
	import { billingText } from './billing-text';
	import type { BillingTopUpState } from './billing-top-up-state.svelte';

	let { open = $bindable(false), topUp, currency }: { open?: boolean; topUp: BillingTopUpState; currency: string } = $props();

	const text = createPageText(billingText);
	const fieldID = $props.id();
	const defaultThresholdCredits = 5000;

	let thresholdCredits = $state(defaultThresholdCredits);
	let amount = $state('');

	const isOn = $derived(topUp.saved?.enabled ?? false);
	const isValid = $derived(Number.isInteger(thresholdCredits) && thresholdCredits > 0 && amount !== '');

	$effect(() => {
		if (!open) return;
		thresholdCredits = topUp.saved?.thresholdCredits ?? defaultThresholdCredits;
		const savedAmount = topUp.saved?.amount;
		amount = String(topUp.offers.find((offer) => offer.amount === savedAmount)?.amount ?? topUp.offers[0]?.amount ?? '');
	});

	function chooseAmount(chosen: string): void {
		if (chosen) amount = chosen;
	}

	async function save(enabled: boolean): Promise<void> {
		if (await topUp.save({ enabled, thresholdCredits, amount: Number(amount) })) open = false;
	}
</script>

<Dialog.Root bind:open>
	<Dialog.Content class="break-keep sm:max-w-md">
		<Dialog.Header>
			<Dialog.Title>{text.topUp}</Dialog.Title>
			<Dialog.Description>{text.topUpDescription}</Dialog.Description>
		</Dialog.Header>
		<Field.FieldGroup>
			<Field.Field>
				<Field.Label for="threshold-{fieldID}">{text.topUpThreshold}</Field.Label>
				<InputGroup.Root>
					<InputGroup.Input id="threshold-{fieldID}" type="number" min="1" bind:value={thresholdCredits} disabled={topUp.isSaving} />
					<InputGroup.Addon align="inline-end"><InputGroup.Text>{text.topUpCreditsUnit}</InputGroup.Text></InputGroup.Addon>
				</InputGroup.Root>
			</Field.Field>
			<Field.Field>
				<Field.Label id="amount-{fieldID}">{text.topUpAmount}</Field.Label>
				<ToggleGroup.Root
					type="single"
					variant="outline"
					class="w-full"
					bind:value={() => amount, chooseAmount}
					disabled={topUp.isSaving}
					aria-labelledby="amount-{fieldID}"
				>
					{#each topUp.offers as offer (offer.amount)}
						<ToggleGroup.Item value={String(offer.amount)} class="h-auto flex-1 flex-col gap-0 py-2 tabular-nums">
							<span>{invoiceAmount({ amount: offer.amount, currency }, currentLocale.value)}</span>
							<span class="text-xs text-muted-foreground">
								{filled(text.creditsBought, { credits: creditCount(offer.credits, currentLocale.value) })}
							</span>
						</ToggleGroup.Item>
					{/each}
				</ToggleGroup.Root>
			</Field.Field>
		</Field.FieldGroup>
		<Dialog.Footer class="flex-row justify-end">
			{#if isOn}
				<Button variant="outline" class="sm:mr-auto" disabled={topUp.isSaving} onclick={() => void save(false)}>{text.topUpTurnOff}</Button>
			{/if}
			<Button variant="outline" onclick={() => (open = false)}>{text.cancel}</Button>
			<Button disabled={topUp.isSaving || !isValid} onclick={() => void save(true)}>{isOn ? text.save : text.topUpTurnOn}</Button>
		</Dialog.Footer>
	</Dialog.Content>
</Dialog.Root>
