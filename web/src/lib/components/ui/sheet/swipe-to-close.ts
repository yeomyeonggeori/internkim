import { getContext, setContext } from 'svelte';
import { shouldCommitSwipe, velocityOf, withRecentSample, type Sample } from '$lib/components/follow-finger-swipe';

const closeKey = Symbol('sheet close');
const intentPixels = 8;

type SideSheet = 'left' | 'right';
type Touchdown = { pointerID: number; x: number; y: number };

export function provideSheetClose(close: () => void): void {
	setContext(closeKey, close);
}

export function sheetClose(): (() => void) | undefined {
	return getContext<(() => void) | undefined>(closeKey);
}

export function isSideSheet(side: string): side is SideSheet {
	return side === 'left' || side === 'right';
}

export function swipeToClose(panel: HTMLElement, side: SideSheet, close: () => void): () => void {
	const towardEdge = side === 'right' ? 1 : -1;
	let touchdown: Touchdown | undefined;
	let isDragging = false;
	let offset = 0;
	let samples: Sample[] = [];

	function remember(event: PointerEvent): void {
		samples = withRecentSample(samples, { clientX: event.clientX * towardEdge, time: event.timeStamp });
	}

	function settle(shouldClose: boolean): void {
		const wasDragging = isDragging;
		touchdown = undefined;
		isDragging = false;
		samples = [];
		if (!wasDragging) return;
		panel.style.transition = '';
		if (shouldClose) {
			close();
			return;
		}
		panel.style.translate = '';
	}

	function follow(event: PointerEvent): void {
		if (!touchdown || event.pointerId !== touchdown.pointerID) return;
		remember(event);
		const across = (event.clientX - touchdown.x) * towardEdge;
		const down = Math.abs(event.clientY - touchdown.y);
		if (!isDragging) {
			if (down > intentPixels && down > Math.abs(across)) touchdown = undefined;
			if (!touchdown || across < intentPixels) return;
			isDragging = true;
			panel.style.transition = 'none';
		}
		offset = Math.max(0, across);
		panel.style.translate = `${offset * towardEdge}px 0`;
	}

	function release(event: PointerEvent): void {
		if (!touchdown || event.pointerId !== touchdown.pointerID) return;
		remember(event);
		settle(shouldCommitSwipe(offset / Math.max(panel.offsetWidth, 1), velocityOf(samples)));
	}

	function cancel(event: PointerEvent): void {
		if (!touchdown || event.pointerId !== touchdown.pointerID) return;
		settle(false);
	}

	function abandonStaleDrag(event: PointerEvent): void {
		if (!touchdown || !event.isPrimary) return;
		settle(false);
	}

	function press(event: PointerEvent): void {
		if (event.pointerType === 'mouse' || !event.isPrimary) return;
		touchdown = { pointerID: event.pointerId, x: event.clientX, y: event.clientY };
		offset = 0;
		samples = [];
		remember(event);
	}

	panel.style.touchAction = 'pan-y';
	window.addEventListener('pointerdown', abandonStaleDrag, { capture: true });
	panel.addEventListener('pointerdown', press);
	window.addEventListener('pointermove', follow);
	window.addEventListener('pointerup', release);
	window.addEventListener('pointercancel', cancel);
	return () => {
		window.removeEventListener('pointerdown', abandonStaleDrag, { capture: true });
		panel.removeEventListener('pointerdown', press);
		window.removeEventListener('pointermove', follow);
		window.removeEventListener('pointerup', release);
		window.removeEventListener('pointercancel', cancel);
	};
}
