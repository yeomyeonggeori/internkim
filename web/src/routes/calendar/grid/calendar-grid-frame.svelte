<script lang="ts">
	import { cn } from '$lib/utils';

	let { localeCode }: { localeCode: string } = $props();

	const visibleWeekCount = 5;
	const weekdays = $derived(
		Array.from({ length: 7 }, (_, weekdayIndex) => ({
			isWeekend: weekdayIndex === 0 || weekdayIndex === 6,
			label: new Date(2026, 2, 1 + weekdayIndex).toLocaleDateString(localeCode, { weekday: 'short' })
		}))
	);
</script>

<div class="absolute inset-0 flex min-h-0 flex-col" aria-hidden="true">
	<div class="border-border/50 grid grid-cols-7 border-b">
		{#each weekdays as weekday (weekday.label)}
			<div class={cn('text-muted-foreground px-2 py-1.5 text-xs font-medium', weekday.isWeekend && 'text-destructive')}>{weekday.label}</div>
		{/each}
	</div>
	<div class="grid min-h-0 flex-1 grid-cols-7 max-sm:hidden" style={`grid-template-rows: repeat(${visibleWeekCount}, minmax(0, 1fr))`}>
		{#each { length: visibleWeekCount * 7 }, cellIndex (cellIndex)}
			<div class="border-border/50 border-r border-b"></div>
		{/each}
	</div>
</div>
