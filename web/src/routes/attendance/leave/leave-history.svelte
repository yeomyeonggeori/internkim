<script lang="ts">
	import ListPaginationFooter from '$lib/components/list-pagination-footer.svelte';
	import * as Empty from '$lib/components/ui/empty';
	import type { AttendanceText } from '../text';
	import type { EmployeeLeaveRequest } from './employee-leave-types';
	import { getEmployeeLeaveState } from './employee-leave-state.svelte';
	import LeaveChangeDialog from './leave-change-dialog.svelte';
	import LeaveHistoryRow from './leave-history-row.svelte';
	import { buildLeaveHistory } from './leave-history-model';
	import AttendancePending from '../attendance-pending.svelte';
	import { Skeleton } from '$lib/components/ui/skeleton';

	type Props = {
		text: AttendanceText['leave'];
	};

	let { text }: Props = $props();
	const employeeLeave = getEmployeeLeaveState();
	const pageSize = 3;
	let pageIndex = $state(0);
	let changing = $state<EmployeeLeaveRequest | null>(null);
	const requests = $derived(employeeLeave.payload?.requests ?? employeeLeave.earlyRequests);
	const history = $derived(buildLeaveHistory(requests ?? []));
	const pageCount = $derived(Math.ceil(history.length / pageSize));
	const currentPageIndex = $derived(Math.min(pageIndex, Math.max(0, pageCount - 1)));
	const paginatedHistory = $derived(
		history.slice(
			currentPageIndex * pageSize,
			(currentPageIndex + 1) * pageSize
		)
	);

	async function cancelRequest(request: EmployeeLeaveRequest): Promise<void> {
		if (!request.canCancel || employeeLeave.isMutating) return;
		try {
			await employeeLeave.cancel(request.id);
		} catch {
			return;
		}
	}
</script>

<div class="grid min-w-0 grid-cols-1 gap-4 px-4 pt-4 pb-5 sm:px-6" data-testid="leave-history">
	{#if employeeLeave.mutationErrorMessage}
		<p class="rounded-lg bg-destructive/10 px-4 py-3 text-sm text-destructive">
			{employeeLeave.mutationErrorMessage}
		</p>
	{/if}

	{#if !requests && !employeeLeave.errorMessage}
		<AttendancePending />
		<div class="grid gap-1.5 py-4" aria-hidden="true">
			<Skeleton class="my-0.75 h-3.5 w-24" />
			<div class="flex items-center gap-2"><Skeleton class="h-3 w-6" /><Skeleton class="h-3 w-6" /><Skeleton class="h-3 w-5" /><Skeleton class="h-5 w-14" /></div>
		</div>
	{:else if paginatedHistory.length}
		<div class="divide-y" data-testid="leave-history-list">
			{#each paginatedHistory as item (item.id)}
				<LeaveHistoryRow
					{item}
					{text}
					isMutating={employeeLeave.isMutating}
					areLeaveTypesKnown={Boolean(employeeLeave.payload)}
					onCancel={(request) => void cancelRequest(request)}
					onChange={(request) => (changing = request)}
				/>
			{/each}
		</div>
	{:else if requests && !employeeLeave.errorMessage}
		<Empty.Root class="border">
			<Empty.Header><Empty.Title>{text.historyEmpty}</Empty.Title></Empty.Header>
		</Empty.Root>
	{/if}

	<LeaveChangeDialog original={changing} onClosed={() => (changing = null)} />

	{#if requests}<ListPaginationFooter
 onPageChange={(page) => (pageIndex = page)}
		totalItems={history.length}
		pageIndex={currentPageIndex}
		{pageSize}
		{pageCount}
		canPreviousPage={currentPageIndex > 0}
		canNextPage={currentPageIndex + 1 < pageCount}
		previousPage={() => (pageIndex = Math.max(0, currentPageIndex - 1))}
		nextPage={() => (pageIndex = Math.min(pageCount - 1, currentPageIndex + 1))}
		summary={text.historyPaginationSummary}
		previousLabel={text.historyPaginationPrevious}
		nextLabel={text.historyPaginationNext}
		ariaLabel={text.historyPaginationLabel}
	/>{/if}
</div>
