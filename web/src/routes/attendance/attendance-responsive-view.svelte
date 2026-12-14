<script lang="ts">
	import { Button } from '$lib/components/ui/button';
	import ViewTabs, { type ViewTab, type ViewTabsMenu } from '$lib/components/view-tabs.svelte';
	import { unreadBadgeLabel } from '$lib/messenger/unread-badge';
	import { myAttendanceToday } from '$lib/attendance/my-attendance-today.svelte';
	import HistoryIcon from '@lucide/svelte/icons/history';
	import PalmTreeIcon from '@lucide/svelte/icons/palmtree';
	import EraserIcon from '@lucide/svelte/icons/eraser';
	import UsersRoundIcon from '@lucide/svelte/icons/users-round';
	import InboxIcon from '@lucide/svelte/icons/inbox';
	import * as Tabs from '$lib/components/ui/tabs';
	import { IsMobile } from '$lib/hooks/is-mobile.svelte';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import { createLazyComponent, LazyComponentView } from '$lib/lazy';
	import { appNavigation } from '$lib/components/app-navigation.svelte';
	import AttendanceTabOpening from './attendance-tab-opening.svelte';
	import { getAttendanceViewState, isAttendanceWorkspaceView } from './attendance-view-state.svelte';
	import { getLeaveApprovalState } from './approval/leave-approval-state.svelte';
	import LeaveHistoryView from './leave/leave-history-view.svelte';
	import TeamView from './team/team-view.svelte';
	import { attendanceText } from './text';

	const leaveApprovalView = createLazyComponent(() => import('./approval/leave-approval-view.svelte'));
	const leaveManagementView = createLazyComponent(() => import('./management/leave-management-view.svelte'));
	const handWrittenView = createLazyComponent(() => import('./hand-written/hand-written-view.svelte'));

	const text = createPageText(attendanceText);
	const attendanceView = getAttendanceViewState();
	const leaveApproval = getLeaveApprovalState();
	const pendingApprovalLabel = $derived(unreadBadgeLabel({ status: 'exact', value: leaveApproval.inbox?.pendingCount ?? 0 }));
	const isMobile = new IsMobile();
	const isAdmin = $derived(myAttendanceToday.summary?.isAdmin ?? appNavigation.adminRole === 'admin');
	const ownTabs: ViewTab[] = $derived([
		{ value: 'status', label: text.navigation.status, icon: HistoryIcon },
		{ value: 'leaveHistory', label: text.navigation.mine, icon: PalmTreeIcon, testID: 'leave-history-navigation' }
	]);
	const administratorTabs: ViewTab[] = $derived([
		{
			value: 'approvals',
			label: text.approval.pendingNavigation,
			icon: InboxIcon,
			badge: pendingApprovalLabel,
			testID: 'leave-approval-navigation',
			prefetch: () => { leaveApprovalView.preload(); attendanceView.prefetch('approvals'); }
		},
		{
			value: 'leaveManagement',
			label: text.management.navigation,
			icon: UsersRoundIcon,
			testID: 'leave-management-navigation',
			prefetch: () => { leaveManagementView.preload(); attendanceView.prefetch('leaveManagement'); }
		},
		{
			value: 'handWritten',
			label: text.handWritten.navigation,
			icon: EraserIcon,
			testID: 'hand-written-navigation',
			prefetch: () => { handWrittenView.preload(); attendanceView.prefetch('handWritten'); }
		}
	]);
	const isAdministratorMenuCollapsed = $derived(isAdmin && isMobile.current);
	const visibleTabs = $derived(attendanceTabs());
	const administratorMenu: ViewTabsMenu | undefined = $derived(
		isAdministratorMenuCollapsed ? { label: text.navigation.management, icon: InboxIcon, tabs: administratorTabs } : undefined
	);

	function attendanceTabs(): ViewTab[] {
		if (!isAdmin || isAdministratorMenuCollapsed) return ownTabs;
		const [firstAdministratorTab, ...restAdministratorTabs] = administratorTabs;
		return [...ownTabs, { ...firstAdministratorTab, startsGroup: true }, ...restAdministratorTabs];
	}

	function selectView(view: string): void {
		if (isAttendanceWorkspaceView(view)) attendanceView.select(view);
	}

	$effect(() => {
		const selected = attendanceView.selected;
		const isAdminTab = selected === 'approvals' || selected === 'leaveManagement' || selected === 'handWritten';
		if (!isAdmin && isAdminTab) {
			attendanceView.select('status');
		}
	});
</script>

	<Tabs.Root
		value={attendanceView.selected}
		onValueChange={selectView}
		class="mx-auto min-h-0 w-full max-w-7xl min-w-0 flex-1 gap-4 max-sm:gap-3 max-sm:pb-[calc(var(--app-safe-bottom)+var(--app-mobile-nav-height)+0.75rem)]"
	>
	<ViewTabs
		tabs={visibleTabs}
		value={attendanceView.selected}
		menu={administratorMenu}
		isFilled={isMobile.current}
		label={text.title}
		select={selectView}
		class="shrink-0 max-sm:flex max-sm:w-full"
	/>
{#if myAttendanceToday.loadFailure && (!myAttendanceToday.summary || myAttendanceToday.isShowingStored)}
	<p role="alert" class="mt-3 text-sm text-destructive">{myAttendanceToday.loadFailure}</p>
	<Button variant="outline" size="sm" onclick={() => myAttendanceToday.refresh()}>{text.refresh}</Button>
{/if}
{#if myAttendanceToday.summary || !myAttendanceToday.loadFailure}
	<Tabs.Content value="status" class="min-h-0 min-w-0">
		<TeamView />
	</Tabs.Content>
	<Tabs.Content value="leaveHistory" class="min-h-0 min-w-0">
		<LeaveHistoryView />
	</Tabs.Content>
	{#if isAdmin}
		{#snippet openingApprovals()}
			<AttendanceTabOpening title={text.approval.title} description={text.approval.description} />
		{/snippet}
		{#snippet openingLeaveManagement()}
			<AttendanceTabOpening title={text.management.title} />
		{/snippet}
		{#snippet openingHandWritten()}
			<AttendanceTabOpening title={text.handWritten.title} description={text.handWritten.description} />
		{/snippet}
		<Tabs.Content value="approvals" class="min-h-0 min-w-0">
			{#if attendanceView.selected === 'approvals'}
				<LazyComponentView loader={leaveApprovalView} props={{}} fallback={openingApprovals}>
					{#snippet failed(error, retry)}
						<div class="flex flex-col items-start gap-2">
							<p role="alert" class="text-sm text-destructive">{error instanceof Error && error.message ? error.message : text.approval.loadFailed}</p>
							<Button variant="outline" size="sm" onclick={retry}>{text.approval.refresh}</Button>
						</div>
					{/snippet}
				</LazyComponentView>
			{/if}
		</Tabs.Content>
		<Tabs.Content value="leaveManagement" class="min-h-0 min-w-0">
			{#if attendanceView.selected === 'leaveManagement'}
				<LazyComponentView loader={leaveManagementView} props={{}} fallback={openingLeaveManagement}>
					{#snippet failed(error, retry)}
						<div class="flex flex-col items-start gap-2">
							<p role="alert" class="text-sm text-destructive">{error instanceof Error && error.message ? error.message : text.management.loadFailed}</p>
							<Button variant="outline" size="sm" onclick={retry}>{text.management.refresh}</Button>
						</div>
					{/snippet}
				</LazyComponentView>
			{/if}
		</Tabs.Content>
		<Tabs.Content value="handWritten" class="min-h-0 min-w-0">
			{#if attendanceView.selected === 'handWritten'}
				<LazyComponentView loader={handWrittenView} props={{}} fallback={openingHandWritten}>
					{#snippet failed(error, retry)}
						<div class="flex flex-col items-start gap-2">
							<p role="alert" class="text-sm text-destructive">{error instanceof Error && error.message ? error.message : text.handWritten.loadFailed}</p>
							<Button variant="outline" size="sm" onclick={retry}>{text.handWritten.refresh}</Button>
						</div>
					{/snippet}
				</LazyComponentView>
			{/if}
		</Tabs.Content>
	{/if}
{/if}
	</Tabs.Root>
