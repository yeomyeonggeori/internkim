<script lang="ts">
	import { Button } from '$lib/components/ui/button';
	import { Skeleton } from '$lib/components/ui/skeleton';
	import PlusIcon from '@lucide/svelte/icons/plus';
	import XIcon from '@lucide/svelte/icons/x';
	import { displayPersonName } from '$lib/person-name.svelte';
	import PersonChip from '$lib/components/person-chip.svelte';
	import { taskText } from './text';
	import type { PageText } from '$lib/i18n/page-text.svelte';

	type Option = { value: string; label: string };

	type FilterChip = { key: string; name: string; value: string; clear: () => void };

	type Props = {
		searchText: string;
		statusFilter: string;
		businessFilter: string;
		typeFilter: string;
		participantFilterIDs: string[];
		isViewerKnown: boolean;
		statusOptions: Option[];
		participantOptions: Option[];
		businessOptions: Option[];
		typeOptions: Option[];
		text: PageText<typeof taskText>['filters'];
		resetFilters: () => void;
		setParticipantFilterIDs: (memberIDs: string[]) => void;
		openFilters: () => void;
	};

	let {
		searchText = $bindable(''),
		statusFilter = $bindable('all'),
		businessFilter = $bindable('all'),
		typeFilter = $bindable('all'),
		participantFilterIDs,
		isViewerKnown,
		statusOptions,
		participantOptions,
		businessOptions,
		typeOptions,
		text,
		resetFilters,
		setParticipantFilterIDs,
		openFilters
	}: Props = $props();

	const chips = $derived<FilterChip[]>([
		...(searchText.trim() ? [{ key: 'search', name: text.search, value: searchText.trim(), clear: () => { searchText = ''; } }] : []),
		...(statusFilter !== 'all' ? [{ key: 'status', name: text.status, value: labelOf(statusOptions, statusFilter), clear: () => { statusFilter = 'all'; } }] : []),
		...(typeFilter !== 'all' ? [{ key: 'type', name: text.type, value: labelOf(typeOptions, typeFilter), clear: () => { typeFilter = 'all'; } }] : []),
		...(businessFilter !== 'all' ? [{ key: 'business', name: text.business, value: labelOf(businessOptions, businessFilter), clear: () => { businessFilter = 'all'; } }] : []),
	]);
	const hasAnyFilter = $derived(chips.length > 0 || participantFilterIDs.length > 0);

	function labelOf(options: Option[], value: string): string {
		return options.find((option) => option.value === value)?.label ?? value;
	}

	function participantName(memberID: string): string {
		return displayPersonName(labelOf(participantOptions, memberID));
	}

	function removeParticipant(memberID: string): void {
		setParticipantFilterIDs(participantFilterIDs.filter((participantID) => participantID !== memberID));
	}
</script>

{#if !isViewerKnown}
	<div class="flex items-center" aria-hidden="true">
		<span class="inline-flex h-7 shrink-0 items-center gap-1 rounded-full border bg-muted/40 px-2.5 text-xs">
			<span class="text-muted-foreground">{text.participants}</span>
			<Skeleton class="h-3 w-10" />
		</span>
	</div>
{:else if hasAnyFilter}
	<div class="flex flex-wrap items-center gap-1.5 @max-[719px]/task:flex-nowrap @max-[719px]/task:overflow-x-auto @max-[719px]/task:no-scrollbar" data-task-filter-chips>
		{#each chips as chip (chip.key)}
			<span class="inline-flex h-7 shrink-0 items-center gap-1 rounded-full border bg-muted/40 pr-1 pl-2.5 text-xs">
				<span class="text-muted-foreground">{chip.name}</span>
				<span class="max-w-48 truncate font-medium">{chip.value}</span>
				<Button variant="ghost" size="icon-xs" class="size-5 rounded-full text-muted-foreground" aria-label={text.removeFilter.replace('{name}', chip.name)} onclick={chip.clear}>
					<XIcon />
				</Button>
			</span>
		{/each}
		{#each participantFilterIDs as memberID (memberID)}
			<PersonChip name={participantName(memberID)} {memberID} seed={memberID} class="h-7 shrink-0 gap-1.5 pr-1 pl-1 text-xs [&>:first-child]:size-5">
				<Button variant="ghost" size="icon-xs" class="size-5 rounded-full text-muted-foreground [&_svg]:size-3.5!" aria-label={text.removeFilter.replace('{name}', participantName(memberID))} onclick={() => removeParticipant(memberID)}>
					<XIcon />
				</Button>
			</PersonChip>
		{/each}
		<Button variant="ghost" size="sm" class="h-7 shrink-0 gap-1 px-2 text-xs text-muted-foreground" onclick={openFilters}>
			<PlusIcon />
			{text.addFilter}
		</Button>
		<Button variant="ghost" size="sm" class="ml-auto h-7 shrink-0 px-2 text-xs text-muted-foreground" onclick={resetFilters}>{text.reset}</Button>
	</div>
{/if}
