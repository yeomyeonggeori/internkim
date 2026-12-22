import { easingToken, isMotionReduced } from '$lib/components/channel/motion-preference';
import { velocityOf, withRecentSample, type Sample } from '$lib/components/follow-finger-swipe';

export type MonthDirection = 1 | -1;

type MonthSwipeOptions = {
	shift: (direction: MonthDirection) => Promise<void>;
	onSwipeStart: () => void;
};

type Gesture = { pointerID: number; startX: number; startY: number; isFollowing: boolean; offset: number; samples: Sample[] };

const intentPixels = 8;
const commitPixels = 48;
const flickPixelsPerMillisecond = 0.4;
const arriveMilliseconds = 220;
const fadeMilliseconds = 150;

function slide(grid: HTMLElement, from: number, to: number, duration: number): Promise<void> {
	grid.style.transform = `translateX(${to}px)`;
	const animation = grid.animate(
		[{ transform: `translateX(${from}px)` }, { transform: `translateX(${to}px)` }],
		{ duration, easing: easingToken('--ease-out-strong') }
	);
	return animation.finished.then(() => undefined, () => undefined);
}

function fadeIn(grid: HTMLElement): Promise<void> {
	const animation = grid.animate([{ opacity: 0 }, { opacity: 1 }], { duration: fadeMilliseconds, easing: easingToken('--ease-out-strong') });
	return animation.finished.then(() => undefined, () => undefined);
}

async function turnMonth(grid: HTMLElement, offset: number, direction: MonthDirection, shift: MonthSwipeOptions['shift']): Promise<void> {
	if (isMotionReduced()) {
		await shift(direction);
		await fadeIn(grid);
		return;
	}
	await slide(grid, offset, -direction * grid.offsetWidth, arriveMilliseconds);
	await shift(direction);
	grid.style.transform = '';
}

async function settleBack(grid: HTMLElement, offset: number): Promise<void> {
	await slide(grid, offset, 0, arriveMilliseconds);
	grid.style.transform = '';
}

export function monthSwipe(options: MonthSwipeOptions): (grid: HTMLElement) => () => void {
	return (grid) => {
		let gesture: Gesture | undefined;
		let isTurning = false;

		function press(event: PointerEvent): void {
			if (isTurning || !event.isPrimary) return;
			gesture = { pointerID: event.pointerId, startX: event.clientX, startY: event.clientY, isFollowing: false, offset: 0, samples: [{ clientX: event.clientX, time: event.timeStamp }] };
		}

		function follow(event: PointerEvent): void {
			if (!gesture || event.pointerId !== gesture.pointerID) return;
			const across = event.clientX - gesture.startX;
			const down = event.clientY - gesture.startY;
			if (!gesture.isFollowing) {
				if (Math.hypot(across, down) < intentPixels) return;
				if (Math.abs(across) <= Math.abs(down)) {
					gesture = undefined;
					return;
				}
				gesture.isFollowing = true;
				options.onSwipeStart();
			}
			gesture.samples = withRecentSample(gesture.samples, { clientX: event.clientX, time: event.timeStamp });
			gesture.offset = across;
			if (!isMotionReduced()) grid.style.transform = `translateX(${across}px)`;
		}

		async function lift(event: PointerEvent): Promise<void> {
			if (!gesture || event.pointerId !== gesture.pointerID) return;
			const { isFollowing, offset, samples } = gesture;
			gesture = undefined;
			if (!isFollowing) return;
			const velocity = velocityOf(withRecentSample(samples, { clientX: event.clientX, time: event.timeStamp }));
			const isFlick = Math.abs(velocity) >= flickPixelsPerMillisecond && Math.sign(velocity) === Math.sign(offset);
			isTurning = true;
			if (Math.abs(offset) >= commitPixels || isFlick) await turnMonth(grid, offset, offset < 0 ? 1 : -1, options.shift);
			else await settleBack(grid, offset);
			isTurning = false;
		}

		function abandon(event: PointerEvent): void {
			if (!gesture || event.pointerId !== gesture.pointerID) return;
			const { isFollowing, offset } = gesture;
			gesture = undefined;
			if (isFollowing) void settleBack(grid, offset);
		}

		grid.addEventListener('pointerdown', press);
		window.addEventListener('pointermove', follow);
		window.addEventListener('pointerup', lift);
		window.addEventListener('pointercancel', abandon);
		return () => {
			grid.removeEventListener('pointerdown', press);
			window.removeEventListener('pointermove', follow);
			window.removeEventListener('pointerup', lift);
			window.removeEventListener('pointercancel', abandon);
		};
	};
}
