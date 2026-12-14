<script lang="ts">
	import { Badge } from '$lib/components/ui/badge';
	import * as Card from '$lib/components/ui/card';
	import { Skeleton } from '$lib/components/ui/skeleton';
	import * as Table from '$lib/components/ui/table';
	import type { CompanyInvoice } from '$lib/company/invoice-contract';
	import { currentLocale } from '$lib/i18n/locale.svelte';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import { billingText } from './billing-text';
	import { invoiceAmount, invoiceDay } from './billing-format';

	let { invoices, hasFailed, showsWhenEmpty }: { invoices: CompanyInvoice[] | undefined; hasFailed: boolean; showsWhenEmpty: boolean } = $props();

	const text = createPageText(billingText);

	const statusLabel = $derived<Record<CompanyInvoice['status'], string>>({
		paid: text.invoicePaid,
		partially_refunded: text.invoicePartiallyRefunded,
		refunded: text.invoiceRefunded,
		open: text.invoiceOpen,
		void: text.invoiceVoid
	});
</script>

{#if showsWhenEmpty || (invoices && invoices.length > 0)}
	<Card.Root>
		<Card.Header>
			<Card.Title>{text.invoices}</Card.Title>
			<Card.Description>{text.invoicesDescription}</Card.Description>
		</Card.Header>
		<Card.Content>
			{#if hasFailed}<p class="text-sm text-muted-foreground">{text.invoicesLoadFailed}</p>{/if}
			{#if invoices || !hasFailed}
				<Table.Root>
					<Table.Header>
						<Table.Row>
							<Table.Head class="w-[20%]">{text.invoiceDate}</Table.Head>
							<Table.Head class="w-[35%] max-sm:hidden">{text.invoiceDescription}</Table.Head>
							<Table.Head class="w-[15%] text-right">{text.invoiceAmount}</Table.Head>
							<Table.Head class="w-[15%]">{text.invoiceStatus}</Table.Head>
							<Table.Head><span class="sr-only">{text.invoiceReceipt}</span></Table.Head>
						</Table.Row>
					</Table.Header>
					<Table.Body>
						{#if !invoices}
							<Table.Row class="hover:bg-transparent">
								<Table.Cell class="h-9"><p role="status" aria-busy="true" aria-label={text.invoices} class="sr-only"></p><Skeleton aria-hidden="true" class="h-3.5 w-24" /></Table.Cell>
								<Table.Cell class="max-sm:hidden"><Skeleton aria-hidden="true" class="h-3.5 w-28" /></Table.Cell>
								<Table.Cell><Skeleton aria-hidden="true" class="ml-auto h-3.5 w-14" /></Table.Cell>
								<Table.Cell><Skeleton aria-hidden="true" class="h-5 w-14" /></Table.Cell>
								<Table.Cell></Table.Cell>
							</Table.Row>
						{:else if invoices.length === 0}
							<Table.Row class="hover:bg-transparent">
								<Table.Cell colspan={5} class="h-9 whitespace-normal text-muted-foreground">{text.invoicesEmpty}</Table.Cell>
							</Table.Row>
						{/if}
						{#each invoices ?? [] as invoice (invoice.id)}
							<Table.Row>
								<Table.Cell class="tabular-nums">{invoiceDay(invoice.issuedAt, currentLocale.value)}</Table.Cell>
								<Table.Cell class="max-w-56 truncate max-sm:hidden">{invoice.description}</Table.Cell>
								<Table.Cell class="text-right tabular-nums">{invoiceAmount(invoice, currentLocale.value)}</Table.Cell>
								<Table.Cell>
									<Badge variant={invoice.status === 'paid' ? 'secondary' : 'outline'}>{statusLabel[invoice.status]}</Badge>
								</Table.Cell>
								<Table.Cell class="text-right">
									{#if invoice.receiptURL}
										<a href={invoice.receiptURL} target="_blank" rel="noopener noreferrer" class="text-sm underline">{text.invoiceReceipt}</a>
									{/if}
								</Table.Cell>
							</Table.Row>
						{/each}
					</Table.Body>
				</Table.Root>
			{/if}
		</Card.Content>
	</Card.Root>
{/if}
