<script lang="ts">
	import { onMount } from 'svelte';
	import spinFrames from './turntable-frames.json';

	let {
		title,
		titleID,
		label,
		hint
	}: { title: string; titleID: string; label: string; hint: string } = $props();

	const { frameCount, widths, aspect: frameAspect, topEdgeWidth, highestPoint, logoCenterHeight, bodyWidth } = spinFrames;
	const realBodyWidth = '10cm';
	const titleGap = 0.095;
	const titleWeight = 700;
	const titleTracking = -0.025;
	let heading: HTMLHeadingElement;
	let titleSize = $state(0);
	let titleShift = $state(0);
	let settleToAntennaUp = () => {};
	let keySettleTimer = 0;
	let isTouched = false;
	const keySettleDelay = 900;

	function fitTitle() {
		const context = document.createElement('canvas').getContext('2d');
		if (!context) return;
		const family = getComputedStyle(heading).fontFamily;
		context.font = `${titleWeight} 1000px ${family}`;
		context.letterSpacing = `${titleTracking * 1000}px`;
		const ink = context.measureText(title);
		const inkLeft = -ink.actualBoundingBoxLeft;
		const inkWidth = ink.actualBoundingBoxRight - inkLeft;
		const width = heading.parentElement?.clientWidth ?? 0;
		titleSize = (topEdgeWidth * width * 1000) / inkWidth;
		titleShift = ((ink.width - inkWidth) / 2 - inkLeft) * (titleSize / 1000);
	}

	const degreesPerSecond = 30;
	let canvas: HTMLCanvasElement;
	let position = $state(0);
	const frames: ImageBitmap[] = [];

	function frameURL(width: number, index: number): string {
		return `/mini/turntable/${width}/frame-${String(index).padStart(2, '0')}.avif`;
	}

	async function loadFrame(width: number, index: number): Promise<ImageBitmap> {
		const response = await fetch(frameURL(width, index));
		return createImageBitmap(await response.blob());
	}

	function wrap(value: number): number {
		return ((value % frameCount) + frameCount) % frameCount;
	}

	function draw() {
		const context = canvas.getContext('2d');
		const image = frames[wrap(Math.round(position))];
		if (!context || !image) return;
		if (canvas.width !== image.width) {
			canvas.width = image.width;
			canvas.height = image.height;
		}
		context.clearRect(0, 0, canvas.width, canvas.height);
		context.drawImage(image, 0, 0);
	}

	function show(next: number) {
		position = wrap(next);
		draw();
	}

	async function loadAll() {
		const needed = canvas.clientWidth * window.devicePixelRatio;
		const width = widths.find((candidate) => candidate >= needed * 0.9) ?? widths[widths.length - 1];
		frames[0] = await loadFrame(width, 0);
		draw();
		await Promise.all(
			Array.from({ length: frameCount - 1 }, async (_, offset) => {
				frames[offset + 1] = await loadFrame(width, offset + 1);
			})
		);
	}

	onMount(() => {
		void document.fonts.load(`${titleWeight} 100px Freesentation`, title).then(fitTitle);
		const resize = new ResizeObserver(fitTitle);
		resize.observe(canvas);
		let isLoaded = false;
		let animation = 0;
		let previous = 0;
		const framesPerDegree = frameCount / 360;
		const spinsByItself = !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
		const spin = (now: number) => {
			if (previous && !isTouched) show(position + ((now - previous) / 1000) * degreesPerSecond * framesPerDegree);
			previous = now;
			animation = requestAnimationFrame(spin);
		};
		const nearby = new IntersectionObserver(
			(entries) => {
				if (!entries.some((entry) => entry.isIntersecting)) return;
				nearby.disconnect();
				void loadAll().then(() => {
					isLoaded = true;
					if (spinsByItself) animation = requestAnimationFrame(spin);
				});
			},
			{ rootMargin: '600px' }
		);
		nearby.observe(canvas);

		let startX = 0;
		let startPosition = 0;
		let grabSide = 1;
		let isDragging = false;
		const framesPerPixel = () => (frameCount * 1.2) / canvas.clientWidth;
		const down = (event: PointerEvent) => {
			cancelAnimationFrame(settling);
			window.clearTimeout(keySettleTimer);
			isTouched = true;
			isDragging = true;
			startX = event.clientX;
			startPosition = position;
			const bounds = canvas.getBoundingClientRect();
			grabSide = event.clientY < bounds.top + bounds.height * logoCenterHeight ? -1 : 1;
			canvas.setPointerCapture(event.pointerId);
		};
		const move = (event: PointerEvent) => {
			if (!isDragging || !isLoaded) return;
			show(startPosition + grabSide * (event.clientX - startX) * framesPerPixel());
		};
		let settling = 0;
		settleToAntennaUp = () => {
			cancelAnimationFrame(settling);
			const from = position;
			const distance = ((((0 - from) % frameCount) + frameCount * 1.5) % frameCount) - frameCount / 2;
			const duration = 450 + (Math.abs(distance) / frameCount) * 1400;
			const startedAt = performance.now();
			const step = (now: number) => {
				const progress = Math.min((now - startedAt) / duration, 1);
				const eased = 1 - Math.pow(1 - progress, 4);
				show(from + distance * eased);
				if (progress < 1) settling = requestAnimationFrame(step);
			};
			settling = requestAnimationFrame(step);
		};
		const up = () => {
			if (!isDragging) return;
			isDragging = false;
			settleToAntennaUp();
		};
		canvas.addEventListener('pointerdown', down);
		canvas.addEventListener('pointermove', move);
		canvas.addEventListener('pointerup', up);
		canvas.addEventListener('pointercancel', up);
		return () => {
			resize.disconnect();
			nearby.disconnect();
			cancelAnimationFrame(animation);
			cancelAnimationFrame(settling);
			window.clearTimeout(keySettleTimer);
			canvas.removeEventListener('pointerdown', down);
			canvas.removeEventListener('pointermove', move);
			canvas.removeEventListener('pointerup', up);
			canvas.removeEventListener('pointercancel', up);
		};
	});

	function step(event: KeyboardEvent) {
		const keyStep = frameCount / 72;
		if (event.key === 'ArrowRight') show(Math.round(position) - keyStep);
		else if (event.key === 'ArrowLeft') show(Math.round(position) + keyStep);
		else return;
		event.preventDefault();
		isTouched = true;
		window.clearTimeout(keySettleTimer);
		keySettleTimer = window.setTimeout(() => settleToAntennaUp(), keySettleDelay);
	}
</script>

<div class="spin mx-auto w-full" style:max-width="calc({realBodyWidth} / {bodyWidth})">
	<h2
		bind:this={heading}
		id={titleID}
		class="relative z-10 text-center leading-none whitespace-nowrap"
		style:font-size="{titleSize}px"
		style:font-weight={titleWeight}
		style:letter-spacing="{titleTracking}em"
		style:transform="translateX({titleShift}px)"
		style:visibility={titleSize ? 'visible' : 'hidden'}
	>
		{title}
	</h2>
	<canvas
		style:margin-top="calc({-(highestPoint * frameAspect - titleGap) * 100}cqw - 0.1365em)"
		style:font-size="{titleSize}px"
		bind:this={canvas}
		style:aspect-ratio="1 / {frameAspect}"
		class="w-full cursor-grab touch-pan-y outline-none select-none active:cursor-grabbing"
		role="slider"
		tabindex="0"
		aria-label={label}
		aria-valuemin={0}
		aria-valuemax={frameCount - 1}
		aria-valuenow={Math.round(position)}
		onkeydown={step}
	></canvas>
	<p class="text-muted-foreground mt-2 text-center text-sm">{hint}</p>
</div>

<style>
	.spin {
		container-type: inline-size;
	}
</style>
