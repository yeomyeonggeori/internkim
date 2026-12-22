<script lang="ts">
	import { page } from '$app/state';
	import { appNavigation } from '$lib/components/app-navigation.svelte';
	import { appShellText } from '$lib/i18n/app-shell-text';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import ArrowLeftIcon from '@lucide/svelte/icons/arrow-left';
	import FloatingCircleButton from '$lib/components/floating-circle-button.svelte';
	import { moreItemAbove } from '$lib/components/more-navigation';

	const text = createPageText(appShellText);
	const defaultTop = 'calc(var(--app-page-top, 0px) + 12px)';
	const itemAbove = $derived(moreItemAbove(page.url.pathname, appNavigation.mobileMoreItems.map((item) => item.href)));
	let frame = $state<HTMLElement | null>(null);
	let top = $state(defaultTop);

	function topBesideHeaderOf(container: HTMLElement, circle: HTMLElement): string {
		const header = container.querySelector<HTMLElement>('[data-app-shell-scroll] [data-page-header]');
		if (!header) return defaultTop;
		const headerBox = header.getBoundingClientRect();
		const containerTop = container.getBoundingClientRect().top;
		return `${headerBox.top - containerTop + (headerBox.height - circle.offsetHeight) / 2}px`;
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

<FloatingCircleButton bind:ref={frame} href={itemAbove ?? appNavigation.morePath} label={itemAbove ? text.goBack : text.backToMore} style="top: {top}" class="left-3">
	<ArrowLeftIcon />
</FloatingCircleButton>
