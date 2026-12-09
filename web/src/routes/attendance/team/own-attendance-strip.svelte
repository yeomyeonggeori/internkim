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
	import OwnAttendanceCardFrame from './own-attendance-card-frame.svelte';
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

{#snippet workedTime()}
	<span class="text-2xl leading-none font-semibold"><DurationText minutes={workedMinutes} size="inherit" tone="default" /></span>
	<span class="text-muted-foreground block pt-1 text-xs">{text.workTime}</span>
{/snippet}

{#snippet progress(className: string)}
	{#if day}<TeamStatusDayProgress {day} class={className} />{/if}
{/snippet}

{#snippet shiftRows()}
	{#each shifts as shift (shift.id)}
		<dt class="flex min-w-0 items-center gap-2"><ColorMarker color={locationColorOf(shift)} /><span class="truncate">{shift.locationName || text.location}</span></dt>
		<dd class="text-muted-foreground">{@render shiftRange(shift)}</dd>
		<dd class="text-right">{formatHoursMinutes(shiftMinutes(shift, now), text)}</dd>
	{/each}
{/snippet}

{#if shifts.length}
	<OwnAttendanceCardFrame {identity} {workedTime} {progress} shifts={shiftRows} {action} />
{:else}
	<Card.Content class="py-3 sm:py-4">
		<div class="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3">
			{@render identity()}
			<div class="order-3 col-span-2 mt-3 sm:order-none sm:col-span-1 sm:mt-0">{@render action()}</div>
			{#if day}<div class="order-2 col-span-2 mt-3 sm:order-3"><TeamStatusDayProgress {day} class={barClass} /></div>{/if}
		</div>
	</Card.Content>
{/if}
