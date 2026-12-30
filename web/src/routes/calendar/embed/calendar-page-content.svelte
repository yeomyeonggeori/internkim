<script lang="ts">
	import { addLocalDays } from '$lib/local-day';
	import type { CalendarModelEvent as DayTaskEvent } from './calendar-event-model';
	import { ViewType } from '../calendar-view-type';
	import type { CalendarLocaleText } from '../text';
	import { calendarParticipantKey, type CalendarParticipant } from './calendar-participants';
	import {
		draftPopoverEndDate,
		draftPopoverStartDate,
		type DraftPopoverAnchor,
		type DraftPopoverState
	} from './calendar-draft-popover-state';
	import type { CalendarGridEvent } from '../grid/calendar-grid-layout';
	import type { MonthRangePreviewSegment } from './calendar-month-range-action';
	import CalendarPageDraftPopover from './calendar-page-draft-popover.svelte';
	import type { CalendarSearchResult } from './calendar-search';
	import CalendarStage from './calendar-stage.svelte';
	import CalendarToolbar from './calendar-toolbar.svelte';
	import type { TimelineRangePreviewSegment } from './calendar-timeline-preview';
	import PageBar from '$lib/components/page-bar.svelte';
	import PageNotice from '$lib/components/page-notice.svelte';
	import CalendarXIcon from '@lucide/svelte/icons/calendar-x';
	import { Button } from '$lib/components/ui/button';
	import * as Empty from '$lib/components/ui/empty';

	type CalendarOption = {
		id: string;
		name: string;
	};

	type CalendarPageContentProps = {
		showsGridFrame: boolean;
		activeMobileEditorEventID: string | null;
		calendarOptions: CalendarOption[];
		participantCandidates: CalendarParticipant[];
		currentMonthTitle: string;
		deletePopover: () => void;
		goToNext: () => void;
		goToPrevious: () => void;
		goToToday: () => void;
		isMobileTwoDayWeekView: boolean;
		loadErrorMessage: string;
		isLoading: boolean;
		isInitialLoading: boolean;
		localeCode: string;
		monthRangePreviewSegments: MonthRangePreviewSegment[];
		monthRangePreviewTitle: string;
		navigateToDateKey: (dateKey: string) => void;
		selectedMonthDateKey: string | null;
		visibleMonthChanged: (month: Date) => void;
		addEventOnDay: (dateKey: string) => void;
		addEventOnRange: (startDateKey: string, endDateKey: string) => void;
		addEventOnTimeRange: (start: Date, end: Date) => void;
		deleteEvent: (eventID: string) => void;
		openEvent: (eventID: string, anchor: DraftPopoverAnchor) => void;
		openSettings: () => void;
		popover: DraftPopoverState | null;
		participantFilterKey: string;
		selectParticipantFilter: (participantKey: string) => void;
		saveMovedEvent: (event: DayTaskEvent) => void | Promise<void>;
		savePopover: () => void;
		cancelPopover: () => void;
		selectDate: (dateKey: string) => void;
		selectedEventID: string | null;
		stageEvents: DayTaskEvent[];
		text: CalendarLocaleText;
		timelineRangePreviewSegments: TimelineRangePreviewSegment[];
		timelineRangePreviewTitle: string;
		toolbarDate: Date;
		toolbarView: ViewType;
		updatePopover: (changes: Partial<DraftPopoverState>) => void;
		changeCalendarView: (view: ViewType) => void;
		clearSelectedEvent: () => void;
		clearActiveMobileEditorEvent: (eventID: string) => void;
		stageElement?: HTMLElement | null;
	};

	let {
		showsGridFrame,
		activeMobileEditorEventID,
		calendarOptions,
		participantCandidates,
		cancelPopover,
		changeCalendarView,
		clearSelectedEvent,
		clearActiveMobileEditorEvent,
		currentMonthTitle,
		deletePopover,
		goToNext,
		goToPrevious,
		goToToday,
		isMobileTwoDayWeekView,
		loadErrorMessage,
		isLoading,
		isInitialLoading,
		localeCode,
		monthRangePreviewSegments,
		monthRangePreviewTitle,
		navigateToDateKey,
		selectedMonthDateKey,
		visibleMonthChanged,
		addEventOnDay,
		addEventOnRange,
		addEventOnTimeRange,
		deleteEvent,
		openEvent,
		openSettings,
		popover,
		participantFilterKey,
		selectParticipantFilter,
		saveMovedEvent,
		savePopover,
		selectDate,
		selectedEventID,
		stageEvents,
		text,
		timelineRangePreviewSegments,
		timelineRangePreviewTitle,
		toolbarDate,
		toolbarView,
		updatePopover,
		stageElement = $bindable<HTMLElement | null>(null)
	}: CalendarPageContentProps = $props();
	let hasVisibleEvents = $state(true);

	const participantFilterOptions = $derived([
		{ value: '', label: text.allParticipants, email: ''},
		...participantCandidates.map((participant) => ({
			value: calendarParticipantKey(participant),
			label: participant.name,
			email: participant.email ?? '',
		}))
	]);

	const editingEvent = $derived<Pick<CalendarGridEvent, 'id' | 'title' | 'start' | 'end' | 'isAllDay'> | null>(
		popover
			? {
					id: popover.eventID,
					title: popover.title,
					start: draftPopoverStartDate(popover),
					end: popover.allDay
						? addLocalDays(draftPopoverEndDate(popover), 1)
						: draftPopoverEndDate(popover),
					isAllDay: popover.allDay
				}
			: null
	);
</script>

<main class="calendar-page relative flex min-h-0 w-full flex-1 flex-col" aria-busy={isLoading}>
	{#if loadErrorMessage}<PageNotice icon={CalendarXIcon} title={loadErrorMessage} />{/if}
	<PageBar>
		<CalendarToolbar
			{currentMonthTitle}
			{toolbarDate}
			{toolbarView}
			{localeCode}
			{changeCalendarView}
			{goToPrevious}
			{goToToday}
			{goToNext}
			{navigateToDateKey}
			{openSettings}
			participantOptions={participantFilterOptions}
			{participantFilterKey}
			{selectParticipantFilter}
		/>
	</PageBar>
	{#if !isInitialLoading && !loadErrorMessage && participantFilterKey && !hasVisibleEvents}
		<Empty.Root data-testid="calendar-filter-empty" class="flex-none flex-row justify-between gap-3 rounded-none border-b border-border/50 px-3 py-2 text-left">
			<Empty.Header class="items-start"><Empty.Title class="text-sm">{text.noFilteredEvents}</Empty.Title></Empty.Header>
			<Empty.Content class="w-auto shrink-0"><Button size="sm" variant="ghost" onclick={() => selectParticipantFilter('')}>{text.clearFilter}</Button></Empty.Content>
		</Empty.Root>
	{/if}
	<CalendarStage
		{showsGridFrame}
		loading={isInitialLoading}
		onVisibleEventsChange={(hasEvents) => { hasVisibleEvents = hasEvents; }}
		showEmptyState={!loadErrorMessage}
		{activeMobileEditorEventID}
		{clearActiveMobileEditorEvent}
		{clearSelectedEvent}
		events={stageEvents}
		{participantCandidates}
		{localeCode}
		{isMobileTwoDayWeekView}
		{text}
		monthMoreText={{
			ariaLabel: text.monthMoreAriaLabel,
			button: text.monthMoreButton
		}}
		{toolbarView}
		{toolbarDate}
		selectedEventID={selectedEventID}
		{openEvent}
		{selectDate}
		{saveMovedEvent}
		bind:stageElement
		{monthRangePreviewSegments}
		{monthRangePreviewTitle}
		{editingEvent}
		{timelineRangePreviewSegments}
		{timelineRangePreviewTitle}
		{navigateToDateKey}
		openDayView={(dateKey) => {
			navigateToDateKey(dateKey);
			changeCalendarView(ViewType.DAY);
		}}
		{selectedMonthDateKey}
		{visibleMonthChanged}
		{addEventOnDay}
		{addEventOnRange}
		{addEventOnTimeRange}
		{deleteEvent}
	/>
	<CalendarPageDraftPopover
		{popover}
		{calendarOptions}
		{participantCandidates}
		{localeCode}
		{text}
		{updatePopover}
		{savePopover}
		{cancelPopover}
		{deletePopover}
	/>
</main>
