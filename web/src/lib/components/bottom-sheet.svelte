<script lang="ts">
	import * as Drawer from '$lib/components/ui/drawer';
	import { cn } from '$lib/utils';
	import { tick, type ComponentProps, type Snippet } from 'svelte';

	type DrawerContentProps = ComponentProps<typeof Drawer.Content>;

	let {
		open,
		title,
		onDismiss,
		class: className,
		children,
		...contentProps
	}: Omit<DrawerContentProps, 'ref' | 'overlayRef' | 'overlayProps' | 'interactOutsideBehavior' | 'children'> & {
		open: boolean;
		title: string;
		onDismiss: () => void;
		children: Snippet;
	} = $props();

	let sheetElement = $state<HTMLElement | null>(null);
	let overlayElement = $state<HTMLElement | null>(null);

	async function dismiss(): Promise<void> {
		onDismiss();
		await tick();
		if (!open) return;
		returnToRest(sheetElement, { transform: 'translate3d(0, 0, 0)' });
		returnToRest(overlayElement, { opacity: '1' });
	}

	function returnToRest(element: HTMLElement | null, rest: { transform: string } | { opacity: string }): void {
		if (element) Object.assign(element.style, { transition: 'transform 250ms var(--ease-drawer), opacity 250ms var(--ease-drawer)' }, rest);
	}
</script>

<Drawer.Root bind:open={() => open, (isOpen) => !isOpen && void dismiss()} shouldScaleBackground={false} repositionInputs={false}>
	<Drawer.Content
		{...contentProps}
		bind:ref={sheetElement}
		bind:overlayRef={overlayElement}
		class={cn('bottom-sheet data-[vaul-drawer-direction=bottom]:bottom-(--app-viewport-bottom,0px) data-[vaul-drawer-direction=bottom]:max-h-[min(90dvh,calc(var(--app-viewport-height,100dvh)-var(--app-safe-top)-0.5rem))]', className)}
		overlayProps={{ class: 'bg-black/40 supports-backdrop-filter:backdrop-blur-none', onclick: () => void dismiss() }}
		interactOutsideBehavior="ignore"
	>
		<Drawer.Title class="sr-only">{title}</Drawer.Title>
		{@render children()}
	</Drawer.Content>
</Drawer.Root>

<style>
	:global(.bottom-sheet) {
		interpolate-size: allow-keywords;
		transition: height 250ms var(--ease-out-strong);
	}

	@media (prefers-reduced-motion: reduce) {
		:global(.bottom-sheet) {
			transition: none;
		}
	}
</style>
