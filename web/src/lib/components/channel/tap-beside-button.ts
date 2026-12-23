export function ignoreTapBesideButton(event: TouchEvent): void {
	if (event.target instanceof Element && event.target.closest('button')) return;
	event.preventDefault();
}
