<script lang="ts">
	import { cn } from '$lib/utils';
	import { onMount, tick, untrack } from 'svelte';
	import type { CalendarVisibleDateRange } from './calendar-visible-event-range';
	import CalendarDayCell from './calendar-day-cell.svelte';
	import CalendarEventChip from './calendar-event-chip.svelte';
	import {
		addCalendarGridDays,
		calendarGridDateFromKey,
		calendarGridDateKey,
		calendarGridMonthAnchorWeekStart,
		calendarGridWeeks,
		isSameCalendarGridDay,
		startOfCalendarGridMonth,
		type CalendarGridWeek
	} from './calendar-grid-dates';
	import { defaultCalendarEventColor } from './calendar-grid-events';
	import { calendarGridWeekLayout, type CalendarGridEvent, type CalendarGridWeekLayout } from './calendar-grid-layout';
	import {
		calendarMonthDayRowCountForHeight,
		calendarMonthDayRows,
		calendarMonthEventLaneHeightPixels,
		calendarMonthEventRowGapPixels,
		calendarMonthVisibleLaneCount,
		calendarMonthVisibleSpans,
		calendarMonthVisibleWeekCountForHeight
	} from './calendar-month-day-rows';
	import {
		dominantVisibleMonth,
		measureVisibleWeekElementOverlaps,
		measureVisibleWeekElements,
		type VisibleMonthWeeksMeasurement
	} from './calendar-month-visible-weeks';

	type CalendarMonthViewProps = {
		visibleDate: Date;
		selectedDateKey: string;
		selectedEventID: string;
		events: CalendarGridEvent[];
		localeCode: string;
		moreEventsText: string;
		draftPreviewTitle: string;
		selectDay: (day: Date) => void;
		openDay: (day: Date) => void;
		addEventOnDay: (day: Date) => void;
		addEventOnRange: (startDateKey: string, endDateKey: string) => void;
		openEvent: (event: CalendarGridEvent, originElement: HTMLElement) => void;
		visibleMonthChanged: (month: Date) => void;
		visibleRangeChanged?: (range: CalendarVisibleDateRange) => void;
	};

	let {
		visibleDate,
		selectedDateKey,
		selectedEventID,
		events,
		localeCode,
		moreEventsText,
		draftPreviewTitle,
		selectDay,
		openDay,
		addEventOnDay,
		addEventOnRange,
		openEvent,
		visibleMonthChanged,
		visibleRangeChanged = () => {}
	}: CalendarMonthViewProps = $props();

	const weeksBeforeVisibleDate = 26;
	const weeksAfterVisibleDate = 26;
	const windowBufferWeeks = 26;
	const maximumRetainedWeeks = 104;
	const scrollOverlayHideDelayMilliseconds = 700;
	const windowExtendMarginPixels = 900;
	const windowExtendImmediateMarginPixels = 160;
	const windowExtendIdleDelayMilliseconds = 450;
	const windowTrimIdleDelayMilliseconds = 650;
	const longPressMilliseconds = 450;
	const rangeDragThresholdPixels = 6;

	let scrollElement = $state<HTMLElement | null>(null);
	let scrollViewportHeight = $state(0);
	let anchorWeekStartKey = $state('');
	let activeMonth = $state(untrack(() => startOfCalendarGridMonth(visibleDate)));
	let isScrollOverlayVisible = $state(false);
	let isScrollingToWeek = false;
	let selfReportedMonthKey = '';
	let scrollFrame: number | null = null;
	let extendReleaseFrame: number | null = null;
	let windowExtendTimer: number | null = null;
	let windowTrimTimer: number | null = null;
	let scrollOverlayTimer: number | null = null;
	let isExtendingWindow = false;
	let rangeStartDateKey = $state('');
	let rangeEndDateKey = $state('');
	let isRangeDragging = $state(false);
	let rangeStartPoint: { clientX: number; clientY: number } | null = null;
	let longPressTimer: number | null = null;
	let reportedVisibleRange = '';

	let windowAnchorDateKey = $state(untrack(() => calendarGridDateKey(startOfCalendarGridMonth(visibleDate))));
	let weeksBeforeAnchor = $state(weeksBeforeVisibleDate);
	let weeksAfterAnchor = $state(weeksAfterVisibleDate);

	const visibleWeekCount = $derived(calendarMonthVisibleWeekCountForHeight(scrollViewportHeight));
	const weekHeightPixels = $derived(scrollViewportHeight / visibleWeekCount);
	const maxDayRowCount = $derived(calendarMonthDayRowCountForHeight(weekHeightPixels));
	const weeks = $derived(calendarGridWeeks(calendarGridDateFromKey(windowAnchorDateKey), weeksBeforeAnchor, weeksAfterAnchor));
	const weekLayouts = $derived(
		new Map<string, CalendarGridWeekLayout>(weeks.map((week) => [week.startDateKey, calendarGridWeekLayout(week, events)]))
	);
	const weekDaysByStartKey = $derived(
		new Map<string, readonly Date[]>(weeks.map((week) => [week.startDateKey, week.days]))
	);
	const holidayDateKeys = $derived.by(() => {
		const keys = new Set<string>();
		for (const event of events) {
			if (!event.readOnly) continue;
			let cursor = new Date(event.start.getFullYear(), event.start.getMonth(), event.start.getDate());
			const endMs = event.end.getTime();
			while (cursor.getTime() < endMs) {
				keys.add(calendarGridDateKey(cursor));
				cursor = addCalendarGridDays(cursor, 1);
			}
		}
		return keys;
	});
	const weekdayLabels = $derived(
		Array.from({ length: 7 }, (_, weekdayIndex) =>
			new Date(2026, 2, 1 + weekdayIndex).toLocaleDateString(localeCode, { weekday: 'short' })
		)
	);
	const monthLabelFormatter = $derived(new Intl.DateTimeFormat(localeCode, { year: 'numeric', month: 'long' }));
	const timeFormatter = $derived(new Intl.DateTimeFormat(localeCode, { hour: 'numeric', minute: '2-digit' }));
	const today = new Date();
	const draftEventPreview = $derived<CalendarGridEvent>({
		id: 'calendar-draft-preview',
		title: draftPreviewTitle,
		start: today,
		end: today,
		isAllDay: true,
		participants: [],
		color: defaultCalendarEventColor
	});

	$effect(() => {
		const requestedDate = visibleDate;
		const requestedDateKey = calendarGridDateKey(requestedDate);
		untrack(() => {
			if (requestedDateKey === selfReportedMonthKey) return;
			const requestedMonth = startOfCalendarGridMonth(requestedDate);
			const requestedMonthKey = calendarGridDateKey(requestedMonth);
			const visibleWeekStartKey = calendarGridDateKey(calendarGridMonthAnchorWeekStart(requestedDate));
			activeMonth = requestedMonth;
			if (visibleWeekStartKey === anchorWeekStartKey) return;
			anchorWeekStartKey = visibleWeekStartKey;
			if (!weeks.some((week) => week.startDateKey === visibleWeekStartKey)) {
				windowAnchorDateKey = requestedMonthKey;
				weeksBeforeAnchor = weeksBeforeVisibleDate;
				weeksAfterAnchor = weeksAfterVisibleDate;
			}
			scrollWeekIntoView(visibleWeekStartKey);
		});
	});

	$effect(() => {
		return () => {
			if (scrollFrame !== null) cancelAnimationFrame(scrollFrame);
			if (extendReleaseFrame !== null) {
				cancelAnimationFrame(extendReleaseFrame);
				extendReleaseFrame = null;
				isScrollingToWeek = false;
			}
			if (windowExtendTimer !== null) {
				clearTimeout(windowExtendTimer);
				windowExtendTimer = null;
			}
			if (windowTrimTimer !== null) {
				clearTimeout(windowTrimTimer);
				windowTrimTimer = null;
			}
			if (scrollOverlayTimer !== null) clearTimeout(scrollOverlayTimer);
			if (longPressTimer !== null) clearTimeout(longPressTimer);
		};
	});

	$effect(() => {
		if (weekHeightPixels <= 0) return;
		untrack(() => {
			if (anchorWeekStartKey) scrollWeekIntoView(anchorWeekStartKey);
		});
	});

	onMount(() => {
		const observer = new ResizeObserver(() => reportVisibleRange());
		if (scrollElement) observer.observe(scrollElement);
		return () => observer.disconnect();
	});

	function emitVisibleRange(measurement: VisibleMonthWeeksMeasurement): void {
		const { firstVisibleKey: first, lastVisibleKey: last } = measurement;
		if (!first || !last || `${first}|${last}` === reportedVisibleRange) return;
		reportedVisibleRange = `${first}|${last}`;
		visibleRangeChanged({ start: calendarGridDateFromKey(first), end: addCalendarGridDays(calendarGridDateFromKey(last), 7) });
	}

	function reportVisibleRange(): void {
		if (!scrollElement) return;
		emitVisibleRange(measureVisibleWeekElements(scrollElement));
	}

	function cancelScheduledWindowExtend(): void {
		if (windowExtendTimer !== null) {
			clearTimeout(windowExtendTimer);
			windowExtendTimer = null;
		}
		if (windowTrimTimer !== null) {
			clearTimeout(windowTrimTimer);
			windowTrimTimer = null;
		}
	}

	function scrollWeekIntoView(weekStartKey: string, attempt = 0): void {
		cancelScheduledWindowExtend();
		requestAnimationFrame(() => {
			const weekElement = scrollElement?.querySelector<HTMLElement>(`[data-week-start="${weekStartKey}"]`);
			if (!weekElement || !scrollElement) {
				if (attempt < 10) scrollWeekIntoView(weekStartKey, attempt + 1);
				return;
			}
			isScrollingToWeek = true;
			scrollElement.scrollTop += weekElement.getBoundingClientRect().top - scrollElement.getBoundingClientRect().top;
			requestAnimationFrame(() => {
				isScrollingToWeek = false;
				reportVisibleRange();
			});
		});
	}

	function stopScrollAnimation(element: HTMLElement): void {
		element.scrollTo({ top: element.scrollTop, behavior: 'instant' });
	}

	function scheduleWindowExtend(): void {
		if (!scrollElement || isExtendingWindow || isScrollingToWeek) return;
		const distanceToTop = scrollElement.scrollTop;
		const distanceToBottom = scrollElement.scrollHeight - scrollElement.scrollTop - scrollElement.clientHeight;
		cancelScheduledWindowExtend();
		if (distanceToBottom <= windowExtendMarginPixels) {
			weeksAfterAnchor += weeksAfterVisibleDate;
		}
		if (distanceToTop <= windowExtendImmediateMarginPixels) {
			void prependWeeksAtTop(true);
			return;
		}
		if (distanceToTop <= windowExtendMarginPixels) {
			windowExtendTimer = window.setTimeout(() => {
				windowExtendTimer = null;
				void prependWeeksAtTop(false);
			}, windowExtendIdleDelayMilliseconds);
		}
		if (weeks.length > maximumRetainedWeeks) {
			windowTrimTimer = window.setTimeout(() => {
				windowTrimTimer = null;
				void trimWindowWhenIdle();
			}, windowTrimIdleDelayMilliseconds);
		}
	}

	function handleScroll(): void {
		if (isScrollingToWeek || scrollFrame !== null) return;
		scrollFrame = requestAnimationFrame(() => {
			scrollFrame = null;
			updateVisibleWeek();
			scheduleWindowExtend();
		});
	}

	async function adjustWindowPreservingReference(mutateWindow: () => void, stopMomentum: boolean): Promise<void> {
		if (!scrollElement || isExtendingWindow || isScrollingToWeek) return;
		const referenceKey = anchorWeekStartKey || weeks[0]?.startDateKey || '';
		if (!referenceKey) return;
		if (stopMomentum) stopScrollAnimation(scrollElement);
		const referenceElement = scrollElement.querySelector<HTMLElement>(`[data-week-start="${referenceKey}"]`);
		const referenceTopBefore = referenceElement ? referenceElement.getBoundingClientRect().top : null;
		isExtendingWindow = true;
		try {
			mutateWindow();
			await tick();
			if (scrollElement && referenceTopBefore !== null) {
				const referenceAfter = scrollElement.querySelector<HTMLElement>(`[data-week-start="${referenceKey}"]`);
				if (referenceAfter) {
					const delta = referenceAfter.getBoundingClientRect().top - referenceTopBefore;
					if (delta !== 0) {
						isScrollingToWeek = true;
						scrollElement.scrollTop += delta;
						await new Promise<void>((resolve) => {
							extendReleaseFrame = requestAnimationFrame(() => {
								extendReleaseFrame = null;
								isScrollingToWeek = false;
								resolve();
							});
						});
					}
				}
			}
		} finally {
			isExtendingWindow = false;
		}
	}

	async function prependWeeksAtTop(stopMomentum: boolean): Promise<void> {
		if (!scrollElement || scrollElement.scrollTop > windowExtendMarginPixels) return;
		await adjustWindowPreservingReference(() => {
			weeksBeforeAnchor += weeksBeforeVisibleDate;
		}, stopMomentum);
	}

	async function trimWindowWhenIdle(): Promise<void> {
		if (weeks.length <= maximumRetainedWeeks || !anchorWeekStartKey) return;
		const referenceKey = anchorWeekStartKey;
		await adjustWindowPreservingReference(() => {
			windowAnchorDateKey = referenceKey;
			weeksBeforeAnchor = windowBufferWeeks;
			weeksAfterAnchor = windowBufferWeeks;
		}, false);
	}

	function updateVisibleWeek(): void {
		if (!scrollElement) return;
		const measurement = measureVisibleWeekElements(scrollElement);
		emitVisibleRange(measurement);
		const { topWeekStartKey } = measurement;
		if (topWeekStartKey && topWeekStartKey !== anchorWeekStartKey) {
			anchorWeekStartKey = topWeekStartKey;
		}
		const month = dominantVisibleMonth(
			measureVisibleWeekElementOverlaps(scrollElement),
			weekDaysByStartKey,
			activeMonth
		);
		if (!month || calendarGridDateKey(month) === calendarGridDateKey(activeMonth)) return;
		activeMonth = month;
		showScrollOverlay();
		selfReportedMonthKey = calendarGridDateKey(month);
		visibleMonthChanged(month);
	}

	function showScrollOverlay(): void {
		isScrollOverlayVisible = true;
		if (scrollOverlayTimer !== null) clearTimeout(scrollOverlayTimer);
		scrollOverlayTimer = window.setTimeout(() => {
			scrollOverlayTimer = null;
			isScrollOverlayVisible = false;
		}, scrollOverlayHideDelayMilliseconds);
	}

	function laneSpacerHeightPixels(laneCount: number): number {
		return laneCount * calendarMonthEventLaneHeightPixels - calendarMonthEventRowGapPixels;
	}

	function isOutsideVisibleMonth(day: Date): boolean {
		return day.getMonth() !== activeMonth.getMonth() || day.getFullYear() !== activeMonth.getFullYear();
	}

	function isHoliday(day: Date): boolean {
		return holidayDateKeys.has(calendarGridDateKey(day));
	}

	function monthStartDayInWeek(week: CalendarGridWeek): Date | undefined {
		return week.days.find((day) => day.getDate() === 1);
	}

	function dateKeyFromPoint(clientX: number, clientY: number): string {
		const element = scrollElement?.ownerDocument.elementFromPoint(clientX, clientY);
		return element?.closest<HTMLElement>('[data-calendar-date]')?.dataset.calendarDate ?? '';
	}

	function handlePointerDown(pointerEvent: PointerEvent): void {
		if (pointerEvent.button !== 0 || !(pointerEvent.target instanceof Element)) return;
		if (pointerEvent.target.closest('button')) return;
		pointerEvent.preventDefault();
		const dateKey = dateKeyFromPoint(pointerEvent.clientX, pointerEvent.clientY);
		if (!dateKey) return;
		rangeStartDateKey = dateKey;
		rangeEndDateKey = dateKey;
		rangeStartPoint = { clientX: pointerEvent.clientX, clientY: pointerEvent.clientY };
		isRangeDragging = false;
		longPressTimer = window.setTimeout(() => {
			longPressTimer = null;
			if (isRangeDragging || !rangeStartDateKey) return;
			const pressedDateKey = rangeStartDateKey;
			clearRangeSelection();
			addEventOnDay(calendarGridDateFromKey(pressedDateKey));
		}, longPressMilliseconds);
	}

	function handlePointerMove(pointerEvent: PointerEvent): void {
		if (!rangeStartDateKey || !rangeStartPoint) return;
		const movedDistance =
			Math.abs(pointerEvent.clientX - rangeStartPoint.clientX) + Math.abs(pointerEvent.clientY - rangeStartPoint.clientY);
		if (!isRangeDragging && movedDistance < rangeDragThresholdPixels) return;
		isRangeDragging = true;
		cancelLongPress();
		const dateKey = dateKeyFromPoint(pointerEvent.clientX, pointerEvent.clientY);
		if (dateKey) rangeEndDateKey = dateKey;
	}

	function handlePointerUp(): void {
		cancelLongPress();
		if (!isRangeDragging || !rangeStartDateKey || !rangeEndDateKey) {
			clearRangeSelection();
			return;
		}
		const [startDateKey, endDateKey] = [rangeStartDateKey, rangeEndDateKey].sort();
		clearRangeSelection();
		addEventOnRange(startDateKey, endDateKey);
	}

	function cancelLongPress(): void {
		if (longPressTimer === null) return;
		clearTimeout(longPressTimer);
		longPressTimer = null;
	}

	function clearRangeSelection(): void {
		cancelLongPress();
		rangeStartDateKey = '';
		rangeEndDateKey = '';
		rangeStartPoint = null;
		isRangeDragging = false;
	}

	function draftRangeForWeek(week: CalendarGridWeek): { startColumn: number; columnCount: number } | null {
		if (!isRangeDragging || !rangeStartDateKey || !rangeEndDateKey) return null;
		const [startDateKey, endDateKey] = [rangeStartDateKey, rangeEndDateKey].sort();
		const columnKeys = week.days.map((day) => calendarGridDateKey(day));
		const startColumn = columnKeys.findIndex((dateKey) => dateKey >= startDateKey && dateKey <= endDateKey);
		if (startColumn < 0) return null;
		const lastColumn = columnKeys.reduce(
			(latest, dateKey, columnIndex) => (dateKey >= startDateKey && dateKey <= endDateKey ? columnIndex : latest),
			startColumn
		);
		return { startColumn, columnCount: lastColumn - startColumn + 1 };
	}
</script>

<div class="relative flex min-h-0 flex-1 flex-col">
	<div class="border-border/50 text-muted-foreground grid grid-cols-7 border-b text-xs font-medium">
		{#each weekdayLabels as weekdayLabel, weekdayIndex (weekdayLabel)}
			<div class={cn('px-2 py-1.5', (weekdayIndex === 0 || weekdayIndex === 6) && 'text-destructive')}>
				{weekdayLabel}
			</div>
		{/each}
	</div>
	<div
		bind:this={scrollElement}
		bind:clientHeight={scrollViewportHeight}
		style={weekHeightPixels > 0 ? `--calendar-week-height: ${weekHeightPixels}px` : undefined}
		role="grid"
		tabindex="-1"
		aria-label={monthLabelFormatter.format(visibleDate)}
		onscroll={handleScroll}
		onpointerdown={handlePointerDown}
		onpointermove={handlePointerMove}
		onpointerup={handlePointerUp}
		onpointercancel={clearRangeSelection}
		onpointerleave={clearRangeSelection} class="no-scrollbar relative min-h-0 flex-1 snap-y snap-proximity overflow-y-auto overscroll-contain select-none">
		{#each weeks as week (week.startDateKey)}
			{@const layout = weekLayouts.get(week.startDateKey) ?? { spans: [], timedEntries: [], laneCount: 0 }}
			{@const monthStartDay = monthStartDayInWeek(week)}
			<div data-week-start={week.startDateKey} class="relative grid snap-start grid-cols-7">
				{#if monthStartDay}
					<div
						aria-hidden="true"
						class={cn(
							'text-foreground/75 pointer-events-none absolute top-1.5 left-6 z-10 text-[22px] leading-none font-extrabold tabular-nums transition-opacity duration-200 motion-reduce:transition-none',
							isScrollOverlayVisible ? 'opacity-100' : 'opacity-0'
						)}
						style="text-shadow: 0 4px 16px var(--color-background)"
					>
						{monthLabelFormatter.format(monthStartDay)}
					</div>
				{/if}
				{#each week.days as day, dayIndex (day.getTime())}
					{@const dayRows = calendarMonthDayRows(layout, dayIndex, maxDayRowCount)}
					<CalendarDayCell
						{day}
						dayLabel={String(day.getDate())}
						isToday={isSameCalendarGridDay(day, today)}
						isOutsideMonth={isOutsideVisibleMonth(day)}
						isSelected={selectedDateKey === calendarGridDateKey(day)}
						isHoliday={isHoliday(day)}
						addEventOnDay={(selectedDay) => addEventOnDay(selectedDay)}
						selectDay={(selectedDay) => selectDay(selectedDay)}
					>
						<div class="flex min-h-0 flex-col gap-px">
							{#if dayRows.spanLaneCount > 0}
								<div class="shrink-0" style={`height: ${laneSpacerHeightPixels(dayRows.spanLaneCount)}px`}></div>
							{/if}
							{#each dayRows.visibleTimedEntries as entry (entry.event.id)}
								<CalendarEventChip
									event={entry.event}
									timeLabel={entry.event.isAllDay ? '' : timeFormatter.format(entry.event.start)}
									isSelected={selectedEventID === entry.event.id}
									placeholder={draftPreviewTitle}
									class="h-[18px] shrink-0"
									{openEvent}
								/>
							{/each}
							{#if dayRows.hiddenCount > 0}
								<button
									type="button"
									class="text-muted-foreground hover:text-foreground h-[18px] shrink-0 px-1.5 text-left text-xs"
									onclick={() => openDay(day)}
								>
									{moreEventsText.replace('{count}', String(dayRows.hiddenCount))}
								</button>
							{/if}
						</div>
					</CalendarDayCell>
				{/each}
				{#if draftRangeForWeek(week)}
					{@const draftRange = draftRangeForWeek(week)}
					<div class="pointer-events-none absolute inset-x-0 top-8 grid grid-cols-7">
						<div
							class="px-1.5"
							style={`grid-column: ${(draftRange?.startColumn ?? 0) + 1} / span ${draftRange?.columnCount ?? 1}; grid-row: 1; margin-top: ${calendarMonthVisibleLaneCount(layout, maxDayRowCount) * calendarMonthEventLaneHeightPixels}px`}
						>
							<CalendarEventChip event={draftEventPreview} isSelected class="h-[18px] shrink-0" openEvent={() => {}} />
						</div>
					</div>
				{/if}
				<div class="pointer-events-none absolute inset-x-0 top-8 grid grid-cols-7">
					{#each calendarMonthVisibleSpans(layout, maxDayRowCount) as span (span.event.id)}
						<div
							class="pointer-events-auto px-1.5"
							style={`grid-column: ${span.startColumn + 1} / span ${span.columnCount}; grid-row: 1; margin-top: ${span.lane * calendarMonthEventLaneHeightPixels}px`}
						>
							<CalendarEventChip
								event={span.event}
								isSelected={selectedEventID === span.event.id}
								placeholder={draftPreviewTitle}
								continuesBefore={span.continuesBefore}
								continuesAfter={span.continuesAfter}
								class="h-[18px] shrink-0"
								{openEvent}
							/>
						</div>
					{/each}
				</div>
			</div>
		{/each}
	</div>
</div>
