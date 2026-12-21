<script lang="ts">
	import { addLocalDays, localDateKey } from '$lib/local-day';
	import PersonAvatar from '$lib/components/person-avatar.svelte';
	import { displayPersonName } from '$lib/person-name.svelte';
	import { cn } from '$lib/utils';
	import { calendarParticipantKey } from '../embed/calendar-participants';
	import { isSameCalendarGridDay } from './calendar-grid-dates';
	import { calendarGridHolidayDateKeys } from './calendar-grid-events';
	import type { CalendarGridEvent } from './calendar-grid-layout';
	import { calendarGridEventsOnDay, calendarGridMonthWeeks, shiftedCalendarGridMonthDay } from './calendar-month-agenda-days';
	import type { CalendarVisibleDateRange } from './calendar-visible-event-range';
	import { monthSwipe, type MonthDirection } from './calendar-month-swipe';
	import { tick } from 'svelte';

	type CalendarMonthAgendaProps = {
		visibleDate: Date;
		events: CalendarGridEvent[];
		selectedEventID: string;
		localeCode: string;
		loading: boolean;
		allDayText: string;
		noEventsText: string;
		untitledText: string;
		selectDay: (day: Date) => void;
		addEventOnDay: (day: Date) => void;
		openEvent: (event: CalendarGridEvent, originElement: HTMLElement) => void;
		visibleRangeChanged: (range: CalendarVisibleDateRange) => void;
	};

	let {
		visibleDate,
		events,
		selectedEventID,
		localeCode,
		loading,
		allDayText,
		noEventsText,
		untitledText,
		selectDay,
		addEventOnDay,
		openEvent,
		visibleRangeChanged
	}: CalendarMonthAgendaProps = $props();

	const markerLimit = 3;
	const participantLimit = 3;
	const today = new Date();

	const weeks = $derived(calendarGridMonthWeeks(visibleDate));
	const previousMonthDay = $derived(shiftedCalendarGridMonthDay(visibleDate, -1));
	const nextMonthDay = $derived(shiftedCalendarGridMonthDay(visibleDate, 1));
	const previousMonthWeeks = $derived(calendarGridMonthWeeks(previousMonthDay));
	const nextMonthWeeks = $derived(calendarGridMonthWeeks(nextMonthDay));
	const weekdayLabels = $derived(
		Array.from({ length: 7 }, (_, weekdayIndex) =>
			new Date(2026, 2, 1 + weekdayIndex).toLocaleDateString(localeCode, { weekday: 'narrow' })
		)
	);
	const dayLabelFormatter = $derived(new Intl.DateTimeFormat(localeCode, { month: 'long', day: 'numeric', weekday: 'long' }));
	const holidayDateKeys = $derived(calendarGridHolidayDateKeys(events));
	const selectedDayEvents = $derived(calendarGridEventsOnDay(events, visibleDate));

	let isSwipeClick = false;

	$effect(() => {
		const lastWeek = weeks.at(-1);
		if (!lastWeek) return;
		visibleRangeChanged({ start: weeks[0].days[0], end: addLocalDays(lastWeek.days[0], 7) });
	});

	function isOutsideMonth(day: Date, monthDay: Date): boolean {
		return day.getMonth() !== monthDay.getMonth() || day.getFullYear() !== monthDay.getFullYear();
	}

	function isRedDate(day: Date): boolean {
		return day.getDay() === 0 || day.getDay() === 6 || holidayDateKeys.has(localDateKey(day));
	}

	function markerColors(dayEvents: CalendarGridEvent[]): string[] {
		return dayEvents
			.filter((event) => !event.isHoliday)
			.slice(0, markerLimit)
			.map((event) => event.color);
	}

	function clockLabel(date: Date): string {
		return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
	}

	async function shiftMonth(direction: MonthDirection): Promise<void> {
		selectDay(shiftedCalendarGridMonthDay(visibleDate, direction));
		await tick();
	}

	const swipeMonth = monthSwipe({ shift: shiftMonth, onSwipeStart: () => (isSwipeClick = true) });

	function selectDayUnlessSwiped(day: Date): void {
		if (isSwipeClick) {
			isSwipeClick = false;
			return;
		}
		selectDay(day);
	}
</script>

{#snippet monthWeeks(monthWeekRows: typeof weeks, selectedDay: Date)}
	{#each monthWeekRows as week (week.startDateKey)}
		<div role="row" class="grid grid-cols-7">
			{#each week.days as day (day.getTime())}
				{@const dayEvents = calendarGridEventsOnDay(events, day)}
				{@const isToday = isSameCalendarGridDay(day, today)}
				{@const isSelected = isSameCalendarGridDay(day, selectedDay)}
				{@const isRed = isRedDate(day)}
				<div role="gridcell" aria-selected={isSelected} data-calendar-date={localDateKey(day)}>
					<button
						type="button"
						aria-label={dayLabelFormatter.format(day)}
						aria-current={isToday ? 'date' : undefined}
						class="focus-visible:ring-ring/50 flex h-12 w-full flex-col items-center gap-1 pt-1 outline-none focus-visible:ring-2 focus-visible:ring-inset"
						onclick={() => selectDayUnlessSwiped(day)}
						ondblclick={() => addEventOnDay(day)}
					>
						<span
							class={cn(
								'flex size-7 items-center justify-center rounded-full text-sm tabular-nums',
								isOutsideMonth(day, selectedDay) && !isSelected && 'opacity-40',
								isRed && !isToday && 'text-destructive',
								isSelected && !isToday && 'bg-muted font-semibold',
								isToday && !isRed && 'bg-primary text-primary-foreground font-semibold',
								isToday && isRed && 'bg-destructive text-background font-semibold'
							)}
						>
							{day.getDate()}
						</span>
						<span class="flex h-1 items-center gap-[3px]" aria-hidden="true">
							{#each markerColors(dayEvents) as color, markerIndex (markerIndex)}
								<span class="size-1 rounded-full" style={`background: ${color}`}></span>
							{/each}
						</span>
					</button>
				</div>
			{/each}
		</div>
	{/each}
{/snippet}

{#snippet eventTime(event: CalendarGridEvent)}
	<span class="text-muted-foreground flex w-11 shrink-0 flex-col text-xs leading-4 tabular-nums">
		{#if event.isAllDay}
			{allDayText}
		{:else}
			<span class="text-foreground">{clockLabel(event.start)}</span>
			<span>{clockLabel(event.end)}</span>
		{/if}
	</span>
{/snippet}

{#snippet eventBody(event: CalendarGridEvent)}
	{@render eventTime(event)}
	<span class="w-[3px] shrink-0 self-stretch rounded-full bg-(--calendar-event-color)"></span>
	<span class={cn('min-w-0 flex-1 truncate text-sm font-medium', !event.title && 'text-muted-foreground')}>
		{event.title || untitledText}
	</span>
	{#if event.participants.length > 0}
		<span class="flex shrink-0 items-center -space-x-1">
			{#each event.participants.slice(0, participantLimit) as participant (calendarParticipantKey(participant))}
				<PersonAvatar
					name={displayPersonName(participant.name)}
					email={participant.email ?? ''}
					seed={calendarParticipantKey(participant)}
					class="ring-background size-5 ring-2"
				/>
			{/each}
			{#if event.participants.length > participantLimit}
				<span class="text-muted-foreground pl-2 text-xs tabular-nums">+{event.participants.length - participantLimit}</span>
			{/if}
		</span>
	{/if}
{/snippet}

<div class="flex flex-col">
	<div class="text-muted-foreground grid grid-cols-7 pt-1.5 text-center text-xs font-medium">
		{#each weekdayLabels as weekdayLabel, weekdayIndex (weekdayIndex)}
			<div class={cn('py-1', (weekdayIndex === 0 || weekdayIndex === 6) && 'text-destructive')}>{weekdayLabel}</div>
		{/each}
	</div>
	<div class="overflow-hidden">
		<div class="relative touch-pan-y select-none" {@attach swipeMonth} onpointerdowncapture={() => (isSwipeClick = false)}>
			<div class="absolute top-0 right-full w-full" aria-hidden="true" inert>
				{@render monthWeeks(previousMonthWeeks, previousMonthDay)}
			</div>
			<div
				role="grid"
				tabindex="-1"
				aria-label={visibleDate.toLocaleDateString(localeCode, { year: 'numeric', month: 'long' })}
				class="shrink-0 pb-1"
			>
				{@render monthWeeks(weeks, visibleDate)}
			</div>
			<div class="absolute top-0 left-full w-full" aria-hidden="true" inert>
				{@render monthWeeks(nextMonthWeeks, nextMonthDay)}
			</div>
		</div>
	</div>
	<section class="border-border/50 border-t" aria-label={dayLabelFormatter.format(visibleDate)}>
		<h2 class="px-4 pt-3 pb-1 text-sm font-semibold">{dayLabelFormatter.format(visibleDate)}</h2>
		<div class="pb-24">
			{#if selectedDayEvents.length === 0}
				{#if !loading}<p class="text-muted-foreground px-4 py-2 text-sm">{noEventsText}</p>{/if}
			{:else}
				<ul class="grid">
					{#each selectedDayEvents as event (event.id)}
						<li style={`--calendar-event-color: ${event.color}`}>
							{#if event.readOnly}
								<div class="flex min-h-12 items-center gap-3 px-4 py-2">{@render eventBody(event)}</div>
							{:else}
								<button
									type="button"
									data-calendar-event-id={event.id}
									data-selected={selectedEventID === event.id ? '' : undefined}
									class={cn(
										'hover:bg-muted/60 focus-visible:ring-ring/50 flex min-h-12 w-full items-center gap-3 px-4 py-2 text-left outline-none focus-visible:ring-2 focus-visible:ring-inset',
										selectedEventID === event.id && 'bg-muted'
									)}
									onclick={(clickEvent) => openEvent(event, clickEvent.currentTarget)}
								>
									{@render eventBody(event)}
								</button>
							{/if}
						</li>
					{/each}
				</ul>
			{/if}
		</div>
	</section>
</div>
