import type { dataRoomText } from '$lib/data-room/text';
import type { PageText } from '$lib/i18n/page-text.svelte';
import { userFacingFailure } from '$lib/user-facing-failure';
import { dataRoomRead } from './settings-reads';

type CompanyDataRoomText = Pick<PageText<typeof dataRoomText>, 'loadFailed'>;

export class CompanyDataRoomState {
	loadError = $state('');

	readonly categories = $derived(dataRoomRead.value?.categories);
	readonly mayManage = $derived(dataRoomRead.value?.canManage ?? this.loadError === '');
	readonly isSettled = $derived(dataRoomRead.value !== undefined || this.loadError !== '');

	private readonly text: CompanyDataRoomText;

	constructor(text: CompanyDataRoomText) {
		this.text = text;
	}

	async load(): Promise<void> {
		try {
			await dataRoomRead.read();
		} catch (failure) {
			this.loadError = userFacingFailure('settings circles request failed', failure, { failed: this.text.loadFailed });
		}
	}
}
