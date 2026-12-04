<script lang="ts">
	import * as Popover from '$lib/components/ui/popover/index.js';
	import { Skeleton } from '$lib/components/ui/skeleton';
	import { createLazyComponent, LazyComponentView } from '$lib/lazy';
	import { rememberEmojiGlyph } from '$lib/messenger/recent-emoji';
	import type { Snippet } from 'svelte';

	const emojiPickerContent = createLazyComponent(() => import('./emoji-picker-content.svelte'));

	let {
		open = $bindable(false),
		onPick,
		trigger,
		customAnchor = null,
		side = 'top',
		align = 'end'
	}: {
		open?: boolean;
		onPick: (glyph: string) => void;
		trigger?: Snippet<[{ props: Record<string, unknown> }]>;
		customAnchor?: HTMLElement | null;
		side?: 'top' | 'bottom';
		align?: 'start' | 'center' | 'end';
	} = $props();

	let content = $state<HTMLElement | null>(null);

	$effect(() => {
		if (!open) return;
		const closeOnScrollElsewhere = (event: Event): void => {
			if (event.target instanceof Node && content?.contains(event.target)) return;
			open = false;
		};
		window.addEventListener('scroll', closeOnScrollElsewhere, { capture: true, passive: true });
		return () => window.removeEventListener('scroll', closeOnScrollElsewhere, { capture: true });
	});

	function pickEmoji(glyph: string): void {
		rememberEmojiGlyph(glyph);
		onPick(glyph);
		open = false;
	}

	function triggerPropsWithPreload(props: Record<string, unknown>): Record<string, unknown> {
		const originalPointerEnter = props.onpointerenter as ((event: PointerEvent) => void) | undefined;
		const originalFocus = props.onfocus as ((event: FocusEvent) => void) | undefined;
		return {
			...props,
			onpointerenter: (event: PointerEvent) => {
				emojiPickerContent.preload();
				originalPointerEnter?.(event);
			},
			onfocus: (event: FocusEvent) => {
				emojiPickerContent.preload();
				originalFocus?.(event);
			}
		};
	}
</script>

<Popover.Root bind:open>
	{#if trigger}
		<Popover.Trigger>
			{#snippet child({ props })}
				{@render trigger({ props: triggerPropsWithPreload(props) })}
			{/snippet}
		</Popover.Trigger>
	{/if}
	<Popover.Content bind:ref={content} {side} {align} {customAnchor} class="w-80 max-w-[calc(100vw-1rem)] p-0">
		{#if open}
			<LazyComponentView loader={emojiPickerContent} props={{ onPick: pickEmoji }}>
				{#snippet fallback()}
					<div role="status" aria-busy="true" class="flex h-[300px] flex-col gap-3 p-3">
						<Skeleton class="h-8 w-full rounded-md" aria-hidden="true" />
						<div class="grid grid-cols-8 gap-1.5" aria-hidden="true">
							{#each Array.from({ length: 32 }, (_, index) => index) as cell (cell)}
								<Skeleton class="aspect-square w-full rounded-md" />
							{/each}
						</div>
					</div>
				{/snippet}
			</LazyComponentView>
		{/if}
	</Popover.Content>
</Popover.Root>
