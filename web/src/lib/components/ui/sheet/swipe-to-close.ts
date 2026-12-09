import { getContext, setContext } from 'svelte';

const closeKey = Symbol('sheet close');
const closingShareOfWidth = 0.3;
const closingSpeedPixelsPerMillisecond = 0.5;
const intentPixels = 8;

type SideSheet = 'left' | 'right';
type Touchdown = { x: number; y: number; time: number };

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

	function follow(event: PointerEvent): void {
		if (!touchdown) return;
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
		if (!touchdown) return;
		const elapsed = Math.max(1, event.timeStamp - touchdown.time);
		const wasDragging = isDragging;
		touchdown = undefined;
		isDragging = false;
		if (!wasDragging) return;
		panel.style.transition = '';
		if (offset > panel.offsetWidth * closingShareOfWidth || offset / elapsed > closingSpeedPixelsPerMillisecond) {
			close();
			return;
		}
		panel.style.translate = '';
	}

	function press(event: PointerEvent): void {
		if (event.pointerType === 'mouse') return;
		touchdown = { x: event.clientX, y: event.clientY, time: event.timeStamp };
		offset = 0;
	}

	panel.style.touchAction = 'pan-y';
	panel.addEventListener('pointerdown', press);
	window.addEventListener('pointermove', follow);
	window.addEventListener('pointerup', release);
	window.addEventListener('pointercancel', release);
	return () => {
		panel.removeEventListener('pointerdown', press);
		window.removeEventListener('pointermove', follow);
		window.removeEventListener('pointerup', release);
		window.removeEventListener('pointercancel', release);
	};
}
