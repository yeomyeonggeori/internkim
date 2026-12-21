<script lang="ts">
	import { userFacingFailure } from '$lib/user-facing-failure';
	import { Button } from '$lib/components/ui/button';
	import * as Dialog from '$lib/components/ui/dialog';
	import * as Field from '$lib/components/ui/field';
	import * as InputGroup from '$lib/components/ui/input-group';
	import * as ToggleGroup from '$lib/components/ui/toggle-group';
	import { saveCreditTopUpSetting, type CreditTopUpOffer, type CreditTopUpSetting } from '$lib/company/credits';
	import { currentLocale } from '$lib/i18n/locale.svelte';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import { toast } from 'svelte-sonner';
	import { creditCount, filled, invoiceAmount } from './billing-format';
	import { billingText } from './billing-text';

	let {
		open = $bindable(false),
		currency,
		offers,
		saved,
		onsaved
	}: {
		open: boolean;
		currency: string;
		offers: CreditTopUpOffer[];
		saved: CreditTopUpSetting | null;
		onsaved: (setting: CreditTopUpSetting) => void;
	} = $props();

	const text = createPageText(billingText);
	const fieldID = $props.id();
	const defaultThresholdCredits = 5000;

	let thresholdCredits = $state(defaultThresholdCredits);
	let amount = $state('');
	let isSaving = $state(false);

	const isValid = $derived(Number.isInteger(thresholdCredits) && thresholdCredits > 0 && amount !== '');

	$effect(() => {
		if (!open) return;
		thresholdCredits = saved?.thresholdCredits ?? defaultThresholdCredits;
		const savedAmount = saved?.amount;
		amount = String(offers.find((offer) => offer.amount === savedAmount)?.amount ?? offers[0]?.amount ?? '');
	});

	async function save(enabled: boolean) {
		isSaving = true;
		try {
			const setting = { enabled, thresholdCredits, amount: Number(amount) };
			await saveCreditTopUpSetting(setting);
			onsaved(setting);
			open = false;
			toast.success(text.saved);
		} catch (error) {
			toast.error(userFacingFailure('settings billing top up dialog request failed', error, { failed: text.saveFailed }));
		} finally {
			isSaving = false;
		}
	}
</script>

<Dialog.Root bind:open>
	<Dialog.Content class="sm:max-w-md">
		<Dialog.Header>
			<Dialog.Title>{text.topUp}</Dialog.Title>
			<Dialog.Description>{text.topUpDescription}</Dialog.Description>
		</Dialog.Header>
		<Field.FieldGroup>
			<Field.Field>
				<Field.Label for="{fieldID}-threshold">{text.topUpThreshold}</Field.Label>
				<InputGroup.Root>
					<InputGroup.Input id="{fieldID}-threshold" type="number" min="1" bind:value={thresholdCredits} disabled={isSaving} />
					<InputGroup.Addon align="inline-end"><InputGroup.Text>{text.topUpCreditsUnit}</InputGroup.Text></InputGroup.Addon>
				</InputGroup.Root>
			</Field.Field>
			<Field.Field>
				<Field.Label id="{fieldID}-amount">{text.topUpAmount}</Field.Label>
				<ToggleGroup.Root
					type="single"
					variant="outline"
					class="w-full"
					value={amount}
					onValueChange={(chosen) => {
						if (chosen) amount = chosen;
					}}
					disabled={isSaving}
					aria-labelledby="{fieldID}-amount"
				>
					{#each offers as offer (offer.amount)}
						<ToggleGroup.Item value={String(offer.amount)} class="h-auto flex-1 flex-col gap-0 py-2 tabular-nums">
							<span>{invoiceAmount({ amount: offer.amount, currency }, currentLocale.value)}</span>
							<span class="text-xs text-muted-foreground">{filled(text.creditsBought, { credits: creditCount(offer.credits, currentLocale.value) })}</span>
						</ToggleGroup.Item>
					{/each}
				</ToggleGroup.Root>
			</Field.Field>
		</Field.FieldGroup>
		<Dialog.Footer>
			{#if saved?.enabled}
				<Button variant="outline" onclick={() => save(false)} disabled={isSaving}>{text.topUpTurnOff}</Button>
			{/if}
			<Button onclick={() => save(true)} disabled={isSaving || !isValid}>{saved?.enabled ? text.save : text.topUpTurnOn}</Button>
		</Dialog.Footer>
	</Dialog.Content>
</Dialog.Root>
