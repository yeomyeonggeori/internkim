import { quintIn, quintOut } from 'svelte/easing';
import type { TransitionConfig } from 'svelte/transition';

type Direction = { direction: 'in' | 'out' | 'both' };

const arrivalMilliseconds = 200;
const departureMilliseconds = 150;
const startingScale = 0.95;

export function bubbleArrival(node: HTMLElement, _parameters: unknown, { direction }: Direction): TransitionConfig {
	const isLeaving = direction === 'out';
	const fullHeight = node.offsetHeight;
	const gapAbove = gapOf(node.parentElement);
	const isMotionReduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
	return {
		duration: isLeaving ? departureMilliseconds : arrivalMilliseconds,
		easing: isLeaving ? quintIn : quintOut,
		css: (progress) =>
			isMotionReduced
				? `opacity: ${progress}`
				: [
						`opacity: ${progress}`,
						`height: ${progress * fullHeight}px`,
						`margin-top: ${(progress - 1) * gapAbove}px`,
						'overflow: hidden',
						`transform: scale(${startingScale + (1 - startingScale) * progress})`,
						'transform-origin: bottom left'
					].join(';')
	};
}

function gapOf(container: HTMLElement | null): number {
	if (!container) return 0;
	return Number.parseFloat(getComputedStyle(container).rowGap) || 0;
}
