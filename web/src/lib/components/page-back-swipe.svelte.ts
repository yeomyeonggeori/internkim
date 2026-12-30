import { untrack } from 'svelte';

let pagesHandlingBackSwipe = $state(0);
let inPageBackActions = $state<Array<() => void>>([]);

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

export function currentInPageBackSwipeAction(): (() => void) | undefined {
	return inPageBackActions[inPageBackActions.length - 1];
}

export function registerInPageBackSwipeAction(action: () => void): () => void {
	untrack(() => {
		inPageBackActions = [...inPageBackActions, action];
	});
	let isReleased = false;
	return () => {
		if (isReleased) return;
		isReleased = true;
		untrack(() => {
			inPageBackActions = inPageBackActions.filter((candidate) => candidate !== action);
		});
	};
}
