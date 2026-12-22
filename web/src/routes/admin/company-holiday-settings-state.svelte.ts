import { userFacingFailure } from '$lib/user-facing-failure';
import { ToolRefused } from '$lib/public-api-call';
import { companyHolidaysRead } from '../settings/settings-reads';
import {
	createCompanyHoliday,
	deleteCompanyHoliday,
	updateCompanyHoliday
} from './company-holidays-api';
import type { AdminPageText, CompanyHoliday, CompanyHolidayInput } from './admin-types';
import { localDateKey } from '$lib/local-day';

export type CompanyHolidayDraft = CompanyHolidayInput & {
	id?: string;
};

function todayDate(): string {
	return localDateKey(new Date());
}

function sortCompanyHolidays(holidays: CompanyHoliday[]): CompanyHoliday[] {
	return [...holidays].sort((left, right) =>
		left.date.localeCompare(right.date) || left.title.localeCompare(right.title)
	);
}

export class CompanyHolidaySettingsState {
	holidays = $state<CompanyHoliday[]>(sortCompanyHolidays(companyHolidaysRead.value?.holidays ?? []));
	draft = $state<CompanyHolidayDraft | null>(null);
	message = $state('');
	loadError = $state('');
	hasLoadedHolidays = $state(companyHolidaysRead.value !== undefined);
	isSaving = $state(false);
	validationAttempted = $state(false);

	private adminBaseURL = '';
	private text: AdminPageText['companyHolidays'] | null = null;
	private hasLoaded = false;
	private loadSequence = 0;

	sync(adminBaseURL: string, text: AdminPageText['companyHolidays']): void {
		this.adminBaseURL = adminBaseURL;
		this.text = text;
		if (this.hasLoaded) return;
		this.hasLoaded = true;
		void this.load();
	}

	startCreate(): void {
		this.draft = { title: '', date: todayDate(), recursAnnually: false };
		this.validationAttempted = false;
		this.message = '';
	}

	startEdit(holiday: CompanyHoliday): void {
		this.draft = {
			id: holiday.id,
			title: holiday.title,
			date: holiday.date,
			recursAnnually: holiday.recursAnnually
		};
		this.validationAttempted = false;
		this.message = '';
	}

	updateDraft(change: Partial<CompanyHolidayInput>): void {
		if (!this.draft) return;
		this.draft = { ...this.draft, ...change };
	}

	cancel(): void {
		this.draft = null;
		this.validationAttempted = false;
		this.message = '';
	}

	async save(): Promise<void> {
		if (!this.draft || !this.text) return;
		this.validationAttempted = true;
		if (!this.draft.title.trim() || !this.draft.date) return;
		this.isSaving = true;
		this.message = '';
		const input: CompanyHolidayInput = {
			title: this.draft.title.trim(),
			date: this.draft.date,
			recursAnnually: this.draft.recursAnnually
		};
		try {
			const saved = this.draft.id
				? await updateCompanyHoliday(this.draft.id, input)
				: await createCompanyHoliday(input);
			this.keepChanged(sortCompanyHolidays([
				...this.holidays.filter((holiday) => holiday.id !== saved.id),
				saved
			]));
			this.draft = null;
			this.validationAttempted = false;
			this.message = this.text.saveSuccess;
		} catch (error) {
			this.message = userFacingFailure('admin company holiday settings state request failed', error, { failed: this.text.saveError });
		} finally {
			this.isSaving = false;
		}
	}

	async remove(): Promise<void> {
		if (!this.draft?.id || !this.text) return;
		this.isSaving = true;
		this.message = '';
		try {
			await deleteCompanyHoliday(this.draft.id);
			this.keepChanged(this.holidays.filter((holiday) => holiday.id !== this.draft?.id));
			this.draft = null;
			this.validationAttempted = false;
			this.message = this.text.removeSuccess;
		} catch (error) {
			this.message = userFacingFailure('admin company holiday settings state request failed', error, { failed: this.text.removeError });
		} finally {
			this.isSaving = false;
		}
	}

	private keepChanged(holidays: CompanyHoliday[]): void {
		this.holidays = holidays;
		if (this.hasLoadedHolidays) companyHolidaysRead.remember({ holidays });
		else void this.load(true);
	}

	private async load(isAfterChange = false): Promise<void> {
		if (!this.text) return;
		const sequence = ++this.loadSequence;
		this.loadError = '';
		const shownHolidays = this.holidays;
		try {
			const response = await (isAfterChange ? companyHolidaysRead.refresh() : companyHolidaysRead.read());
			if (sequence !== this.loadSequence) return;
			if (!this.hasLoadedHolidays || this.holidays === shownHolidays) this.holidays = sortCompanyHolidays(response.holidays ?? []);
			this.hasLoadedHolidays = true;
		} catch (error) {
			if (sequence !== this.loadSequence) return;
			if (error instanceof ToolRefused && (error.status === 401 || error.status === 403)) {
				companyHolidaysRead.forget();
				this.holidays = [];
				this.draft = null;
				this.hasLoadedHolidays = false;
				this.validationAttempted = false;
				this.message = '';
			}
			this.loadError = userFacingFailure('admin company holiday settings state request failed', error, { failed: this.text.loadError });
		}
	}
}
