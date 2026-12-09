<script lang="ts">
	import { Skeleton } from '$lib/components/ui/skeleton';
	import * as Card from '$lib/components/ui/card';
	import { Button } from '$lib/components/ui/button';
	import ColorMarker from '$lib/components/color-marker.svelte';
	import ArrowRightIcon from '@lucide/svelte/icons/arrow-right';
	import AttendanceCompanyMetrics from './team/attendance-company-metrics.svelte';
	import OwnAttendanceCardFrame from './team/own-attendance-card-frame.svelte';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import { attendanceText } from './text';
	let { kind = 'dashboard', rowCount = 6 }: {
		kind?: 'dashboard' | 'metrics' | 'teams' | 'members' | 'month' | 'records';
		rowCount?: number;
	} = $props();
	const text = createPageText(attendanceText);
	const legend = $derived([
		{ label: text.working, color: 'var(--color-success)' },
		{ label: text.finished, color: 'var(--color-muted-foreground)' },
		{ label: text.onLeave, color: 'var(--color-warning)' },
		{ label: text.teamNotStarted, color: 'var(--color-border)' }
	]);
</script>

{#snippet ownIdentity()}
	<div class="flex min-w-0 items-center gap-3">
		<Skeleton class="size-9 shrink-0 rounded-full" />
		<div class="min-w-0">
			<Skeleton class="h-5 w-20" />
			<Skeleton class="mt-1 h-5 w-28" />
		</div>
	</div>
{/snippet}

{#snippet ownWorkedTime()}
	<Skeleton class="ml-auto h-6.5 w-28" />
	<span class="text-muted-foreground block pt-1 text-xs">{text.workTime}</span>
{/snippet}

{#snippet ownProgress(className: string)}
	<Skeleton class="{className} w-full rounded-full" />
{/snippet}

{#snippet ownShift()}
	<dt><Skeleton class="h-4 w-14" /></dt>
	<dd><Skeleton class="h-4 w-24" /></dd>
	<dd><Skeleton class="ml-auto h-4 w-14" /></dd>
{/snippet}

{#snippet ownAction()}
	<Skeleton class="h-9 w-full sm:h-8 sm:w-56" />
{/snippet}

{#snippet metrics()}
	<AttendanceCompanyMetrics />
{/snippet}

{#snippet teams()}
	<div class="grid gap-4 max-sm:gap-3 min-[761px]:grid-cols-2 min-[1101px]:grid-cols-3">
		{#each Array.from({ length: rowCount }) as _, index (index)}
			<Card.Root class="gap-0 overflow-hidden rounded-xl py-0">
				<Card.Header class="gap-3 px-4 pb-3 pt-4">
					<div class="flex justify-between gap-3"><div class="space-y-2"><Skeleton class="h-5 w-24" /><Skeleton class="h-4 w-12" /></div><div class="space-y-2"><Skeleton class="ml-auto h-6 w-14" /><Skeleton class="h-4 w-20" /></div></div>
					<Skeleton class="h-3 w-full rounded-full max-sm:h-1.5" />
				</Card.Header>
				<Card.Content class="flex flex-col px-2 pb-2">
					{#each legend as item (item.label)}<div class="grid h-10 grid-cols-[4.5rem_auto_minmax(0,1fr)_1.5rem] items-center gap-2.5 px-2"><span class="text-muted-foreground flex items-center gap-1.5 text-xs whitespace-nowrap"><ColorMarker color={item.color} />{item.label}</span><span class="flex pl-1.5">{#each [0, 1] as avatar (avatar)}<Skeleton class="ring-card -ml-1.5 size-6 rounded-full ring-2" />{/each}</span><Skeleton class="h-4 w-20" /><Skeleton class="ml-auto h-4 w-4" /></div>{/each}
					<div class="text-muted-foreground border-border/70 mx-2 mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 border-t pt-3 pb-1 text-xs"><span>{text.teamRecordedLocations}</span><Skeleton class="h-5 w-16" /></div>
				</Card.Content>
				<Card.Footer class="h-11 border-t border-border/70 px-4"><Button variant="ghost" class="h-11 w-full justify-between rounded-none px-4 text-sm font-medium" disabled><Skeleton class="h-4 w-24" /><ArrowRightIcon class="size-4" /></Button></Card.Footer>
			</Card.Root>
		{/each}
	</div>
{/snippet}

<div role="status" aria-busy="true" aria-label={text.loading} data-testid="attendance-skeleton" data-attendance-skeleton={kind}>
	<div aria-hidden="true" class="flex flex-col gap-6 max-sm:gap-4">
		{#if kind === 'dashboard'}
			<Card.Root class="gap-0 py-0">
				<OwnAttendanceCardFrame identity={ownIdentity} workedTime={ownWorkedTime} progress={ownProgress} shifts={ownShift} action={ownAction} />
			</Card.Root>
			{@render metrics()}
			<div class="flex items-end justify-between gap-3"><h2 class="text-xl font-semibold tracking-tight max-sm:text-lg">{text.teamTodayTitle}</h2><Skeleton class="h-4 w-20" /></div>
			{@render teams()}
		{:else if kind === 'metrics'}
			{@render metrics()}
		{:else if kind === 'teams'}
			{@render teams()}
		{:else if kind === 'month'}
			<Card.Root class="min-w-0 gap-4"><Card.Header class="flex min-w-0 flex-col gap-[10px] overflow-hidden pb-1 sm:flex-row sm:items-start sm:justify-between"><div class="flex w-full min-w-0 items-center justify-between gap-2 sm:w-auto"><Card.Title class="min-w-0 flex-1 truncate text-base sm:flex-none sm:whitespace-nowrap">{text.teamMonthlyStatus}</Card.Title><Skeleton class="h-11 w-36 shrink-0 sm:hidden" /></div><div class="flex w-full min-w-0 flex-col gap-[10px] sm:w-auto"><Skeleton class="hidden h-8 w-40 sm:block" /></div></Card.Header><Card.Content class="overflow-hidden">
				<div class="overflow-hidden rounded-md border"><div class="grid grid-cols-[4.5rem_minmax(0,1fr)] border-b bg-muted"><div class="border-r"></div><div class="flex flex-col gap-1 px-2 py-2"><div class="flex items-center gap-2"><Skeleton class="size-7 rounded-full" /><Skeleton class="h-4 w-24" /></div><Skeleton class="ml-auto h-5 w-16" /></div></div>
				<div class="divide-y">{#each Array.from({ length: rowCount }) as _, index (index)}<div class="grid h-12 grid-cols-[4.5rem_minmax(0,1fr)] items-center gap-2"><div class="px-2"><Skeleton class="h-4 w-12" /></div><div class="space-y-2 px-2"><Skeleton class="h-3 w-24" /><Skeleton class="h-1.5 w-full rounded-full" /></div></div>{/each}</div></div>
			</Card.Content></Card.Root>
		{:else if kind === 'members'}
			<Card.Root class="gap-0 py-0"><Card.Content class="flex flex-col gap-0.5 p-2">
				{#each Array.from({ length: rowCount }) as _, index (index)}
					<div class="flex min-w-0 items-center gap-2 rounded-lg px-2 py-1.5"><span class="flex min-h-11 min-w-0 flex-1 items-center gap-3"><Skeleton class="size-9 shrink-0 rounded-full" /><span class="grid min-w-0 flex-1 gap-1"><Skeleton class="h-4 w-28 max-w-full" /><Skeleton class="h-4 w-20 max-w-full" /><Skeleton class="mt-1 h-1.5 w-full rounded-full" /></span></span><span class="h-9 w-[108px] shrink-0"></span></div>
				{/each}
			</Card.Content></Card.Root>
		{:else}
			<div class="divide-y rounded-xl border">
				{#each Array.from({ length: rowCount }) as _, index (index)}
					<div class="space-y-2 px-6 py-3"><div class="flex items-center gap-3"><Skeleton class="size-9 shrink-0 rounded-full" /><div class="min-w-0 flex-1 space-y-2"><Skeleton class="h-5 w-24" /><Skeleton class="h-3 w-36 max-w-full" /></div><Skeleton class="h-5 w-14" /></div><div class="pl-12"><Skeleton class="h-4 w-3/4" /></div></div>
				{/each}
			</div>
		{/if}
	</div>
</div>
