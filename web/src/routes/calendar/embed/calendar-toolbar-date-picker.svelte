<script lang="ts">
	import TooltipIconButton from '$lib/components/tooltip-icon-button.svelte';
	import ChevronDownIcon from '@lucide/svelte/icons/chevron-down';
	import ChevronLeftIcon from '@lucide/svelte/icons/chevron-left';
	import { cn } from '$lib/utils.js';
	import ChevronRightIcon from '@lucide/svelte/icons/chevron-right';
	import type { CalendarLocaleText } from '../text';

	type CalendarToolbarDatePickerText = Pick<
		CalendarLocaleText,
		'pickMonthAndYear' | 'previousYear' | 'nextYear' | 'previousTwelveYears' | 'nextTwelveYears'
	>;

	type CalendarToolbarDatePickerProps = {
		selectedDate: Date;
		localeCode: string;
		text: CalendarToolbarDatePickerText;
		selectDate: (date: Date) => void;
	};

	type PickerMode = 'month' | 'year';

	const yearsPerPage = 12;

	let { selectedDate, localeCode, text, selectDate }: CalendarToolbarDatePickerProps = $props();

	let pickerMode = $state<PickerMode>('month');
	let pickedYear = $state<number | null>(null);
	let pickedYearWindowStart = $state<number | null>(null);

	const pickerYear = $derived(pickedYear ?? selectedDate.getFullYear());
	const yearWindowStart = $derived(pickedYearWindowStart ?? startOfYearWindow(pickerYear));

	const monthLabels = $derived(
		Array.from({ length: 12 }, (_, monthIndex) =>
			new Date(2000, monthIndex, 1).toLocaleDateString(localeCode, { month: 'short' })
		)
	);
	const yearOptions = $derived(Array.from({ length: yearsPerPage }, (_, index) => yearWindowStart + index));
	const pageLabel = $derived(
		pickerMode === 'month' ? yearLabel(pickerYear) : `${yearLabel(yearWindowStart)} – ${yearLabel(yearWindowStart + yearsPerPage - 1)}`
	);
	const today = new Date();
	const previousLabel = $derived(pickerMode === 'month' ? text.previousYear : text.previousTwelveYears);
	const nextLabel = $derived(pickerMode === 'month' ? text.nextYear : text.nextTwelveYears);

	function yearLabel(year: number): string {
		return new Date(year, 0, 1).toLocaleDateString(localeCode, { year: 'numeric' });
	}

	function isCurrentMonth(monthIndex: number): boolean {
		return pickerYear === today.getFullYear() && monthIndex === today.getMonth();
	}

	function startOfYearWindow(year: number): number {
		return Math.floor(year / yearsPerPage) * yearsPerPage;
	}

	function daysInMonth(year: number, monthIndex: number): number {
		return new Date(year, monthIndex + 1, 0).getDate();
	}

	function shiftPickerPage(direction: -1 | 1): void {
		if (pickerMode === 'month') {
			pickedYear = pickerYear + direction;
			pickedYearWindowStart = startOfYearWindow(pickerYear + direction);
			return;
		}
		pickedYearWindowStart = yearWindowStart + direction * yearsPerPage;
	}

	function togglePickerMode(): void {
		pickerMode = pickerMode === 'month' ? 'year' : 'month';
		pickedYearWindowStart = startOfYearWindow(pickerYear);
	}

	function selectMonth(monthIndex: number): void {
		const selectedDay = Math.min(selectedDate.getDate(), daysInMonth(pickerYear, monthIndex));
		selectDate(new Date(pickerYear, monthIndex, selectedDay, 12, 0, 0, 0));
	}

	function selectYear(year: number): void {
		pickedYear = year;
		pickerMode = 'month';
	}

	function isSelectedMonth(monthIndex: number): boolean {
		return pickerYear === selectedDate.getFullYear() && monthIndex === selectedDate.getMonth();
	}
</script>

{#snippet choice(label: string, isSelected: boolean, isCurrent: boolean, choose: () => void)}
	<button
		type="button"
		aria-pressed={isSelected}
		class={cn(
			'focus-visible:ring-ring/50 h-10 rounded-lg text-sm tabular-nums transition-colors duration-150 outline-none focus-visible:ring-2 max-sm:h-12 max-sm:text-base',
			isSelected ? 'bg-primary text-primary-foreground font-semibold' : 'active:bg-accent hover:bg-accent',
			isCurrent && !isSelected && 'text-primary font-semibold'
		)}
		onclick={choose}
	>
		{label}
	</button>
{/snippet}

<div class="grid gap-2" aria-label={text.pickMonthAndYear}>
	<div class="flex items-center gap-1">
		<button
			type="button"
			class="hover:bg-accent active:bg-accent -ml-2 flex h-9 items-center gap-1 rounded-lg px-2 text-base font-semibold tabular-nums outline-none max-sm:ml-0 max-sm:text-lg"
			aria-expanded={pickerMode === 'year'}
			onclick={togglePickerMode}
		>
			{pageLabel}
			<ChevronDownIcon class={cn('text-muted-foreground size-4 transition-transform duration-150', pickerMode === 'year' && 'rotate-180')} />
		</button>
		<div class="ml-auto flex items-center">
			<TooltipIconButton label={previousLabel} variant="ghost" size="icon" onclick={() => shiftPickerPage(-1)}>
				<ChevronLeftIcon />
			</TooltipIconButton>
			<TooltipIconButton label={nextLabel} variant="ghost" size="icon" onclick={() => shiftPickerPage(1)}>
				<ChevronRightIcon />
			</TooltipIconButton>
		</div>
	</div>
	<div class="grid grid-cols-3 gap-1.5 max-sm:grid-cols-4 max-sm:gap-2">
		{#if pickerMode === 'month'}
			{#each monthLabels as monthLabel, monthIndex (monthLabel)}
				{@render choice(monthLabel, isSelectedMonth(monthIndex), isCurrentMonth(monthIndex), () => selectMonth(monthIndex))}
			{/each}
		{:else}
			{#each yearOptions as year (year)}
				{@render choice(String(year), year === selectedDate.getFullYear(), year === today.getFullYear(), () => selectYear(year))}
			{/each}
		{/if}
	</div>
</div>
