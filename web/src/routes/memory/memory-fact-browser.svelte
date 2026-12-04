<script lang="ts">
	import { page } from '$app/state';
	import RefreshButton from '$lib/components/refresh-button.svelte';
	import { onMount, tick, type Snippet } from 'svelte';
	import { MediaQuery } from 'svelte/reactivity';
	import { currentLocale } from '$lib/i18n/locale.svelte';
	import { Badge } from '$lib/components/ui/badge';
	import SearchIcon from '@lucide/svelte/icons/search';
	import BookOpenIcon from '@lucide/svelte/icons/book-open';
	import ArrowLeftIcon from '@lucide/svelte/icons/arrow-left';
	import XIcon from '@lucide/svelte/icons/x';
	import * as Alert from '$lib/components/ui/alert';
	import { Button, type ButtonVariant } from '$lib/components/ui/button';
	import { Checkbox } from '$lib/components/ui/checkbox';
	import * as Field from '$lib/components/ui/field';
	import * as InputGroup from '$lib/components/ui/input-group';
	import { Skeleton } from '$lib/components/ui/skeleton';
	import * as Empty from '$lib/components/ui/empty';
	import { cn } from '$lib/utils';
	import MemoryFactDetail from './memory-fact-detail.svelte';
	import MemoryImportance from './memory-importance.svelte';
	import MemoryLayerStack from './memory-layer-stack.svelte';
	import type { ListedCircle } from '$lib/data-room/schemas';
	import { fetchCircles, fetchMemoryFacts, type MemoryLayer, type MemoryFactsResponse } from './memory-facts-api';
	import { filterMemoryFacts, groupFactsByLayer, isCurrentMemory, memoryLayerKey, memoryScopeLabel, memoryWhen } from './memory-workbench-model';
	import type { MemoryText } from './text';
	import { isMemoryAccessDenied } from './memory-read-error';
	import { clearCachedMemory, getCachedMemory, setCachedMemory } from './memory-cache';

	let { text, scheduleLink }: { text: MemoryText; scheduleLink: Snippet<[ButtonVariant]> } = $props();
	const cacheScope = page.data.workspaceScope ?? '';
	const cachedMemory = getCachedMemory(cacheScope);
	const isPhone = new MediaQuery('(max-width: 639px)');
	let detailPanel = $state<HTMLElement | null>(null);
	let memory = $state<MemoryFactsResponse | null>(cachedMemory?.memory ?? null);
	let circles = $state<ListedCircle[]>(cachedMemory?.circles ?? []);
	let selectedFactID = $state('');
	let selectedLayerKey = $state('all');
	let query = $state('');
	let isLoading = $state(!cachedMemory);
	let includesPrevious = $state(false);
	let hasLoadError = $state(false);
	let requestSequence = 0;
	const errorMessage = $derived(hasLoadError ? text.loadFailed : '');
	const scopeLabel = (layer: MemoryLayer) => memoryScopeLabel(layer, circles, text, currentLocale.value);
	const countOf = (key: string) => (memory?.facts ?? []).filter((fact) => memoryLayerKey(fact) === key && isCurrentMemory(fact)).length;
	const searchedFacts = $derived(filterMemoryFacts(memory?.facts ?? [], query, scopeLabel));
	const visibleFacts = $derived(searchedFacts.filter((fact) => (includesPrevious || isCurrentMemory(fact)) && (selectedLayerKey === 'all' || memoryLayerKey(fact) === selectedLayerKey)));
	const factGroups = $derived(groupFactsByLayer(memory?.layers ?? [], visibleFacts));
	const selectedFact = $derived(visibleFacts.find((fact) => fact.factID === selectedFactID));
	const isSearching = $derived(query.trim().length > 0);

	onMount(() => { void loadMemory(); });

	async function loadMemory(): Promise<void> {
		const requestID = ++requestSequence;
		isLoading = true;
		hasLoadError = false;
		try {
			const [response, knownCircles] = await Promise.all([fetchMemoryFacts(), fetchCircles()]);
			if (requestID !== requestSequence) return;
			memory = response;
			circles = knownCircles;
			setCachedMemory(cacheScope, { memory: response, circles: knownCircles });
		} catch (error) {
			if (requestID !== requestSequence) return;
			if (isMemoryAccessDenied(error)) {
				clearCachedMemory(cacheScope);
				memory = null;
				circles = [];
				selectedFactID = '';
				selectedLayerKey = 'all';
			}
			hasLoadError = true;
		} finally {
			if (requestID === requestSequence) isLoading = false;
		}
	}

	async function selectFact(factID: string): Promise<void> {
		selectedFactID = factID;
		if (!isPhone.current) return;
		await tick();
		detailPanel?.scrollIntoView({ block: 'start' });
	}

	function clearSearch(): void {
		query = '';
		selectedFactID = '';
	}

	function showAllMemories(): void {
		clearSearch();
		selectedLayerKey = 'all';
		includesPrevious = true;
	}

	function removeForgottenFact(factID: string): void {
		if (!memory) return;
		memory = { ...memory, facts: memory.facts.filter((fact) => fact.factID !== factID) };
		setCachedMemory(cacheScope, { memory, circles });
		if (selectedFactID === factID) selectedFactID = '';
	}
</script>

<div class="grid min-w-0 gap-6 max-sm:gap-0 lg:grid-cols-[16rem_minmax(0,1fr)] lg:items-start">
<aside class={cn('flex min-w-0 flex-col gap-5', selectedFact && 'max-sm:hidden')} aria-label={text.layersTitle}>
		{#if memory}
			<MemoryLayerStack layers={memory.layers} selectedKey={selectedLayerKey} {countOf} labelOf={scopeLabel} onSelect={(key) => { selectedLayerKey = key; selectedFactID = ''; }} {text} />
		{:else if isLoading}
			<div aria-hidden="true" class="flex min-h-12 items-center gap-6 border-b px-3 sm:hidden">
				<span class="flex items-center gap-1 text-sm font-medium">{text.allLayers}<Skeleton class="h-3 w-4" /></span>
				{#each [0, 1] as layer (layer)}<Skeleton class="h-4 w-14" />{/each}
			</div>
			<section aria-hidden="true" class="flex flex-col gap-3 max-sm:hidden">
				<div class="flex flex-col gap-1">
					<h2 class="text-sm font-semibold">{text.layersTitle}</h2>
					<p class="text-xs text-muted-foreground">{text.layersRule}</p>
				</div>
				<div class="flex flex-col gap-1.5">
					<div class="flex w-full min-w-0 items-center gap-2.5 rounded-md border px-3 py-2">
						<span class="min-w-0 flex-1 truncate text-sm font-medium">{text.allLayers}</span>
						<Skeleton class="h-3 w-5 shrink-0" />
					</div>
					<div class="flex flex-col">{#each [0, 1, 2, 3] as layer (layer)}<div class="py-0.75"><Skeleton class="h-10 w-full" /></div>{/each}</div>
					<div class="flex flex-col gap-0.5 rounded-md border border-dashed px-3 py-2.5 text-xs text-muted-foreground">
						<span class="text-sm font-medium text-foreground">{text.recordFloor}</span>{text.recordFloorDescription}
					</div>
				</div>
			</section>
		{/if}
</aside>
<div class="flex min-w-0 flex-col rounded-xl border bg-background max-sm:-mx-4 max-sm:rounded-none max-sm:border-0">
	<div class={cn('flex min-w-0 flex-col gap-4 p-4', selectedFact && 'max-sm:hidden')}>
	<div class="flex min-w-0 items-center gap-2">
	<form role="search" class="flex min-w-0 flex-1 flex-col gap-3" onsubmit={(event) => event.preventDefault()}>
		<Field.FieldGroup>
			<Field.Field>
				<Field.Label for="memory-search" class="sr-only">{text.searchPrompt}</Field.Label>
				<InputGroup.Root>
					<InputGroup.Addon align="inline-start"><SearchIcon /></InputGroup.Addon>
					<InputGroup.Input id="memory-search" bind:value={query} placeholder={text.searchPlaceholder} />
					{#if query}
						<InputGroup.Addon align="inline-end">
							<InputGroup.Button type="button" size="icon-xs" onclick={clearSearch} aria-label={text.clearSearch}><XIcon /></InputGroup.Button>
						</InputGroup.Addon>
					{/if}
				</InputGroup.Root>
			</Field.Field>
		</Field.FieldGroup>
	</form>
	<div class="shrink-0 sm:hidden">{@render scheduleLink('ghost')}</div>
	</div>

	<div class={cn('flex flex-wrap items-center justify-between gap-3', !memory && 'max-sm:hidden')}>
			<p class="flex min-w-0 items-center gap-2 text-sm text-muted-foreground" aria-live="polite">{#if memory}{isSearching ? text.searchResults : text.currentMemories} · {text.visibleCountTemplate.replace('{count}', String(visibleFacts.length))}{:else if isLoading}{text.currentMemories} · <Skeleton aria-hidden="true" class="h-4 w-12" />{/if}</p>
		<div class="flex shrink-0 items-center gap-3">
			<Field.Field orientation="horizontal" class="w-auto">
				<Checkbox id="memory-include-previous" bind:checked={includesPrevious} />
				<Field.Content><Field.Label for="memory-include-previous">{text.showPrevious}</Field.Label></Field.Content>
			</Field.Field>
			<RefreshButton variant="ghost" size="icon-sm" disabled={isLoading} refresh={loadMemory} label={text.refresh} />
		</div>
	</div>
	</div>
	{#if errorMessage}
		<div class="px-4 pb-4">
			<Alert.Root variant="destructive">
				<Alert.Description>{errorMessage}</Alert.Description>
				{#if isPhone.current}
					<div class="pt-2">{@render retryButton()}</div>
				{:else}
					<Alert.Action>{@render retryButton()}</Alert.Action>
				{/if}
			</Alert.Root>
		</div>
	{/if}
		{#if isLoading && !memory}
			<div class="grid min-w-0 border-t xl:min-h-[28rem] xl:grid-cols-[minmax(0,0.85fr)_minmax(0,1fr)]" role="status" aria-label={text.loading} aria-busy="true" data-testid="memory-loading-skeleton">
				<div aria-hidden="true"><div class="border-b bg-muted/30 px-4 py-2"><Skeleton class="h-4 w-24" /></div>{#each [0, 1, 2, 3] as row (row)}<div class="grid gap-3 border-b px-4 py-5"><div class="flex items-start gap-3"><div class="grid flex-1 gap-2"><Skeleton class="h-4 w-full" /><Skeleton class="h-4 w-4/5" /></div><Skeleton class="h-3 w-8" /></div><Skeleton class="h-3 w-28" /></div>{/each}</div>
				<div class="hidden min-h-[28rem] items-center justify-center border-l xl:flex"><Empty.Root class="min-h-[28rem]"><Empty.Header><Empty.Media variant="icon"><BookOpenIcon /></Empty.Media><Empty.Title>{text.memoryDetails}</Empty.Title><Empty.Description>{text.selectMemory}</Empty.Description></Empty.Header></Empty.Root></div>
			</div>
	{:else if memory}
		{#if visibleFacts.length > 0}
			<div class={cn('grid min-w-0 border-t xl:min-h-[28rem] xl:grid-cols-[minmax(0,0.85fr)_minmax(0,1fr)]', selectedFact && 'max-sm:border-t-0')}>
				<div class={cn('min-w-0 xl:max-h-[65svh] xl:overflow-y-auto', selectedFact && 'hidden xl:block')}>
					{#each factGroups as group (memoryLayerKey(group.layer))}
						<section aria-label={scopeLabel(group.layer)}>
							<h3 class="flex items-center gap-2 border-b bg-muted/30 px-4 py-2 text-xs font-medium text-muted-foreground">
								<span class="text-foreground">{scopeLabel(group.layer)}</span>
							</h3>
							<div class="divide-y border-b">
								{#each group.facts as fact (fact.factID)}
									<button type="button" aria-pressed={selectedFactID === fact.factID}
										class={cn('grid w-full grid-cols-[minmax(0,1fr)_auto] gap-x-3 gap-y-3 px-4 py-5 text-left transition-colors hover:bg-muted/50 focus-visible:outline-2 focus-visible:outline-ring focus-visible:-outline-offset-2', selectedFactID === fact.factID && 'bg-muted/60')}
										onclick={() => selectFact(fact.factID)}>
										<p class="line-clamp-3 break-words text-sm leading-6">{fact.content}</p>
										<MemoryImportance class="mt-1.5" importance={fact.importance} label={`${text.importance} ${text.importanceTemplate.replace('{count}', String(fact.importance))}`} />
										<div class="col-span-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
											<span>{memoryWhen(fact, text, currentLocale.value)}</span>
											{#if !isCurrentMemory(fact)}<Badge variant="secondary">{text.previousMemory}</Badge>{/if}
										</div>
									</button>
								{/each}
							</div>
						</section>
					{/each}
				</div>
				<aside bind:this={detailPanel} class={cn('min-w-0 scroll-mt-4 xl:max-h-[65svh] xl:overflow-y-auto xl:border-l', !selectedFact && 'hidden xl:block')} aria-label={text.memoryDetails}>
					{#if selectedFact}
						<div class="px-4 pt-3 xl:hidden"><Button variant="ghost" size="sm" onclick={() => selectedFactID = ''}><ArrowLeftIcon data-icon="inline-start" />{text.factListTab}</Button></div>
						{#key selectedFact.factID}
							<MemoryFactDetail fact={selectedFact} scope={scopeLabel(selectedFact)} {text} onForgotten={removeForgottenFact} />
						{/key}
					{:else}
						<Empty.Root class="min-h-[28rem]"><Empty.Header><Empty.Media variant="icon"><BookOpenIcon /></Empty.Media><Empty.Title>{text.memoryDetails}</Empty.Title><Empty.Description>{text.selectMemory}</Empty.Description></Empty.Header></Empty.Root>
					{/if}
				</aside>
			</div>
		{:else if !isLoading && !hasLoadError}
			{@const hasFilters = isSearching || selectedLayerKey !== 'all' || memory.facts.length > 0}
			<Empty.Root class="border-t">
				<Empty.Header>
					<Empty.Title>{isSearching ? text.noSearchResults : hasFilters ? text.noMatchingMemory : text.noVisibleMemory}</Empty.Title>
					<Empty.Description>{isSearching ? text.noSearchDescription : hasFilters ? text.noMatchingDescription : text.browseDescription}</Empty.Description>
				</Empty.Header>
				{#if hasFilters}<Empty.Content><Button variant="outline" size="sm" onclick={showAllMemories}>{text.showAllMemories}</Button></Empty.Content>{/if}
			</Empty.Root>
		{/if}
	{/if}
</div>
</div>

{#snippet retryButton()}
	<Button variant="outline" size="sm" disabled={isLoading} onclick={loadMemory}>{text.retry}</Button>
{/snippet}
