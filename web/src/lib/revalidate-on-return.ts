export const sessionRevalidationMinimumAwayMs = 60_000;

export type RevalidateOnReturnOptions = {
	minimumAwayMs?: number;
	now?: () => number;
};

/** Focus and visibility usually describe the same return to the app. */
export function revalidateOnReturn(
	windowEvents: Pick<Window, 'addEventListener' | 'removeEventListener'>,
	documentEvents: Pick<Document, 'addEventListener' | 'removeEventListener' | 'visibilityState' | 'hasFocus'>,
	revalidate: () => void,
	options: RevalidateOnReturnOptions = {}
): () => void {
	const minimumAwayMs = options.minimumAwayMs ?? 0;
	const now = options.now ?? Date.now;
	let needsValidation = documentEvents.visibilityState !== 'visible' || !documentEvents.hasFocus();
	let leftAt: number | null = needsValidation ? now() : null;
	const leave = () => {
		if (!needsValidation) leftAt = now();
		needsValidation = true;
	};
	const returnToApp = () => {
		if (documentEvents.visibilityState !== 'visible' || !needsValidation) return;
		const elapsed = leftAt === null ? Infinity : now() - leftAt;
		needsValidation = false;
		leftAt = null;
		if (elapsed < minimumAwayMs) return;
		revalidate();
	};
	const visibilityChanged = () => {
		if (documentEvents.visibilityState !== 'visible') leave();
		else {
			returnToApp();
			// A visible background window may receive focus much later.
			if (!documentEvents.hasFocus()) {
				needsValidation = true;
				leftAt = now();
			}
		}
	};
	windowEvents.addEventListener('blur', leave);
	windowEvents.addEventListener('focus', returnToApp);
	documentEvents.addEventListener('visibilitychange', visibilityChanged);
	return () => {
		windowEvents.removeEventListener('blur', leave);
		windowEvents.removeEventListener('focus', returnToApp);
		documentEvents.removeEventListener('visibilitychange', visibilityChanged);
	};
}
