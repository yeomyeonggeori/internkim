<script lang="ts">
	import { page } from '$app/state';
	import { myAttendanceToday } from '$lib/attendance/my-attendance-today.svelte';
	import { subscribeAttendanceWrites } from '$lib/attendance/attendance-live-refresh';
	import { attendanceSummaryRecords } from '$lib/attendance/attendance-summary-records';
	import { pageActions } from '$lib/components/app-page-actions.svelte';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import { revalidateOnReturn } from '$lib/revalidate-on-return';
	import { onMount, untrack } from 'svelte';
	import { AttendanceState, setAttendanceState } from './attendance-context.svelte';
	import {
		AttendanceViewState,
		type AttendanceWorkspaceView,
		setAttendanceViewState
	} from './attendance-view-state.svelte';
	import {
		LeaveApprovalState,
		setLeaveApprovalState
	} from './approval/leave-approval-state.svelte';
	import {
		EmployeeLeaveState,
		setEmployeeLeaveState
	} from './leave/employee-leave-state.svelte';
	import {
		HandWrittenState,
		setHandWrittenState
	} from './hand-written/hand-written-state.svelte';
	import {
		LeaveManagementState,
		setLeaveManagementState
	} from './management/leave-management-state.svelte';
	import { todayDateInTimeZone } from './shared/attendance-date';
	import { attendanceText } from './text';
	import {
		setWorkStatusState,
		WorkStatusState
	} from './work-status/work-status-state.svelte';
	import { AttendanceTeamState, setAttendanceTeamState } from './team/attendance-team-state.svelte';

	let { children, cacheScope }: { children: import('svelte').Snippet; cacheScope: string } = $props();
	let isDisposed = false;
	const returnRetryDelayMilliseconds = 1500;
	const returnRefreshCooldownMilliseconds = 30_000;
	let lastReturnRefreshAt = 0;
	let returnRefreshInFlight = false;

	const text = createPageText(attendanceText);
	const attendance = untrack(() => new AttendanceState(text.loadFailed, cacheScope, myAttendanceToday.refresh));
	const attendanceView = new AttendanceViewState(ensureSelectedAdminView);
	const workStatus = untrack(() => new WorkStatusState(text.workStatus.loadFailed, cacheScope));
	const teamState = untrack(() => new AttendanceTeamState(text.teamLoadFailed, cacheScope));
	const isAdmin = $derived(myAttendanceToday.summary?.isAdmin ?? false);

	function refreshLoadedSummary(): Promise<void> {
		return attendance.summary ? attendance.load() : Promise.resolve();
	}

	async function refreshAfterEmployeeLeaveMutation(): Promise<void> {
		clearAdminView('approvals');
		clearAdminView('leaveManagement');
		await Promise.all([myAttendanceToday.refresh(), refreshLoadedSummary(), teamState.refresh(), refreshSelectedAdminView()]);
	}

	async function refreshAfterApprovalMutation(): Promise<void> {
		clearAdminView('leaveManagement');
		await Promise.all([
			myAttendanceToday.refresh(),
			refreshLoadedSummary(), teamState.refresh(),
			employeeLeave.load()
		]);
	}

	async function refreshAfterManagementMutation(): Promise<void> {
		clearAdminView('approvals');
		await Promise.all([
			myAttendanceToday.refresh(),
			refreshLoadedSummary(), teamState.refresh(),
			employeeLeave.load()
		]);
	}

	const employeeLeave = untrack(() => new EmployeeLeaveState(text.leave, refreshAfterEmployeeLeaveMutation, cacheScope));
	const leaveApproval = untrack(() => new LeaveApprovalState(text.approval, refreshAfterApprovalMutation, cacheScope));
	const leaveManagement = untrack(() => new LeaveManagementState(
		text.management,
		refreshAfterManagementMutation,
		cacheScope
	));
	const handWritten = untrack(() => new HandWrittenState(text.handWritten, async () => {
		await Promise.all([myAttendanceToday.refresh(), refreshLoadedSummary(), teamState.refresh()]);
	}, cacheScope));
	setAttendanceState(attendance);
	setEmployeeLeaveState(employeeLeave);
	setAttendanceViewState(attendanceView);
	setLeaveApprovalState(leaveApproval);
	setLeaveManagementState(leaveManagement);
	setHandWrittenState(handWritten);
	setWorkStatusState(workStatus);
	setAttendanceTeamState(teamState);

	const pendingAdminViews = new Map<string, Promise<void>>();

	function clearAdminView(view: AttendanceWorkspaceView): void {
		pendingAdminViews.delete(view);
		if (view === 'approvals') leaveApproval.clear();
		if (view === 'leaveManagement') leaveManagement.clear();
		if (view === 'handWritten') handWritten.clear();
	}

	async function ensureSelectedAdminView(view: AttendanceWorkspaceView = attendanceView.selected): Promise<void> {
		if (!isAdmin) return;
		if (view !== 'approvals' && view !== 'leaveManagement' && view !== 'handWritten') return;
		if (view === 'approvals' && leaveApproval.inbox && !leaveApproval.needsRevalidation) return;
		if (view === 'leaveManagement' && leaveManagement.payload && !leaveManagement.needsRevalidation) return;
		if (view === 'handWritten' && handWritten.hasLoadedRecords && !handWritten.needsRevalidation) return;
		if (pendingAdminViews.has(view)) return pendingAdminViews.get(view);
		const reading = refreshSelectedAdminView(view).finally(() => {
			if (pendingAdminViews.get(view) === reading) pendingAdminViews.delete(view);
		});
		pendingAdminViews.set(view, reading);
		await reading;
	}

	async function refreshServerClock(): Promise<void> {
		await Promise.all([
			myAttendanceToday.load(true),
			attendance.summary ? attendance.refreshServerClock() : Promise.resolve(),
			teamState.refresh()
		]);
	}

	async function refreshOnReturn(): Promise<void> {
		const now = Date.now();
		if (returnRefreshInFlight || now - lastReturnRefreshAt < returnRefreshCooldownMilliseconds) return;
		lastReturnRefreshAt = now;
		returnRefreshInFlight = true;
		try {
			await refreshServerClock();
			if (isDisposed || !(myAttendanceToday.loadFailure || teamState.error)) return;
			await new Promise((resolve) => setTimeout(resolve, returnRetryDelayMilliseconds));
			if (!isDisposed) await refreshServerClock();
		} finally {
			returnRefreshInFlight = false;
		}
	}

	async function refreshSelectedAdminView(selectedView: AttendanceWorkspaceView = attendanceView.selected): Promise<void> {
		if (!isAdmin) return;
		if (selectedView === 'approvals') await leaveApproval.load();
		if (selectedView === 'leaveManagement') await leaveManagement.load();
		if (selectedView === 'handWritten') await handWritten.load(todayDateInTimeZone(myAttendanceToday.summary?.timeZone));
	}

	onMount(() => {
		lastReturnRefreshAt = Date.now();
		myAttendanceToday.setClockEventHandler((event) => workStatus.applyAttendanceEvent(event));
		myAttendanceToday.setClockMutationHandler(() => { void teamState.refresh(true); void refreshLoadedSummary(); });
		myAttendanceToday.showStored(page.data.workspaceScope ?? '');
		void myAttendanceToday.load();
		const releaseRefresh = pageActions.setRefresh(async () => {
			await Promise.all([myAttendanceToday.load(true), refreshLoadedSummary(), teamState.refresh(), employeeLeave.load(), refreshSelectedAdminView()]);
		});
		const stopRefreshingOnReturn = revalidateOnReturn(window, document, () => void refreshOnReturn());
		const stopFollowingAttendanceWrites = subscribeAttendanceWrites(() => {
			void teamState.refresh(true);
			void refreshLoadedSummary();
		});
		return () => {
			isDisposed = true;
			attendance.dispose();
			workStatus.dispose();
			teamState.dispose();
			myAttendanceToday.setClockEventHandler(undefined);
			myAttendanceToday.setClockMutationHandler(undefined);
			stopFollowingAttendanceWrites();
			stopRefreshingOnReturn();
			releaseRefresh();
		};
	});

	$effect(() => {
		attendance.selectedMonth;
		attendance.chartMode;
		attendance.persistFilters();
	});

	$effect(() => {
		const summary = attendance.summary;
		const period = attendance.chartMode;
		const selectedMonth = attendance.selectedMonth;
		if (!summary || attendance.isShowingCachedSummary || summary.month !== selectedMonth) return;
		const records = summary[attendanceSummaryRecords];
		const today = todayDateInTimeZone(summary.timeZone);
		const anchor =
			selectedMonth && !today.startsWith(selectedMonth) ? `${selectedMonth}-01` : today;
		untrack(() => void workStatus.load(period, anchor, records ?? summary, records));
	});

	$effect(() => {
		if (isAdmin) return;
		untrack(() => leaveApproval.clear());
		untrack(() => leaveManagement.clear());
		untrack(() => handWritten.clear());
	});

	$effect(() => {
		const selectedView = attendanceView.selected;
		if (!isAdmin) return;
		untrack(() => {
			void ensureSelectedAdminView(selectedView);
			if (selectedView === 'status') void ensureSelectedAdminView('approvals');
		});
	});

	$effect(() => {
		const selectedView = attendanceView.selected;
		if (!isAdmin) return;
		const nextView = selectedView === 'approvals' ? 'leaveManagement'
			: selectedView === 'leaveManagement' ? 'handWritten' : null;
		if (!nextView) return;
		const prepare = () => {
			if (!isDisposed && document.visibilityState === 'visible') void ensureSelectedAdminView(nextView);
		};
		if ('requestIdleCallback' in window) {
			const job = window.requestIdleCallback(prepare, { timeout: 200 });
			return () => window.cancelIdleCallback(job);
		}
		const timer = setTimeout(prepare, 150);
		return () => clearTimeout(timer);
	});
let contentPane = $state<HTMLDivElement>();
 let previousView = attendanceView.selected;
 $effect(() => {
  const selected = attendanceView.selected;
  if (selected !== previousView) { previousView = selected; contentPane?.scrollTo({top: 0}); }
 });
</script>

<div class="flex min-h-0 min-w-0 flex-1">
	<div bind:this={contentPane} data-page-scroll class="min-w-0 flex-1 overflow-y-auto p-3 max-sm:-mt-[var(--app-safe-top)] max-sm:pt-[calc(var(--app-safe-top)+0.75rem)] md:p-6">
		{@render children()}
	</div>
</div>
