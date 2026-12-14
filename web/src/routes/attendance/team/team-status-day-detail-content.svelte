<script lang="ts">
	import { goto } from '$app/navigation';
	import * as Card from '$lib/components/ui/card';
	import * as Empty from '$lib/components/ui/empty';
	import UnreadBadge from '$lib/components/unread-badge.svelte';
	import CalendarDaysIcon from '@lucide/svelte/icons/calendar-days';
	import CheckCircle2Icon from '@lucide/svelte/icons/circle-check-big';
	import CircleAlertIcon from '@lucide/svelte/icons/circle-alert';
	import CalendarEventListCard from '../../calendar/embed/calendar-event-list-card.svelte';
	import { calendarParticipantsFromUnknown } from '../../calendar/embed/calendar-participants';
	import TaskBoardCard from '../../task/task-board-card.svelte';
	import { taskText } from '../../task/text';
	import type { AttendanceText } from '../text';
	import type { TeamStatusDayDetail } from './team-status-day-detail';
	import TeamStatusWorkRecordSection from './team-status-work-record-section.svelte';
	import AttendancePending from '../attendance-pending.svelte';
	import { Skeleton } from '$lib/components/ui/skeleton';

	type Props = {
		text: AttendanceText;
		detail: TeamStatusDayDetail;
	};

	let { text, detail }: Props = $props();

	const taskEtcLabel = $derived(
		text.dateLocale === 'ko-KR' ? taskText.ko.task.etcLabel : taskText.en.task.etcLabel
	);

	function openCalendarEvent(eventID: string): void {
		void goto(`/calendar/?date=${encodeURIComponent(detail.day.date)}&event=${encodeURIComponent(eventID)}`);
	}

	function openTask(task: TeamStatusDayDetail['context']['completedTasks'][number]['task']): void {
		void goto(`/task/?task=${encodeURIComponent(task.id)}`);
	}
</script>

<div class="divide-y" data-testid="team-status-day-detail-content">
	<section class="px-5 py-5">
		<TeamStatusWorkRecordSection {text} {detail} />
	</section>

	<section class="px-5 py-5">
		<div class="flex items-center gap-2" data-testid="team-status-calendar-header">
			<div class="flex items-center gap-2">
				<CalendarDaysIcon class="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
				<h3 class="text-sm font-semibold">{text.calendarEvents}</h3>
			</div>
			{#if detail.context.isCalendarEventsLoading}
				<Skeleton class="size-4.5" aria-hidden="true" />
			{:else if !detail.context.hasCalendarEventsLoadFailed}
				<UnreadBadge
					label={String(detail.context.calendarEvents.length)}
					tone="muted"
					aria-label={`${text.calendarEvents} ${detail.context.calendarEvents.length}`}
					data-slot="section-count-badge"
					data-testid="section-count-badge"
				/>
			{/if}
		</div>

		<div class="mt-4" data-testid="team-status-calendar-event-list">
			{#if detail.context.isCalendarEventsLoading}
				<AttendancePending />
				<div class="flex min-h-11 gap-2 rounded-md px-2 py-2 ring-1 ring-foreground/10" aria-hidden="true">
					<Skeleton class="w-1 self-stretch rounded-full" />
					<div class="grid gap-0.5">
						<Skeleton class="my-0.75 h-3.5 w-32" />
						<Skeleton class="my-0.5 h-2.5 w-16" />
					</div>
				</div>
			{:else if detail.context.hasCalendarEventsLoadFailed}
				<div class="flex items-center gap-3 rounded-lg bg-destructive/5 px-4 py-3 text-sm text-destructive">
					<CircleAlertIcon class="size-4 shrink-0" />
					{text.calendarEventsLoadFailed}
				</div>
			{:else if detail.context.calendarEvents.length}
				<div class="grid gap-2">
					{#each detail.context.calendarEvents as event (event.id)}
						<CalendarEventListCard
							cardTestID="team-status-calendar-event-card"
							buttonTestID="team-status-calendar-event"
							title={event.calendarEvent.title}
							color={event.calendarEvent.color}
							participants={calendarParticipantsFromUnknown(event.calendarEvent.participants)}
							start={new Date(event.calendarEvent.startISO)}
							isAllDay={event.calendarEvent.isAllDay}
							timeLabel={event.timeLabel}
							location={event.location}
							openEvent={() => openCalendarEvent(event.id)}
						/>
					{/each}
				</div>
			{:else}
				<Empty.Root class="min-h-24 border border-dashed bg-muted/10 p-4" data-testid="calendar-empty-state">
					<Empty.Header class="gap-1.5">
						<Empty.Media class="mb-0 text-muted-foreground">
							<CalendarDaysIcon class="size-5" aria-hidden="true" />
						</Empty.Media>
						<Empty.Title class="text-muted-foreground">{text.noCalendarEvents}</Empty.Title>
					</Empty.Header>
				</Empty.Root>
			{/if}
		</div>
	</section>

	<section class="px-5 py-5">
		<div class="flex items-center gap-2" data-testid="team-status-completed-work-header">
			<div class="flex items-center gap-2">
				<CheckCircle2Icon class="size-4 shrink-0 text-muted-foreground" aria-hidden="true" data-slot="completed-work-section-icon" />
				<h3 class="text-sm font-semibold">{text.completedWork}</h3>
			</div>
			{#if detail.context.isCompletedWorkLoading}
				<Skeleton class="size-4.5" aria-hidden="true" />
			{:else if !detail.context.hasCompletedWorkLoadFailed}
				<UnreadBadge
					label={String(detail.context.completedTasks.length)}
					tone="muted"
					aria-label={`${text.completedWork} ${detail.context.completedTasks.length}`}
					data-slot="section-count-badge"
					data-testid="section-count-badge"
				/>
			{/if}
		</div>

		<div class="mt-4" data-testid="team-status-completed-task-list">
			{#if detail.context.isCompletedWorkLoading}
				<AttendancePending />
				<div class="grid gap-1 rounded-md border border-border/80 px-3 py-2" aria-hidden="true">
					<div class="flex items-center gap-1.5"><Skeleton class="size-4 rounded-full" /><Skeleton class="my-0.75 h-3.5 w-12" /></div>
					<Skeleton class="my-0.75 h-3.5 w-40" />
					<Skeleton class="h-5 w-20" />
				</div>
			{:else if detail.context.hasCompletedWorkLoadFailed}
				<div class="flex items-center gap-3 rounded-lg bg-destructive/5 px-4 py-3 text-sm text-destructive">
					<CircleAlertIcon class="size-4 shrink-0" />
					{text.completedWorkLoadFailed}
				</div>
			{:else if detail.context.completedTasks.length}
				<div class="grid gap-2">
					{#each detail.context.completedTasks as task (task.id)}
						<div data-testid="team-status-completed-task">
							<TaskBoardCard
								task={task.task}
								etcLabel={taskEtcLabel}
								openTask={openTask}
								isDraggable={false}
							/>
						</div>
					{/each}
				</div>
			{:else}
				<Empty.Root class="min-h-24 border border-dashed bg-muted/10 p-4" data-testid="completed-work-empty-state">
					<Empty.Header class="gap-1.5">
						<Empty.Media class="mb-0 text-muted-foreground">
							<CheckCircle2Icon class="size-5" aria-hidden="true" />
						</Empty.Media>
						<Empty.Title class="text-muted-foreground">{text.noCompletedWork}</Empty.Title>
					</Empty.Header>
				</Empty.Root>
			{/if}
		</div>
	</section>
</div>
