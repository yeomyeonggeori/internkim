import { clamp } from '$lib/clamp';
import { feelHaptic } from '$lib/native-shell/haptics';

export const swipeReplyThresholdPixels = 56;
export const swipeReplyLimitPixels = 80;
export const swipeDecisionPixels = 8;

export type SwipeState = {
	offsetPixels: number;
	isArmed: boolean;
	isHorizontal: boolean;
};

export type SwipeToReplyOptions = {
	onReply: () => void;
	disabled?: boolean;
};

export function swipeStateOf(deltaX: number, deltaY: number): SwipeState {
	const isHorizontal = Math.abs(deltaX) > Math.abs(deltaY);
	const offsetPixels = isHorizontal && deltaX < 0 ? clamp(-deltaX, 0, swipeReplyLimitPixels) : 0;
	return {
		offsetPixels,
		isArmed: offsetPixels >= swipeReplyThresholdPixels,
		isHorizontal
	};
}

function isInsideWideTable(target: EventTarget | null): boolean {
	const viewport = target instanceof Element ? target.closest('[data-slot="scroll-area-viewport"]') : null;
	return viewport !== null && viewport.scrollWidth > viewport.clientWidth;
}

export function swipeToReply(
	node: HTMLElement,
	initialOptions: SwipeToReplyOptions
): { update(nextOptions: SwipeToReplyOptions): void; destroy(): void } {
	let options = initialOptions;
	let activePointerID: number | undefined;
	let startClientX = 0;
	let startClientY = 0;
	let isAbandoned = false;
	let isSwiping = false;
	let isArmed = false;
	const previousTouchAction = node.style.touchAction;
	node.style.touchAction = 'pan-y';

	const clearSwipeStyle = (): void => {
		node.style.removeProperty('--swipe-offset');
		node.style.removeProperty('--swipe-progress');
		node.removeAttribute('data-swipe-armed');
	};

	const handlePointerDown = (event: PointerEvent): void => {
		if (options.disabled || event.pointerType !== 'touch' || isInsideWideTable(event.target)) return;
		activePointerID = event.pointerId;
		startClientX = event.clientX;
		startClientY = event.clientY;
		isAbandoned = false;
		isSwiping = false;
		isArmed = false;
	};

	const handlePointerMove = (event: PointerEvent): void => {
		if (options.disabled || event.pointerType !== 'touch') return;
		if (activePointerID !== event.pointerId || isAbandoned) return;
		const deltaX = event.clientX - startClientX;
		const deltaY = event.clientY - startClientY;
		const hasTravelledEnoughToReadItsDirection = isSwiping || Math.hypot(deltaX, deltaY) >= swipeDecisionPixels;
		if (!hasTravelledEnoughToReadItsDirection) return;
		const state = swipeStateOf(deltaX, isSwiping ? 0 : deltaY);
		if (!isSwiping && !state.isHorizontal) {
			isAbandoned = true;
			return;
		}
		isSwiping = true;
		if (state.isArmed && !isArmed) feelHaptic('touch');
		isArmed = state.isArmed;
		node.style.setProperty('--swipe-offset', `${-state.offsetPixels}px`);
		node.style.setProperty('--swipe-progress', `${Math.min(state.offsetPixels / swipeReplyThresholdPixels, 1)}`);
		node.setAttribute('data-swipe-armed', state.isArmed ? 'true' : 'false');
	};

	const handlePointerUp = (event: PointerEvent): void => {
		if (options.disabled || event.pointerType !== 'touch') return;
		if (activePointerID !== event.pointerId) return;
		const shouldReply = isArmed;
		activePointerID = undefined;
		isAbandoned = false;
		isSwiping = false;
		isArmed = false;
		clearSwipeStyle();
		if (shouldReply) options.onReply();
	};

	const handlePointerCancel = (event: PointerEvent): void => {
		if (options.disabled) return;
		if (activePointerID !== event.pointerId) return;
		activePointerID = undefined;
		isAbandoned = false;
		isSwiping = false;
		isArmed = false;
		clearSwipeStyle();
	};

	node.addEventListener('pointerdown', handlePointerDown);
	node.addEventListener('pointermove', handlePointerMove);
	node.addEventListener('pointerup', handlePointerUp);
	node.addEventListener('pointercancel', handlePointerCancel);

	return {
		update(nextOptions) {
			options = nextOptions;
		},
		destroy() {
			node.removeEventListener('pointerdown', handlePointerDown);
			node.removeEventListener('pointermove', handlePointerMove);
			node.removeEventListener('pointerup', handlePointerUp);
			node.removeEventListener('pointercancel', handlePointerCancel);
			clearSwipeStyle();
			node.style.touchAction = previousTouchAction;
		}
	};
}
