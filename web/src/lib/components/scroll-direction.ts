const tuckAfterPixels = 24;
const revealAfterPixels = 48;
const revealFlickPixelsPerMillisecond = 0.5;

type Sample = { top: number; time: number };

type Anchor = Sample & { scrollRange: number; isScrollingDown: boolean | undefined; latest: Sample };

export type ScrollTuckOptions = { alwaysShownWithinPixels: number };

function verticalScrollerOf(target: EventTarget | null): Element | undefined {
	if (target instanceof Document) return target.scrollingElement ?? undefined;
	if (target instanceof Element && target.scrollHeight > target.clientHeight) return target;
	return undefined;
}

function isPastAnEdge(scroller: Element): boolean {
	return scroller.scrollTop < 0 || scroller.scrollTop > scroller.scrollHeight - scroller.clientHeight;
}

function hasTravelled(anchor: Anchor, now: Sample, isScrollingDown: boolean): boolean {
	const distance = Math.abs(now.top - anchor.top);
	if (isScrollingDown) return distance >= tuckAfterPixels;
	const speed = Math.abs(now.top - anchor.latest.top) / Math.max(now.time - anchor.latest.time, 1);
	return distance >= revealAfterPixels || speed >= revealFlickPixelsPerMillisecond;
}

export function followScrollTuck(onTuck: (isTucked: boolean) => void, { alwaysShownWithinPixels }: ScrollTuckOptions): () => void {
	const anchors = new WeakMap<Element, Anchor>();

	function remember(event: Event): void {
		const scroller = verticalScrollerOf(event.target);
		if (!scroller || isPastAnEdge(scroller)) return;
		const now = { top: scroller.scrollTop, time: event.timeStamp };
		const scrollRange = scroller.scrollHeight - scroller.clientHeight;
		const anchor = anchors.get(scroller);
		if (now.top <= alwaysShownWithinPixels) {
			anchors.set(scroller, { ...now, scrollRange, isScrollingDown: false, latest: now });
			onTuck(false);
			return;
		}
		if (!anchor || anchor.scrollRange !== scrollRange) {
			anchors.set(scroller, { ...now, scrollRange, isScrollingDown: anchor?.isScrollingDown, latest: now });
			return;
		}
		const isScrollingDown = now.top > anchor.latest.top;
		if (isScrollingDown === anchor.isScrollingDown) {
			anchors.set(scroller, { ...anchor, ...now, latest: now });
			return;
		}
		if (!hasTravelled(anchor, now, isScrollingDown)) {
			anchors.set(scroller, { ...anchor, latest: now });
			return;
		}
		anchors.set(scroller, { ...now, scrollRange, isScrollingDown, latest: now });
		onTuck(isScrollingDown);
	}

	document.addEventListener('scroll', remember, { capture: true, passive: true });
	return () => document.removeEventListener('scroll', remember, { capture: true });
}
