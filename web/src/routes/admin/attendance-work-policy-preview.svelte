<script lang="ts">
	import * as Card from '$lib/components/ui/card';
	import { Skeleton } from '$lib/components/ui/skeleton';
	import type { AdminPageText, AttendanceWorkPolicyRevision } from './admin-types';
	import { attendanceMonthlyTargetMinutes } from './attendance-work-policy-model';

	type Props = {
		revision: AttendanceWorkPolicyRevision | null;
		text: AdminPageText;
		currentMonth: string;
		holidayDates: string[] | null | undefined;
	};

	let { revision, text, currentMonth, holidayDates }: Props = $props();

	function hours(minutes: number): string {
		if (minutes <= 0) return text.workSettings.noBaseline;
		const hourValue = Math.floor(minutes / 60);
		const minuteValue = minutes % 60;
		return minuteValue === 0
			? `${hourValue}${text.workSettings.hourUnit}`
			: `${hourValue}${text.workSettings.hourUnit} ${minuteValue}${text.workSettings.minuteUnit}`;
	}

	const modeLabel = $derived(revision ? text.workSettings[revision.workMode] : '');
	const dailyTarget = $derived(revision ? dailyTargetOf(revision) : '');
	const weeklyTarget = $derived(revision ? hours(revision.weeklyTargetMinutes) : '');
	const monthlyTarget = $derived(
		revision && holidayDates ? hours(attendanceMonthlyTargetMinutes(revision, currentMonth, holidayDates)) : ''
	);
	const nightHours = $derived(revision ? `${revision.nightStartTime}–${revision.nightEndTime}` : '');

	function dailyTargetOf(shown: AttendanceWorkPolicyRevision): string {
		return shown.workMode === 'autonomous' ? text.workSettings.noBaseline : hours(shown.dailyTargetMinutes);
	}
</script>

{#snippet shownValue(value: string)}
	{#if value}<strong>{value}</strong>{:else}<Skeleton aria-hidden="true" class="h-3.5 w-16" />{/if}
{/snippet}

<Card.Root class="h-fit @5xl:sticky @5xl:top-5">
	<Card.Header>
		<Card.Title>{text.workSettings.preview}</Card.Title>
		<Card.Description>{text.workSettings.previewDescription}</Card.Description>
	</Card.Header>
	<Card.Content class="space-y-4">
		<div class="grid gap-4 text-sm">
			<div class="flex items-center justify-between border-b pb-3">
				<span class="text-muted-foreground">{text.workSettings.workMode}</span>
				{@render shownValue(modeLabel)}
			</div>
			<div class="flex items-center justify-between border-b pb-3">
				<span class="text-muted-foreground">{text.workSettings.dailyTarget}</span>
				{@render shownValue(dailyTarget)}
			</div>
			<div class="flex items-center justify-between border-b pb-3">
				<span class="text-muted-foreground">{text.workSettings.weeklyTargetPreview}</span>
				{@render shownValue(weeklyTarget)}
			</div>
			{#if holidayDates !== null}
				<div class="flex items-center justify-between border-b pb-3">
					<span class="text-muted-foreground">{text.workSettings.monthlyTarget}</span>
					{@render shownValue(monthlyTarget)}
				</div>
			{/if}
			{#if revision?.workMode === 'flexible' && revision.coreTimeEnabled}
				<div class="flex items-center justify-between border-b pb-3">
					<span class="text-muted-foreground">{text.workSettings.coreTime}</span>
					<strong>{revision.coreStartTime}–{revision.coreEndTime}</strong>
				</div>
			{/if}
			<div class="flex items-center justify-between">
				<span class="text-muted-foreground">{text.workSettings.nightHours}</span>
				{@render shownValue(nightHours)}
			</div>
		</div>
	</Card.Content>
</Card.Root>
