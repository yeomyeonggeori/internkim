<script lang="ts">
	import CirclePlusIcon from '@lucide/svelte/icons/circle-plus';
	import { taskStatusIcon } from './task-status-style';
	import { taskDayMomentOf, taskMomentOf, type TaskMoment } from './task-date-range';
	import { localDateISO } from './task-roadmap-model';
	import { statusFillClass } from './task-style';
	import { taskStatus } from './task-status';
	import { buildTaskTimeline, type TaskTimelineEvent } from './task-timeline';
	import type { TaskTimelineText } from './task-editor-types';
	import type { Task } from './task-types';

	type Props = {
		task: Task;
		children: Task[];
		text: TaskTimelineText;
		locale: string;
		onOpenTask: (task: Task) => void;
	};

	let { task, children, text, locale, onOpenTask }: Props = $props();

	const now = new Date();
	const events = $derived(buildTaskTimeline(task, children, localDateISO(now)));

	function sentenceOf(event: TaskTimelineEvent): string {
		if (event.kind === 'created') return event.requesterName ? text.requested.replace('{name}', event.requesterName) : text.created;
		if (event.child) return event.kind === 'started' ? text.childStarted : text.childCompleted;
		return event.kind === 'started' ? text.started : text.completed;
	}

	function statusOfEvent(event: TaskTimelineEvent): string {
		if (event.kind === 'created') return taskStatus.requested;
		return event.kind === 'started' ? taskStatus.inProgress : taskStatus.completed;
	}

	function momentOf(event: TaskTimelineEvent): TaskMoment | undefined {
		return event.kind === 'created' ? taskMomentOf(event.instant, locale, now) : taskDayMomentOf(event.day, locale, now);
	}
</script>

{#if events.length > 0}
	<ol class="relative flex flex-col gap-1" aria-label={text.title}>
		<span class="absolute top-2 bottom-2 left-3.5 w-px bg-border" aria-hidden="true"></span>
		{#each events as event, index (index)}
			{@const moment = momentOf(event)}
			{@const [before, after] = sentenceOf(event).split('{date}')}
			<li class="relative flex items-center gap-3 py-1.5 text-sm">
				<span
					class={[
						'z-[1] grid size-7 shrink-0 place-items-center rounded-full ring-4 ring-background',
						event.kind === 'created' && !event.requesterName ? 'bg-muted text-muted-foreground' : [statusFillClass(statusOfEvent(event)), 'text-white']
					]}
					aria-hidden="true"
				>
					{#if event.kind === 'created' && !event.requesterName}
						<CirclePlusIcon class="size-3.5" />
					{:else}
						{@const EventIcon = taskStatusIcon(statusOfEvent(event))}
						<EventIcon class="size-3.5" />
					{/if}
				</span>
				<p class="min-w-0 text-muted-foreground">
					{#if event.kind !== 'created' && event.child}
						{@const child = event.child}
						{text.child}
						<button type="button" class="font-medium text-foreground hover:underline" onclick={() => onOpenTask(child)}>{child.content}</button>
					{/if}
					{before}{#if moment}<time datetime={moment.iso} title={moment.exact} class="underline decoration-muted-foreground/40 underline-offset-2 hover:text-foreground">{moment.day}</time>{/if}{after ?? ''}
				</p>
			</li>
		{/each}
	</ol>
{/if}
