import { untrack } from 'svelte';
import { LatestRegistered } from '$lib/stores/latest-registered.svelte';
import { noPlaces, placesOn } from './page-places';
import { holdScrollTopWhileSettling, pageScroller } from './page-scroller';

let pagesHandlingBackSwipe = $state(0);

const inPageBacks = new LatestRegistered<() => void>();

export function currentInPageBack(): (() => void) | undefined {
	return inPageBacks.current;
}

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

export type PageTrail = { readonly canGoBack: boolean; readonly goBack: () => void };

export function followPageTrail(viewsFromTop: () => readonly string[], goBack: () => void): PageTrail {
	let places = $state.raw(noPlaces);
	const canGoBack = $derived(viewsFromTop().length > 1);

	$effect.pre(() => {
		const views = viewsFromTop();
		places = placesOn(views, untrack(() => places), pageScroller()?.scrollTop ?? 0);
	});

	$effect(() => {
		const scroller = pageScroller();
		const top = places.tops.at(-1);
		if (scroller && top !== undefined) return holdScrollTopWhileSettling(scroller, top);
	});

	$effect(() => {
		if (canGoBack) return inPageBacks.register(goBack);
	});

	return {
		goBack,
		get canGoBack() {
			return canGoBack;
		}
	};
}
