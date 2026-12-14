<script lang="ts">
	import { currentLocale } from '$lib/i18n/locale.svelte';
	import PersonChip from '$lib/components/person-chip.svelte';
	import { displayPersonName } from '$lib/person-name.svelte';
	import { Badge } from '$lib/components/ui/badge';
	import { Skeleton } from '$lib/components/ui/skeleton';
	import { cn } from '$lib/utils';
	import * as Table from '$lib/components/ui/table';
	import * as Empty from '$lib/components/ui/empty';
	import ListPaginationFooter from '$lib/components/list-pagination-footer.svelte';
	import type { CRMDefinition } from './crm-api-types';
	import type { CRMAnswerCheck } from './crm-answers';
	import type { CRMAmountWait } from './crm-kpi';
	import { crmDefinitionLabel, crmLabel } from './crm-labels';
	import { accountStatusIcon } from './crm-status-icons';
	import CRMTableColumnHeader from './crm-table-column-header.svelte';
	import CRMTableText from './crm-table-text.svelte';
	import { nextSortState, sortRows, type CRMSortComparators, type CRMSortState } from './crm-table-sort';
	import type { CRMOrganization, CRMContact } from './crm-types';
	import { currentCRMDate } from './crm-date';
	import { accountStatusRank, findOrganizationContactLabel, formatCRMDate, getStatusVariant } from './crm-view-model';
	import { collapsedViewMoneyTotal, formatViewMoneyTotals } from './crm-money';
	import { crmViewCurrency } from './crm-view-currency.svelte';
	import type { CurrencyCatalogue } from '$lib/currency/currency-catalogue';
	import type { CRMText } from './text';

	type Props = {
		organizations: CRMOrganization[];
		contacts: CRMContact[];
		organizationTypeDefinitions: CRMDefinition[];
		currencyCatalogue: CurrencyCatalogue;
		text: CRMText;
		emptyLabel?: string;
		isAnswered: CRMAnswerCheck;
		areContactsUnread?: boolean;
		isAmountPending: CRMAmountWait;
		openOrganization?: (organizationID: string) => void;
	};

	let {
		organizations,
		contacts,
		organizationTypeDefinitions,
		currencyCatalogue,
		text,
		emptyLabel,
		isAnswered,
		areContactsUnread = false,
		isAmountPending,
		openOrganization
	}: Props = $props();

	function openAmountOf(organization: CRMOrganization): number | undefined {
		const collapsed = collapsedViewMoneyTotal(organization.expectedValues, crmViewCurrency);
		if (collapsed !== undefined) return collapsed.amount;
		const amounts = Object.values(organization.expectedValues);
		if (amounts.length === 0) return undefined;
		return amounts.reduce<number>((total, amount) => total + (amount ?? 0), 0);
	}

	function isOverdue(date: string): boolean {
		return date !== '' && date < currentCRMDate();
	}

	const comparators: CRMSortComparators<CRMOrganization> = {
		name: (organization) => organization.name,
		status: (organization) => accountStatusRank(organization.status),
		owner: (organization) => organization.ownerName,
		lastContact: (organization) => organization.lastContactDate,
		nextAction: (organization) => organization.nextActionDate,
		openValue: openAmountOf
	};

	const pageSize = 10;
	let pageIndex = $state(0);
	let sort = $state<CRMSortState | null>({ key: 'lastContact', direction: 'descending' });
	let sortedOrganizations = $derived(
		sortRows(organizations, sort, comparators, {
			read: (organization: CRMOrganization) => accountStatusRank(organization.status),
			direction: 'descending'
		})
	);
	let pageCount = $derived(Math.max(1, Math.ceil(sortedOrganizations.length / pageSize)));
	let visibleOrganizations = $derived(sortedOrganizations.slice(pageIndex * pageSize, (pageIndex + 1) * pageSize));

	function toggleSort(key: string): void {
		sort = nextSortState(sort, key);
		pageIndex = 0;
	}

	function ariaSort(key: string): 'ascending' | 'descending' | 'none' {
		return sort?.key === key ? sort.direction : 'none';
	}

	function previousPage(): void {
		pageIndex = Math.max(0, pageIndex - 1);
	}

	function nextPage(): void {
		pageIndex = Math.min(pageCount - 1, pageIndex + 1);
	}

	$effect(() => {
		if (pageIndex >= pageCount) pageIndex = pageCount - 1;
		if (pageIndex < 0) pageIndex = 0;
	});
</script>

{#snippet pendingLine(sizeClass: string)}
	<div class="flex h-5 items-center" aria-hidden="true"><Skeleton class={cn('h-4', sizeClass)} /></div>
{/snippet}

{#snippet pendingBadge(sizeClass: string)}
	<Skeleton class={cn('h-5', sizeClass)} aria-hidden="true" />
{/snippet}

{#snippet pendingRow()}
	<Table.Row class="animate-skeleton-still hover:bg-transparent" aria-hidden="true">
		<Table.Cell class="w-full max-w-0 pl-4 sm:min-w-48">
			{@render pendingLine('w-40 max-w-full')}
			<div class="mt-1 hidden h-5 items-center sm:flex"><Skeleton class="h-3 w-64 max-w-full" /></div>
		</Table.Cell>
		<Table.Cell class="hidden pl-0 md:table-cell">{@render pendingBadge('w-10')}</Table.Cell>
		<Table.Cell>{@render pendingBadge('w-12.5')}</Table.Cell>
		<Table.Cell class="hidden sm:table-cell">{@render pendingBadge('w-16 rounded-full')}</Table.Cell>
		<Table.Cell class="hidden xl:table-cell">{@render pendingLine('w-12')}</Table.Cell>
		<Table.Cell class="hidden lg:table-cell">{@render pendingLine('ml-auto w-14')}</Table.Cell>
		<Table.Cell class="hidden xl:table-cell">{@render pendingLine('ml-auto w-14')}</Table.Cell>
		<Table.Cell class="pr-6">{@render pendingLine('ml-auto w-16')}</Table.Cell>
	</Table.Row>
{/snippet}

<div class="min-w-0 max-w-full overflow-hidden rounded-lg border bg-card shadow-sm">
	<div class="min-w-0">
		<Table.Root class="table-auto">
			<Table.Header class="bg-muted/50 text-left">
				<Table.Row class="hover:bg-transparent">
					<Table.Head class="w-full pl-4" aria-sort={ariaSort('name')}><CRMTableColumnHeader label={text.organizationName} sortKey="name" {sort} onSort={toggleSort} /></Table.Head>
					<Table.Head class="hidden whitespace-nowrap md:table-cell">{text.type}</Table.Head>
					<Table.Head class="whitespace-nowrap" aria-sort={ariaSort('status')}><CRMTableColumnHeader label={text.status} sortKey="status" {sort} onSort={toggleSort} /></Table.Head>
					<Table.Head class="hidden whitespace-nowrap sm:table-cell" aria-sort={ariaSort('owner')}><CRMTableColumnHeader label={text.internalOwner} sortKey="owner" {sort} onSort={toggleSort} /></Table.Head>
					<Table.Head class="hidden whitespace-nowrap xl:table-cell">{text.externalContact}</Table.Head>
					<Table.Head class="hidden whitespace-nowrap text-right tabular-nums lg:table-cell" aria-sort={ariaSort('lastContact')}><CRMTableColumnHeader label={text.lastContact} sortKey="lastContact" {sort} onSort={toggleSort} /></Table.Head>
					<Table.Head class="hidden whitespace-nowrap text-right tabular-nums xl:table-cell" aria-sort={ariaSort('nextAction')}><CRMTableColumnHeader label={text.nextAction} sortKey="nextAction" {sort} onSort={toggleSort} /></Table.Head>
					<Table.Head class="whitespace-nowrap pr-6 text-right tabular-nums" aria-sort={ariaSort('openValue')}><CRMTableColumnHeader label={text.kpiOpenValue} sortKey="openValue" {sort} onSort={toggleSort} /></Table.Head>
				</Table.Row>
			</Table.Header>
			<Table.Body class="text-left">
				{#each visibleOrganizations as organization (organization.id)}
					<Table.Row class={cn('align-top', openOrganization ? 'cursor-pointer hover:bg-muted/40' : 'hover:bg-transparent')} tabindex={openOrganization ? 0 : undefined} onclick={() => openOrganization?.(organization.id)}>
						<Table.Cell class="w-full max-w-0 sm:min-w-48 whitespace-normal pl-4">
							<div class="min-w-0">
								<p class="truncate font-medium">{organization.name}</p>
								<p class="mt-1 hidden line-clamp-2 text-xs leading-5 text-muted-foreground sm:block">{organization.description}</p>
							</div>
						</Table.Cell>
						<Table.Cell class="hidden whitespace-nowrap pl-0 md:table-cell">
							<div class="flex gap-1.5">
								{#each organization.types as organizationType, index (organizationType)}
									{#if isAnswered('vocabulary')}
										<Badge variant="outline" data-crm-leading-pill-text={index === 0 ? '' : undefined}>{crmDefinitionLabel(organizationTypeDefinitions, text.organizationTypes, organizationType)}</Badge>
									{:else}
										{@render pendingBadge('w-10')}
									{/if}
								{/each}
							</div>
						</Table.Cell>
						<Table.Cell class="whitespace-nowrap">
							{@const StatusIcon = accountStatusIcon(organization.status)}<Badge variant={getStatusVariant(organization.status)} data-crm-leading-pill><StatusIcon data-icon="inline-start" aria-hidden="true" />{text.organizationStatuses[organization.status]}</Badge>
						</Table.Cell>
						<Table.Cell class="hidden whitespace-nowrap sm:table-cell">
							{#if !isAnswered('people')}
								{@render pendingBadge('w-16 rounded-full')}
							{:else if organization.ownerName}
								<PersonChip
									name={displayPersonName(organization.ownerName)}
									email={organization.ownerEmail}
									seed={organization.ownerPersonID || organization.ownerEmail || organization.ownerName}
								/>
							{:else}
								<p class="text-muted-foreground">{text.none}</p>
							{/if}
						</Table.Cell>
						<Table.Cell class="hidden whitespace-nowrap text-muted-foreground xl:table-cell">
							{#if isAnswered('contacts')}
								<CRMTableText text={findOrganizationContactLabel(organization.id, contacts) || (areContactsUnread ? '' : text.none)} />
							{:else}
								{@render pendingLine('w-12')}
							{/if}
						</Table.Cell>
						<Table.Cell class="whitespace-nowrap hidden text-right tabular-nums text-muted-foreground lg:table-cell">
							{#if isAnswered('activities')}
								{organization.lastContactDate ? formatCRMDate(organization.lastContactDate, currentLocale.value) : text.none}
							{:else}
								{@render pendingLine('ml-auto w-14')}
							{/if}
						</Table.Cell>
						<Table.Cell class={`hidden whitespace-nowrap text-right tabular-nums xl:table-cell ${isOverdue(organization.nextActionDate) ? 'text-destructive' : 'text-muted-foreground'}`}>
							{#if isAnswered('opportunities')}
								{organization.nextActionDate ? formatCRMDate(organization.nextActionDate, currentLocale.value) : text.none}
							{:else}
								{@render pendingLine('ml-auto w-14')}
							{/if}
						</Table.Cell>
						<Table.Cell class="whitespace-nowrap pr-6 text-right font-medium tabular-nums">
							{#if isAmountPending(organization.expectedValues)}
								{@render pendingLine('ml-auto w-16')}
							{:else}
								{formatViewMoneyTotals(organization.expectedValues, currencyCatalogue, crmViewCurrency, text.nothingToTotal, currentLocale.value)}
							{/if}
						</Table.Cell>
					</Table.Row>
				{:else}
					{#if isAnswered('organizations')}
						<Table.Row class="hover:bg-transparent">
							<Table.Cell colspan={8} class="whitespace-normal p-0"><Empty.Root><Empty.Header><Empty.Title>{emptyLabel ?? text.organizationsEmpty}</Empty.Title></Empty.Header></Empty.Root></Table.Cell>
						</Table.Row>
					{:else}
						{@render pendingRow()}
						{@render pendingRow()}
						{@render pendingRow()}
					{/if}
				{/each}
			</Table.Body>
		</Table.Root>
	</div>
	<div class="border-t bg-card px-3 py-3">
		{#if !isAnswered('organizations')}<div class="flex h-11 items-center sm:h-8" aria-hidden="true"><Skeleton class="h-4 w-24" /></div>{/if}
		<ListPaginationFooter
 onPageChange={(page) => (pageIndex = page)}
			totalItems={sortedOrganizations.length}
			{pageIndex}
			{pageSize}
			{pageCount}
			canPreviousPage={pageIndex > 0}
			canNextPage={pageIndex < pageCount - 1}
			{previousPage}
			{nextPage}
			summary={text.paginationSummary}
			previousLabel={text.paginationPrevious}
			nextLabel={text.paginationNext}
		/>
	</div>
</div>
