export function markDocumentHydrated(): void {
	document.documentElement.dataset.hydrated = '';
	const shell = document.getElementById('boot-shell-skeleton');
	if (!shell) return;
	if (typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
		shell.remove();
		return;
	}
	shell.classList.add('leaving');
	setTimeout(() => shell.remove(), 140);
}

export function isHydratingDocument(): boolean {
	return typeof document !== 'undefined' && !('hydrated' in document.documentElement.dataset);
}
