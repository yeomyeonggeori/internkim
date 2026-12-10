<script lang="ts">
	import { onMount } from 'svelte';
	import { Button } from '$lib/components/ui/button';
	import tilt from './tilt-frames.json';

	type HeroText = { badge: string; name: string; headline: string; preorder: string; fromPrice: string; pictureAlt: string };
	let { text }: { text: HeroText } = $props();

	const miniInkWidth = 1.746;
	const letterAscent = 0.76;
	const lift = 0.025;
	const lineOverlap = 0.025;
	const miniLeft = tilt.antennaRight + 0.03;
	const fontSize = (1 - miniLeft) / miniInkWidth;
	const lineTop = (edge: number) => Math.min(0, edge - lift - letterAscent * fontSize);
	const paddingTop = 0.01 + letterAscent * fontSize - lineOverlap - lineTop(tilt.edges[0]);
	const frameCount = tilt.edges.length;
	const pictureSizes = 'min(calc(100vw - 2rem), 10.16cm)';

	function frameURL(width: number, index: number): string {
		return `/mini/tilt/${width}/tilt-${String(index).padStart(2, '0')}.avif`;
	}

	function frameSources(index: number): string {
		return tilt.widths.map((width) => `${frameURL(width, index)} ${width}w`).join(', ');
	}

	function preloadFramesLike(shown: HTMLImageElement) {
		const width = tilt.widths.find((candidate) => shown.currentSrc.includes(`/${candidate}/`)) ?? tilt.widths[0];
		for (let index = 1; index < frameCount; index++) new Image().src = frameURL(width, index);
	}

	let frame = $state(0);
	const edge = $derived(tilt.edges[frame]);
	const cqw = (value: number) => `${(value * 100).toFixed(3)}cqw`;
	const style = $derived(
		[
			`padding-top: ${cqw(paddingTop)}`,
			`--size: ${cqw(fontSize)}`,
			`--mini-left: ${cqw(miniLeft)}`,
			`--mini-top: ${cqw(paddingTop + edge - lift)}`,
			`--kim-top: ${cqw(paddingTop + lineTop(edge) + lineOverlap)}`
		].join('; ')
	);

	let track: HTMLDivElement;
	let pinned: HTMLDivElement;
	let picture: HTMLImageElement;
	const stickyTop = 72;

	onMount(() => {
		if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
		if (picture.complete) preloadFramesLike(picture);
		else picture.addEventListener('load', () => preloadFramesLike(picture), { once: true });
		let scheduled = 0;
		const follow = () => {
			scheduled = 0;
			const travel = track.offsetHeight - pinned.offsetHeight;
			const scrolled = stickyTop - track.getBoundingClientRect().top;
			const progress = Math.min(Math.max(scrolled / travel, 0), 1);
			frame = Math.round(progress * (frameCount - 1));
		};
		const onScroll = () => {
			if (!scheduled) scheduled = requestAnimationFrame(follow);
		};
		window.addEventListener('scroll', onScroll, { passive: true });
		window.addEventListener('resize', onScroll);
		follow();
		return () => {
			window.removeEventListener('scroll', onScroll);
			window.removeEventListener('resize', onScroll);
			cancelAnimationFrame(scheduled);
		};
	});
</script>

<section class="px-4 pt-10 pb-16 sm:pt-14 sm:pb-24">
	<p class="text-brand text-center text-sm font-semibold sm:text-base">{text.badge}</p>
	<div bind:this={track} class="track mt-6">
	<div bind:this={pinned} class="frame sticky mx-auto w-full max-w-[10.16cm]" style:top="{stickyTop}px">
		<div class="stage relative" {style}>
			<h1 class="sr-only">{text.name}</h1>
			<span class="word kim" aria-hidden="true"><span class="taegeuk">K</span>im</span>
			<span class="word mini" aria-hidden="true">mini</span>
			<img
				bind:this={picture}
				src={frameURL(tilt.widths[0], frame)}
				srcset={frameSources(frame)}
				sizes={pictureSizes}
				fetchpriority="high"
				alt={text.pictureAlt}
				width={tilt.width}
				height={tilt.height}
				class="w-full"
			/>
		</div>
	</div>
	</div>
	<div class="mt-8 grid justify-items-center gap-4 text-center sm:mt-10">
		<p class="text-xl leading-snug font-semibold tracking-tight break-keep whitespace-pre-line sm:text-2xl">{text.headline}</p>
		<Button size="lg" href="#models" class="bg-brand hover:bg-brand/90 text-brand-foreground h-11 rounded-full px-6 text-base">{text.preorder}</Button>
		<p class="text-sm font-medium tabular-nums">{text.fromPrice}</p>
	</div>
</section>

<style>
	.track::after {
		content: '';
		display: block;
		height: 60svh;
	}
	.frame {
		container-type: inline-size;
	}
	@media (prefers-reduced-motion: reduce) {
		.track::after {
			display: none;
		}
	}
	.word {
		position: absolute;
		font-size: var(--size);
		font-weight: 900;
		letter-spacing: -0.06em;
		line-height: 1;
		white-space: nowrap;
	}
	.kim {
		left: -0.05em;
		top: calc(var(--kim-top) - 0.8635em);
	}
	.mini {
		left: calc(var(--mini-left) - 0.044em);
		top: calc(var(--mini-top) - 0.8635em);
	}
	.taegeuk {
		padding-right: 0.12em;
		margin-right: -0.12em;
		color: transparent;
		--circle: 0.758em;
		background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='-24 -24 48 48'%3E%3Cg%3E%3Cpath fill='%23cd2e3a' d='M12 0a18 18 0 11-36 0 24 24 0 1148 0'/%3E%3Cpath fill='%230047a0' d='M-24 0a24 24 0 1048 0A12 12 0 100 0a12 12 0 11-24 0'/%3E%3C/g%3E%3C/svg%3E"), linear-gradient(180deg, #cd2e3a 50%, #0047a0 50%);
		background-repeat: no-repeat;
		background-size: var(--circle) var(--circle), 2em 2em;
		background-position: calc(0.3535em - var(--circle) / 2) calc(0.4995em - var(--circle) / 2), calc(0.3535em - 1em) calc(0.4995em - 1em);
		-webkit-background-clip: text;
		background-clip: text;
	}
</style>
