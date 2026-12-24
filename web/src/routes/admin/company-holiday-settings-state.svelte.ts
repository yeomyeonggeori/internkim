import { localDateKey } from '$lib/local-day';
import { isAccessDenied, userFacingFailure } from '$lib/user-facing-failure';
import { toast } from 'svelte-sonner';
import { companyHolidaysRead } from '../settings/settings-reads';
import type { AdminPageText, CompanyHoliday, CompanyHolidayInput } from './admin-types';
import { createCompanyHoliday, deleteCompanyHoliday, updateCompanyHoliday } from './company-holidays-api';

export type CompanyHolidayDraft = CompanyHolidayInput & { id?: string };

const failureContext = 'admin company holiday settings state request failed';

function newCompanyHoliday(): CompanyHolidayDraft {
	return { title: '', date: localDateKey(new Date()), recursAnnually: false };
}

function sortCompanyHolidays(holidays: CompanyHoliday[]): CompanyHoliday[] {
	return [...holidays].sort((left, right) =>
		left.date.localeCompare(right.date) || left.title.localeCompare(right.title)
	);
}

export class CompanyHolidaySettingsState {
	holidays = $state<CompanyHoliday[]>(sortCompanyHolidays(companyHolidaysRead.value?.holidays ?? []));
	hasLoadedHolidays = $state(companyHolidaysRead.value !== undefined);
	loadError = $state('');
	draft = $state<CompanyHolidayDraft>(newCompanyHoliday());
	isEditing = $state(false);
	isSaving = $state(false);
	validationAttempted = $state(false);
	saveError = $state('');

	private opened = $state<CompanyHolidayDraft>(newCompanyHoliday());
	private readonly text: AdminPageText['companyHolidays'];
	private loadSequence = 0;

	constructor(text: AdminPageText['companyHolidays']) {
		this.text = text;
	}

	get hasChanges(): boolean {
		return JSON.stringify(this.draft) !== JSON.stringify(this.opened);
	}

	startCreate(): void {
		this.edit(newCompanyHoliday());
	}

	startEdit(holiday: CompanyHoliday): void {
		this.edit({
			id: holiday.id,
			title: holiday.title,
			date: holiday.date,
			recursAnnually: holiday.recursAnnually
		});
	}

	updateDraft(change: Partial<CompanyHolidayInput>): void {
		this.draft = { ...this.draft, ...change };
	}

	cancel(): void {
		if (!this.isSaving) this.isEditing = false;
	}

	async save(): Promise<void> {
		if (!this.isEditing || this.isSaving) return;
		this.validationAttempted = true;
		const { id, title, date, recursAnnually } = this.draft;
		if (!title.trim() || !date) return;
		this.isSaving = true;
		this.saveError = '';
		const input: CompanyHolidayInput = { title: title.trim(), date, recursAnnually };
		try {
			const saved = id ? await updateCompanyHoliday(id, input) : await createCompanyHoliday(input);
			this.keepChanged(sortCompanyHolidays([...this.holidays.filter((holiday) => holiday.id !== saved.id), saved]));
			this.isEditing = false;
			toast.success(this.text.saveSuccess);
		} catch (error) {
			this.saveError = userFacingFailure(failureContext, error, { failed: this.text.saveError });
		} finally {
			this.isSaving = false;
		}
	}

	async remove(): Promise<void> {
		const removedID = this.draft.id;
		if (!removedID || this.isSaving) return;
		this.isSaving = true;
		this.saveError = '';
		try {
			await deleteCompanyHoliday(removedID);
			this.keepChanged(this.holidays.filter((holiday) => holiday.id !== removedID));
			this.isEditing = false;
			toast.success(this.text.removeSuccess);
		} catch (error) {
			this.saveError = userFacingFailure(failureContext, error, { failed: this.text.removeError });
		} finally {
			this.isSaving = false;
		}
	}

	async load(isAfterChange = false): Promise<void> {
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
			if (isAccessDenied(error)) this.forgetEverything();
			this.loadError = userFacingFailure(failureContext, error, { failed: this.text.loadError });
		}
	}

	private edit(draft: CompanyHolidayDraft): void {
		this.draft = draft;
		this.opened = draft;
		this.validationAttempted = false;
		this.saveError = '';
		this.isEditing = true;
	}

	private keepChanged(holidays: CompanyHoliday[]): void {
		this.holidays = holidays;
		if (this.hasLoadedHolidays) companyHolidaysRead.remember({ holidays });
		else void this.load(true);
	}

	private forgetEverything(): void {
		companyHolidaysRead.forget();
		this.holidays = [];
		this.hasLoadedHolidays = false;
		this.isEditing = false;
	}
}
