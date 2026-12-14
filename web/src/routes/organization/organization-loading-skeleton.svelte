<script lang="ts">
	import Building2Icon from '@lucide/svelte/icons/building-2';
	import * as Item from '$lib/components/ui/item';
	import { Skeleton } from '$lib/components/ui/skeleton';
	import MemberCardSkeleton from '$lib/components/member/member-card-skeleton.svelte';
	import MemberCellSkeleton from '$lib/components/member/member-cell-skeleton.svelte';

	let { label, organizationName }: { label: string; organizationName: string } = $props();
	const personCount = 3;
</script>

<div class="pt-4 pb-6 max-sm:pt-1" data-testid="organization-skeleton" role="status" aria-label={label} aria-busy="true">
	<div aria-hidden="true" class="min-w-0 pb-3">
		<div class="flex h-9 items-center gap-1 pr-2 pl-2">
			<span class="text-muted-foreground grid size-6 shrink-0 place-items-center"><Building2Icon class="size-4" /></span>
			<span class="min-w-0 truncate text-sm font-medium">{organizationName}</span>
			<Skeleton class="h-[18px] w-8 rounded-[6px]" />
		</div>
		<Item.Group class="animate-skeleton-still grid grid-cols-1 gap-2 pr-2 pl-9 max-sm:gap-0 sm:grid-cols-[repeat(auto-fill,minmax(11rem,1fr))]">
			{#each { length: personCount } as _, personIndex (personIndex)}
				<div class="sm:hidden"><MemberCellSkeleton /></div>
				<div class="max-sm:hidden"><MemberCardSkeleton /></div>
			{/each}
		</Item.Group>
	</div>
</div>
