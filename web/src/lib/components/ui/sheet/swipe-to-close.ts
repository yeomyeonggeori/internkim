import { getContext, setContext } from 'svelte';
import {
	shouldCommitSwipe,
	startsInsideSidewaysScroller,
	swipeSettleMilliseconds,
	swipeSettleTiming,
	velocityOf,
	withRecentSample,
	type Sample
} from '$lib/components/follow-finger-swipe';

const closeKey = Symbol('sheet close');
const intentPixels = 8;

type SideSheet = 'left' | 'right';
type Gesture = { touchID: number; startX: number; startY: number; isDragging: boolean; offset: number; samples: Sample[] };

export function provideSheetClose(close: () => void): void {
	setContext(closeKey, close);
}

export function sheetClose(): (() => void) | undefined {
	return getContext<(() => void) | undefined>(closeKey);
}

export function isSideSheet(side: string): side is SideSheet {
	return side === 'left' || side === 'right';
}

function touchOf(event: TouchEvent, touchID: number): Touch | undefined {
	return [...event.changedTouches].find((touch) => touch.identifier === touchID);
}

export function swipeToClose(panel: HTMLElement, side: SideSheet, close: () => void): () => void {
	const towardEdge = side === 'right' ? 1 : -1;
	let gesture: Gesture | undefined;
	let settleTimer: ReturnType<typeof setTimeout> | undefined;

	const overlay = (): HTMLElement | null => panel.parentElement?.querySelector<HTMLElement>('[data-slot="sheet-overlay"]') ?? null;
	const sampleOf = (touch: Touch, time: number): Sample => ({ clientX: touch.clientX * towardEdge, time });

	function belongsToThisSheet(target: EventTarget | null): boolean {
		if (!(target instanceof Node)) return false;
		return panel.contains(target) || overlay()?.contains(target) === true;
	}

	function place(offset: number, timing?: string): void {
		const progress = offset / Math.max(panel.offsetWidth, 1);
		panel.style.transition = timing ? `translate ${timing}` : 'none';
		panel.style.translate = `${offset * towardEdge}px 0`;
		const backdrop = overlay();
		if (!backdrop) return;
		backdrop.style.transition = timing ? `opacity ${timing}` : 'none';
		backdrop.style.opacity = String(1 - progress);
	}

	function release(): void {
		panel.style.transition = '';
		panel.style.translate = '';
		const backdrop = overlay();
		if (!backdrop) return;
		backdrop.style.transition = '';
		backdrop.style.opacity = '';
	}

	function slideOut(): void {
		place(panel.offsetWidth, swipeSettleTiming);
		settleTimer = setTimeout(() => {
			panel.style.animationDuration = '0s';
			const backdrop = overlay();
			if (backdrop) backdrop.style.animationDuration = '0s';
			close();
		}, swipeSettleMilliseconds);
	}

	function slideBack(): void {
		place(0, swipeSettleTiming);
		settleTimer = setTimeout(release, swipeSettleMilliseconds);
	}

	function press(event: TouchEvent): void {
		if (event.touches.length > 1) {
			if (gesture?.isDragging) slideBack();
			gesture = undefined;
			return;
		}
		const touch = event.changedTouches[0];
		if (!touch || !belongsToThisSheet(event.target) || startsInsideSidewaysScroller(event.target, panel)) return;
		clearTimeout(settleTimer);
		gesture = { touchID: touch.identifier, startX: touch.clientX, startY: touch.clientY, isDragging: false, offset: 0, samples: [sampleOf(touch, event.timeStamp)] };
	}

	function follow(event: TouchEvent): void {
		const touch = gesture && touchOf(event, gesture.touchID);
		if (!gesture || !touch) return;
		const across = (touch.clientX - gesture.startX) * towardEdge;
		const down = touch.clientY - gesture.startY;
		if (!gesture.isDragging) {
			if (Math.hypot(across, down) < intentPixels) return;
			if (across <= Math.abs(down)) {
				gesture = undefined;
				return;
			}
			gesture.isDragging = true;
		}
		event.preventDefault();
		gesture.samples = withRecentSample(gesture.samples, sampleOf(touch, event.timeStamp));
		gesture.offset = Math.max(0, across);
		place(gesture.offset);
	}

	function lift(event: TouchEvent): void {
		const touch = gesture && touchOf(event, gesture.touchID);
		if (!gesture || !touch) return;
		const { isDragging, offset, samples } = gesture;
		gesture = undefined;
		if (!isDragging) return;
		const progress = offset / Math.max(panel.offsetWidth, 1);
		const velocity = velocityOf(withRecentSample(samples, sampleOf(touch, event.timeStamp)));
		if (shouldCommitSwipe(progress, velocity)) slideOut();
		else slideBack();
	}

	function abandon(event: TouchEvent): void {
		if (!gesture || !touchOf(event, gesture.touchID)) return;
		if (gesture.isDragging) slideBack();
		gesture = undefined;
	}

	panel.style.touchAction = 'pan-y';
	document.addEventListener('touchstart', press, { capture: true, passive: true });
	document.addEventListener('touchmove', follow, { capture: true, passive: false });
	document.addEventListener('touchend', lift, { capture: true });
	document.addEventListener('touchcancel', abandon, { capture: true });
	return () => {
		clearTimeout(settleTimer);
		document.removeEventListener('touchstart', press, { capture: true });
		document.removeEventListener('touchmove', follow, { capture: true });
		document.removeEventListener('touchend', lift, { capture: true });
		document.removeEventListener('touchcancel', abandon, { capture: true });
	};
}
