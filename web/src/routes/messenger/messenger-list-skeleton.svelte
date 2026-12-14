<script lang="ts">
	import { Skeleton } from '$lib/components/ui/skeleton';

	type RowKind = 'channel' | 'directMessage' | 'person';
	type RowLook = { list: string; row: string; picture: string; nameWidths: string[] };

	let { label, kind }: { label: string; kind: RowKind } = $props();

	const sidebarRow = 'h-8 gap-2 px-2 *:data-[slot=skeleton]:bg-foreground/8';
	const rowLooks: Record<RowKind, RowLook> = {
		channel: { list: 'gap-1', row: sidebarRow, picture: 'size-4 rounded-sm', nameWidths: ['w-24', 'w-32', 'w-20'] },
		directMessage: { list: 'gap-1', row: sidebarRow, picture: 'size-4 rounded-full', nameWidths: ['w-20', 'w-16'] },
		person: { list: '', row: 'gap-3 p-2', picture: 'size-8 rounded-full', nameWidths: ['w-20', 'w-16', 'w-24'] }
	};
	const look = $derived(rowLooks[kind]);
</script>

<div role="status" aria-busy="true" data-messenger-list-skeleton>
	<span class="sr-only">{label}</span>
	<div aria-hidden="true" class="flex flex-col {look.list}">
		{#each look.nameWidths as nameWidth (nameWidth)}
			<div class="flex items-center {look.row}">
				<Skeleton class="shrink-0 {look.picture}" />
				<Skeleton class="h-3.5 {nameWidth}" />
			</div>
		{/each}
	</div>
</div>
