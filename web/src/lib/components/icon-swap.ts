import { quintOut } from 'svelte/easing';
import type { TransitionConfig } from 'svelte/transition';
import { isMotionReduced } from './channel/motion-preference';

const swapMilliseconds = 200;
const startingScale = 0.5;
const startingBlurPixels = 4;

export function iconSwap(_node: Element): TransitionConfig {
	return {
		duration: swapMilliseconds,
		easing: quintOut,
		css: (progress) =>
			isMotionReduced()
				? `opacity: ${progress}`
				: `opacity: ${progress}; filter: blur(${(1 - progress) * startingBlurPixels}px); transform: scale(${startingScale + (1 - startingScale) * progress})`
	};
}
