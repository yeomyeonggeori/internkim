<script lang="ts">
	import type { Snippet } from 'svelte';
	import { myAttendanceToday } from '$lib/attendance/my-attendance-today.svelte';
	import ColorMarker from '$lib/components/color-marker.svelte';
	import ColoredOutlineBadge from '$lib/components/colored-outline-badge.svelte';
	import PersonAvatar from '$lib/components/person-avatar.svelte';
	import { formatDisplayTime } from '$lib/components/time-text';
	import * as Card from '$lib/components/ui/card';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import { displayPersonName } from '$lib/person-name.svelte';
	import { minutesWorkedSinceFirstShiftBegan, shiftMinutes } from '../shared/attendance-day-events';
	import { formatHoursMinutes } from '../shared/attendance-format';
	import type { AttendanceWorkSegment } from '../shared/attendance-work-segments';
	import DurationText from '../shared/duration-text.svelte';
	import LocationLabel from '../shared/location-label.svelte';
	import { attendanceText } from '../text';
	import TeamStatusDayProgress from './team-status-day-progress.svelte';
	import type { TeamStatusPersonDay } from './team-status-table-model';

	let {
		name,
		email,
		status,
		statusLabel,
		location,
		day,
		now,
		onclick,
		action
	}: {
		name: string;
		email: string;
		status: string;
		statusLabel: string;
		location: string | null;
		day?: TeamStatusPersonDay;
		now: Date;
		onclick: () => void;
		action: Snippet;
	} = $props();

	const text = createPageText(attendanceText);
	const barClass = 'h-3 max-sm:h-1.5';
	const shifts = $derived(myAttendanceToday.day.segments);
	const workedMinutes = $derived(minutesWorkedSinceFirstShiftBegan(myAttendanceToday.day, now));
	const workLocation = $derived(status === 'working' ? location : null);

	function locationColorOf(shift: AttendanceWorkSegment): string | undefined {
		return myAttendanceToday.locations.find((candidate) => candidate.id === shift.locationID || candidate.name === shift.locationName)?.color;
	}

	function beganBeforeToday(shift: AttendanceWorkSegment): boolean {
		return shift.clockIn.localDate < shift.date;
	}
</script>

{#snippet identity()}
	<button type="button" class="flex min-w-0 items-center gap-3 text-left" {onclick}>
		<PersonAvatar {name} {email} class="size-9" />
		<span class="min-w-0">
			<span class="block truncate font-medium">{displayPersonName(name)}</span>
			<span class="mt-1 flex flex-wrap items-center gap-2">
				{#if workLocation}<LocationLabel name={workLocation} />{/if}
				{#if status === 'not_started'}<span class="text-muted-foreground text-xs">{statusLabel}</span>
				{:else}<ColoredOutlineBadge>{statusLabel}</ColoredOutlineBadge>{/if}
			</span>
		</span>
	</button>
{/snippet}

{#snippet shiftRange(shift: AttendanceWorkSegment)}
	<span class="inline-flex gap-1">
		{#if beganBeforeToday(shift)}<span class="text-muted-foreground/70">{text.yesterday}</span>{/if}
		<span>{formatDisplayTime(shift.clockIn.localTime)}</span>
		<span>–</span>
		{#if shift.endEvent}<span>{formatDisplayTime(shift.endEvent.localTime)}</span>{:else}<span class="text-muted-foreground/70">{text.untilNow}</span>{/if}
	</span>
{/snippet}

<Card.Content class="py-3 sm:py-4">
	{#if shifts.length}
		<div class="flex items-start justify-between gap-3">
			{@render identity()}
			<div class="shrink-0 text-right" data-testid="own-worked-time">
				<span class="text-2xl leading-none font-semibold"><DurationText minutes={workedMinutes} size="inherit" tone="default" /></span>
				<span class="text-muted-foreground block pt-1 text-xs">{text.workTime}</span>
			</div>
		</div>
		{#if day}<TeamStatusDayProgress {day} class="mt-3 {barClass}" />{/if}
		<div class="mt-3 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
			<dl class="grid grid-cols-[auto_auto_minmax(0,1fr)] items-center gap-x-4 gap-y-1.5 text-xs tabular-nums sm:grid-cols-[auto_auto_auto]" data-testid="own-shifts">
				{#each shifts as shift (shift.id)}
					<dt class="flex min-w-0 items-center gap-2"><ColorMarker color={locationColorOf(shift)} /><span class="truncate">{shift.locationName || text.location}</span></dt>
					<dd class="text-muted-foreground">{@render shiftRange(shift)}</dd>
					<dd class="text-right">{formatHoursMinutes(shiftMinutes(shift, now), text)}</dd>
				{/each}
			</dl>
			<div class="w-full sm:w-auto">{@render action()}</div>
		</div>
	{:else}
		<div class="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3">
			{@render identity()}
			<div class="order-3 col-span-2 mt-3 sm:order-none sm:col-span-1 sm:mt-0">{@render action()}</div>
			{#if day}<div class="order-2 col-span-2 mt-3 sm:order-3"><TeamStatusDayProgress {day} class={barClass} /></div>{/if}
		</div>
	{/if}
</Card.Content>
