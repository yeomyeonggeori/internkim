<script lang="ts">
	import PageNotice from '$lib/components/page-notice.svelte';
	import TriangleAlertIcon from '@lucide/svelte/icons/triangle-alert';
	import { userFacingFailure } from '$lib/user-facing-failure';
	import { Skeleton } from '$lib/components/ui/skeleton';
	import DecisionTable from './decision-table.svelte';
	import ExchangeView from './exchange-view.svelte';
	import FactList, { type Fact } from './fact-list.svelte';
	import { decisionMessageKeys, decisionRows, fetchLLMCallExchange, type Exchange, type LLMCallRecord } from './llm-calls';
	import type { TasksText } from './text';

	let { llmCallID, record, text, isModelInHeader = false }: { llmCallID?: string; record: LLMCallRecord; text: TasksText; isModelInHeader?: boolean } = $props();

	let exchangeRequest: Promise<Exchange> | undefined;

	const messageKeys = $derived(decisionMessageKeys(record));
	const facts = $derived(callFacts());

	function callFacts(): Fact[] {
		const facts: Fact[] = [];
		if (record.model && !isModelInHeader) facts.push({ label: text.factModel, value: record.model, isIdentifier: true });
		if (record.provider) facts.push({ label: text.factProvider, value: record.provider, isIdentifier: true });
		if (record.promptTokens > 0 || record.completionTokens > 0) {
			facts.push({ label: text.factTokens, value: `${record.promptTokens.toLocaleString()} → ${record.completionTokens.toLocaleString()}` });
		}
		return facts;
	}

	function exchangeOnce(llmCallID: string): Promise<Exchange> {
		exchangeRequest ??= fetchLLMCallExchange(llmCallID);
		return exchangeRequest;
	}

	function loadErrorOf(error: unknown): string {
		return userFacingFailure('Loading the model call failed', error, { failed: text.exchangeLoadError });
	}
</script>

{#if record.error}
	<p class="text-xs text-destructive">{record.error}</p>
{/if}
{#snippet decisionTables()}
	{#each messageKeys as messageKey (messageKey)}
		<div class="overflow-x-auto rounded-md border">
			{#if messageKeys.length > 1}
				<p class="border-b px-3 py-1.5 font-mono text-xs text-muted-foreground">{messageKey}</p>
			{/if}
			<DecisionTable rows={decisionRows(record, messageKey)} {text} />
		</div>
	{/each}
{/snippet}

{#snippet knownCall()}
	<FactList {facts} />
	{@render decisionTables()}
{/snippet}

{#if !llmCallID}
	{@render knownCall()}
{:else}
	{#await exchangeOnce(llmCallID)}
		<div class="flex min-w-0 flex-col gap-3" data-testid="exchange-loading-skeleton">
			{@render knownCall()}
			<div role="status" aria-label={text.requestAsSent} aria-busy="true" class="border-t pt-3 text-sm leading-relaxed">
				<div aria-hidden="true">
					<div class="flex h-[1lh] items-center"><Skeleton class="h-4 w-4/5" /></div>
					<div class="flex h-[1lh] items-center"><Skeleton class="h-4 w-3/5" /></div>
					<div class="flex h-[1lh] items-center"><Skeleton class="h-4 w-2/3" /></div>
				</div>
			</div>
		</div>
	{:then exchange}
		<ExchangeView {exchange} callFacts={facts} {text}>
			{@render decisionTables()}
		</ExchangeView>
	{:catch error}
		{@render knownCall()}
		<PageNotice icon={TriangleAlertIcon} title={loadErrorOf(error)} />
	{/await}
{/if}
