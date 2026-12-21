<script lang="ts">
	import { userFacingFailure } from '$lib/user-facing-failure';
	import { Button } from '$lib/components/ui/button';
	import * as Card from '$lib/components/ui/card';
	import * as Select from '$lib/components/ui/select';
	import { Label } from '$lib/components/ui/label';
	import { Skeleton } from '$lib/components/ui/skeleton';
	import { saveCompanyBaseCurrency } from '$lib/company/base-currency';
	import { interimCurrencyCatalogue, type CurrencyCatalogueEntry } from '$lib/currency/currency-catalogue';
	import { currentLocale } from '$lib/i18n/locale.svelte';
	import { currencyDisplayNamesFor, currencyNameOf } from '$lib/currency/currency-name';
	import { onMount } from 'svelte';
	import { toast } from 'svelte-sonner';
	import PendingControl from './pending-control.svelte';
	import { companyBaseCurrencyRead, currencyCatalogueRead } from './settings-reads';
	import { companySettingsText } from './text';
	import { createPageText } from '$lib/i18n/page-text.svelte';

	const text = createPageText(companySettingsText);
	const fieldID = $props.id();

	const remembered = companyBaseCurrencyRead.value;
	const catalogue = $derived(currencyCatalogueRead.value ?? interimCurrencyCatalogue);
	let saved = $state(remembered ?? '');
	let chosen = $state(remembered ?? '');
	let isLoading = $state(remembered === undefined);
	let isSaving = $state(false);

	const hasChange = $derived(chosen !== '' && chosen !== saved);
	const chosenEntry = $derived(catalogue.find((entry) => entry.code === chosen));

	const currencyDisplayNames = $derived(currencyDisplayNamesFor(currentLocale.value));

	function currencyLabel(entry: CurrencyCatalogueEntry): string {
		return `${entry.code} ${currencyNameOf(entry, currencyDisplayNames)}`;
	}

	onMount(() => {
		void currencyCatalogueRead.read();
		void load();
	});

	async function load() {
		const shown = saved;
		try {
			const loaded = await companyBaseCurrencyRead.read();
			if (hasChange || saved !== shown) return;
			saved = loaded;
			chosen = loaded;
		} catch {
			toast.error(text.baseCurrencyLoadFailed);
		} finally {
			isLoading = false;
		}
	}

	async function save() {
		isSaving = true;
		try {
			await saveCompanyBaseCurrency(chosen);
			companyBaseCurrencyRead.remember(chosen);
			saved = chosen;
			toast.success(text.saved);
		} catch (error) {
			toast.error(userFacingFailure('settings company base currency request failed', error, { failed: text.saveFailed }));
		} finally {
			isSaving = false;
		}
	}
</script>

{#snippet currencyRow(entry: CurrencyCatalogueEntry)}
	<span class="w-9 shrink-0 font-medium">{entry.code}</span>
	<span class="truncate text-muted-foreground">{currencyNameOf(entry, currencyDisplayNames)}</span>
{/snippet}

<Card.Root>
	<Card.Header>
		<Card.Title>{text.baseCurrency}</Card.Title>
		<Card.Description>{text.baseCurrencyDescription}</Card.Description>
	</Card.Header>
	<Card.Content class="grid gap-4">
		<div class="grid gap-2">
			<Label for="{fieldID}-currency">{text.baseCurrency}</Label>
			{#if isLoading}<p role="status" aria-busy="true" aria-label={text.baseCurrency} class="sr-only"></p>{/if}
			<PendingControl isPending={isLoading} line="w-32">
				<Select.Root type="single" value={chosen} onValueChange={(value) => (chosen = value)} disabled={isLoading || isSaving}>
					<Select.Trigger id="{fieldID}-currency" class="w-full">
						{#if chosenEntry}
							<span class="flex flex-1 items-center gap-2 text-left">{@render currencyRow(chosenEntry)}</span>
						{:else if chosen && !currencyCatalogueRead.value}
							<span class="flex flex-1 items-center gap-2 text-left">
								<span class="w-9 shrink-0 font-medium">{chosen}</span>
								<Skeleton aria-hidden="true" class="h-3.5 w-24" />
							</span>
						{:else}
							{chosen}
						{/if}
					</Select.Trigger>
					<Select.Content class="max-h-72"><Select.Group>
						{#each catalogue as option (option.code)}
							<Select.Item value={option.code} label={currencyLabel(option)}>
								{@render currencyRow(option)}
							</Select.Item>
						{/each}
					</Select.Group></Select.Content>
				</Select.Root>
			</PendingControl>
		</div>
		<p class="text-sm text-muted-foreground">{text.baseCurrencySettledNote}</p>
		<Button class="w-full" onclick={save} disabled={!hasChange || isSaving}>{text.save}</Button>
	</Card.Content>
</Card.Root>
