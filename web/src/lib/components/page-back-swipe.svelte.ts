import { untrack } from 'svelte';

let pagesHandlingBackSwipe = $state(0);

export function isBackSwipeHandledByPage(): boolean {
	return pagesHandlingBackSwipe > 0;
}

export function handleBackSwipeInPage(): () => void {
	untrack(() => (pagesHandlingBackSwipe += 1));
	let isReleased = false;
	return () => {
		if (isReleased) return;
		isReleased = true;
		untrack(() => (pagesHandlingBackSwipe -= 1));
	};
}
