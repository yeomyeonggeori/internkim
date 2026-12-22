<script lang="ts">
	import TriangleAlertIcon from '@lucide/svelte/icons/triangle-alert';
	import PageNotice from '$lib/components/page-notice.svelte';
	import RefreshButton from '$lib/components/refresh-button.svelte';
	import ListPaginationFooter from '$lib/components/list-pagination-footer.svelte';
	import { confirmDelete } from '$lib/components/ui/confirm-delete-dialog';
	import * as Card from '$lib/components/ui/card';
	import * as Field from '$lib/components/ui/field';
	import { Label } from '$lib/components/ui/label';
	import { Switch } from '$lib/components/ui/switch';
	import { page as navigationPage } from '$app/state';
	import { onMount } from 'svelte';
	import { clearCachedScheduleList, getCachedScheduleList, setCachedScheduleList } from './memory-cache';
	import { isMemoryAccessDenied } from './memory-read-error';
	import {
		deleteSchedule as deleteMemorySchedule,
		fetchMemorySchedules,
		updateSchedule,
		type MemorySchedule
	} from './memory-schedule-api';
	import {
		canSaveScheduleDraft,
		createScheduleEditDraft,
		createScheduleUpdateFields,
		emptyScheduleEditDraft,
		type ScheduleEditDraft
	} from './memory-schedule-draft';
	import MemoryScheduleEditDialog from './memory-schedule-edit-dialog.svelte';
	import MemoryScheduleTable from './memory-schedule-table.svelte';
	import type { MemoryText } from './text';

	let { text }: { text: MemoryText } = $props();

	const defaultPageSize = 15;
	const cacheScope = navigationPage.data.workspaceScope ?? '';
	const cachedList = getCachedScheduleList(cacheScope);

	let schedules = $state<MemorySchedule[]>(cachedList?.schedules ?? []);
	let currentPage = $state(1);
	let pageSize = $state(cachedList?.pageSize ?? defaultPageSize);
	let totalCount = $state(cachedList?.totalCount ?? 0);
	let answeredIncludeExpired = $state<boolean | undefined>(cachedList ? true : undefined);
	let hasAnsweredThisVisit = $state(false);
	let hasLoadError = $state(false);
	let actionErrorMessage = $state('');
	let isLoading = $state(true);
	let isSavingSchedule = $state(false);
	let isEditDialogOpen = $state(false);
	let includeExpiredSchedules = $state(true);
	const isAwaitingSchedules = $derived(answeredIncludeExpired !== includeExpiredSchedules && !hasLoadError);
	let scheduleDraft = $state<ScheduleEditDraft>({ ...emptyScheduleEditDraft });
	let canSaveSchedule = $derived(canSaveScheduleDraft(scheduleDraft, isSavingSchedule));

	onMount(() => {
		void loadSchedules(currentPage);
	});

	async function loadSchedules(page: number): Promise<void> {
		isLoading = true;
		hasLoadError = false;
		const includeExpired = includeExpiredSchedules;
		try {
			const response = await fetchMemorySchedules({ page, pageSize, includeExpired });
			if (includeExpired !== includeExpiredSchedules) return;
			const loadedSchedules = response.schedules ?? [];
			const loadedPageSize = response.pageSize && response.pageSize > 0 ? response.pageSize : pageSize;
			if (response.totalCount === undefined) throw new Error('Schedule list response is missing totalCount');
			const loadedTotalCount = response.totalCount;
			const lastPage = Math.max(1, Math.ceil(loadedTotalCount / loadedPageSize));
			if (page > lastPage && loadedSchedules.length === 0 && loadedTotalCount > 0) {
				await loadSchedules(lastPage);
				return;
			}
			schedules = loadedSchedules;
			currentPage = response.page ?? page;
			pageSize = loadedPageSize;
			totalCount = loadedTotalCount;
			answeredIncludeExpired = includeExpired;
			hasAnsweredThisVisit = true;
			rememberFirstPage();
		} catch (error) {
			if (isMemoryAccessDenied(error)) forgetSchedules();
			hasLoadError = true;
		} finally {
			isLoading = false;
		}
	}

	function rememberFirstPage(): void {
		if (currentPage !== 1 || !includeExpiredSchedules) return;
		setCachedScheduleList(cacheScope, { schedules, totalCount, pageSize });
	}

	function forgetSchedules(): void {
		clearCachedScheduleList(cacheScope);
		schedules = [];
		totalCount = 0;
		answeredIncludeExpired = undefined;
	}

	function refreshSchedules(): void {
		actionErrorMessage = '';
		void loadSchedules(currentPage);
	}

	function toggleIncludeExpiredSchedules(value: boolean): void {
		if (includeExpiredSchedules === value) return;
		actionErrorMessage = '';
		includeExpiredSchedules = value;
		currentPage = 1;
		void loadSchedules(1);
	}

	function changeSchedulePage(page: number): void {
		if (page === currentPage || isLoading) return;
		void loadSchedules(page);
	}

	function openEditDialog(schedule: MemorySchedule): void {
		actionErrorMessage = '';
		scheduleDraft = createScheduleEditDraft(schedule);
		isEditDialogOpen = true;
	}

	function confirmDeleteSchedule(schedule: MemorySchedule): void {
		confirmDelete({
			title: text.scheduleDeleteTitle,
			description: text.scheduleDeleteDescription.replace('{value}', scheduleTitle(schedule)),
			confirm: { text: text.scheduleDeleteAction },
			cancel: { text: text.cancel },
			onConfirm: async () => {
				await deleteSchedule(schedule.taskScheduleID);
			}
		});
	}

	async function deleteSchedule(taskScheduleID: string): Promise<void> {
		actionErrorMessage = '';
		try {
			await deleteMemorySchedule(taskScheduleID);
			await loadSchedules(currentPage);
		} catch {
			actionErrorMessage = text.scheduleDeleteFailed;
		}
	}

	async function saveSchedule(): Promise<void> {
		const fields = createScheduleUpdateFields(scheduleDraft);
		if (!fields) return;
		isSavingSchedule = true;
		actionErrorMessage = '';
		try {
			await updateSchedule(scheduleDraft.taskScheduleID, fields);
			isEditDialogOpen = false;
			await loadSchedules(currentPage);
		} catch {
			actionErrorMessage = text.scheduleUpdateFailed;
		} finally {
			isSavingSchedule = false;
		}
	}

	function scheduleTitle(schedule: MemorySchedule): string {
		return schedule.promptPreview?.trim() || schedule.name?.trim() || schedule.taskScheduleID;
	}
</script>

<Card.Root>
	<Card.Header class="border-b pb-4">
		<Card.Title>{text.scheduleTab}</Card.Title>
		<Card.Description>{text.scheduleDescription}</Card.Description>
		<Card.Action class="col-start-1 row-start-3 flex items-center gap-2 justify-self-start sm:col-start-2 sm:row-start-1 sm:justify-self-end">
			<div class="bg-background flex h-8 items-center gap-2 rounded-md border px-3">
				<Switch id="memory-include-expired" size="sm" checked={includeExpiredSchedules} onCheckedChange={toggleIncludeExpiredSchedules} />
				<Label for="memory-include-expired" class="text-sm font-medium whitespace-nowrap">
					{text.scheduleIncludeExpired}
				</Label>
			</div>
			<RefreshButton type="button" variant="ghost" size="icon-sm" disabled={isLoading} refresh={refreshSchedules} label={text.refresh} />
		</Card.Action>
	</Card.Header>
	<Card.Content class="grid min-w-0 gap-4 px-0">
		{#if hasLoadError}
			<PageNotice icon={TriangleAlertIcon} title={text.scheduleLoadFailed} action={{ run: refreshSchedules, isRunning: isLoading }} />
		{:else if actionErrorMessage}
			<Field.Error class="px-4">{actionErrorMessage}</Field.Error>
		{/if}
		<MemoryScheduleTable {text} {schedules} isLoading={isAwaitingSchedules} {hasLoadError} includeExpired={includeExpiredSchedules} canEdit={hasAnsweredThisVisit} {openEditDialog} {confirmDeleteSchedule} />
	</Card.Content>
	{#if totalCount > 0 && !hasLoadError && !(isLoading && schedules.length === 0)}
		<Card.Footer>
			<ListPaginationFooter
 onPageChange={(page) => changeSchedulePage(page + 1)}
 disabled={isLoading}
				totalItems={totalCount}
				pageIndex={currentPage - 1}
				{pageSize}
				pageCount={Math.max(1, Math.ceil(totalCount / pageSize))}
				canPreviousPage={currentPage > 1 && !isLoading}
				canNextPage={currentPage * pageSize < totalCount && !isLoading}
				previousPage={() => changeSchedulePage(currentPage - 1)}
				nextPage={() => changeSchedulePage(currentPage + 1)}
				summary={text.schedulePageSummaryTemplate}
				previousLabel={text.schedulePreviousPage}
				nextLabel={text.scheduleNextPage}
				ariaLabel={text.schedulePagination}
			/>
		</Card.Footer>
	{/if}
</Card.Root>

<MemoryScheduleEditDialog
	{text}
	bind:isOpen={isEditDialogOpen}
	bind:scheduleDraft
	{isSavingSchedule}
	{canSaveSchedule}
	saveSchedule={() => void saveSchedule()}
/>
