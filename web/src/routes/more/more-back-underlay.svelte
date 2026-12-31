<script lang="ts">
	import type { MoreBackTarget } from '$lib/components/more-navigation';
	import { showPagePicture, type PagePicture } from '$lib/components/page-picture';
	import MoreMenu from './more-menu.svelte';

	let { target, picture, style }: { target: MoreBackTarget; picture: PagePicture | undefined; style: string | undefined } = $props();
</script>

<div data-back-underlay aria-hidden="true" inert {style} class="absolute inset-0 flex overflow-hidden **:animate-none! **:transition-none!">
	{#if target.kind === 'more'}
		<div data-app-page-frame class="flex min-h-0 flex-1 flex-col overflow-hidden *:shrink-0">
			<MoreMenu />
		</div>
	{:else if picture}
		<div class="flex min-w-0 flex-1" {@attach showPagePicture(picture)}></div>
	{/if}
</div>
