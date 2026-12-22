const panelBaseClass = [
	'fixed bottom-8 left-1/2 z-[55] flex w-[min(600px,calc(100vw-3rem))] -translate-x-1/2 flex-col gap-2.5',
	'max-h-[min(80dvh,calc(var(--app-viewport-height,100dvh)-var(--app-safe-top)-2rem))]',
	'transition-all duration-200 ease-out'
].join(' ');

export function quickAddPanelClass(isVisible: boolean): string {
	const visibilityClass = isVisible
		? 'translate-y-0 scale-100 opacity-100'
		: 'pointer-events-none translate-y-4 scale-[0.98] opacity-0';
	return `${panelBaseClass} ${visibilityClass}`;
}

export function quickAddOverlayClass(isVisible: boolean): string {
	const visibilityClass = isVisible ? 'opacity-100' : 'pointer-events-none opacity-0';
	return `fixed inset-0 z-50 cursor-default bg-black/45 transition-opacity duration-200 supports-backdrop-filter:backdrop-blur-[2px] ${visibilityClass}`;
}
