import { companyHolidayDatesInMonth } from '$lib/attendance/company-holiday-dates';
import { userFacingFailure } from '$lib/user-facing-failure';
import { toast } from 'svelte-sonner';
import { attendanceWorkPolicyRead, companyHolidaysRead } from '../settings/settings-reads';
import type { AdminPageText, AttendanceWorkPolicyRevision } from './admin-types';
import { updateAttendanceWorkPolicy, type AttendanceWorkPolicyInUse } from './attendance-settings-api';
import { currentAttendanceWorkPolicyRevision, sameAttendanceWorkPolicyRevision } from './attendance-work-policy-model';

const failureContext = 'admin attendance work settings section request failed';

export class AttendanceWorkPolicyState {
	draft = $state<AttendanceWorkPolicyRevision | null>(null);
	currentMonth = $state('');
	isFresh = $state(false);
	isSaving = $state(false);
	loadError = $state('');
	saveError = $state('');

	private saved = $state<AttendanceWorkPolicyRevision | null>(null);
	private haveHolidaysFailed = $state(false);
	private readonly text: AdminPageText['workSettings'];

	readonly isLocked = $derived(!this.isFresh || this.isSaving);
	readonly hasChanges = $derived(
		this.draft !== null && this.saved !== null && !sameAttendanceWorkPolicyRevision(this.draft, this.saved)
	);
	readonly holidayDates = $derived.by((): string[] | null | undefined => {
		const answered = companyHolidaysRead.value;
		if (answered && this.currentMonth) return companyHolidayDatesInMonth(answered.holidays, this.currentMonth);
		return this.haveHolidaysFailed ? null : undefined;
	});

	constructor(text: AdminPageText['workSettings']) {
		this.text = text;
		if (attendanceWorkPolicyRead.value) this.show(attendanceWorkPolicyRead.value);
	}

	async load(): Promise<void> {
		await Promise.all([this.loadPolicy(), this.loadHolidays()]);
	}

	async save(): Promise<void> {
		if (!this.draft || this.isSaving) return;
		this.saveError = this.refusalOf(this.draft);
		if (this.saveError) return;
		this.isSaving = true;
		try {
			const response = await updateAttendanceWorkPolicy(this.draft);
			attendanceWorkPolicyRead.remember(response);
			this.show(response);
			toast.success(this.text.saveSuccess);
		} catch (error) {
			this.saveError = userFacingFailure(failureContext, error, { failed: this.text.saveError });
		} finally {
			this.isSaving = false;
		}
	}

	private async loadPolicy(): Promise<void> {
		try {
			this.show(await attendanceWorkPolicyRead.read());
			this.isFresh = true;
		} catch (error) {
			this.loadError = userFacingFailure(failureContext, error, { failed: this.text.loadError });
		}
	}

	private async loadHolidays(): Promise<void> {
		try {
			await companyHolidaysRead.read();
		} catch {
			this.haveHolidaysFailed = true;
		}
	}

	private show(response: AttendanceWorkPolicyInUse): void {
		this.saved = currentAttendanceWorkPolicyRevision(response.policy);
		this.draft = currentAttendanceWorkPolicyRevision(response.policy);
		this.currentMonth = response.currentMonth;
	}

	private refusalOf(draft: AttendanceWorkPolicyRevision): string {
		if (draft.workMode === 'autonomous') return '';
		if (draft.workingWeekdays.length === 0) return this.text.invalidWeekdays;
		const matchesWeek = draft.weeklyTargetMinutes === draft.dailyTargetMinutes * draft.workingWeekdays.length;
		return draft.dailyTargetMinutes > 0 && matchesWeek ? '' : this.text.invalidTarget;
	}
}
