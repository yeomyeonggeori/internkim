import { followNativeKeyboard, type NativeKeyboardWatcher } from './native-shell/keyboard';

const PHONE_MAX_WIDTH = 640;
const KEYBOARD_MIN_HEIGHT = 120;
const KEYBOARD_OPEN_ATTRIBUTE = 'data-mobile-keyboard-open';
const TYPING_ATTRIBUTE = 'data-mobile-typing';
const TYPING_TARGETS = 'input, textarea, [contenteditable]:not([contenteditable="false"])';
const VIEWPORT_EVENTS = ['resize', 'scroll'];
const WINDOW_EVENTS = ['resize', 'focusin', 'focusout'];

type ViewportReading = {
	width: number;
	layoutHeight: number;
	visibleHeight: number;
	visibleTop: number;
	scale: number;
	unobstructedHeight: number;
	isTyping: boolean;
	isTouchScreen: boolean;
	doesKeyboardCoverTabBar: boolean;
	isNativeKeyboardOpen: boolean;
	wasKeyboardOpen: boolean;
	wasKeyboardPutAway: boolean;
};

type VisibleArea = { height: number; top: number; keyboardHeight: number };

type ViewportLayout = {
	visibleArea?: VisibleArea;
	isKeyboardOpen: boolean;
	isKeyboardPutAway: boolean;
	isTyping: boolean;
};

export function isMobileKeyboardOpen(): boolean {
	return document.documentElement.hasAttribute(KEYBOARD_OPEN_ATTRIBUTE);
}

function layoutForViewport(reading: ViewportReading): ViewportLayout {
	const isPhone = reading.width < PHONE_MAX_WIDTH;
	const keyboardCoversPage =
		isPhone && reading.scale === 1 && reading.isTyping && reading.unobstructedHeight - reading.visibleHeight >= KEYBOARD_MIN_HEIGHT;
	const isKeyboardOpen = keyboardCoversPage || (isPhone && reading.isNativeKeyboardOpen);
	const isKeyboardPutAway = reading.isTyping && !isKeyboardOpen && (reading.wasKeyboardPutAway || reading.wasKeyboardOpen);
	return {
		visibleArea: keyboardCoversPage ? visibleAreaOf(reading) : undefined,
		isKeyboardOpen,
		isKeyboardPutAway,
		isTyping: isKeyboardOpen || (isPhone && reading.isTouchScreen && !reading.doesKeyboardCoverTabBar && reading.isTyping && !isKeyboardPutAway)
	};
}

function visibleAreaOf(reading: ViewportReading): VisibleArea {
	return {
		height: reading.visibleHeight,
		top: reading.visibleTop,
		keyboardHeight: Math.max(0, reading.layoutHeight - reading.visibleHeight - reading.visibleTop)
	};
}

function setOrRemove(root: HTMLElement, property: string, value: string | undefined): void {
	if (value === undefined) root.style.removeProperty(property);
	else root.style.setProperty(property, value);
}

function applyLayout(root: HTMLElement, layout: ViewportLayout): void {
	const area = layout.visibleArea;
	setOrRemove(root, '--app-viewport-height', area && `${area.height}px`);
	setOrRemove(root, '--app-viewport-top', area && `${area.top}px`);
	setOrRemove(root, '--app-viewport-bottom', area && `${area.keyboardHeight}px`);
	setOrRemove(root, '--app-viewport-safe-bottom', layout.isKeyboardOpen ? '0px' : undefined);
	root.toggleAttribute(KEYBOARD_OPEN_ATTRIBUTE, layout.isKeyboardOpen);
	root.toggleAttribute(TYPING_ATTRIBUTE, layout.isTyping);
}

const restingLayout: ViewportLayout = { isKeyboardOpen: false, isKeyboardPutAway: false, isTyping: false };

export function keepAppInVisualViewport(watchNativeKeyboard: NativeKeyboardWatcher = followNativeKeyboard): () => void {
	const viewport = window.visualViewport;
	if (!viewport) return () => {};
	const root = document.documentElement;
	const touchScreen = window.matchMedia('(pointer: coarse)');
	const doesKeyboardCoverTabBar = window.CSS.supports('-webkit-touch-callout', 'none');
	let isNativeKeyboardOpen = false;
	let wasKeyboardOpen = false;
	let wasKeyboardPutAway = false;
	let unobstructedWidth = window.innerWidth;
	let unobstructedHeight = viewport.height;

	const rememberUnobstructedHeight = () => {
		if (window.innerWidth !== unobstructedWidth) {
			unobstructedWidth = window.innerWidth;
			unobstructedHeight = viewport.height;
		}
		if (viewport.scale === 1) unobstructedHeight = Math.max(unobstructedHeight, viewport.height);
	};

	const updateViewport = () => {
		rememberUnobstructedHeight();
		const layout = layoutForViewport({
			width: window.innerWidth,
			layoutHeight: window.innerHeight,
			visibleHeight: viewport.height,
			visibleTop: viewport.offsetTop,
			scale: viewport.scale,
			unobstructedHeight,
			isTyping: document.activeElement?.matches(TYPING_TARGETS) === true,
			isTouchScreen: touchScreen.matches,
			doesKeyboardCoverTabBar,
			isNativeKeyboardOpen,
			wasKeyboardOpen,
			wasKeyboardPutAway
		});
		applyLayout(root, layout);
		wasKeyboardPutAway = layout.isKeyboardPutAway;
		// iOS 26 Safari can leave the page scrolled after the keyboard closes (WebKit bug 300523)
		if (wasKeyboardOpen && !layout.isKeyboardOpen && window.scrollY !== 0) window.scrollTo(0, 0);
		wasKeyboardOpen = layout.isKeyboardOpen;
	};

	for (const event of VIEWPORT_EVENTS) viewport.addEventListener(event, updateViewport);
	for (const event of WINDOW_EVENTS) window.addEventListener(event, updateViewport);
	const stopWatchingNativeKeyboard = watchNativeKeyboard((isOpen) => {
		isNativeKeyboardOpen = isOpen;
		updateViewport();
	});
	updateViewport();
	return () => {
		stopWatchingNativeKeyboard();
		for (const event of VIEWPORT_EVENTS) viewport.removeEventListener(event, updateViewport);
		for (const event of WINDOW_EVENTS) window.removeEventListener(event, updateViewport);
		applyLayout(root, restingLayout);
	};
}
