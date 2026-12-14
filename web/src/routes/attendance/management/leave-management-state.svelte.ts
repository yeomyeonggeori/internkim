import { getContext, setContext } from 'svelte';
import { createScopedCache } from '$lib/cache/scoped-cache';
import { ToolRefused } from '$lib/public-api-call';
import type { AttendanceText } from '../text';
import { employeeLeaveErrorMessage } from '../leave/employee-leave-error';
import {
	adjustManagedLeave,
	cancelManagedLeaveRequest,
	correctManagedLeaveDays,
	correctManagedLeaveTime,
	createManagedPastLeave,
	fetchLeaveManagement
} from './leave-management-api';
import type {
	LeaveManagementAdjustment,
	LeaveManagementPastLeave,
	LeaveManagementPart,
	LeaveManagementPayload,
	LeaveManagementDaysCorrection,
	LeaveManagementTimeCorrection
} from './leave-management-types';

type LeaveManagementSnapshot = {
	payload: LeaveManagementPayload;
	selectedEmployeeEmail: string;
};

const leaveManagementSnapshots = createScopedCache<LeaveManagementSnapshot>({ maxEntries: 4 });

export class LeaveManagementState {
	payload = $state<LeaveManagementPayload | null>(null);
	arrived = $state<LeaveManagementPart>({});
	selectedEmployeeEmail = $state('');
	isLoading = $state(false);
	isMutating = $state(false);
	errorMessage = $state('');
	needsRevalidation = false;
	private loadSequence = 0;

	constructor(
		private readonly text: AttendanceText['management'],
		private readonly onMutationCompleted: () => Promise<void> = async () => undefined,
		private readonly cacheScope = ''
	) {
		const cached = cacheScope ? leaveManagementSnapshots.get(cacheScope) : undefined;
		if (cached) {
			this.payload = cached.payload;
			this.selectedEmployeeEmail = cached.selectedEmployeeEmail;
			this.needsRevalidation = true;
		}
	}

	async load(employeeEmail = this.selectedEmployeeEmail): Promise<void> {
		const loadSequence = ++this.loadSequence;
		if (employeeEmail !== this.selectedEmployeeEmail && this.payload) this.payload = { ...this.payload, detail: undefined };
		this.selectedEmployeeEmail = employeeEmail;
		this.isLoading = true;
		this.errorMessage = '';
		this.arrived = { ...this.arrived, requests: undefined };
		try {
			const payload = await fetchLeaveManagement(employeeEmail, (part) => {
				if (loadSequence === this.loadSequence) this.arrived = { ...this.arrived, ...part };
			});
			if (loadSequence !== this.loadSequence) return;
			this.payload = payload;
			this.needsRevalidation = false;
			if (employeeEmail && payload.detail?.employee.email === employeeEmail) {
				this.selectedEmployeeEmail = employeeEmail;
			}
			if (this.cacheScope) {
				leaveManagementSnapshots.set(this.cacheScope, {
					payload,
					selectedEmployeeEmail: this.selectedEmployeeEmail
				});
			}
		} catch (error) {
			if (loadSequence !== this.loadSequence) return;
			if (error instanceof ToolRefused && [401, 403].includes(error.status)) {
				if (this.cacheScope) leaveManagementSnapshots.delete(this.cacheScope);
				this.payload = null;
				this.arrived = {};
				this.selectedEmployeeEmail = '';
				this.needsRevalidation = false;
			}
			this.errorMessage = this.text.loadFailed;
		} finally {
			if (loadSequence === this.loadSequence) {
				this.isLoading = false;
			}
		}
	}

	async selectEmployee(employeeEmail: string): Promise<void> {
		await this.load(employeeEmail);
	}

	async adjust(input: LeaveManagementAdjustment): Promise<void> {
		await this.mutate(() => adjustManagedLeave(input));
	}

	async addPastLeave(input: LeaveManagementPastLeave): Promise<void> {
		await this.mutate(() => createManagedPastLeave(input));
	}

	async cancelRequest(requestID: string): Promise<void> {
		if (!this.selectedEmployeeEmail) return;
		await this.mutate(() => cancelManagedLeaveRequest(requestID));
	}

	async correctDays(requestID: string, input: LeaveManagementDaysCorrection): Promise<void> {
		if (!this.selectedEmployeeEmail) return;
		await this.mutate(() => correctManagedLeaveDays(requestID, input));
	}

	async correctTime(
		requestID: string,
		input: Omit<LeaveManagementTimeCorrection, 'employeeEmail'>
	): Promise<void> {
		if (!this.selectedEmployeeEmail) return;
		await this.mutate(() =>
			correctManagedLeaveTime(requestID, {
				...input,
				employeeEmail: this.selectedEmployeeEmail
			})
		);
	}

	clear(): void {
		this.loadSequence += 1;
		if (this.cacheScope) leaveManagementSnapshots.delete(this.cacheScope);
		this.payload = null;
		this.arrived = {};
		this.selectedEmployeeEmail = '';
		this.needsRevalidation = false;
		this.isLoading = false;
		this.errorMessage = '';
	}

	private async mutate(action: () => Promise<void>, reportError = true): Promise<void> {
		if (this.isMutating) return;
		this.isMutating = true;
		this.errorMessage = '';
		try {
			await action();
			await this.load(this.selectedEmployeeEmail);
			await this.onMutationCompleted();
		} catch (error) {
			if (reportError) {
				this.errorMessage = employeeLeaveErrorMessage(
					error,
					this.text,
					this.text.processingFailed
				);
			}
			throw error;
		} finally {
			this.isMutating = false;
		}
	}
}

const leaveManagementStateKey = Symbol('leave-management-state');

export function setLeaveManagementState(state: LeaveManagementState): void {
	setContext(leaveManagementStateKey, state);
}

export function getLeaveManagementState(): LeaveManagementState {
	const state = getContext<LeaveManagementState | undefined>(leaveManagementStateKey);
	if (!state) throw new Error('LeaveManagementState not provided');
	return state;
}
