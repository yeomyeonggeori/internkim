import { userFacingFailure } from '$lib/user-facing-failure';
import { attendanceLeavePolicyRead } from '../settings/settings-reads';
import type { AdminPageText, AttendanceLeavePolicy } from './admin-types';
import { managedLeaveLacksAnnualGrant } from './attendance-leave-policy-model';
import { updateAttendanceLeavePolicy } from './attendance-settings-api';

const failureContext = 'admin attendance leave policy settings request failed';

export class LeavePolicyState {
	policy = $state<AttendanceLeavePolicy | null>(attendanceLeavePolicyRead.value ?? null);
	isFresh = $state(false);
	isSaving = $state(false);
	loadError = $state('');

	readonly isLocked = $derived(!this.isFresh || this.isSaving);

	private readonly text: AdminPageText['attendanceSettings'];

	constructor(text: AdminPageText['attendanceSettings']) {
		this.text = text;
	}

	async load(): Promise<void> {
		try {
			this.policy = await attendanceLeavePolicyRead.read();
			this.isFresh = true;
		} catch (error) {
			this.loadError = userFacingFailure(failureContext, error, { failed: this.text.loadError });
		}
	}

	async save(policy: AttendanceLeavePolicy, failed: string = this.text.saveError): Promise<string> {
		if (managedLeaveLacksAnnualGrant(policy)) return this.text.managedNeedsAnnualGrant;
		this.isSaving = true;
		try {
			const saved = await updateAttendanceLeavePolicy(policy);
			attendanceLeavePolicyRead.remember(saved);
			this.policy = saved;
			return '';
		} catch (error) {
			return userFacingFailure(failureContext, error, { failed });
		} finally {
			this.isSaving = false;
		}
	}
}
