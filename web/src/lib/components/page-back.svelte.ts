import { untrack } from 'svelte';
import { IsMobile } from '$lib/hooks/is-mobile.svelte';
import { LatestRegistered } from '$lib/stores/latest-registered.svelte';
import { takePagePicture, type PagePicture } from './page-picture';
import { placesOn, type PagePlaces } from './page-places';
import { holdScrollTopWhileSettling, pageScroller } from './page-scroller';

const isMobile = new IsMobile();

let pagesHandlingBackSwipe = $state(0);

type LeftPlace = { top: number; picture: PagePicture | undefined };

export type InPageBack = { goBack: () => void; pictureBehind: () => PagePicture | undefined };

const inPageBacks = new LatestRegistered<InPageBack>();

function leavePlace(): LeftPlace {
	return { top: pageScroller()?.scrollTop ?? 0, picture: isMobile.current ? takePagePicture() : undefined };
}

export function currentInPageBack(): InPageBack | undefined {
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
	let trail = $state.raw<PagePlaces<LeftPlace>>({ views: [], places: [] });
	const canGoBack = $derived(viewsFromTop().length > 1);

	$effect.pre(() => {
		const views = viewsFromTop();
		trail = placesOn(views, untrack(() => trail), leavePlace);
	});

	$effect(() => {
		const scroller = pageScroller();
		if (trail.views.length === 0) return;
		const top = trail.places.at(-1)?.top ?? 0;
		if (scroller) return holdScrollTopWhileSettling(scroller, top);
	});

	$effect(() => {
		if (canGoBack) return inPageBacks.register({ goBack, pictureBehind: () => trail.places.at(-2)?.picture });
	});

	return {
		goBack,
		get canGoBack() {
			return canGoBack;
		}
	};
}
