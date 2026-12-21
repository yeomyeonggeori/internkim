<script lang="ts">
	import { page } from '$app/state';
	import { appNavigation } from '$lib/components/app-navigation.svelte';
	import { appShellText } from '$lib/i18n/app-shell-text';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import ArrowLeftIcon from '@lucide/svelte/icons/arrow-left';

	const text = createPageText(appShellText);
	const defaultTop = 12;
	let frame = $state<HTMLElement | null>(null);
	let top = $state(defaultTop);

	function topBesideHeaderOf(container: HTMLElement, circle: HTMLElement): number {
		const header = container.querySelector<HTMLElement>('[data-app-shell-scroll] [data-page-header]');
		if (!header) return defaultTop;
		const headerBox = header.getBoundingClientRect();
		const containerTop = container.getBoundingClientRect().top;
		return headerBox.top - containerTop + (headerBox.height - circle.offsetHeight) / 2;
	}

	$effect(() => {
		void page.url.pathname;
		const circle = frame;
		const container = circle?.parentElement;
		if (!circle || !container) return;
		const align = () => (top = topBesideHeaderOf(container, circle));
		const observer = new MutationObserver(align);
		observer.observe(container, { childList: true, subtree: true });
		align();
		return () => observer.disconnect();
	});
</script>

<a
	bind:this={frame}
	href={appNavigation.morePath}
	aria-label={text.backToMore}
	style:top="{top}px"
	class="frosted-surface text-muted-foreground hover:text-foreground focus-visible:ring-ring absolute left-3 z-20 flex size-9 items-center justify-center rounded-full border outline-none focus-visible:ring-2 active:scale-95 transition-[color,scale] duration-100 ease-(--ease-out-strong) sm:hidden"
>
	<ArrowLeftIcon class="size-4" />
</a>
