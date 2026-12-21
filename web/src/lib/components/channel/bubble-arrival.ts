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
const floatingTravelPixels = 8;

export function bubbleArrival(node: HTMLElement): (options?: Direction) => TransitionConfig {
	return (options) =>
		options?.direction === 'out' ? bubbleMotion(node, departureMilliseconds, quintIn) : bubbleMotion(node, arrivalMilliseconds, quintOut);
}

function bubbleMotion(node: HTMLElement, duration: number, easing: (progress: number) => number): TransitionConfig {
	const fullHeight = node.offsetHeight;
	const gapAbove = gapOf(node.parentElement);
	const restingMargin = 'continuesAbove' in node.dataset ? -gapAbove : 0;
	return {
		duration,
		easing,
		css: (progress) =>
			isMotionReduced()
				? `opacity: ${progress}`
				: [
						`opacity: ${progress}`,
						`height: ${progress * fullHeight}px`,
						`margin-top: ${restingMargin + (progress - 1) * gapAbove}px`,
						`filter: blur(${(1 - progress) * startingBlurPixels}px)`,
						`transform: scale(${startingScale + (1 - startingScale) * progress})`,
						'transform-origin: bottom left'
					].join(';')
	};
}

export function floatingBubbleMotion(node: HTMLElement): (options?: Direction) => TransitionConfig {
	return (options) => {
		const frames = isMotionReduced() ? [{ opacity: 0 }, { opacity: 1 }] : [
			{ opacity: 0, transform: `translateY(${floatingTravelPixels}px)` },
			{ opacity: 1, transform: 'translateY(0)' }
		];
		const isLeaving = options?.direction === 'out';
		node.animate(isLeaving ? frames.toReversed() : frames, {
			duration: arrivalMilliseconds,
			easing: easingToken('--ease-out-strong'),
			fill: isLeaving ? 'forwards' : 'backwards'
		});
		return { duration: arrivalMilliseconds };
	};
}

export function takeOverLiveBubble(node: HTMLElement, senderID: string | undefined): () => TransitionConfig {
	return () => {
		const departing = senderID === undefined ? [] : departingLiveRowsNear(node, senderID);
		if (departing.length > 0) takeOver(node, departing);
		return { duration: 0 };
	};
}

function takeOver(node: HTMLElement, departing: HTMLElement[]): void {
	const nearest = lowestOf(departing);
	const span = spanOf(departing);
	const departingGap = gapOf(nearest.parentElement);
	const nearestBubble = firstBubbleIn(nearest);
	const departingBubble = sizeOf(nearestBubble);
	const departingBubbleOffset = (nearestBubble?.getBoundingClientRect().top ?? nearest.getBoundingClientRect().top) - span.top;
	const isReduced = isMotionReduced();
	const others = isReduced ? [] : departing.filter((row) => row !== nearest);
	others.forEach(fadeAwayInPlace);
	for (const row of departing) row.style.display = 'none';
	const bubble = firstBubbleIn(node);
	if (bubble) revealWords(bubble);
	if (isReduced || !bubble || !departingBubble) return;
	const gapAbove = node.previousElementSibling ? gapOf(node.parentElement) : departingGap;
	growRow(node, span.height + departingGap - gapAbove);
	riseIntoPlace(bubble, departingBubbleOffset - (bubble.getBoundingClientRect().top - node.getBoundingClientRect().top));
	morphBubble(bubble, departingBubble);
}

function lowestOf(rows: HTMLElement[]): HTMLElement {
	return rows.reduce((lowest, row) =>
		row.getBoundingClientRect().bottom > lowest.getBoundingClientRect().bottom ? row : lowest
	);
}

function spanOf(rows: HTMLElement[]): { top: number; height: number } {
	const rectangles = rows.map((row) => row.getBoundingClientRect());
	const top = Math.min(...rectangles.map((rectangle) => rectangle.top));
	const bottom = Math.max(...rectangles.map((rectangle) => rectangle.bottom));
	return { top, height: bottom - top };
}

function fadeAwayInPlace(row: HTMLElement): void {
	const rectangle = row.getBoundingClientRect();
	const ghost = row.cloneNode(true);
	if (!(ghost instanceof HTMLElement)) return;
	ghost.inert = true;
	ghost.setAttribute('aria-hidden', 'true');
	ghost.removeAttribute('data-live-bubble');
	copyCanvases(row, ghost);
	Object.assign(ghost.style, {
		position: 'fixed',
		top: `${rectangle.top}px`,
		left: `${rectangle.left}px`,
		width: `${rectangle.width}px`,
		margin: '0',
		animation: 'none',
		pointerEvents: 'none'
	});
	document.body.appendChild(ghost);
	const fading = ghost.animate(
		[
			{ opacity: 1, filter: 'blur(0)' },
			{ opacity: 0, filter: `blur(${startingBlurPixels}px)` }
		],
		{ duration: departureMilliseconds, easing: easingToken('--ease-out-strong'), fill: 'forwards' }
	);
	fading.onfinish = () => ghost.remove();
	fading.oncancel = () => ghost.remove();
}

function copyCanvases(from: HTMLElement, to: HTMLElement): void {
	const originals = from.querySelectorAll('canvas');
	to.querySelectorAll('canvas').forEach((copy, index) => {
		const original = originals[index];
		if (original) copy.getContext('2d')?.drawImage(original, 0, 0);
	});
}

function riseIntoPlace(bubble: HTMLElement, offset: number): void {
	if (offset === 0) return;
	bubble.animate([{ transform: `translateY(${offset}px)` }, { transform: 'translateY(0)' }], {
		duration: takeOverMilliseconds,
		easing: easingToken('--ease-in-out')
	});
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

function departingLiveRowsNear(node: HTMLElement, senderID: string): HTMLElement[] {
	const selector = `[data-live-bubble="${CSS.escape(senderID)}"][inert]`;
	for (let ancestor = node.parentElement; ancestor; ancestor = ancestor.parentElement) {
		const found = [...ancestor.querySelectorAll<HTMLElement>(selector)];
		if (found.length > 0) return found;
	}
	return [];
}

function gapOf(container: HTMLElement | null): number {
	if (!container) return 0;
	return Number.parseFloat(getComputedStyle(container).rowGap) || 0;
}
