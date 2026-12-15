import { quintIn, quintOut } from 'svelte/easing';
import type { TransitionConfig } from 'svelte/transition';
import { easingToken, isMotionReduced } from './motion-preference';

type Direction = { direction?: 'in' | 'out' };
type Size = { width: number; height: number };

const arrivalMilliseconds = 200;
const departureMilliseconds = 150;
const takeOverMilliseconds = 250;
const wordsAppearMilliseconds = 200;
const wordsAppearDelayMilliseconds = 60;
const startingScale = 0.95;
const startingBlurPixels = 4;

export function bubbleArrival(node: HTMLElement): (options?: Direction) => TransitionConfig {
	return (options) =>
		options?.direction === 'out' ? bubbleMotion(node, departureMilliseconds, quintIn) : bubbleMotion(node, arrivalMilliseconds, quintOut);
}

function bubbleMotion(node: HTMLElement, duration: number, easing: (progress: number) => number): TransitionConfig {
	const fullHeight = node.offsetHeight;
	const gapAbove = gapOf(node.parentElement);
	return {
		duration,
		easing,
		css: (progress) =>
			isMotionReduced()
				? `opacity: ${progress}`
				: [
						`opacity: ${progress}`,
						`height: ${progress * fullHeight}px`,
						`margin-top: ${(progress - 1) * gapAbove}px`,
						`filter: blur(${(1 - progress) * startingBlurPixels}px)`,
						`transform: scale(${startingScale + (1 - startingScale) * progress})`,
						'transform-origin: bottom left'
					].join(';')
	};
}

export function takeOverLiveBubble(node: HTMLElement, senderID: string | undefined): () => TransitionConfig {
	return () => {
		const departing = senderID === undefined ? undefined : departingLiveBubbleNear(node, senderID);
		if (departing) takeOver(node, departing);
		return { duration: 0 };
	};
}

function takeOver(node: HTMLElement, departing: HTMLElement): void {
	const departingRowHeight = departing.offsetHeight;
	const departingGap = gapOf(departing.parentElement);
	const departingBubble = sizeOf(firstBubbleIn(departing));
	departing.style.display = 'none';
	const bubble = firstBubbleIn(node);
	if (bubble) revealWords(bubble);
	if (isMotionReduced() || !bubble || !departingBubble) return;
	const gapAbove = node.previousElementSibling ? gapOf(node.parentElement) : departingGap;
	growRow(node, departingRowHeight + departingGap - gapAbove);
	morphBubble(bubble, departingBubble);
}

function growRow(node: HTMLElement, startingHeight: number): void {
	node.animate(
		[
			{ height: `${startingHeight}px` },
			{ height: `${node.offsetHeight}px` }
		],
		{ duration: takeOverMilliseconds, easing: easingToken('--ease-in-out') }
	);
}

function morphBubble(bubble: HTMLElement, from: Size): void {
	const radius = getComputedStyle(bubble).borderTopLeftRadius;
	const right = Math.max(0, bubble.offsetWidth - from.width);
	const bottom = Math.max(0, bubble.offsetHeight - from.height);
	bubble.animate(
		[{ clipPath: `inset(0 ${right}px ${bottom}px 0 round ${radius})` }, { clipPath: `inset(0 0 0 0 round ${radius})` }],
		{ duration: takeOverMilliseconds, easing: easingToken('--ease-in-out') }
	);
}

function revealWords(bubble: HTMLElement): void {
	for (const words of bubble.children) {
		words.animate([{ opacity: 0 }, { opacity: 1 }], {
			duration: wordsAppearMilliseconds,
			delay: wordsAppearDelayMilliseconds,
			easing: easingToken('--ease-out-strong'),
			fill: 'backwards'
		});
	}
}

function firstBubbleIn(row: HTMLElement): HTMLElement | null {
	return row.querySelector<HTMLElement>('[data-slot="bubble-content"]');
}

function sizeOf(element: HTMLElement | null): Size | undefined {
	return element ? { width: element.offsetWidth, height: element.offsetHeight } : undefined;
}

function departingLiveBubbleNear(node: HTMLElement, senderID: string): HTMLElement | undefined {
	const selector = `[data-live-bubble="${CSS.escape(senderID)}"][inert]`;
	for (let ancestor = node.parentElement; ancestor; ancestor = ancestor.parentElement) {
		const found = ancestor.querySelector<HTMLElement>(selector);
		if (found) return found;
	}
	return undefined;
}

function gapOf(container: HTMLElement | null): number {
	if (!container) return 0;
	return Number.parseFloat(getComputedStyle(container).rowGap) || 0;
}
