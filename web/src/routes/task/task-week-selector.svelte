<script lang="ts">
	import * as ButtonGroup from '$lib/components/ui/button-group';
	import TooltipIconButton from '$lib/components/tooltip-icon-button.svelte';
	import * as Select from '$lib/components/ui/select';
	import { Skeleton } from '$lib/components/ui/skeleton';
	import { cn } from '$lib/utils';
	import ChevronLeftIcon from '@lucide/svelte/icons/chevron-left';
	import ChevronRightIcon from '@lucide/svelte/icons/chevron-right';
	import { formatTaskWeekDateRange, taskWeekOfMonth, taskWeekOptions } from './task-week-label';
	import type { TaskWeek } from './task-types';

	type Props = {
		week: TaskWeek | null | undefined;
		currentWeekStartISO: string;
		disabled: boolean;
		selectWeekLabel: string;
		currentWeekLabel: string;
		lastWeekLabel: string;
		previousWeekLabel: string;
		nextWeekLabel: string;
		weekOfMonthLabel: string;
		monthLocale: string;
		onSelectWeek: (weekCode: string) => void;
		class?: string;
		triggerClass?: string;
	};

	let {
		week,
		currentWeekStartISO,
		disabled,
		selectWeekLabel,
		currentWeekLabel,
		lastWeekLabel,
		previousWeekLabel,
		nextWeekLabel,
		weekOfMonthLabel,
		monthLocale,
		onSelectWeek,
		class: className,
		triggerClass
	}: Props = $props();

	const weekChoices = $derived(
		taskWeekOptions(currentWeekStartISO || week?.startISO || '', 12, 4).map((option) => ({
			value: option.value,
			label: weekChoiceLabel(option.offsetFromCurrent, option.label)
		}))
	);
	const weekName = $derived(week?.startISO ? nameOfWeek(week.startISO) : '');
	let selectedWeekCode = $state('');

	$effect(() => {
		selectedWeekCode = week?.code ?? '';
	});

	function nameOfWeek(startISO: string): string {
		const ofMonth = taskWeekOfMonth(startISO);
		if (!ofMonth) return '';
		const monthName = new Intl.DateTimeFormat(monthLocale, { month: 'short', timeZone: 'UTC' }).format(new Date(Date.UTC(2000, ofMonth.month - 1, 1)));
		return weekOfMonthLabel
			.replace('{month}', String(ofMonth.month))
			.replace('{monthName}', monthName)
			.replace('{week}', String(ofMonth.week));
	}

	function weekChoiceLabel(offsetFromCurrent: number, dateRangeLabel: string): string {
		if (offsetFromCurrent === 0) return currentWeekLabel;
		if (offsetFromCurrent === -1) return lastWeekLabel;
		if (offsetFromCurrent === 1) return nextWeekLabel;
		return dateRangeLabel;
	}
</script>

<ButtonGroup.Root class={cn('shrink-0', className)}>
	<TooltipIconButton label={previousWeekLabel} variant="outline" size="icon" class="@max-[719px]/task:hidden" {disabled} onclick={() => onSelectWeek(week?.previous ?? '')}>
		<ChevronLeftIcon />
	</TooltipIconButton>
	<Select.Root type="single" bind:value={selectedWeekCode} {disabled} onValueChange={(weekCode) => weekCode && onSelectWeek(weekCode)}>
		<Select.Trigger class={cn('gap-2 tabular-nums @max-[719px]/task:rounded-lg!', triggerClass)} aria-label={selectWeekLabel}>
			{#if week?.startISO}
				{#if weekName}<span class="font-medium @max-[719px]/task:font-semibold">{weekName}</span>{/if}
				<span class="text-muted-foreground @max-[719px]/task:text-xs">{formatTaskWeekDateRange(week)}</span>
			{:else}
				<Skeleton class="h-4 w-36" aria-hidden="true" />
			{/if}
		</Select.Trigger>
		<Select.Content><Select.Group>
			{#each weekChoices as choice (choice.value)}
				<Select.Item value={choice.value} label={choice.label}>{choice.label}</Select.Item>
			{/each}
		</Select.Group></Select.Content>
	</Select.Root>
	<TooltipIconButton label={nextWeekLabel} variant="outline" size="icon" class="@max-[719px]/task:hidden" {disabled} onclick={() => onSelectWeek(week?.next ?? '')}>
		<ChevronRightIcon />
	</TooltipIconButton>
</ButtonGroup.Root>
