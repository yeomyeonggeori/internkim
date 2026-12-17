import { pushState, replaceState } from '$app/navigation';
import { page } from '$app/state';

let stateBeingLeft: App.PageState | undefined;
let rootIDOpenedWhileLeaving: string | undefined;

function isLeavingOpenedThread(): boolean {
	return stateBeingLeft !== undefined && page.state === stateBeingLeft;
}

export function threadRootIDInHistory(): string | undefined {
	return page.state.openThreadRootID;
}

export function rememberOpenedThread(rootID: string): void {
	if (isLeavingOpenedThread()) {
		rootIDOpenedWhileLeaving = rootID;
		return;
	}
	rootIDOpenedWhileLeaving = undefined;
	const state = { ...page.state, openThreadRootID: rootID };
	if (threadRootIDInHistory() === undefined) pushState('', state);
	else replaceState('', state);
}

export function rememberThreadOpenedWhileLeaving(): boolean {
	if (rootIDOpenedWhileLeaving === undefined) return false;
	rememberOpenedThread(rootIDOpenedWhileLeaving);
	return true;
}

export function leaveOpenedThreadThroughHistory(): void {
	rootIDOpenedWhileLeaving = undefined;
	if (threadRootIDInHistory() === undefined || isLeavingOpenedThread()) return;
	stateBeingLeft = page.state;
	history.back();
}

export function forgetOpenedThreadInHistory(): void {
	rootIDOpenedWhileLeaving = undefined;
	if (typeof window === 'undefined' || threadRootIDInHistory() === undefined) return;
	const { openThreadRootID: _, ...rest } = page.state;
	replaceState('', rest);
}
