<script lang="ts">
	import { Skeleton } from '$lib/components/ui/skeleton';
	import { Button } from '$lib/components/ui/button';
	import UnreadBadge from '$lib/components/unread-badge.svelte';
	import { unreadBadgeLabel } from '$lib/messenger/unread-badge';
	import { myAttendanceToday } from '$lib/attendance/my-attendance-today.svelte';
	import * as DropdownMenu from '$lib/components/ui/dropdown-menu';
	import HistoryIcon from '@lucide/svelte/icons/history';
	import PalmTreeIcon from '@lucide/svelte/icons/palmtree';
	import EraserIcon from '@lucide/svelte/icons/eraser';
	import UsersRoundIcon from '@lucide/svelte/icons/users-round';
	import InboxIcon from '@lucide/svelte/icons/inbox';
	import ChevronDownIcon from '@lucide/svelte/icons/chevron-down';
	import * as Tabs from '$lib/components/ui/tabs';
	import { IsMobile } from '$lib/hooks/is-mobile.svelte';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import { createLazyComponent, LazyComponentView } from '$lib/lazy';
	import AttendanceLoadingSkeleton from './attendance-loading-skeleton.svelte';
	import { getAttendanceViewState } from './attendance-view-state.svelte';
	import { getLeaveApprovalState } from './approval/leave-approval-state.svelte';
	import LeaveHistoryView from './leave/leave-history-view.svelte';
	import PersonalToolsPanel from './personal/personal-tools-panel.svelte';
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

	$effect(() => {
		const selected = attendanceView.selected;
		const isAdminTab = selected === 'approvals' || selected === 'leaveManagement' || selected === 'handWritten';
		if (!myAttendanceToday.summary?.isAdmin && isAdminTab) {
			attendanceView.select('status');
		}
	});
</script>

	<Tabs.Root
		bind:value={attendanceView.selected}
		class="min-h-0 min-w-0 flex-1 gap-3 max-sm:pb-[calc(var(--app-safe-bottom)+var(--app-mobile-nav-height)+0.75rem)]"
	>
    <nav class="flex items-center gap-2 md:hidden" aria-label={text.title}>
        <Button size="sm" disabled={!myAttendanceToday.summary} variant={attendanceView.selected === 'status' ? 'secondary' : 'ghost'} onclick={() => attendanceView.select('status')}><HistoryIcon class="size-4" />{text.navigation.status}</Button>
        <Button size="sm" disabled={!myAttendanceToday.summary} variant={attendanceView.selected === 'leaveHistory' ? 'secondary' : 'ghost'} onclick={() => attendanceView.select('leaveHistory')}><PalmTreeIcon class="size-4" />{text.navigation.mine}</Button>
        {#if myAttendanceToday.summary?.isAdmin}
            <DropdownMenu.Root>
                <DropdownMenu.Trigger class="ml-auto inline-flex items-center gap-1 rounded-md px-3 py-2 text-sm">{text.navigation.management}<ChevronDownIcon class="size-3.5" /></DropdownMenu.Trigger>
                <DropdownMenu.Content align="end">
                    <DropdownMenu.Item onpointerenter={() => leaveApprovalView.preload()} onclick={() => attendanceView.select('approvals')}><InboxIcon class="size-4" />{text.approval.pendingNavigation}{#if pendingApprovalLabel}<UnreadBadge label={pendingApprovalLabel} class="ml-auto" />{/if}</DropdownMenu.Item>
                    <DropdownMenu.Item onpointerenter={() => leaveManagementView.preload()} onclick={() => attendanceView.select('leaveManagement')}><UsersRoundIcon class="size-4" />{text.management.navigation}</DropdownMenu.Item>
                    <DropdownMenu.Item onpointerenter={() => handWrittenView.preload()} onclick={() => attendanceView.select('handWritten')}><EraserIcon class="size-4" />{text.handWritten.navigation}</DropdownMenu.Item>
                </DropdownMenu.Content>
            </DropdownMenu.Root>
        {:else if !myAttendanceToday.summary && !myAttendanceToday.loadFailure}<Skeleton class="ml-auto h-9 w-16" aria-hidden="true" />{/if}
    </nav>
{#if myAttendanceToday.loadFailure && (!myAttendanceToday.summary || myAttendanceToday.isShowingStored)}
	<p role="alert" class="mt-3 text-sm text-destructive">{myAttendanceToday.loadFailure}</p>
	<Button variant="outline" size="sm" onclick={() => myAttendanceToday.refresh()}>{text.refresh}</Button>
{/if}
{#if !myAttendanceToday.summary}
	{#if !myAttendanceToday.loadFailure}
		<AttendanceLoadingSkeleton />
	{/if}
{:else}
    {#if ['approvals','leaveManagement','handWritten'].includes(attendanceView.selected)}
        <p class="text-sm font-medium md:hidden">{attendanceView.selected === 'approvals' ? text.approval.pendingNavigation : attendanceView.selected === 'leaveManagement' ? text.management.navigation : text.handWritten.navigation}</p>
    {/if}

	<Tabs.Content value="status" class="min-h-0 min-w-0">
		<TeamView />
	</Tabs.Content>
	<Tabs.Content value="leaveHistory" class="min-h-0 min-w-0">
		<LeaveHistoryView />
	</Tabs.Content>
	<Tabs.Content
		value="tools"
		class="min-h-[calc(100vh-9rem)] min-w-0 overflow-auto"
		data-testid="mobile-attendance-tools-view"
	>
			<PersonalToolsPanel
				containerClass="pb-4 [&>[data-slot=card]]:border [&>[data-slot=card]]:border-border [&>[data-slot=card]]:ring-0"
			/>
	</Tabs.Content>
	{#if myAttendanceToday.summary?.isAdmin}
		{#snippet loadingAdminTab()}
			<AttendanceLoadingSkeleton />
		{/snippet}
		<Tabs.Content value="approvals" class="min-h-0 min-w-0">
			{#if attendanceView.selected === 'approvals'}
				<LazyComponentView loader={leaveApprovalView} props={{}} fallback={loadingAdminTab}>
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
				<LazyComponentView loader={leaveManagementView} props={{}} fallback={loadingAdminTab}>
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
				<LazyComponentView loader={handWrittenView} props={{}} fallback={loadingAdminTab}>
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
