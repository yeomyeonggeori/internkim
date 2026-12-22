<script lang="ts">
	import ChevronDownIcon from '@lucide/svelte/icons/chevron-down';
	import { CalendarDate, getLocalTimeZone, type DateValue } from '@internationalized/date';
	import type { DateRange } from 'bits-ui';
	import { Button } from '$lib/components/ui/button';
	import * as Popover from '$lib/components/ui/popover';
	import { RangeCalendar } from '$lib/components/ui/range-calendar';
	import { cn } from '$lib/utils';

	let {
		startDateKey,
		endDateKey,
		label,
		localeCode,
		class: className,
		onChange
	}: {
		startDateKey: string;
		endDateKey: string;
		label: string;
		localeCode: string;
		class?: string;
		onChange: (range: { dateKey: string; endDateKey: string }) => void;
	} = $props();

	let isPickerOpen = $state(false);
	let pickedDateRange = $state<DateRange>({ start: undefined, end: undefined });

	const rangeLabel = $derived(
		startDateKey === endDateKey ? formatDateKey(startDateKey) : `${formatDateKey(startDateKey)} – ${formatDateKey(endDateKey)}`
	);

	function calendarDateFromDateKey(value: string): CalendarDate | undefined {
		const [year, month, day] = value.split('-').map(Number);
		if (!year || !month || !day) return undefined;
		return new CalendarDate(year, month, day);
	}

	function dateKeyFromCalendarDate(value: DateValue): string {
		return `${value.year}-${String(value.month).padStart(2, '0')}-${String(value.day).padStart(2, '0')}`;
	}

	function formatDateKey(value: string): string {
		const calendarDate = calendarDateFromDateKey(value);
		if (!calendarDate) return value;
		return calendarDate.toDate(getLocalTimeZone()).toLocaleDateString(localeCode, {
			year: 'numeric',
			month: 'long',
			day: 'numeric'
		});
	}

	function openPicker(isOpen: boolean): void {
		if (!isOpen) return;
		pickedDateRange = { start: calendarDateFromDateKey(startDateKey), end: calendarDateFromDateKey(endDateKey) };
	}

	function changeRange(range: DateRange | undefined): void {
		if (!range?.start) return;
		const startKey = dateKeyFromCalendarDate(range.start);
		onChange({ dateKey: startKey, endDateKey: range.end ? dateKeyFromCalendarDate(range.end) : startKey });
		if (range.end) isPickerOpen = false;
	}
</script>

<Popover.Root bind:open={isPickerOpen} onOpenChange={openPicker}>
	<Popover.Trigger>
		{#snippet child({ props })}
			<Button {...props} variant="outline" aria-label={label} class={cn('justify-between font-normal', className)}>
				<span class="truncate">{rangeLabel}</span>
				<ChevronDownIcon class="size-3.5 shrink-0 opacity-50" />
			</Button>
		{/snippet}
	</Popover.Trigger>
	<Popover.Content class="w-auto overflow-hidden p-0" align="start">
		<RangeCalendar bind:value={pickedDateRange} onValueChange={changeRange} captionLayout="dropdown" locale={localeCode} />
	</Popover.Content>
</Popover.Root>
