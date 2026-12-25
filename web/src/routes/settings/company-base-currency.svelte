<script lang="ts">
	import PageNotice from '$lib/components/page-notice.svelte';
	import * as Select from '$lib/components/ui/select';
	import { Skeleton } from '$lib/components/ui/skeleton';
	import { interimCurrencyCatalogue, type CurrencyCatalogueEntry } from '$lib/currency/currency-catalogue';
	import { currencyDisplayNamesFor, currencyNameOf } from '$lib/currency/currency-name';
	import { currentLocale } from '$lib/i18n/locale.svelte';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import TriangleAlertIcon from '@lucide/svelte/icons/triangle-alert';
	import { onMount } from 'svelte';
	import { CompanyBaseCurrencyState } from './company-base-currency-state.svelte';
	import PendingControl from './pending-control.svelte';
	import { currencyCatalogueRead } from './settings-reads';
	import SettingsRow from './settings-row.svelte';
	import { companySettingsText } from './text';

	const text = createPageText(companySettingsText);
	const fieldID = $props.id();
	const currency = new CompanyBaseCurrencyState(text);

	const catalogue = $derived(currencyCatalogueRead.value ?? interimCurrencyCatalogue);
	const chosenEntry = $derived(catalogue.find((entry) => entry.code === currency.chosen));
	const displayNames = $derived(currencyDisplayNamesFor(currentLocale.value));
	const isNameUnread = $derived(currency.chosen !== '' && !chosenEntry && !currencyCatalogueRead.value);

	function currencyLabel(entry: CurrencyCatalogueEntry): string {
		return `${entry.code} · ${currencyNameOf(entry, displayNames)}`;
	}

	onMount(() => {
		void currencyCatalogueRead.read();
		void currency.load();
	});
</script>

{#if currency.loadError}<PageNotice icon={TriangleAlertIcon} title={currency.loadError} />{/if}

<SettingsRow title={text.baseCurrency} labelFor="{fieldID}-currency" description={text.baseCurrencyDescription} isField>
	{#snippet control()}
		{#if currency.isPending}<p role="status" aria-busy="true" aria-label={text.baseCurrency} class="sr-only"></p>{/if}
		<PendingControl isPending={currency.isPending} line="w-32" class="w-full">
			<Select.Root
				type="single"
				bind:value={() => currency.chosen, (wanted) => void currency.choose(wanted)}
				disabled={currency.isPending || currency.isSaving}
			>
				<Select.Trigger id="{fieldID}-currency" class="w-full">
					{#if isNameUnread}
						<span class="flex flex-1 items-center gap-2 text-left">
							{currency.chosen}
							<Skeleton aria-hidden="true" class="h-3.5 w-24" />
						</span>
					{:else}
						<span class="truncate">{chosenEntry ? currencyLabel(chosenEntry) : currency.chosen}</span>
					{/if}
				</Select.Trigger>
				<Select.Content class="max-h-72">
					<Select.Group>
						{#each catalogue as option (option.code)}
							<Select.Item value={option.code} label={currencyLabel(option)} />
						{/each}
					</Select.Group>
				</Select.Content>
			</Select.Root>
		</PendingControl>
	{/snippet}
</SettingsRow>
