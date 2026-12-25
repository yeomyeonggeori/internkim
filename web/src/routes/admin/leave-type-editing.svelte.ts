import { toast } from 'svelte-sonner';
import type { AdminPageText, LeaveBalanceMode, LeaveType } from './admin-types';
import {
	copyLeaveType,
	createLeaveType,
	leaveTypeAsRecorded,
	leaveTypeIsValid,
	leaveTypeMustStayActive,
	leaveTypeWithBalanceMode,
	sameLeaveExpiry
} from './attendance-leave-policy-model';
import type { LeavePolicyState } from './leave-policy-state.svelte';

export class LeaveTypeEditing {
	draft = $state<LeaveType>(createLeaveType(0));
	isOpen = $state(false);
	isConfirmingExpiry = $state(false);
	validationAttempted = $state(false);
	saveError = $state('');

	private opened = $state<LeaveType>(createLeaveType(0));
	private readonly leavePolicy: LeavePolicyState;
	private readonly text: AdminPageText['attendanceSettings'];

	constructor(leavePolicy: LeavePolicyState, text: AdminPageText['attendanceSettings']) {
		this.leavePolicy = leavePolicy;
		this.text = text;
	}

	get isSaving(): boolean {
		return this.leavePolicy.isSaving;
	}

	get hasChanges(): boolean {
		return JSON.stringify(this.draft) !== JSON.stringify(this.opened);
	}

	get mustStayActive(): boolean {
		const { policy } = this.leavePolicy;
		return policy !== null && leaveTypeMustStayActive(this.draft, policy);
	}

	add(): void {
		this.open(createLeaveType(this.leavePolicy.policy?.leaveTypes.length ?? 0));
	}

	edit(leaveType: LeaveType): void {
		this.open(copyLeaveType(leaveType));
	}

	change(part: Partial<LeaveType>): void {
		this.draft = { ...this.draft, ...part };
	}

	changeBalanceMode(balanceMode: LeaveBalanceMode): void {
		this.draft = leaveTypeWithBalanceMode(this.draft, balanceMode);
	}

	cancel(): void {
		if (!this.isSaving) this.isOpen = false;
	}

	requestSave(): void {
		const { saved } = this;
		if (saved && !sameLeaveExpiry(saved, this.draft)) this.isConfirmingExpiry = true;
		else void this.save();
	}

	async save(): Promise<void> {
		const { policy } = this.leavePolicy;
		if (!policy || this.isSaving) return;
		this.validationAttempted = true;
		this.saveError = this.refusalOf(this.draft);
		if (this.saveError) return;
		const written = leaveTypeAsRecorded(this.draft);
		const leaveTypes = written.id
			? policy.leaveTypes.map((leaveType) => (leaveType.id === written.id ? written : leaveType))
			: [...policy.leaveTypes, written];
		this.saveError = await this.leavePolicy.save({ ...policy, leaveTypes });
		if (this.saveError) return;
		this.isOpen = false;
		toast.success(this.text.saveSuccess);
	}

	async remove(): Promise<void> {
		const { policy } = this.leavePolicy;
		const removedID = this.draft.id;
		if (!policy || !removedID || this.isSaving) return;
		const leaveTypes = policy.leaveTypes.filter((leaveType) => leaveType.id !== removedID);
		this.saveError = await this.leavePolicy.save({ ...policy, leaveTypes }, this.text.removeError);
		if (this.saveError) return;
		this.isOpen = false;
		toast.success(this.saved ? this.text.removeKept : this.text.removeSuccess);
	}

	private get saved(): LeaveType | undefined {
		return this.leavePolicy.policy?.leaveTypes.find((leaveType) => leaveType.id === this.draft.id);
	}

	private open(draft: LeaveType): void {
		this.draft = draft;
		this.opened = draft;
		this.validationAttempted = false;
		this.saveError = '';
		this.isOpen = true;
	}

	private refusalOf(draft: LeaveType): string {
		if (!draft.name.trim()) return this.text.requiredName;
		if (draft.allowedUnits.length === 0) return this.text.atLeastOneUnit;
		return leaveTypeIsValid(draft) ? '' : this.text.invalidPolicy;
	}
}
