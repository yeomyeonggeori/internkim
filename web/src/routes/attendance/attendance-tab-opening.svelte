<script lang="ts">
	import { Skeleton } from '$lib/components/ui/skeleton';
	import AttendancePending from './attendance-pending.svelte';
	import UnknownPerson from './shared/unknown-person.svelte';

	let { title, description }: { title: string; description?: string } = $props();
</script>

<section class="mx-auto w-full max-w-7xl">
	<h1 class="text-2xl font-semibold tracking-tight">{title}</h1>
	{#if description}
		<p class="mt-1 text-sm text-muted-foreground">{description}</p>
	{:else}
		<div class="mt-1 flex h-5 items-center" aria-hidden="true"><Skeleton class="h-3.5 w-72 max-w-full" /></div>
	{/if}
	<AttendancePending />
	<div class="mt-5 rounded-lg border px-4 py-4"><UnknownPerson /></div>
</section>
