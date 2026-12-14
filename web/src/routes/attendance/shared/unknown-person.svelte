<script lang="ts">
	import { Skeleton } from '$lib/components/ui/skeleton';
	import { cn } from '$lib/utils';

	let { avatarClass = 'size-8', class: className = '' }: { avatarClass?: string; class?: string } = $props();
</script>

<span class={cn('flex min-w-0 items-center gap-3', className)} aria-hidden="true">
	<Skeleton class={cn('shrink-0 rounded-full', avatarClass)} />
	<span class="grid min-w-0">
		<Skeleton class="my-0.75 h-3.5 w-16" />
		<Skeleton class="my-0.5 h-3 w-28 max-w-full" />
	</span>
</span>
