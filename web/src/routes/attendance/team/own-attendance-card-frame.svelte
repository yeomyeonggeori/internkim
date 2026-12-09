<script lang="ts">
	import type { Snippet } from 'svelte';
	import * as Card from '$lib/components/ui/card';

	let {
		identity,
		workedTime,
		progress,
		shifts,
		action
	}: {
		identity: Snippet;
		workedTime: Snippet;
		progress: Snippet<[string]>;
		shifts: Snippet;
		action: Snippet;
	} = $props();
</script>

<Card.Content class="py-3 sm:py-4">
	<div class="flex items-start justify-between gap-3">
		{@render identity()}
		<div class="shrink-0 text-right" data-testid="own-worked-time">{@render workedTime()}</div>
	</div>
	{@render progress('mt-3 h-3 max-sm:h-1.5')}
	<div class="mt-3 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
		<dl
			class="grid grid-cols-[auto_auto_minmax(0,1fr)] items-center gap-x-4 gap-y-1.5 text-xs tabular-nums sm:grid-cols-[auto_auto_auto]"
			data-testid="own-shifts"
		>
			{@render shifts()}
		</dl>
		<div class="w-full sm:w-auto">{@render action()}</div>
	</div>
</Card.Content>
