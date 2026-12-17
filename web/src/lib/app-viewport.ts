import { followNativeKeyboard, type NativeKeyboardWatcher } from './native-shell/keyboard';

const MOBILE_KEYBOARD_MIN_HEIGHT = 120;
const MOBILE_KEYBOARD_OPEN_ATTRIBUTE = 'data-mobile-keyboard-open';
const MOBILE_TYPING_ATTRIBUTE = 'data-mobile-typing';
const VIEWPORT_PROPERTIES = ['--app-viewport-height', '--app-viewport-bottom', '--app-viewport-top', '--app-viewport-safe-bottom'];
const TYPING_TARGETS = 'input, textarea, [contenteditable]:not([contenteditable="false"])';
const VIEWPORT_EVENTS = ['resize', 'scroll'];
const WINDOW_EVENTS = ['resize', 'focusin', 'focusout'];

function isTyping(): boolean {
	return document.activeElement?.matches(TYPING_TARGETS) === true;
}

export function isMobileKeyboardOpen(): boolean {
	return document.documentElement.hasAttribute(MOBILE_KEYBOARD_OPEN_ATTRIBUTE);
}

function forgetVisualViewport(root: HTMLElement): void {
	for (const property of VIEWPORT_PROPERTIES) root.style.removeProperty(property);
	root.removeAttribute(MOBILE_KEYBOARD_OPEN_ATTRIBUTE);
}

function markKeyboardOpen(root: HTMLElement): void {
	root.style.setProperty('--app-viewport-safe-bottom', '0px');
	root.setAttribute(MOBILE_KEYBOARD_OPEN_ATTRIBUTE, '');
}

function markTyping(root: HTMLElement, isTypingOnPhone: boolean): void {
	root.toggleAttribute(MOBILE_TYPING_ATTRIBUTE, isTypingOnPhone);
}

function followVisualViewport(root: HTMLElement, viewport: VisualViewport, keyboardHeight: number): void {
	root.style.setProperty('--app-viewport-height', `${viewport.height}px`);
	root.style.setProperty('--app-viewport-top', `${viewport.offsetTop}px`);
	root.style.setProperty('--app-viewport-bottom', `${keyboardHeight}px`);
	markKeyboardOpen(root);
}

export function keepAppInVisualViewport(watchNativeKeyboard: NativeKeyboardWatcher = followNativeKeyboard): () => void {
	const viewport = window.visualViewport;
	if (!viewport) return () => {};
	const root = document.documentElement;
	const touchScreen = window.matchMedia('(pointer: coarse)');
	let wasKeyboardOpen = false;
	let isNativeKeyboardOpen = false;
	let unobstructedWidth = window.innerWidth;
	let unobstructedHeight = viewport.height;
	const updateViewport = () => {
		if (window.innerWidth !== unobstructedWidth) {
			unobstructedWidth = window.innerWidth;
			unobstructedHeight = viewport.height;
		}
		if (viewport.scale === 1) unobstructedHeight = Math.max(unobstructedHeight, viewport.height);
		const keyboardHeight = Math.max(0, window.innerHeight - viewport.height - viewport.offsetTop);
		const isPhone = window.innerWidth < 640;
		const coversVisualViewport = isPhone && viewport.scale === 1 && isTyping() && unobstructedHeight - viewport.height >= MOBILE_KEYBOARD_MIN_HEIGHT;
		const isKeyboardOpen = coversVisualViewport || (isPhone && isNativeKeyboardOpen);
		if (coversVisualViewport) followVisualViewport(root, viewport, keyboardHeight);
		else forgetVisualViewport(root);
		if (!coversVisualViewport && isKeyboardOpen) markKeyboardOpen(root);
		markTyping(root, isKeyboardOpen || (isPhone && touchScreen.matches && isTyping()));
		if (wasKeyboardOpen && !isKeyboardOpen && window.scrollY !== 0) window.scrollTo(0, 0);
		wasKeyboardOpen = isKeyboardOpen;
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
		forgetVisualViewport(root);
		markTyping(root, false);
	};
}
