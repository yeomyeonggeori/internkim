import { invalidateCompanyDirectoryCache } from '$lib/record/person-directory';
import { userFacingFailure } from '$lib/user-facing-failure';
import { companyMemberOf } from './company-member';
import { companyPeopleRead } from './settings-reads';
import type { companySettingsText } from './text';

type CompanyPeopleText = Pick<(typeof companySettingsText)['ko'], 'membersUnavailable'>;

export class CompanyPeopleState {
	loadError = $state('');

	readonly members = $derived(companyPeopleRead.value?.map(companyMemberOf));
	readonly isSettled = $derived(companyPeopleRead.value !== undefined || this.loadError !== '');

	private readonly text: CompanyPeopleText;

	constructor(text: CompanyPeopleText) {
		this.text = text;
	}

	load(): Promise<void> {
		return this.settle(companyPeopleRead.read());
	}

	reload(): Promise<void> {
		this.loadError = '';
		invalidateCompanyDirectoryCache();
		return this.settle(companyPeopleRead.refresh());
	}

	private async settle(reading: Promise<unknown>): Promise<void> {
		try {
			await reading;
		} catch (failure) {
			this.loadError = userFacingFailure('settings company members request failed', failure, { failed: this.text.membersUnavailable });
		}
	}
}
