<script lang="ts">
	import { Button } from '$lib/components/ui/button';
	import * as Collapsible from '$lib/components/ui/collapsible';
	import ChevronRightIcon from '@lucide/svelte/icons/chevron-right';
	import type { Snippet } from 'svelte';

	let { label, open = $bindable(false), children }: { label: string; open?: boolean; children: Snippet } = $props();
</script>

<Collapsible.Root bind:open class="group/fold">
	<Collapsible.Trigger>
		{#snippet child({ props })}
			<Button {...props} variant="ghost" class="h-auto min-h-12 w-full justify-start gap-2 rounded-none px-4 py-2 text-left whitespace-normal text-muted-foreground">
				<ChevronRightIcon class="transition-transform group-data-[state=open]/fold:rotate-90" />{label}
			</Button>
		{/snippet}
	</Collapsible.Trigger>
	<Collapsible.Content class="divide-y border-t">{@render children()}</Collapsible.Content>
</Collapsible.Root>
