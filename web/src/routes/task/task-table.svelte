<script lang="ts">
	import ListPaginationFooter from '$lib/components/list-pagination-footer.svelte';
	import { FlexRender } from '$lib/components/ui/data-table';
	import * as Table from '$lib/components/ui/table';
	import * as Empty from '$lib/components/ui/empty';
	import { Skeleton } from '$lib/components/ui/skeleton';
	import { cn } from '$lib/utils';
	import type { Table as TableInstance } from '@tanstack/table-core';
	import { isOptimisticTaskID } from './task-persistence';
	import type { Task } from './task-types';

	type PaginationText = {
		label: string;
		summary: string;
		previous: string;
		next: string;
	};

	type Props = {
		taskTable: TableInstance<Task>;
		columnCount: number;
		pageSize: number;
		emptyLabel: string;
		showEmpty?: boolean;
		isPending?: boolean;
		skeletonRowCount?: number;
		pagination: PaginationText;
		openTask?: (task: Task) => void;
		focusedTaskID: string;
	};

	const skeletonLineClasses: Record<string, string> = { content: 'w-3/5', participants: 'w-20', startDate: 'w-20', endDate: 'w-20' };

	let { taskTable, columnCount, pageSize, emptyLabel, showEmpty = true, isPending = false, skeletonRowCount = 0, pagination, openTask, focusedTaskID }: Props = $props();
	let rowModel = $derived(taskTable.getRowModel());
	let totalRows = $derived(taskTable.getFilteredRowModel().rows.length);
	let pageCount = $derived(taskTable.getPageCount());
	let pageIndex = $derived(taskTable.getState().pagination.pageIndex);

	function columnWidthClass(columnID: string): string {
		return columnID === 'content' ? 'w-full min-w-48 max-w-0' : 'w-px whitespace-nowrap';
	}
</script>

<div class="space-y-3">
	<div class="overflow-hidden rounded-lg border bg-card">
		<Table.Root>
			<Table.Header class="bg-muted/40">
				{#each taskTable.getHeaderGroups() as headerGroup (headerGroup.id)}
					<Table.Row class="hover:bg-transparent">
						{#each headerGroup.headers as header (header.id)}
							<Table.Head class={cn("h-10", columnWidthClass(header.column.id))}>
								{#if !header.isPlaceholder}
									<FlexRender content={header.column.columnDef.header} context={header.getContext()} />
								{/if}
							</Table.Head>
						{/each}
					</Table.Row>
				{/each}
			</Table.Header>
			<Table.Body>
				{#each rowModel.rows as row (row.id)}
					{@const isOptimistic = isOptimisticTaskID(row.original.id)}
					<Table.Row
						class={cn(
							isOptimistic ? 'pointer-events-none opacity-75' : openTask && 'cursor-pointer hover:bg-muted/40',
							row.original.id === focusedTaskID && 'bg-primary/10 ring-1 ring-primary/30'
						)}
						aria-disabled={isOptimistic || undefined}
						onclick={() => { if (!isOptimistic) openTask?.(row.original); }}
					>
						{#each row.getVisibleCells() as cell (cell.id)}
							<Table.Cell class={columnWidthClass(cell.column.id)}>
								<FlexRender content={cell.column.columnDef.cell} context={cell.getContext()} />
							</Table.Cell>
						{/each}
					</Table.Row>
				{/each}
				{#each { length: skeletonRowCount } as _, row (row)}
					<Table.Row class="animate-skeleton-still hover:bg-transparent" aria-hidden="true">
						{#each taskTable.getVisibleLeafColumns() as column (column.id)}
							<Table.Cell class={columnWidthClass(column.id)}>
								<div class="flex h-7 items-center">
									{#if skeletonLineClasses[column.id]}<Skeleton class={cn('h-4', skeletonLineClasses[column.id])} />{/if}
								</div>
							</Table.Cell>
						{/each}
					</Table.Row>
				{/each}
				{#if rowModel.rows.length === 0 && showEmpty}
					<Table.Row class="hover:bg-transparent">
						<Table.Cell colspan={columnCount}>
							<Empty.Root><Empty.Header><Empty.Title>{emptyLabel}</Empty.Title></Empty.Header></Empty.Root>
						</Table.Cell>
					</Table.Row>
				{/if}
			</Table.Body>
		</Table.Root>
	</div>
	{#if isPending}
		<div class="flex h-11 items-center sm:h-8" aria-hidden="true"><Skeleton class="h-4 w-24" /></div>
	{:else}
		<ListPaginationFooter
			onPageChange={(page) => taskTable.setPageIndex(page)}
			totalItems={totalRows}
			{pageIndex}
			{pageSize}
			{pageCount}
			canPreviousPage={taskTable.getCanPreviousPage()}
			canNextPage={taskTable.getCanNextPage()}
			previousPage={() => taskTable.previousPage()}
			nextPage={() => taskTable.nextPage()}
			summary={pagination.summary}
			previousLabel={pagination.previous}
			nextLabel={pagination.next}
			ariaLabel={pagination.label}
		/>
	{/if}
</div>
