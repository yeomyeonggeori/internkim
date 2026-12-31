<script lang="ts">
	import { page } from '$app/state';
	import { appShellText } from '$lib/i18n/app-shell-text';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import ArrowLeftIcon from '@lucide/svelte/icons/arrow-left';
	import FloatingCircleButton from '$lib/components/floating-circle-button.svelte';
	import type { MoreBackTarget } from '$lib/components/more-navigation';

	let { target, goBack, swipeStyle }: { target: MoreBackTarget; goBack: (target: MoreBackTarget) => void; swipeStyle: string } = $props();

	const text = createPageText(appShellText);
	const defaultTop = 'calc(var(--app-page-top, 0px) + 12px)';
	let frame = $state<HTMLElement | null>(null);
	let top = $state(defaultTop);

	function scrolledWithin(container: HTMLElement, element: HTMLElement): number {
		let scrolled = 0;
		for (let ancestor = element.parentElement; ancestor && ancestor !== container; ancestor = ancestor.parentElement) scrolled += ancestor.scrollTop;
		return scrolled;
	}

	function topBesideHeaderOf(container: HTMLElement, circle: HTMLElement): string {
		const headers = [...container.querySelectorAll<HTMLElement>('[data-app-shell-scroll] [data-page-header]')];
		const header = headers.find((candidate) => candidate.getClientRects().length > 0);
		if (!header) return defaultTop;
		const headerBox = header.getBoundingClientRect();
		const containerTop = container.getBoundingClientRect().top;
		const headerTop = headerBox.top + scrolledWithin(container, header) - containerTop;
		return `${headerTop + (headerBox.height - circle.offsetHeight) / 2}px`;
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

	function goBackInstead(event: MouseEvent): void {
		event.preventDefault();
		goBack(target);
	}
</script>

<FloatingCircleButton
	bind:ref={frame}
	href={target.kind === 'in-page' ? undefined : target.href}
	label={target.kind === 'more' ? text.backToMore : text.goBack}
	onclick={goBackInstead}
	style="top: {top}; {target.kind === 'more' ? swipeStyle : ''}"
	class="left-3"
>
	<ArrowLeftIcon />
</FloatingCircleButton>
