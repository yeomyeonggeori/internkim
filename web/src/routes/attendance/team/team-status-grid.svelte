<script lang="ts">
	import FilterCombobox from '$lib/components/filter-combobox.svelte';
	import PersonAvatar from '$lib/components/person-avatar.svelte';
	import * as Card from '$lib/components/ui/card';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import { onMount } from 'svelte';
	import AttendanceMonthPicker from '../attendance-month-picker.svelte';
	import { getAttendanceState, type AttendanceSummary } from '../attendance-context.svelte';
	import { eachDayOfMonth, todayDateInTimeZone } from '../shared/attendance-date';
	import { attendanceText } from '../text';
	import { buildTeamStatusRows, resolveDefaultDate } from './team-status-table-model';
	import TeamStatusTable from './team-status-table.svelte';

	const attendance = getAttendanceState();
	const text = createPageText(attendanceText);
	let { initialMemberName = '', backLabel, summary: scopedSummary, isPending = false, expectedLocationName = null, onSelectMonth: onScopedMonth }: {
		initialMemberName?: string;
		backLabel?: string;
		summary?: AttendanceSummary | null;
		isPending?: boolean;
		expectedLocationName?: string | null;
		onSelectMonth?: (month: string) => void;
	} = $props();
	let searchText = $state('');
	const summary = $derived(scopedSummary ?? attendance.summary);
	onMount(() => { searchText = initialMemberName; });

	const today = $derived(todayDateInTimeZone(summary?.timeZone));
	const calendarMonth = $derived(summary?.month ?? attendance.selectedMonth);
	const defaultAnchorDate = $derived(
		summary ? resolveDefaultDate(summary.month, summary.events, today) : today
	);
	const statusDates = $derived(summary ? eachDayOfMonth(summary.month) : []);
	const recordedRows = $derived(
		summary
			? buildTeamStatusRows(
					summary.month,
					summary,
					text,
					today,
					scopedSummary ? summary : attendance.currentMonthSummary ?? summary
				)
			: []
	);
	const rows = $derived(
		isPending ? recordedRows.map((row) => ({ ...row, currentLocationName: expectedLocationName ?? undefined })) : recordedRows
	);
	const filteredRows = $derived(filterRows(rows, searchText));
	const memberOptions = $derived([
		{ value: '', label: text.allTeamMembers, email: ''},
		...rows
			.filter((row) => row.displayName)
			.map((row) => ({ value: row.displayName, label: row.displayName, email: row.email }))
	]);

	function selectMonth(month: string) {
		if (onScopedMonth) {
			onScopedMonth(month);
			return;
		}
		attendance.selectedMonth = month;
		attendance.load();
	}

	function filterRows(rowsToFilter: typeof rows, query: string) {
		const normalizedQuery = query.trim().toLowerCase();
		if (!normalizedQuery) return rowsToFilter;
		return rowsToFilter.filter((row) => row.displayName.toLowerCase().includes(normalizedQuery));
	}
</script>

<Card.Root data-testid="team-status-grid" class={scopedSummary ? "flex min-w-0 flex-col" : "flex min-h-[calc(100vh-7rem)] min-w-0 flex-1 flex-col"}>
	<Card.Header class="flex min-w-0 flex-col gap-[10px] overflow-hidden pb-1 sm:flex-row sm:items-start sm:justify-between">
		<div class="flex w-full min-w-0 items-center justify-between gap-2 sm:w-auto">
			<Card.Title class="min-w-0 flex-1 truncate text-base sm:flex-none sm:whitespace-nowrap">{text.teamMonthlyStatus}</Card.Title>
			<div class="ml-auto min-w-0 max-w-full shrink-0 overflow-hidden sm:hidden">
				<AttendanceMonthPicker selectedMonth={calendarMonth} onSelectMonth={selectMonth} density="compact" />
			</div>
		</div>
		<div class="flex w-full min-w-0 flex-col gap-[10px] overflow-hidden sm:w-auto sm:flex-row sm:items-center sm:justify-end">
			<div class="hidden min-w-0 max-w-full overflow-hidden sm:block">
				<AttendanceMonthPicker selectedMonth={calendarMonth} onSelectMonth={selectMonth} />
			</div>
			{#if !scopedSummary}<FilterCombobox
				bind:value={searchText}
				options={memberOptions}
				label={text.teamMemberSelectLabel}
				searchPlaceholder={text.teamMemberSearchPlaceholder}
				class="w-full min-w-0 sm:w-48"
			>
				{#snippet optionContent(option)}
					{#if option.value}
						<PersonAvatar name={option.label} email={option.email} class="size-6" />
					{/if}
					<span class="min-w-0 truncate">{option.label}</span>
				{/snippet}
			</FilterCombobox>{/if}
		</div>
	</Card.Header>
	<Card.Content class="min-h-0 min-w-0 max-w-full flex-1 overflow-hidden">
		{#if summary}<TeamStatusTable
			rows={filteredRows}
			emptyMessage={searchText.trim() && rows.length > 0 ? text.noMatchingMembers : text.noMembers}
			{summary}
			{isPending}
			{statusDates}
			selectedDate={attendance.selectedDate || defaultAnchorDate}
			{today}
			{text}
			{backLabel}
		/>{/if}
	</Card.Content>
</Card.Root>
