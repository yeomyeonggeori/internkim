export const mailRefreshIntervalMilliseconds = 2 * 60 * 1000;
export const mailRefreshMinimumGapMilliseconds = 15 * 1000;

export type VisibleRefresh = {
	onInterval: () => void;
	onReturn: () => void;
};

export function refreshWhileVisible(refresh: VisibleRefresh): () => void {
	const intervalTimer = setInterval(() => {
		if (isDocumentHidden()) return;
		refresh.onInterval();
	}, mailRefreshIntervalMilliseconds);
	const onVisibilityChange = () => {
		if (!isDocumentHidden()) refresh.onReturn();
	};
	if (typeof window !== 'undefined') window.addEventListener('focus', refresh.onReturn);
	if (typeof document !== 'undefined') document.addEventListener('visibilitychange', onVisibilityChange);
	return () => {
		clearInterval(intervalTimer);
		if (typeof window !== 'undefined') window.removeEventListener('focus', refresh.onReturn);
		if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', onVisibilityChange);
	};
}

function isDocumentHidden() {
	return typeof document !== 'undefined' && document.visibilityState === 'hidden';
}
