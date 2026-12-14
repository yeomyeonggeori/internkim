<script lang="ts">
	import { tick } from 'svelte';
	import PersonAvatar from '$lib/components/person-avatar.svelte';
	import { Skeleton } from '$lib/components/ui/skeleton';
	import { displayPersonName } from '$lib/person-name.svelte';
	import type { TaskMember } from '../task-types';
	import type { TaskMemberScoreSection } from './task-report-data';
	import { memberScoreScale, memberScoreWidth } from './task-member-score-scale';

	type Props = {
		section: TaskMemberScoreSection;
		members?: TaskMember[];
		isAwaitingPeople?: boolean;
	};

	let { section, members = [], isAwaitingPeople = false }: Props = $props();
	let rowScrollViewport = $state<HTMLElement | null>(null);
	let hasRowScrollOverflow = $state(false);
	let isRowScrollAtEnd = $state(true);

	const rowScrollFadeThreshold = 16;
	const scale = $derived(memberScoreScale(section.rows.map((row) => row.total)));
	const averageWidth = $derived(memberScoreWidth(section.averageValue ?? 0, scale));

	$effect(() => {
		section.rows.length;
		tick().then(updateRowScrollFade);
	});

	function isTopScore(value: number): boolean {
		return value > 0 && value === scale.highestValue;
	}

	function memberOf(name: string): TaskMember | undefined {
		return members.find((member) => member.name === name);
	}

	function formatValue(value: number, unit: string): string {
		return `${value}${unit}`;
	}

	function memberScrollHint(itemCount: number): string {
		return section.memberScrollHint.replace('{count}', String(itemCount));
	}

	function updateRowScrollFade(): void {
		if (!rowScrollViewport) {
			hasRowScrollOverflow = false;
			isRowScrollAtEnd = true;
			return;
		}

		const overflowAmount = rowScrollViewport.scrollHeight - rowScrollViewport.clientHeight;
		const scrollRemaining = overflowAmount - rowScrollViewport.scrollTop;
		hasRowScrollOverflow = overflowAmount > rowScrollFadeThreshold;
		isRowScrollAtEnd = scrollRemaining <= 2;
	}

	function shouldShowRowScrollFade(): boolean {
		return hasRowScrollOverflow && !isRowScrollAtEnd;
	}
</script>

<div class="-mt-1 flex h-full min-h-0 flex-col gap-1.5">
	<div class="relative min-h-0 flex-1">
		<div
			bind:this={rowScrollViewport}
			class="no-scrollbar divide-border/50 h-full min-h-28 divide-y overflow-y-auto pb-8 pr-1"
			onscroll={updateRowScrollFade}
		>
			{#each section.rows as row (row.label)}
				{@const member = memberOf(row.label)}
				<div class="flex items-center gap-3 py-2">
					<PersonAvatar
						name={displayPersonName(row.label)}
						email={member?.email ?? ''}
						seed={member?.id ?? row.label}
						
						class="size-7 shrink-0"
					/>
					<div class="min-w-0 flex-1 space-y-1">
						<div class="flex items-baseline justify-between gap-3">
							<span class="min-w-0 truncate text-sm font-medium">{displayPersonName(row.label)}</span>
							<span
								class={isTopScore(row.total)
									? 'shrink-0 text-sm font-semibold tabular-nums text-blue-600'
									: 'text-foreground shrink-0 text-sm tabular-nums'}
							>
								{formatValue(row.total, section.unit)}
							</span>
						</div>
						<div class="bg-muted relative h-1.5 overflow-hidden rounded-full">
							<div
								class={isTopScore(row.total) ? 'h-full rounded-full bg-blue-600' : 'bg-primary h-full rounded-full'}
								style={`width: ${memberScoreWidth(row.total, scale)}%`}
								aria-label={`${displayPersonName(row.label)} ${formatValue(row.total, section.unit)}`}
							></div>
							{#if section.averageValue}
								<span
									aria-hidden="true"
									class="bg-foreground/40 absolute inset-y-0 w-px"
									style={`left: ${averageWidth}%`}
								></span>
							{/if}
						</div>
						{#if row.summary}
							<p class="text-muted-foreground truncate text-[11px] leading-none">{row.summary}</p>
						{/if}
					</div>
				</div>
			{/each}
			{#if isAwaitingPeople}
				<div class="animate-skeleton-still flex items-center gap-3 py-2" aria-hidden="true">
					<Skeleton class="size-7 shrink-0 rounded-full" />
					<Skeleton class="h-4 w-20" />
				</div>
			{/if}
		</div>
		{#if shouldShowRowScrollFade()}
			<div class="from-card via-card/75 pointer-events-none absolute inset-x-0 bottom-0 h-8 rounded-b-md bg-gradient-to-t to-transparent"></div>
		{/if}
	</div>
	{#if section.rows.length > 4}
		<div class="text-muted-foreground text-xs">{memberScrollHint(section.rows.length)}</div>
	{/if}
</div>
