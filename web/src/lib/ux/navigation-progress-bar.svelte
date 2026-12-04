<script lang="ts">
	import { navigating } from '$app/state';
	import { createDelayedVisible } from './delayed-visible.svelte';

	const indicator = createDelayedVisible(() => Boolean(navigating.to), {
		delayMs: 200,
		minVisibleMs: 220
	});
</script>

{#if indicator.visible}
	<div
		aria-hidden="true"
		class="nav-progress-track pointer-events-none fixed inset-x-0 top-0 z-(--layer-tooltip) h-0.5 overflow-hidden bg-transparent"
	>
		<div class="nav-progress-bar h-full w-1/3 bg-primary/80"></div>
	</div>
{/if}

<style>
	.nav-progress-bar {
		animation: nav-progress-slide 1.1s cubic-bezier(0.4, 0, 0.2, 1) infinite;
		will-change: transform;
	}

	@keyframes nav-progress-slide {
		0% {
			transform: translateX(-100%);
		}
		100% {
			transform: translateX(350%);
		}
	}

	@media (prefers-reduced-motion: reduce) {
		.nav-progress-bar {
			animation: none;
			width: 100%;
			opacity: 0.5;
		}
	}
</style>
