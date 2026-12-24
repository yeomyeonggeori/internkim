<script lang="ts">
	import PageNotice from '$lib/components/page-notice.svelte';
	import { Badge } from '$lib/components/ui/badge';
	import * as Table from '$lib/components/ui/table';
	import type { CompanyInvoice } from '$lib/company/invoice-contract';
	import { currentLocale } from '$lib/i18n/locale.svelte';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import TriangleAlertIcon from '@lucide/svelte/icons/triangle-alert';
	import { MediaQuery } from 'svelte/reactivity';
	import { filled, invoiceAmount } from './billing-format';
	import { billingText } from './billing-text';
	import SettingsBlock from './settings-block.svelte';
	import SettingsNote from './settings-note.svelte';
	import SettingsRow from './settings-row.svelte';
	import SettingsTable from './settings-table.svelte';
	import { shortDay } from './short-day';

	let { invoices, hasFailed, showsWhenEmpty }: { invoices: CompanyInvoice[] | undefined; hasFailed: boolean; showsWhenEmpty: boolean } = $props();

	const text = createPageText(billingText);
	const phone = new MediaQuery('(max-width: 639px)');

	const shown = $derived(invoices ?? []);
	const statusLabel = $derived<Record<CompanyInvoice['status'], string>>({
		paid: text.invoicePaid,
		partially_refunded: text.invoicePartiallyRefunded,
		refunded: text.invoiceRefunded,
		open: text.invoiceOpen,
		void: text.invoiceVoid
	});

	function dayOf(invoice: CompanyInvoice): string {
		return shortDay(invoice.issuedAt, currentLocale.value);
	}
</script>

{#snippet standing(invoice: CompanyInvoice)}
	<Badge variant={invoice.status === 'paid' ? 'secondary' : 'outline'}>{statusLabel[invoice.status]}</Badge>
{/snippet}

{#snippet receipt(invoice: CompanyInvoice)}
	{#if invoice.receiptURL}
		<a
			href={invoice.receiptURL}
			target="_blank"
			rel="noopener noreferrer"
			aria-label={filled(text.invoiceReceiptOf, { date: dayOf(invoice) })}
			class="inline-flex h-8 items-center text-sm underline"
		>
			{text.invoiceReceipt}
		</a>
	{/if}
{/snippet}

{#snippet columns()}
	<Table.Head class="w-[22%]">{text.invoiceDate}</Table.Head>
	<Table.Head class="w-[32%]">{text.invoiceDescription}</Table.Head>
	<Table.Head class="w-[18%] text-right">{text.invoiceAmount}</Table.Head>
	<Table.Head class="w-[14%]">{text.invoiceStatus}</Table.Head>
	<Table.Head class="w-[14%]"><span class="sr-only">{text.invoiceReceipt}</span></Table.Head>
{/snippet}

{#if showsWhenEmpty || shown.length > 0}
	{#if hasFailed}<PageNotice icon={TriangleAlertIcon} title={text.invoicesLoadFailed} />{/if}
	<SettingsBlock title={text.invoices} description={text.invoicesDescription} isList={phone.current && shown.length > 0}>
		{#if !invoices}
			{#if hasFailed}<SettingsNote>{text.invoicesLoadFailed}</SettingsNote>
			{:else}<SettingsRow title={text.invoices} isPending />{/if}
		{:else if shown.length === 0}
			<SettingsNote>{text.invoicesEmpty}</SettingsNote>
		{:else if phone.current}
			{#each shown as invoice (invoice.id)}
				<SettingsRow title={dayOf(invoice)} description={`${invoice.description} · ${invoiceAmount(invoice, currentLocale.value)}`} isListItem>
					{#snippet tags()}{@render standing(invoice)}{/snippet}
					{#snippet control()}{@render receipt(invoice)}{/snippet}
				</SettingsRow>
			{/each}
		{:else}
			<SettingsTable label={text.invoices} head={columns}>
				{#each shown as invoice (invoice.id)}
					<Table.Row>
						<Table.Cell class="tabular-nums">{dayOf(invoice)}</Table.Cell>
						<Table.Cell>{invoice.description}</Table.Cell>
						<Table.Cell class="text-right tabular-nums">{invoiceAmount(invoice, currentLocale.value)}</Table.Cell>
						<Table.Cell>{@render standing(invoice)}</Table.Cell>
						<Table.Cell class="text-right">{@render receipt(invoice)}</Table.Cell>
					</Table.Row>
				{/each}
			</SettingsTable>
		{/if}
	</SettingsBlock>
{/if}
