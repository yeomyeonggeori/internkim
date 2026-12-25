<script lang="ts">
	import { Badge } from '$lib/components/ui/badge';
	import { Skeleton } from '$lib/components/ui/skeleton';
	import { circleName } from '$lib/data-room/model';
	import { dataRoomText } from '$lib/data-room/text';
	import { currentLocale } from '$lib/i18n/locale.svelte';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import type { CompanyCirclesState } from './company-circles-state.svelte';

	let { memberID, circles }: { memberID: string; circles: CompanyCirclesState } = $props();

	const text = createPageText(dataRoomText);
</script>

{#if circles.listed}
	<div class="flex flex-wrap gap-1">
		{#each circles.circlesOf(memberID) as circle (circle.id)}
			<Badge variant="secondary" class="max-w-full"><span class="truncate">{circleName(circle, currentLocale.value)}</span></Badge>
		{:else}
			<span class="text-[13px] leading-4.5 text-muted-foreground">{text.noCircles}</span>
		{/each}
	</div>
{:else if !circles.loadError}
	<Skeleton aria-hidden="true" class="h-5 w-16" />
{/if}
