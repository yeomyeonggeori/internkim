import { replaceState } from '$app/navigation';
import { page } from '$app/state';
import { companySlugOf } from '$lib/company-path';
import { followCodesHandedToTheApp, type HandedCode } from '$lib/native-shell/box-code';
import { codeInHash, isAwaitedCode } from './box-code-hand-over';
import type { BoxList } from './box-list-state.svelte';

const rereadMilliseconds = 2000;

async function connectHandedCode(list: BoxList, handed: HandedCode): Promise<void> {
	if (list.connectingKey !== '') return;
	if (!isAwaitedCode(handed, companySlugOf(page.url.pathname))) {
		list.refuseHandedCode();
		return;
	}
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
		while (!(await list.refresh())) {
			if (isGone) return;
			await new Promise((resolve) => setTimeout(resolve, rereadMilliseconds));
		}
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
