import { swipeDecisionPixels } from '$lib/components/channel/swipe-to-reply';

export const swipeSettleMilliseconds = 250;
const swipeSettleTiming = `${swipeSettleMilliseconds}ms cubic-bezier(0.2, 0.8, 0.2, 1)`;
export const swipeSettleTransition = `transform ${swipeSettleTiming}`;
export const swipeSettleFade = `opacity ${swipeSettleTiming}`;

const commitProgress = 0.5;
const flickPixelsPerMillisecond = 0.4;
const velocityWindowMilliseconds = 80;
const shortestVelocitySpanMilliseconds = 10;

export type FollowFingerSwipeOptions = {
	disabled: boolean;
	travelPixels: () => number;
	onStart: () => void;
	onMove: (progress: number) => void;
	onEnd: (shouldCommit: boolean) => void;
};

type Sample = { clientX: number; time: number };

function clamp(value: number, minimum: number, maximum: number): number {
	return Math.min(Math.max(value, minimum), maximum);
}

export function shouldCommitSwipe(progress: number, velocityPixelsPerMillisecond: number): boolean {
	if (velocityPixelsPerMillisecond >= flickPixelsPerMillisecond) return true;
	if (velocityPixelsPerMillisecond <= -flickPixelsPerMillisecond) return false;
	return progress >= commitProgress;
}

export function velocityOf(samples: readonly Sample[]): number {
	const first = samples[0];
	const last = samples[samples.length - 1];
	if (!first || !last || last.time - first.time < shortestVelocitySpanMilliseconds) return 0;
	return (last.clientX - first.clientX) / (last.time - first.time);
}

function startsInsideSidewaysScroller(target: EventTarget | null, boundary: HTMLElement): boolean {
	let element = target instanceof Element ? target : null;
	while (element && element !== boundary) {
		const overflowX = getComputedStyle(element).overflowX;
		const scrollsSideways = overflowX === 'auto' || overflowX === 'scroll';
		if (scrollsSideways && element.scrollWidth > element.clientWidth) return true;
		element = element.parentElement;
	}
	return false;
}

export function followFingerSwipe(
	node: HTMLElement,
	initialOptions: FollowFingerSwipeOptions
): { update(nextOptions: FollowFingerSwipeOptions): void; destroy(): void } {
	let options = initialOptions;
	let activePointerID: number | undefined;
	let startClientX = 0;
	let startClientY = 0;
	let isFollowing = false;
	let samples: Sample[] = [];
	const previousTouchAction = node.style.touchAction;
	node.style.touchAction = 'pan-y';

	const progressAt = (clientX: number): number =>
		clamp((clientX - startClientX) / Math.max(options.travelPixels(), 1), 0, 1);

	const remember = (event: PointerEvent): void => {
		samples = [...samples, { clientX: event.clientX, time: event.timeStamp }].filter(
			(sample) => event.timeStamp - sample.time <= velocityWindowMilliseconds
		);
	};

	const forgetSwipe = (): void => {
		activePointerID = undefined;
		isFollowing = false;
		samples = [];
	};

	const handlePointerDown = (event: PointerEvent): void => {
		if (options.disabled || event.pointerType !== 'touch' || activePointerID !== undefined) return;
		if (startsInsideSidewaysScroller(event.target, node)) return;
		activePointerID = event.pointerId;
		startClientX = event.clientX;
		startClientY = event.clientY;
		isFollowing = false;
		samples = [{ clientX: event.clientX, time: event.timeStamp }];
	};

	const handlePointerMove = (event: PointerEvent): void => {
		if (activePointerID !== event.pointerId) return;
		remember(event);
		if (isFollowing) {
			options.onMove(progressAt(event.clientX));
			return;
		}
		const deltaX = event.clientX - startClientX;
		const deltaY = event.clientY - startClientY;
		if (Math.hypot(deltaX, deltaY) < swipeDecisionPixels) return;
		if (deltaX <= Math.abs(deltaY) || options.disabled) {
			forgetSwipe();
			return;
		}
		isFollowing = true;
		options.onStart();
	};

	const handlePointerUp = (event: PointerEvent): void => {
		if (activePointerID !== event.pointerId) return;
		if (isFollowing) {
			remember(event);
			options.onEnd(shouldCommitSwipe(progressAt(event.clientX), velocityOf(samples)));
		}
		forgetSwipe();
	};

	const handlePointerCancel = (event: PointerEvent): void => {
		if (activePointerID !== event.pointerId) return;
		if (isFollowing) options.onEnd(false);
		forgetSwipe();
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
			node.style.touchAction = previousTouchAction;
		}
	};
}
