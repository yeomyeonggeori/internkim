<script lang="ts">
	import { Skeleton } from '$lib/components/ui/skeleton';
	import UnknownProgress from '../shared/unknown-progress.svelte';
</script>

<div class="flex min-w-0 items-center gap-2 rounded-lg px-2 py-1.5" aria-hidden="true" data-testid="team-employee-unknown">
	<span class="flex min-h-11 min-w-0 flex-1 items-center gap-3">
		<Skeleton class="size-9 shrink-0 rounded-full" />
		<span class="grid min-w-0 flex-1 gap-0.5">
			<Skeleton class="my-0.75 h-3.5 w-20" />
			<span class="flex items-center gap-1.5"><Skeleton class="h-5 w-12" /><Skeleton class="my-0.5 h-3 w-14" /></span>
			<UnknownProgress class="mt-1" />
		</span>
	</span>
	<span class="h-9 w-27 shrink-0"></span>
</div>
