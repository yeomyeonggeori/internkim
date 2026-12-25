import type { ListedCircle } from '$lib/data-room/schemas';
import type { dataRoomText } from '$lib/data-room/text';
import type { PageText } from '$lib/i18n/page-text.svelte';
import { userFacingFailure } from '$lib/user-facing-failure';
import { circlesRead } from './settings-reads';

type CompanyCirclesText = Pick<PageText<typeof dataRoomText>, 'loadFailed'>;

export class CompanyCirclesState {
	isFresh = $state(false);
	loadError = $state('');

	readonly listed = $derived(circlesRead.value);
	readonly isSettled = $derived(circlesRead.value !== undefined || this.loadError !== '');

	private readonly text: CompanyCirclesText;

	constructor(text: CompanyCirclesText) {
		this.text = text;
	}

	circlesOf(memberID: string): ListedCircle[] {
		return (this.listed ?? []).filter((circle) => circle.memberIDs.includes(memberID));
	}

	load(): Promise<void> {
		return this.settle(circlesRead.read());
	}

	reload(): Promise<void> {
		return this.settle(circlesRead.refresh());
	}

	private async settle(reading: Promise<unknown>): Promise<void> {
		try {
			await reading;
			this.isFresh = true;
			this.loadError = '';
		} catch (failure) {
			this.isFresh = false;
			this.loadError = userFacingFailure('settings circles request failed', failure, { failed: this.text.loadFailed });
		}
	}
}
