<script lang="ts">
	import { Button } from '$lib/components/ui/button';
	import { Skeleton } from '$lib/components/ui/skeleton';
	import PlusIcon from '@lucide/svelte/icons/plus';
	import XIcon from '@lucide/svelte/icons/x';
	import { displayPersonName } from '$lib/person-name.svelte';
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
		...(participantFilterIDs.length > 0 ? [{ key: 'participants', name: text.participants, value: participantNames(), clear: () => setParticipantFilterIDs([]) }] : [])
	]);

	function labelOf(options: Option[], value: string): string {
		return options.find((option) => option.value === value)?.label ?? value;
	}

	function participantNames(): string {
		return participantFilterIDs.map((memberID) => displayPersonName(labelOf(participantOptions, memberID))).join(', ');
	}
</script>

{#if !isViewerKnown}
	<div class="flex items-center" aria-hidden="true">
		<span class="inline-flex h-7 shrink-0 items-center gap-1 rounded-full border bg-muted/40 px-2.5 text-xs">
			<span class="text-muted-foreground">{text.participants}</span>
			<Skeleton class="h-3 w-10" />
		</span>
	</div>
{:else if chips.length > 0}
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
		<Button variant="ghost" size="sm" class="h-7 shrink-0 gap-1 px-2 text-xs text-muted-foreground" onclick={openFilters}>
			<PlusIcon />
			{text.addFilter}
		</Button>
		<Button variant="ghost" size="sm" class="ml-auto h-7 shrink-0 px-2 text-xs text-muted-foreground" onclick={resetFilters}>{text.reset}</Button>
	</div>
{/if}
