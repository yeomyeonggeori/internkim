const settleMilliseconds = 1000;
const takeoverEvents = ['wheel', 'touchstart', 'pointerdown', 'keydown'];

export function pageScroller(): HTMLElement | null {
	const shell = document.querySelector<HTMLElement>('[data-app-shell-scroll]');
	return shell?.querySelector<HTMLElement>('[data-page-scroll]') ?? shell;
}

export function holdScrollTopWhileSettling(scroller: HTMLElement, top: number): () => void {
	const observer = new ResizeObserver(() => (scroller.scrollTop = top));
	const letGo = () => {
		clearTimeout(timer);
		observer.disconnect();
		for (const event of takeoverEvents) window.removeEventListener(event, letGo, true);
	};
	const timer = setTimeout(letGo, settleMilliseconds);
	scroller.scrollTop = top;
	for (const child of scroller.children) observer.observe(child);
	for (const event of takeoverEvents) window.addEventListener(event, letGo, { capture: true, passive: true });
	return letGo;
}
