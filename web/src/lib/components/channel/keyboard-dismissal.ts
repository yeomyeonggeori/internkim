import { isMobileKeyboardOpen } from '$lib/app-viewport';

const scrollBackToDismissPixels = 120;
const dragToDismissPixels = 10;
const typingElements = 'input, textarea, [contenteditable="true"]';

export function typingElementOutside(node: HTMLElement): HTMLElement | null {
	const active = document.activeElement;
	if (!(active instanceof HTMLElement) || !active.matches(typingElements)) return null;
	return node.contains(active) ? null : active;
}

function dismissKeyboardOnceDragged(node: HTMLElement, isFarEnough: (draggedPixels: number) => boolean): () => void {
	let startClientY: number | undefined;

	const handleTouchStart = (event: TouchEvent): void => {
		startClientY = event.touches.length === 1 ? event.touches[0].clientY : undefined;
	};

	const handleTouchMove = (event: TouchEvent): void => {
		if (startClientY === undefined || event.touches.length !== 1) return;
		if (!isFarEnough(event.touches[0].clientY - startClientY)) return;
		startClientY = undefined;
		typingElementOutside(node)?.blur();
	};

	node.addEventListener('touchstart', handleTouchStart, { passive: true });
	node.addEventListener('touchmove', handleTouchMove, { passive: true });

	return () => {
		node.removeEventListener('touchstart', handleTouchStart);
		node.removeEventListener('touchmove', handleTouchMove);
	};
}

export function dismissKeyboardOnScrollBack(node: HTMLElement): { destroy(): void } {
	return { destroy: dismissKeyboardOnceDragged(node, (draggedPixels) => draggedPixels >= scrollBackToDismissPixels) };
}

export function dismissKeyboardOnDrag(node: HTMLElement): () => void {
	return dismissKeyboardOnceDragged(node, (draggedPixels) => Math.abs(draggedPixels) >= dragToDismissPixels);
}

const keyboardCheckMilliseconds = 50;
const keyboardDismissalLimitMilliseconds = 1000;

type ViewportReading = { height: number; offsetTop: number };

function readViewport(viewport: VisualViewport): ViewportReading {
	return { height: viewport.height, offsetTop: viewport.offsetTop };
}

function hasGrownAndSettled(reading: ViewportReading, previous: ViewportReading, beforeBlur: ViewportReading): boolean {
	if (reading.height <= beforeBlur.height) return false;
	return reading.height === previous.height && reading.offsetTop === previous.offsetTop;
}

function openOnceViewportSettles(viewport: VisualViewport, beforeBlur: ViewportReading, open: () => void): void {
	const timers: ReturnType<typeof setTimeout>[] = [];
	let previous = beforeBlur;
	const openAndStopChecking = (): void => {
		for (const timer of timers) clearTimeout(timer);
		open();
	};
	const check = (): void => {
		const reading = readViewport(viewport);
		const isSettled = hasGrownAndSettled(reading, previous, beforeBlur);
		previous = reading;
		if (isSettled) openAndStopChecking();
	};
	for (let elapsed = keyboardCheckMilliseconds; elapsed < keyboardDismissalLimitMilliseconds; elapsed += keyboardCheckMilliseconds) {
		timers.push(setTimeout(check, elapsed));
	}
	timers.push(setTimeout(openAndStopChecking, keyboardDismissalLimitMilliseconds));
}

export function blurTypingElement(): void {
	const active = document.activeElement;
	if (active instanceof HTMLElement && active.matches(typingElements)) active.blur();
}

export function openOnceKeyboardDismissed(open: () => void): void {
	const viewport = window.visualViewport;
	if (!viewport || !isMobileKeyboardOpen()) {
		blurTypingElement();
		open();
		return;
	}
	const beforeBlur = readViewport(viewport);
	blurTypingElement();
	openOnceViewportSettles(viewport, beforeBlur, open);
}
