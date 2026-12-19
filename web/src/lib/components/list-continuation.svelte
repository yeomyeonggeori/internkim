<script lang="ts" module>
	import type { Attachment } from 'svelte/attachments';

	const scrollingOverflows = ['auto', 'scroll'];
	const prefetchMargin = '0px 0px 480px 0px';

	function scrollParentOf(element: HTMLElement): HTMLElement | null {
		for (let parent = element.parentElement; parent; parent = parent.parentElement) {
			if (scrollingOverflows.includes(getComputedStyle(parent).overflowY)) return parent;
		}
		return null;
	}

	function continueOnReach(continueList: () => unknown): Attachment<HTMLElement> {
		return (sentinel) => {
			const observer = new IntersectionObserver(
				(entries) => {
					if (entries.some((entry) => entry.isIntersecting)) void continueList();
				},
				{ root: scrollParentOf(sentinel), rootMargin: prefetchMargin }
			);
			observer.observe(sentinel);
			return () => observer.disconnect();
		};
	}
</script>

<script lang="ts">
	import type { Snippet } from 'svelte';
	import { Button } from '$lib/components/ui/button';

	let {
		hasMore,
		isContinuing,
		hasFailed,
		continueList,
		loadingLabel,
		failureLabel,
		retryLabel,
		placeholder
	}: {
		hasMore: boolean;
		isContinuing: boolean;
		hasFailed: boolean;
		continueList: () => unknown;
		loadingLabel: string;
		failureLabel: string;
		retryLabel: string;
		placeholder: Snippet;
	} = $props();
</script>

{#if hasFailed}
	<div role="alert" class="flex items-center justify-center gap-1 px-4 py-3 text-sm text-muted-foreground">
		<span>{failureLabel}</span>
		<Button variant="link" size="sm" class="h-auto px-1" onclick={() => continueList()}>{retryLabel}</Button>
	</div>
{:else if isContinuing}
	<div role="status" aria-busy="true">
		<span class="sr-only">{loadingLabel}</span>
		<div aria-hidden="true">{@render placeholder()}</div>
	</div>
{:else if hasMore}
	<div aria-hidden="true" class="h-px" {@attach continueOnReach(continueList)}></div>
{/if}
