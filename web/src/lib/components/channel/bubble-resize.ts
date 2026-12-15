import { cubicOut } from 'svelte/easing';
import type { TransitionConfig } from 'svelte/transition';
import { easingToken, isMotionReduced } from './motion-preference';

type Size = { width: number; height: number };

const resizeMilliseconds = 200;
const stepArrivalMilliseconds = 200;
const stepStartingBlurPixels = 2;

export function settleSize(node: HTMLElement): () => void {
	let shown = sizeOf(node);
	let resizing: Animation | undefined;

	function follow(): void {
		if (resizing) return;
		const natural = sizeOf(node);
		const from = shown;
		shown = natural;
		if (isSameSize(from, natural) || isMotionReduced()) return;
		resizing = node.animate(resizeFrames(node, from, natural), {
			duration: resizeMilliseconds,
			easing: easingToken('--ease-out-strong')
		});
		resizing.onfinish = () => {
			resizing = undefined;
			follow();
		};
		resizing.oncancel = () => (resizing = undefined);
	}

	const observer = new ResizeObserver(follow);
	observer.observe(node);
	return () => observer.disconnect();
}

export function stepArrival(_node: Element): TransitionConfig {
	if (isMotionReduced()) return { duration: stepArrivalMilliseconds, css: (progress) => `opacity: ${progress}` };
	return {
		duration: stepArrivalMilliseconds,
		easing: cubicOut,
		css: (progress, remaining) => `opacity: ${progress}; filter: blur(${remaining * stepStartingBlurPixels}px)`
	};
}

function resizeFrames(node: HTMLElement, from: Size, to: Size): Keyframe[] {
	const heights = [{ height: `${from.height}px` }, { height: `${to.height}px` }];
	if (to.width < from.width) {
		return [
			{ ...heights[0], width: `${from.width}px`, overflow: 'hidden' },
			{ ...heights[1], width: `${to.width}px`, overflow: 'hidden' }
		];
	}
	const radius = getComputedStyle(node).borderTopLeftRadius;
	return [
		{ ...heights[0], overflow: 'hidden', clipPath: `inset(0 ${to.width - from.width}px 0 0 round ${radius})` },
		{ ...heights[1], overflow: 'hidden', clipPath: `inset(0 0 0 0 round ${radius})` }
	];
}

function sizeOf(node: HTMLElement): Size {
	return { width: node.offsetWidth, height: node.offsetHeight };
}

function isSameSize(first: Size, second: Size): boolean {
	return first.width === second.width && first.height === second.height;
}
