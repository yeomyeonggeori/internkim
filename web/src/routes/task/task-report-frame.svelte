<script lang="ts">
	import PersonAvatar from '$lib/components/person-avatar.svelte';
	import { Button } from '$lib/components/ui/button';
	import * as Card from '$lib/components/ui/card';
	import { Skeleton } from '$lib/components/ui/skeleton';
	import { displayPersonName } from '$lib/person-name.svelte';
	import ChartNoAxesColumnIncreasingIcon from '@lucide/svelte/icons/chart-no-axes-column-increasing';
	import type { Snippet } from 'svelte';
	import type { PageText } from '$lib/i18n/page-text.svelte';
	import type { TaskMember } from './task-types';
	import type { taskText } from './text';

	type Props = {
		label: string;
		text: PageText<typeof taskText>['report'];
		members: TaskMember[];
		arePeopleKnown: boolean;
		hasWeeklyDistance: boolean;
	};

	let { label, text, members, arePeopleKnown, hasWeeklyDistance }: Props = $props();
</script>

{#snippet chartCard(title: string, description: string, heightClass: string, size: 'sm' | 'default', plot: Snippet)}
	<Card.Root {size} class={`${heightClass} flex min-w-0 w-full flex-col`}>
		<Card.Header class={size === 'sm' ? 'pb-1' : 'pb-3'}>
			<div class="min-w-0 space-y-1">
				<Card.Title class="text-base">{title}</Card.Title>
				<Card.Description class="text-sm leading-snug">{description}</Card.Description>
			</div>
		</Card.Header>
		<Card.Content class="min-h-0 flex-1" aria-hidden="true">{@render plot()}</Card.Content>
	</Card.Root>
{/snippet}

{#snippet shortLine()}
	<div class="flex justify-center p-6"><div class="flex h-5 items-center"><Skeleton class="h-4 w-32" /></div></div>
{/snippet}

{#snippet weeklyPlot()}
	{#if hasWeeklyDistance}
		<div class="@container"><div class="grid gap-3 @[520px]:grid-cols-[1fr_8.5rem]"><Skeleton class="ml-12 h-72" /></div></div>
	{:else}
		{@render shortLine()}
	{/if}
{/snippet}

{#snippet businessPlot()}
	{#if hasWeeklyDistance}
		<div class="@container">
			<div class="grid min-h-44 items-center gap-5 @[420px]:grid-cols-[10rem_1fr]"><Skeleton class="mx-auto size-32 rounded-full @[420px]:size-36" /></div>
		</div>
	{:else}
		{@render shortLine()}
	{/if}
{/snippet}

{#snippet scoreLines()}
	<Skeleton class="h-1.5 w-full rounded-full" aria-hidden="true" />
	<Skeleton class="h-[11px] w-32" aria-hidden="true" />
{/snippet}

<section class="grid min-w-0 gap-4 @[900px]/task:grid-cols-2" data-task-report-frame>
	<span role="status" aria-busy="true" class="sr-only">{label}</span>
	<div class="grid min-w-0 gap-4">
		{@render chartCard(text.weeklyStatus, text.weeklyStatusDescription, 'min-h-[23rem]', 'sm', weeklyPlot)}
		{@render chartCard(text.businessDistance, text.businessDistanceDescription, 'min-h-[18rem]', 'default', businessPlot)}
	</div>
	<Card.Root class="@container flex h-full min-h-[28rem] min-w-0 w-full flex-col">
		<Card.Header class="pb-3">
			<div class="flex flex-col gap-3 @[420px]:flex-row @[420px]:items-start @[420px]:justify-between">
				<div class="min-w-0 space-y-1">
					<Card.Title class="text-base">{text.memberDistance}</Card.Title>
					<Card.Description class="text-sm leading-snug">{text.memberDistanceDescription}</Card.Description>
					<div class="flex items-center gap-1 text-xs font-medium leading-snug text-muted-foreground">
						{text.teamAverageLabel}: <Skeleton class="h-3 w-8" aria-hidden="true" />
					</div>
				</div>
				<Button variant="outline" size="sm" class="shrink-0 gap-2" disabled>
					<ChartNoAxesColumnIncreasingIcon class="size-4" />
					{text.personalScoreAction}
				</Button>
			</div>
		</Card.Header>
		<Card.Content class="min-h-0 flex-1">
			<div class="divide-border/50 -mt-1 divide-y pr-1 pb-8">
				{#each members as member (member.id)}
					<div class="flex items-center gap-3 py-2">
						<PersonAvatar name={displayPersonName(member.name)} email={member.email} seed={member.id} class="size-7 shrink-0" />
						<div class="min-w-0 flex-1 space-y-1">
							<div class="flex h-5 items-center justify-between gap-3">
								<span class="min-w-0 truncate text-sm font-medium">{displayPersonName(member.name)}</span>
								<Skeleton class="h-4 w-8 shrink-0" aria-hidden="true" />
							</div>
							{@render scoreLines()}
						</div>
					</div>
				{/each}
				{#if !arePeopleKnown}
					<div class="animate-skeleton-still flex items-center gap-3 py-2" aria-hidden="true">
						<Skeleton class="size-7 shrink-0 rounded-full" />
						<div class="min-w-0 flex-1 space-y-1">
							<div class="flex h-5 items-center justify-between gap-3"><Skeleton class="h-4 w-20" /><Skeleton class="h-4 w-8" /></div>
							{@render scoreLines()}
						</div>
					</div>
				{/if}
			</div>
		</Card.Content>
	</Card.Root>
	{@render chartCard(text.weeklyDistanceTrend, text.weeklyDistanceTrendDescription, 'min-h-[32rem]', 'default', shortLine)}
	{@render chartCard(text.monthlyDistanceTrend, text.monthlyDistanceTrendDescription, 'min-h-[32rem]', 'default', shortLine)}
</section>
