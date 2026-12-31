type ScrollPlace = { element: Element; top: number; left: number };

export type PagePicture = { frame: HTMLElement; scrollPlaces: readonly ScrollPlace[] };

export function takePagePicture(): PagePicture | undefined {
	const shown = document.querySelector<HTMLElement>('[data-app-shell-scroll]');
	if (!shown) return undefined;
	const frame = document.createElement('div');
	frame.className = shown.className;
	frame.dataset.appPageFrame = '';
	if (shown.hasAttribute('data-more-page')) frame.dataset.morePage = 'true';
	for (const child of shown.childNodes) frame.appendChild(child.cloneNode(true));
	for (const embedded of frame.querySelectorAll('iframe')) {
		embedded.removeAttribute('src');
		embedded.removeAttribute('srcdoc');
	}
	const copies = [frame, ...frame.querySelectorAll('*')];
	const originals = [shown, ...shown.querySelectorAll('*')];
	const scrollPlaces = originals.flatMap((original, index) => {
		const element = copies[index];
		if (!element || (original.scrollTop === 0 && original.scrollLeft === 0)) return [];
		return [{ element, top: original.scrollTop, left: original.scrollLeft }];
	});
	return { frame, scrollPlaces };
}

export function showPagePicture(picture: PagePicture): (container: HTMLElement) => () => void {
	return (container) => {
		container.appendChild(picture.frame);
		for (const { element, top, left } of picture.scrollPlaces) element.scrollTo({ top, left, behavior: 'instant' });
		return () => picture.frame.remove();
	};
}
