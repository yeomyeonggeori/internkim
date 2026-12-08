<script lang="ts">
	import { Button } from '$lib/components/ui/button';
	import { Skeleton } from '$lib/components/ui/skeleton';
	import { IsMobile } from '$lib/hooks/is-mobile.svelte';
	import { cn } from '$lib/utils';
	import ChevronLeftIcon from '@lucide/svelte/icons/chevron-left';
	import ChevronRightIcon from '@lucide/svelte/icons/chevron-right';
	import { taskRoadmapColumnsClass } from './task-roadmap-layout';
	import {
		formatTaskRoadmapDayNumber,
		formatTaskRoadmapWeekday,
		isTaskRoadmapWeekend,
		taskRoadmapDays
	} from './task-roadmap-model';
	import { taskRoadmapDayCount } from './task-roadmap-window';
	import type { PageText } from '$lib/i18n/page-text.svelte';
	import type { taskText } from './text';

	type TaskRoadmapText = PageText<typeof taskText>['task']['roadmap'];

	let {
		label,
		startISO,
		todayISO,
		dayCount: requestedDayCount,
		text
	}: {
		label: string;
		startISO: string;
		todayISO: string;
		dayCount?: number;
		text: TaskRoadmapText;
	} = $props();

	const isNarrow = new IsMobile();
	const dayCount = $derived(requestedDayCount ?? taskRoadmapDayCount(isNarrow.current));
	const days = $derived(taskRoadmapDays(startISO, dayCount));

	const barRows = [
		{ left: 8, width: 30 },
		{ left: 20, width: 18 },
		{ left: 4, width: 40 },
		{ left: 32, width: 22 },
		{ left: 12, width: 26 },
		{ left: 44, width: 16 }
	];
</script>

<div class="overflow-hidden rounded-lg border" role="status" aria-label={label} data-task-roadmap-skeleton>
	<div class={cn(taskRoadmapColumnsClass, 'overflow-x-clip border-b bg-background')}>
		<div class="flex items-center border-r px-3 text-xs font-medium text-muted-foreground @max-[639px]/task:hidden">{text.taskColumn}</div>
		<div class="grid place-items-center">
			<Button variant="secondary" size="icon" disabled aria-label={text.previousWeek}>
				<ChevronLeftIcon />
			</Button>
		</div>
		<div class="grid py-1.5" style={`grid-template-columns: repeat(${days.length}, minmax(0, 1fr))`}>
			{#each days as dayISO (dayISO)}
				{@const red = isTaskRoadmapWeekend(dayISO)}
				{@const today = dayISO === todayISO}
				<div class={cn('flex h-9 min-w-0 flex-col items-center justify-center text-xs leading-none tabular-nums', red ? 'text-destructive' : 'text-muted-foreground')}>
					<span class="text-[0.625rem]">{formatTaskRoadmapWeekday(dayISO, text.dateLocale)}</span>
					<span class={cn('mt-0.5 inline-flex h-5 min-w-5 items-center justify-center rounded-full px-0.5 whitespace-nowrap', today && 'bg-primary font-semibold text-primary-foreground')}>{formatTaskRoadmapDayNumber(dayISO)}</span>
				</div>
			{/each}
		</div>
		<div class="grid place-items-center">
			<Button variant="secondary" size="icon" disabled aria-label={text.nextWeek}>
				<ChevronRightIcon />
			</Button>
		</div>
	</div>
	{#each barRows as bar, index (index)}
		<div class={cn(taskRoadmapColumnsClass, 'border-b last:border-b-0')} aria-hidden="true">
			<div class="flex h-12 min-w-0 items-center gap-2.5 border-r px-3 @max-[639px]/task:col-span-3 @max-[639px]/task:h-10 @max-[639px]/task:border-r-0">
				<Skeleton class="size-6 rounded-full" />
				<Skeleton class="h-4 flex-1" />
			</div>
			<div></div>
			<div class="relative h-12 @max-[639px]/task:h-9">
				<Skeleton class="absolute inset-y-0 my-auto h-7" style={`left: ${bar.left}%; width: ${bar.width}%`} />
			</div>
			<div></div>
		</div>
	{/each}
</div>
