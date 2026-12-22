<script lang="ts">
	import TriangleAlertIcon from '@lucide/svelte/icons/triangle-alert';
	import PageNotice from '$lib/components/page-notice.svelte';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import { attendanceText } from '../text';
	import { formatWorkStatusDuration } from '../work-status/work-status-format';
	import { getWorkStatusState } from '../work-status/work-status-state.svelte';
	import { workStatusCompliance } from '../work-status/work-status-compliance';
	import DurationText from '../shared/duration-text.svelte';
	import WorkStandardCapacityBar from './work-standard-capacity-bar.svelte';
	import { calculateCalendarCapacitySeconds } from './work-standard-capacity';
	import { Skeleton } from '$lib/components/ui/skeleton';
	import UnknownProgress from '../shared/unknown-progress.svelte';
	import { eachDayOfMonth } from '../shared/attendance-date';
	import AttendancePending from '../attendance-pending.svelte';

	let { month }: { month: string } = $props();
	const text = createPageText(attendanceText);
	const workStatus = getWorkStatusState();
	const status = $derived(workStatus.payload?.personal);
	const actualSeconds = $derived(status?.actualSeconds ?? (status?.actualMinutes ?? 0) * 60);
	const provisionalSeconds = $derived(
		status?.provisionalSeconds ?? (status?.provisionalMinutes ?? 0) * 60
	);
	const totalMinutes = $derived(
		Math.max(0, Math.floor((actualSeconds + provisionalSeconds) / 60))
	);
	const calendarCapacitySeconds = $derived(
		status?.calendarCapacitySeconds ??
			calculateCalendarCapacitySeconds(status?.periodStart ?? '', status?.periodEnd ?? '')
	);
	const workingCapacitySeconds = $derived(
		status?.workingCapacitySeconds ?? calendarCapacitySeconds
	);
	const compliance = $derived(workStatusCompliance(status?.days ?? []));
	const monthDays = $derived(eachDayOfMonth(month));
	const isPending = $derived(!workStatus.payload && !workStatus.errorMessage);
	const durations = $derived([
		{ label: text.workStatus.nightDuration, minutes: status?.nightMinutes },
		{ label: text.workStatus.overtimeDuration, minutes: status?.overtimeMinutes },
		{ label: text.workStatus.shortfallDuration, minutes: status?.remainingMinutes }
	]);
</script>

<div class="mt-3 border-t pt-3" data-testid="personal-work-standard" aria-busy={workStatus.isLoading}>
	<div class="mb-2 flex items-center justify-between gap-2">
		<p class="text-[11px] font-medium">{text.workStatus.standard}</p>
		{#if status}
			<span class="text-xs font-medium">{text.workStatus[status.workMode]}</span>
		{:else if isPending}
			<Skeleton class="my-0.5 h-3 w-14" aria-hidden="true" />
		{/if}
	</div>

	{#if workStatus.errorMessage}
		<PageNotice icon={TriangleAlertIcon} title={workStatus.errorMessage} />
	{/if}
	{#if status || isPending}
		{#if isPending}<AttendancePending />{/if}
		<div class="mb-1">
			<p class="text-[10px] text-muted-foreground">{monthDays[0]}–{monthDays.at(-1)}</p>
			<div class="mt-1 tabular-nums">
				{#if status}
					<p class="whitespace-nowrap" data-testid="work-standard-total-row">
						<span class="text-base font-semibold" data-testid="work-standard-total">
							{formatWorkStatusDuration(totalMinutes, text)}
						</span>
					</p>
				{:else}
					<div class="flex h-6 items-center" aria-hidden="true"><Skeleton class="h-4 w-24" /></div>
				{/if}
			</div>
		</div>

		{#if status}
			<WorkStandardCapacityBar
				actualMinutes={status.actualMinutes}
				provisionalMinutes={status.provisionalMinutes}
				targetMinutes={status.targetMinutes}
				{actualSeconds}
				{provisionalSeconds}
				{workingCapacitySeconds}
				{calendarCapacitySeconds}
				referenceDailyMinutes={status.referenceDailyMinutes}
				hasBaseline={status.hasBaseline}
			/>
		{:else}
			<div class="pt-5"><UnknownProgress /></div>
		{/if}
		<div class="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-[10px] text-muted-foreground">
			<span><i class="mr-1 inline-block size-2 rounded-full bg-yellow-400"></i>{text.workStatus.actual}</span>
		</div>

		{#if isPending || status?.hasBaseline}
			<div class="mt-3 grid gap-1 border-t pt-2 text-[11px]">
				{#each durations as duration (duration.label)}
					<div class="flex items-baseline justify-between gap-2">
						<span class="whitespace-nowrap text-muted-foreground">{duration.label}</span>
						{#if duration.minutes === undefined}<Skeleton class="h-2.5 w-14" aria-hidden="true" />{:else}<DurationText minutes={duration.minutes} showZero size="inherit" tone="default" />{/if}
					</div>
				{/each}
				{#each compliance as entry (entry.kind)}
					<div class="flex items-baseline justify-between gap-2" data-testid="work-standard-compliance-{entry.kind}">
						<span class="whitespace-nowrap text-muted-foreground">{text.workStatus[entry.kind]}</span>
						<span class="tabular-nums font-medium text-destructive">
							{text.workStatus.complianceDayCountTemplate.replace('{count}', String(entry.dayCount))}
						</span>
					</div>
				{/each}
			</div>
		{/if}
	{/if}
</div>
