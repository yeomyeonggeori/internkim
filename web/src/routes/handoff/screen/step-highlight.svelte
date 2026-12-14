<script lang="ts">
	import type { ScreenBox, Viewport } from '$lib/browser-handoff/handoff-input';
	import type { ShownStep } from '$lib/browser-handoff/screen-event';

	type Props = { step: ShownStep; label: string; image: ScreenBox; frame: Viewport };

	let { step, label, image, frame }: Props = $props();

	const marginPixels = 4;

	const scale = $derived(image.width / frame.width);
	const target = $derived(isOnThePage(step.box) ? aroundThe(step.box) : null);
	const place = $derived(target ?? image);

	function isOnThePage(box: ShownStep['box']): box is NonNullable<ShownStep['box']> {
		return box !== null && box.x < frame.width && box.y < frame.height && box.x + box.width > 0 && box.y + box.height > 0;
	}

	function aroundThe(box: NonNullable<ShownStep['box']>): ScreenBox {
		return {
			left: image.left + box.x * scale - marginPixels,
			top: image.top + box.y * scale - marginPixels,
			width: box.width * scale + marginPixels * 2,
			height: box.height * scale + marginPixels * 2
		};
	}
</script>

<div
	data-testid="step-highlight"
	data-scope={target ? 'element' : 'page'}
	class="pointer-events-none absolute rounded-md ring-2 ring-brand duration-200 ease-out data-[scope=element]:bg-brand/10 data-[scope=element]:transition-all data-[scope=page]:rounded-none data-[scope=page]:ring-inset motion-reduce:transition-none"
	style:left="{place.left}px"
	style:top="{place.top}px"
	style:width="{place.width}px"
	style:height="{place.height}px"
>
	{#if target}
		<span
			class="absolute right-0 rounded bg-brand px-1.5 py-0.5 text-xs whitespace-nowrap text-brand-foreground {target.top - image.top > 24
				? 'bottom-full mb-1'
				: 'top-full mt-1'}">{label}</span
		>
	{/if}
</div>
