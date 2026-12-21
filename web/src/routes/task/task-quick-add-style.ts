const panelBaseClass = [
	'fixed inset-x-3 bottom-[calc(var(--app-viewport-bottom,0px)+var(--app-viewport-safe-bottom,var(--app-safe-bottom))+var(--app-mobile-nav-height,0px)+var(--app-ask-dock-height,0px)+0.75rem)] z-[55]',
	'flex max-h-[min(80dvh,calc(var(--app-viewport-height,100dvh)-var(--app-safe-top)-2rem))] flex-col gap-2.5',
	'transition-all duration-200 ease-out',
	'sm:inset-x-auto sm:bottom-8 sm:left-1/2 sm:w-[min(600px,calc(100vw-3rem))] sm:-translate-x-1/2'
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
