<script lang="ts">
	import { Badge } from '$lib/components/ui/badge';
	import { Skeleton } from '$lib/components/ui/skeleton';
	import { Button } from '$lib/components/ui/button';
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
	import AttendanceLoadingSkeleton from './attendance-loading-skeleton.svelte';
	import { getAttendanceViewState } from './attendance-view-state.svelte';
	import { getLeaveApprovalState } from './approval/leave-approval-state.svelte';
	import LeaveHistoryView from './leave/leave-history-view.svelte';
	import PersonalToolsPanel from './personal/personal-tools-panel.svelte';
	import TeamView from './team/team-view.svelte';
	import { attendanceText } from './text';

	type AdminTab = 'approvals' | 'leaveManagement' | 'handWritten';

	let LeaveApprovalView = $state<typeof import('./approval/leave-approval-view.svelte').default | null>(null);
	let LeaveManagementView = $state<typeof import('./management/leave-management-view.svelte').default | null>(null);
	let HandWrittenView = $state<typeof import('./hand-written/hand-written-view.svelte').default | null>(null);
	let adminTabError = $state<Partial<Record<AdminTab, string>>>({});
	let adminTabLoading = $state<Partial<Record<AdminTab, boolean>>>({});

	const text = createPageText(attendanceText);
	const attendanceView = getAttendanceViewState();
	const leaveApproval = getLeaveApprovalState();
	const isMobile = new IsMobile();

	async function loadAdminTab(tab: AdminTab): Promise<void> {
		if (tab === 'approvals' && LeaveApprovalView) return;
		if (tab === 'leaveManagement' && LeaveManagementView) return;
		if (tab === 'handWritten' && HandWrittenView) return;
		if (adminTabLoading[tab]) return;
		adminTabLoading = { ...adminTabLoading, [tab]: true };
		adminTabError = { ...adminTabError, [tab]: '' };
		try {
			if (tab === 'approvals') {
				LeaveApprovalView = (await import('./approval/leave-approval-view.svelte')).default;
			} else if (tab === 'leaveManagement') {
				LeaveManagementView = (await import('./management/leave-management-view.svelte')).default;
			} else {
				HandWrittenView = (await import('./hand-written/hand-written-view.svelte')).default;
			}
		} catch (error) {
			const fallback =
				tab === 'approvals'
					? text.approval.loadFailed
					: tab === 'leaveManagement'
						? text.management.loadFailed
						: text.handWritten.loadFailed;
			adminTabError = {
				...adminTabError,
				[tab]: error instanceof Error && error.message ? error.message : fallback
			};
		} finally {
			adminTabLoading = { ...adminTabLoading, [tab]: false };
		}
	}

	$effect(() => {
		const selected = attendanceView.selected;
		const isAdminTab = selected === 'approvals' || selected === 'leaveManagement' || selected === 'handWritten';
		if (!myAttendanceToday.summary?.isAdmin && isAdminTab) {
			attendanceView.select('status');
			return;
		}
		if (myAttendanceToday.summary?.isAdmin && isAdminTab) {
			void loadAdminTab(selected);
		}
	});
</script>

	<Tabs.Root
		bind:value={attendanceView.selected}
		class="min-h-0 min-w-0 flex-1 gap-3 max-sm:pb-[calc(var(--app-mobile-nav-bottom)+var(--app-mobile-nav-height)+0.75rem)]"
	>
    <nav class="flex items-center gap-2 md:hidden" aria-label={text.title}>
        <Button size="sm" disabled={!myAttendanceToday.summary} variant={attendanceView.selected === 'status' ? 'secondary' : 'ghost'} onclick={() => attendanceView.select('status')}><HistoryIcon class="size-4" />{text.navigation.status}</Button>
        <Button size="sm" disabled={!myAttendanceToday.summary} variant={attendanceView.selected === 'leaveHistory' ? 'secondary' : 'ghost'} onclick={() => attendanceView.select('leaveHistory')}><PalmTreeIcon class="size-4" />{text.navigation.mine}</Button>
        {#if myAttendanceToday.summary?.isAdmin}
            <DropdownMenu.Root>
                <DropdownMenu.Trigger class="ml-auto inline-flex items-center gap-1 rounded-md px-3 py-2 text-sm">{text.navigation.management}<ChevronDownIcon class="size-3.5" /></DropdownMenu.Trigger>
                <DropdownMenu.Content align="end">
                    <DropdownMenu.Item onclick={() => attendanceView.select('approvals')}><InboxIcon class="size-4" />{text.approval.pendingNavigation}{#if leaveApproval.inbox}<Badge variant="secondary">{leaveApproval.inbox.pendingCount}</Badge>{/if}</DropdownMenu.Item>
                    <DropdownMenu.Item onclick={() => attendanceView.select('leaveManagement')}><UsersRoundIcon class="size-4" />{text.management.navigation}</DropdownMenu.Item>
                    <DropdownMenu.Item onclick={() => attendanceView.select('handWritten')}><EraserIcon class="size-4" />{text.handWritten.navigation}</DropdownMenu.Item>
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
		<Tabs.Content value="approvals" class="min-h-0 min-w-0">
			{#if attendanceView.selected === 'approvals'}
				{#if LeaveApprovalView}
					<LeaveApprovalView />
				{:else if adminTabError.approvals}
					<div class="flex flex-col items-start gap-2">
						<p role="alert" class="text-sm text-destructive">{adminTabError.approvals}</p>
						<Button variant="outline" size="sm" onclick={() => void loadAdminTab('approvals')}>{text.approval.refresh}</Button>
					</div>
				{:else}
					<AttendanceLoadingSkeleton />
				{/if}
			{/if}
		</Tabs.Content>
		<Tabs.Content value="leaveManagement" class="min-h-0 min-w-0">
			{#if attendanceView.selected === 'leaveManagement'}
				{#if LeaveManagementView}
					<LeaveManagementView />
				{:else if adminTabError.leaveManagement}
					<div class="flex flex-col items-start gap-2">
						<p role="alert" class="text-sm text-destructive">{adminTabError.leaveManagement}</p>
						<Button variant="outline" size="sm" onclick={() => void loadAdminTab('leaveManagement')}>{text.management.refresh}</Button>
					</div>
				{:else}
					<AttendanceLoadingSkeleton />
				{/if}
			{/if}
		</Tabs.Content>
		<Tabs.Content value="handWritten" class="min-h-0 min-w-0">
			{#if attendanceView.selected === 'handWritten'}
				{#if HandWrittenView}
					<HandWrittenView />
				{:else if adminTabError.handWritten}
					<div class="flex flex-col items-start gap-2">
						<p role="alert" class="text-sm text-destructive">{adminTabError.handWritten}</p>
						<Button variant="outline" size="sm" onclick={() => void loadAdminTab('handWritten')}>{text.handWritten.refresh}</Button>
					</div>
				{:else}
					<AttendanceLoadingSkeleton />
				{/if}
			{/if}
		</Tabs.Content>
	{/if}
{/if}
	</Tabs.Root>
