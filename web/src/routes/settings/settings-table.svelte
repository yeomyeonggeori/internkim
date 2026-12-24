<script lang="ts">
	import * as Table from '$lib/components/ui/table';
	import type { Snippet } from 'svelte';

	let { label, head, children }: { label: string; head: Snippet; children: Snippet } = $props();
</script>

<Table.Root
	aria-label={label}
	class="table-fixed [&_:is(td,th)]:px-3 [&_:is(td,th)]:whitespace-normal [&_:is(td,th):first-child]:pl-4 [&_:is(td,th):last-child]:pr-4 [&_thead_th]:text-[13px] [&_thead_th]:text-muted-foreground"
>
	<Table.Header>
		<Table.Row class="hover:bg-transparent">{@render head()}</Table.Row>
	</Table.Header>
	<Table.Body>{@render children()}</Table.Body>
</Table.Root>
