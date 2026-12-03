import { getContext, setContext } from 'svelte';
import { createScopedCache } from '$lib/cache/scoped-cache';
import { ToolRefused } from '$lib/public-api-call';
import type { AttendanceText } from '../text';
import { decideLeaveApproval, fetchLeaveApprovalInbox } from './leave-approval-api';
import type { LeaveApprovalDecision, LeaveApprovalInbox } from './leave-approval-types';

const leaveApprovalSnapshots = createScopedCache<LeaveApprovalInbox>({ maxEntries: 4 });

export function clearLeaveApprovalCache(): void {
	leaveApprovalSnapshots.clear();
}

export class LeaveApprovalState {
	inbox = $state<LeaveApprovalInbox | null>(null);
	isLoading = $state(false);
	isMutating = $state(false);
	errorMessage = $state('');
	mutationErrorMessage = $state('');
	needsRevalidation = false;
	private loadSequence = 0;

	constructor(
		private readonly text: AttendanceText['approval'],
		private readonly onMutationCompleted: () => Promise<void> = async () => undefined,
		private readonly cacheScope = ''
	) {
		const cached = cacheScope ? leaveApprovalSnapshots.get(cacheScope) : undefined;
		if (cached) {
			this.inbox = cached;
			this.needsRevalidation = true;
		}
	}

	async load(): Promise<void> {
		this.errorMessage = '';
		try {
			await this.replaceInbox();
		} catch {
			this.errorMessage = this.text.loadFailed;
		}
	}

	async decide(requestID: string, decision: LeaveApprovalDecision): Promise<void> {
		if (this.isMutating) return;
		this.isMutating = true;
		this.mutationErrorMessage = '';
		try {
			await decideLeaveApproval(requestID, decision);
			await this.replaceInbox();
			await this.onMutationCompleted();
		} catch (error) {
			this.mutationErrorMessage = this.text.processingFailed;
			throw error;
		} finally {
			this.isMutating = false;
		}
	}

	clear(): void {
		this.loadSequence += 1;
		if (this.cacheScope) leaveApprovalSnapshots.delete(this.cacheScope);
		this.inbox = null;
		this.needsRevalidation = false;
		this.isLoading = false;
		this.errorMessage = '';
		this.mutationErrorMessage = '';
	}

	private async replaceInbox(): Promise<void> {
		const loadSequence = ++this.loadSequence;
		this.isLoading = true;
		try {
			const inbox = await fetchLeaveApprovalInbox();
			if (loadSequence !== this.loadSequence) return;
			this.inbox = inbox;
			this.needsRevalidation = false;
			if (this.cacheScope) leaveApprovalSnapshots.set(this.cacheScope, inbox);
		} catch (error) {
			if (loadSequence === this.loadSequence) {
				if (error instanceof ToolRefused && [401, 403].includes(error.status)) {
					if (this.cacheScope) leaveApprovalSnapshots.delete(this.cacheScope);
					this.inbox = null;
					this.needsRevalidation = false;
					this.errorMessage = this.text.loadFailed;
				}
				throw error;
			}
		} finally {
			if (loadSequence === this.loadSequence) {
				this.isLoading = false;
			}
		}
	}
}

const leaveApprovalStateKey = Symbol('leave-approval-state');

export function setLeaveApprovalState(state: LeaveApprovalState): void {
	setContext(leaveApprovalStateKey, state);
}

export function getLeaveApprovalState(): LeaveApprovalState {
	const state = getContext<LeaveApprovalState | undefined>(leaveApprovalStateKey);
	if (!state) throw new Error('LeaveApprovalState not provided');
	return state;
}
