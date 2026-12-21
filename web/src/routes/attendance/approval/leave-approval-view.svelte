<script lang="ts">
	import TriangleAlertIcon from '@lucide/svelte/icons/triangle-alert';
	import PageNotice from '$lib/components/page-notice.svelte';
	import RefreshButton from '$lib/components/refresh-button.svelte';
	import * as Empty from '$lib/components/ui/empty';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import { attendanceText } from '../text';
	import LeaveApprovalCard from './leave-approval-card.svelte';
	import { getLeaveApprovalState } from './leave-approval-state.svelte';
	import AttendancePending from '../attendance-pending.svelte';
	import { Skeleton } from '$lib/components/ui/skeleton';
	import UnknownPerson from '../shared/unknown-person.svelte';

	const text = createPageText(attendanceText);
	const approval = getLeaveApprovalState();
</script>

<section class="min-h-0 w-full max-w-6xl space-y-5" data-testid="leave-approval-view">
	<header class="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3">
		<div>
			<h1 class="text-2xl font-semibold tracking-tight">{text.approval.title}</h1>
			<p class="mt-1 text-sm text-muted-foreground">{text.approval.description}</p>
		</div>
		<RefreshButton variant="outline" size="sm" showsLabel label={text.approval.refresh} refresh={() => approval.load()} disabled={approval.isLoading} />
	</header>

	{#if approval.errorMessage}
		<PageNotice icon={TriangleAlertIcon} title={approval.errorMessage} />
	{/if}
	{#if approval.mutationErrorMessage}
		<p class="rounded-md border border-destructive/40 bg-destructive/5 p-3 text-sm text-destructive">
			{approval.mutationErrorMessage}
		</p>
	{/if}

	{#if !approval.errorMessage || approval.inbox}<div class="divide-y rounded-lg border px-4" aria-busy={approval.isLoading}>
		{#if !approval.inbox}
			<AttendancePending />
			<div class="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-start gap-x-4 gap-y-3 py-4 sm:grid-cols-[11rem_minmax(0,1fr)_auto]" aria-hidden="true">
				<UnknownPerson class="col-span-2 sm:col-span-1" />
				<div class="grid min-w-0 gap-1.5">
					<Skeleton class="my-0.75 h-3.5 w-24" />
					<div class="flex items-center gap-2"><Skeleton class="h-5 w-12" /><Skeleton class="my-0.5 h-3 w-6" /><Skeleton class="my-0.75 h-3.5 w-5" /></div>
				</div>
			</div>
		{:else if approval.inbox.pending.length === 0}
			{#if !approval.errorMessage}
				<Empty.Root>
					<Empty.Header><Empty.Title>{text.approval.pendingEmpty}</Empty.Title></Empty.Header>
				</Empty.Root>
			{/if}
		{:else}
			{#each approval.inbox.pending as request (request.id)}
				<LeaveApprovalCard {request} text={text.approval} />
			{/each}
		{/if}
	</div>{/if}
</section>
