import { quintIn, quintOut } from 'svelte/easing';
import type { TransitionConfig } from 'svelte/transition';
import { isMotionReduced } from './channel/motion-preference';

type Direction = { direction?: 'in' | 'out' };

const swapMilliseconds = 150;
const startingScale = 0.9;
const startingBlurPixels = 4;

export function iconSwap(_node: Element): (options?: Direction) => TransitionConfig {
	return (options) => ({
		duration: swapMilliseconds,
		easing: options?.direction === 'out' ? quintIn : quintOut,
		css: (progress) =>
			isMotionReduced()
				? `opacity: ${progress}`
				: `opacity: ${progress}; filter: blur(${(1 - progress) * startingBlurPixels}px); transform: scale(${startingScale + (1 - startingScale) * progress})`
	});
}
