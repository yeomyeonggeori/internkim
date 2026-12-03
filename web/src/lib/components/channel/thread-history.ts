import { pushState, replaceState } from '$app/navigation';
import { page } from '$app/state';

export function threadRootIDInHistory(): string | undefined {
	return page.state.openThreadRootID;
}

export function rememberOpenedThread(rootID: string): void {
	const state = { ...page.state, openThreadRootID: rootID };
	if (threadRootIDInHistory() === undefined) pushState('', state);
	else replaceState('', state);
}

export function leaveOpenedThreadThroughHistory(): boolean {
	if (threadRootIDInHistory() === undefined) return false;
	history.back();
	return true;
}

export function forgetOpenedThreadInHistory(): void {
	if (typeof window === 'undefined' || threadRootIDInHistory() === undefined) return;
	const { openThreadRootID: _, ...rest } = page.state;
	replaceState('', rest);
}
