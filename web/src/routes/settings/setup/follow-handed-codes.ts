import { replaceState } from '$app/navigation';
import { page } from '$app/state';
import { followCodesHandedToTheApp, type HandedCode } from '$lib/native-shell/box-code';
import { codeInHash, takeAwaitedCode } from './box-code-hand-over';
import type { BoxList } from './box-list-state.svelte';

async function connectHandedCode(list: BoxList, handed: HandedCode): Promise<void> {
	if (list.connectingKey !== '' || !takeAwaitedCode(handed)) return;
	await list.connectWithItsOwnCode(handed.publicKey, handed.code);
}

async function connectCodeInAddress(list: BoxList): Promise<void> {
	const handed = codeInHash(page.url.hash);
	if (!handed) return;
	replaceState(page.url.pathname + page.url.search, page.state);
	await connectHandedCode(list, handed);
}

export function followHandedCodes(list: BoxList): () => void {
	let isGone = false;
	let stopFollowing = (): void => {};

	async function follow(): Promise<void> {
		await list.refresh();
		if (isGone) return;
		await connectCodeInAddress(list);
		try {
			const stop = await followCodesHandedToTheApp((handed) => void connectHandedCode(list, handed));
			if (isGone) stop();
			else stopFollowing = stop;
		} catch (error) {
			console.warn('the page is not following codes handed to the app', error);
		}
	}

	void follow();
	return () => {
		isGone = true;
		stopFollowing();
	};
}
