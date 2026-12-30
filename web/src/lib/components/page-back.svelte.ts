import { untrack } from 'svelte';
import { LatestRegistered } from '$lib/stores/latest-registered.svelte';

let pagesHandlingBackSwipe = $state(0);

export const inPageBack = new LatestRegistered<() => void>();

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
