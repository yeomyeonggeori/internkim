<script lang="ts">
	import type { Snippet } from 'svelte';
	import { myAttendanceToday } from '$lib/attendance/my-attendance-today.svelte';
	import ColorMarker from '$lib/components/color-marker.svelte';
	import ColoredOutlineBadge from '$lib/components/colored-outline-badge.svelte';
	import PersonAvatar from '$lib/components/person-avatar.svelte';
	import { formatDisplayTime } from '$lib/components/time-text';
	import * as Card from '$lib/components/ui/card';
	import { Skeleton } from '$lib/components/ui/skeleton';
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
		isPending,
		onclick,
		action,
		isCompact = false
	}: {
		name: string;
		email: string;
		status: string;
		statusLabel: string;
		location: string | null;
		day?: TeamStatusPersonDay;
		now: Date;
		isPending: boolean;
		onclick: () => void;
		action: Snippet;
		isCompact?: boolean;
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
	<button type="button" class="flex min-w-0 items-center gap-3 text-left" disabled={isPending} {onclick}>
		{#if email}<PersonAvatar {name} {email} class="size-9" />{:else}<Skeleton class="size-9 shrink-0 rounded-full" aria-hidden="true" />{/if}
		<span class="min-w-0">
			{#if email}
				<span class="block truncate font-medium">{displayPersonName(name)}</span>
			{:else}
				<span class="flex h-5 items-center" aria-hidden="true"><Skeleton class="h-3.5 w-16" /></span>
			{/if}
			{#if isPending}
				<span class="mt-1 flex items-center gap-2" aria-hidden="true"><Skeleton class="h-5 w-12" /><Skeleton class="h-5 w-14" /></span>
			{:else}
				<span class="mt-1 flex flex-wrap items-center gap-2">
					{#if workLocation}<LocationLabel name={workLocation} />{/if}
					{#if status === 'not_started'}<span class="text-muted-foreground text-xs">{statusLabel}</span>
					{:else}<ColoredOutlineBadge>{statusLabel}</ColoredOutlineBadge>{/if}
				</span>
			{/if}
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
	{#if isPending}
		<Skeleton class="my-0.75 ml-auto h-5 w-28" aria-hidden="true" />
	{:else}
		<span class="text-2xl leading-none font-semibold"><DurationText minutes={workedMinutes} size="inherit" tone="default" /></span>
	{/if}
	<span class="text-muted-foreground block pt-1 text-xs">{text.workTime}</span>
{/snippet}

{#snippet progress(className: string)}
	{#if day || isPending}<TeamStatusDayProgress {day} class={className} />{/if}
{/snippet}

{#snippet actionOnceKnown()}
	{#if isPending}<Skeleton class="h-9 w-full rounded-lg sm:h-8 sm:w-16" aria-hidden="true" />{:else}{@render action()}{/if}
{/snippet}

{#snippet shiftRows()}
	{#if isPending}
		<dt aria-hidden="true"><Skeleton class="my-0.5 h-3 w-14" /></dt>
		<dd aria-hidden="true"><Skeleton class="my-0.5 h-3 w-20" /></dd>
		<dd aria-hidden="true"><Skeleton class="my-0.5 ml-auto h-3 w-12" /></dd>
	{/if}
	{#each shifts as shift (shift.id)}
		<dt class="flex min-w-0 items-center gap-2"><ColorMarker color={locationColorOf(shift)} /><span class="truncate">{shift.locationName || text.location}</span></dt>
		<dd class="text-muted-foreground">{@render shiftRange(shift)}</dd>
		<dd class="text-right">{formatHoursMinutes(shiftMinutes(shift, now), text)}</dd>
	{/each}
{/snippet}

{#if isCompact}
	<Card.Content class="grid gap-3 px-0 py-0">
		<div class="flex items-center justify-between gap-3">
			{@render identity()}
			{#if isPending}
				<Skeleton class="h-5 w-20" aria-hidden="true" />
			{:else if shifts.length}
				<span class="text-lg leading-none font-semibold" aria-label={text.workTime}><DurationText minutes={workedMinutes} size="inherit" tone="default" /></span>
			{/if}
		</div>
		{@render progress(barClass)}
		{@render actionOnceKnown()}
	</Card.Content>
{:else if shifts.length || isPending}
	<OwnAttendanceCardFrame {identity} {workedTime} {progress} shifts={shiftRows} action={actionOnceKnown} />
{:else}
	<Card.Content class="py-3 sm:py-4">
		<div class="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3">
			{@render identity()}
			<div class="order-3 col-span-2 mt-3 sm:order-none sm:col-span-1 sm:mt-0">{@render action()}</div>
			{#if day}<div class="order-2 col-span-2 mt-3 sm:order-3"><TeamStatusDayProgress {day} class={barClass} /></div>{/if}
		</div>
	</Card.Content>
{/if}
