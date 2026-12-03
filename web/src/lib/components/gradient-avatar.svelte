<script lang="ts" module>
	const visibilityListeners = new WeakMap<Element, (isIntersecting: boolean, width: number) => void>();
	const resizeListeners = new WeakMap<Element, (width: number) => void>();
	let sharedIntersectionObserver: IntersectionObserver | null = null;
	let sharedResizeObserver: ResizeObserver | null = null;

	function observeVisibility(
		element: Element,
		onChange: (isIntersecting: boolean, width: number) => void
	): () => void {
		visibilityListeners.set(element, onChange);
		if (!sharedIntersectionObserver && typeof IntersectionObserver !== 'undefined') {
			sharedIntersectionObserver = new IntersectionObserver((entries) => {
				for (const entry of entries) {
					visibilityListeners.get(entry.target)?.(entry.isIntersecting, entry.boundingClientRect.width);
				}
			});
		}
		sharedIntersectionObserver?.observe(element);
		return () => {
			visibilityListeners.delete(element);
			sharedIntersectionObserver?.unobserve(element);
		};
	}

	function observeResize(element: Element, onWidth: (width: number) => void): () => void {
		resizeListeners.set(element, onWidth);
		if (!sharedResizeObserver && typeof ResizeObserver !== 'undefined') {
			sharedResizeObserver = new ResizeObserver((entries) => {
				for (const entry of entries) {
					resizeListeners.get(entry.target)?.(entry.contentRect.width);
				}
			});
		}
		sharedResizeObserver?.observe(element);
		return () => {
			resizeListeners.delete(element);
			sharedResizeObserver?.unobserve(element);
		};
	}
</script>

<script lang="ts">
	import { cachedGradientCanvas, gradientMinimumDetailSize } from '$lib/avatar-gradient/cache';
	import { generatePalette, renderGradient, toSeed, type Pattern } from '$lib/avatar-gradient/engine';
	import { cn } from '$lib/utils';

	let {
		seed,
		pattern = 'mesh',
		class: className
	}: {
		seed: string;
		pattern?: Pattern;
		class?: string;
	} = $props();

	let canvas = $state<HTMLCanvasElement | null>(null);
	let isPainted = $state(false);
	let lastPaintedElement: HTMLCanvasElement | null = null;
	let lastDisplayWidth = 0;
	let isCurrentlyVisible = false;

	const numericSeed = $derived(toSeed(seed));
	const fallbackGradient = $derived(
		`linear-gradient(135deg, ${generatePalette(numericSeed).colors.join(', ')})`
	);

	function renderedPixelsFor(displaySize: number): number {
		const dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
		return Math.round(displaySize * dpr);
	}

	function paint(element: HTMLCanvasElement, displaySize: number, currentSeed: number, currentPattern: Pattern): number {
		if (displaySize <= 0) return 0;
		const rendered = renderedPixelsFor(displaySize);
		if (rendered <= 0) return 0;
		element.width = rendered;
		element.height = rendered;
		const cached = cachedGradientCanvas(currentSeed, currentPattern, rendered);
		const context = element.getContext('2d');
		if (cached && context) {
			context.clearRect(0, 0, rendered, rendered);
			context.drawImage(cached, 0, 0, rendered, rendered);
			isPainted = true;
			lastPaintedElement = element;
			lastDisplayWidth = displaySize;
			return rendered;
		}
		renderGradient(element, currentSeed, {
			pattern: currentPattern,
			displaySize: Math.max(rendered, gradientMinimumDetailSize)
		});
		isPainted = true;
		lastPaintedElement = element;
		lastDisplayWidth = displaySize;
		return rendered;
	}

	$effect(() => {
		const element = canvas;
		if (!element) return;
		const currentSeed = numericSeed;
		const currentPattern = pattern;
		let paintedPixels = 0;
		let stopResize: (() => void) | null = null;
		let stopVisibility: (() => void) | null = null;

		const tryPaint = (width: number) => {
			if (width <= 0) return;
			const rendered = renderedPixelsFor(width);
			if (rendered <= 0 || paintedPixels === rendered) return;
			const painted = paint(element, width, currentSeed, currentPattern);
			if (painted > 0) paintedPixels = painted;
		};

		if (lastPaintedElement === element && lastDisplayWidth > 0 && element.width > 0) {
			if (isCurrentlyVisible) {
				tryPaint(lastDisplayWidth);
			} else {
				element.getContext('2d')?.clearRect(0, 0, element.width, element.height);
				isPainted = false;
			}
		} else {
			isPainted = false;
		}

		stopVisibility = observeVisibility(element, (isIntersecting, width) => {
			isCurrentlyVisible = isIntersecting;
			if (isIntersecting) {
				if (width > 0) tryPaint(width);
				if (!stopResize) {
					stopResize = observeResize(element, (resizedWidth) => {
						if (resizedWidth > 0) tryPaint(resizedWidth);
					});
				}
			} else if (stopResize) {
				stopResize();
				stopResize = null;
			}
		});

		return () => {
			stopVisibility?.();
			stopVisibility = null;
			stopResize?.();
			stopResize = null;
		};
	});
</script>

<canvas
	bind:this={canvas}
	class={cn(className, 'absolute -inset-px h-[calc(100%+2px)] w-[calc(100%+2px)]')}
	style={isPainted ? undefined : `background-image: ${fallbackGradient}`}
	aria-hidden="true"
></canvas>
