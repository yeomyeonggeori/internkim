<script lang="ts">
	import { Separator } from '$lib/components/ui/separator';
	import { Skeleton } from '$lib/components/ui/skeleton';
	import { createDelayedVisible } from '$lib/ux';

	type Props = {
		note: string | undefined;
		label: string;
	};

	let { note, label }: Props = $props();
	const pendingNote = createDelayedVisible(() => note === undefined, { delayMs: 120, minVisibleMs: 180 });
</script>

{#if note?.trim()}
	<Separator />
	<div>
		<p class="text-xs text-muted-foreground">{label}</p>
		<p class="mt-1 whitespace-pre-wrap break-words text-sm leading-6">{note}</p>
	</div>
{:else if note === undefined && pendingNote.visible}
	<Separator />
	<div role="status" aria-busy="true" aria-label={label}>
		<p class="text-xs text-muted-foreground">{label}</p>
		<div class="mt-2 grid gap-2" aria-hidden="true">
			<Skeleton class="h-4 w-5/6" />
			<Skeleton class="h-4 w-2/3" />
		</div>
	</div>
{/if}
