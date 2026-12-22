<script lang="ts">
	import { onMount } from 'svelte';
	import * as AlertDialog from '$lib/components/ui/alert-dialog';
	import PageNotice from '$lib/components/page-notice.svelte';
	import TriangleAlertIcon from '@lucide/svelte/icons/triangle-alert';
	import { localizedLeaveTypeName } from '$lib/i18n/leave-type-name';
	import { currentLocale } from '$lib/i18n/locale.svelte';
	import AttendanceLeaveBalanceTracking from './attendance-leave-balance-tracking.svelte';
	import AttendanceLeavePolicyEditor from './attendance-leave-policy-editor.svelte';
	import AttendanceLeavePolicyList from './attendance-leave-policy-list.svelte';
	import AttendanceLeavePolicyRemoveDialog from './attendance-leave-policy-remove-dialog.svelte';
	import {
		copyLeaveType,
		createLeaveType,
		leaveTypeIsValid
	} from './attendance-leave-policy-model';
	import { userFacingFailure } from '$lib/user-facing-failure';
	import { attendanceLeavePolicyRead } from '../settings/settings-reads';
	import { updateAttendanceLeavePolicy } from './attendance-settings-api';
	import {
		leaveYearStartWithin,
		sameLeaveYearStart,
		type LeaveYearStart
	} from './leave-year-start-model';
	import type {
		AdminPageText,
		AttendanceLeavePolicy,
		LeaveBalanceTrackingMode,
		LeaveType
	} from './admin-types';

	type LeavePolicySettingsProps = {
		adminBaseURL: string;
		text: AdminPageText;
	};

	let { adminBaseURL, text }: LeavePolicySettingsProps = $props();
	let policy = $state<AttendanceLeavePolicy | null>(null);
	let draft = $state<LeaveType | null>(null);
	let message = $state('');
	let loadError = $state('');
	let isFresh = $state(false);
	let isSaving = $state(false);
	let validationAttempted = $state(false);
	let previousSelectedID = $state('');
	let expiryConfirmationOpen = $state(false);
	let yearStartConfirmationOpen = $state(false);
	let removalConfirmationOpen = $state(false);
	let balanceTrackingMode = $state<LeaveBalanceTrackingMode>('managed');
	let leaveYearStart = $state<LeaveYearStart>({ month: 1, day: 1 });
	const isLoading = $derived(!policy && !loadError);
	const isLocked = $derived(!isFresh || isSaving);

	if (attendanceLeavePolicyRead.value) show(attendanceLeavePolicyRead.value);

	onMount(async () => {
		try {
			show(await attendanceLeavePolicyRead.read());
			isFresh = true;
		} catch (error) {
			loadError = userFacingFailure('admin attendance leave policy settings request failed', error, { failed: text.attendanceSettings.loadError });
		}
	});

	function show(loaded: AttendanceLeavePolicy): void {
		const selected = loaded.leaveTypes.find((leaveType) => leaveType.id === draft?.id) ?? loaded.leaveTypes[0];
		policy = loaded;
		balanceTrackingMode = loaded.balanceTrackingMode;
		leaveYearStart = savedLeaveYearStart(loaded);
		draft = selected ? copyLeaveType(selected) : null;
		previousSelectedID = draft?.id ?? '';
	}

	function savedLeaveYearStart(saved: AttendanceLeavePolicy): LeaveYearStart {
		return leaveYearStartWithin(saved.fiscalYearStartMonth, saved.fiscalYearStartDay);
	}

	function requestLeaveOperationSave(): void {
		if (policy && !sameLeaveYearStart(leaveYearStart, savedLeaveYearStart(policy))) {
			yearStartConfirmationOpen = true;
			return;
		}
		void saveLeaveOperation();
	}

	async function saveLeaveOperation(): Promise<void> {
		if (!policy) return;
		isSaving = true;
		message = '';
		try {
			policy = await updateAttendanceLeavePolicy({
				...policy,
				balanceTrackingMode,
				fiscalYearStartMonth: leaveYearStart.month,
				fiscalYearStartDay: leaveYearStart.day
			});
			attendanceLeavePolicyRead.remember(policy);
			balanceTrackingMode = policy.balanceTrackingMode;
			leaveYearStart = savedLeaveYearStart(policy);
			message = text.attendanceSettings.saveSuccess;
		} catch (error) {
			message = userFacingFailure('admin attendance leave policy settings request failed', error, { failed: text.attendanceSettings.saveError });
		} finally {
			isSaving = false;
		}
	}

	function cancelLeaveOperation(): void {
		balanceTrackingMode = policy?.balanceTrackingMode ?? 'managed';
		leaveYearStart = policy ? savedLeaveYearStart(policy) : { month: 1, day: 1 };
	}

	function selectLeaveType(leaveType: LeaveType): void {
		draft = copyLeaveType(leaveType);
		previousSelectedID = leaveType.id;
		validationAttempted = false;
		message = '';
	}

	function addLeaveType(): void {
		previousSelectedID = draft?.id ?? previousSelectedID;
		draft = createLeaveType(policy?.leaveTypes.length ?? 0);
		validationAttempted = false;
		message = '';
	}

	function draftHasChanges(): boolean {
		if (!policy || !draft) return false;
		const currentDraft = draft;
		if (!currentDraft.id) return true;
		const savedLeaveType = policy.leaveTypes.find(
			(leaveType) => leaveType.id === currentDraft.id
		);
		return !savedLeaveType || JSON.stringify(savedLeaveType) !== JSON.stringify(currentDraft);
	}

	function cancelChanges(): void {
		if (!policy || !draft || !draftHasChanges()) return;
		const currentDraft = draft;
		const savedLeaveType = currentDraft.id
			? policy.leaveTypes.find((leaveType) => leaveType.id === currentDraft.id)
			: policy.leaveTypes.find((leaveType) => leaveType.id === previousSelectedID);
		draft = savedLeaveType ? copyLeaveType(savedLeaveType) : null;
		previousSelectedID = draft?.id ?? '';
		validationAttempted = false;
		message = '';
	}

	function expiryPolicyHasChanges(): boolean {
		if (!policy || !draft?.id) return false;
		const saved = policy.leaveTypes.find((leaveType) => leaveType.id === draft?.id);
		if (!saved) return false;
		return (
			saved.expiryMode !== draft.expiryMode ||
			saved.expiryMonths !== draft.expiryMonths ||
			saved.carryoverEnabled !== draft.carryoverEnabled ||
			saved.carryoverLimitMilliDays !== draft.carryoverLimitMilliDays
		);
	}

	function requestSave(): void {
		if (expiryPolicyHasChanges()) {
			expiryConfirmationOpen = true;
			return;
		}
		void savePolicy();
	}

	async function savePolicy(): Promise<void> {
		if (!policy || !draft) return;
		const draftToSave = copyLeaveType(draft);
		validationAttempted = true;
		if (!leaveTypeIsValid(draftToSave)) {
			message = !draftToSave.name.trim()
				? text.attendanceSettings.requiredName
				: draftToSave.allowedUnits.length === 0
					? text.attendanceSettings.atLeastOneUnit
					: text.attendanceSettings.invalidPolicy;
			return;
		}
		const leaveTypes = draftToSave.id
			? policy.leaveTypes.map((leaveType) =>
					leaveType.id === draftToSave.id ? draftToSave : leaveType
				)
			: [...policy.leaveTypes, draftToSave];
		isSaving = true;
		message = '';
		try {
			policy = await updateAttendanceLeavePolicy(
				{ ...policy, leaveTypes },
			);
			attendanceLeavePolicyRead.remember(policy);
			const savedLeaveType = draftToSave.id
				? policy.leaveTypes.find((leaveType) => leaveType.id === draftToSave.id)
				: policy.leaveTypes.find((leaveType) => leaveType.name === draftToSave.name);
			draft = copyLeaveType(savedLeaveType ?? policy.leaveTypes[0]);
			previousSelectedID = draft.id;
			validationAttempted = false;
			message = text.attendanceSettings.saveSuccess;
		} catch (error) {
			message = userFacingFailure('admin attendance leave policy settings request failed', error, { failed: text.attendanceSettings.saveError });
		} finally {
			isSaving = false;
		}
	}

	async function removeLeaveType(): Promise<void> {
		if (!policy || !draft?.id) return;
		const removedID = draft.id;
		isSaving = true;
		message = '';
		try {
			policy = await updateAttendanceLeavePolicy(
				{
					...policy,
					leaveTypes: policy.leaveTypes.filter((leaveType) => leaveType.id !== removedID)
				},
			);
			attendanceLeavePolicyRead.remember(policy);
			const nextLeaveType = policy.leaveTypes.find((leaveType) => leaveType.isActive);
			draft = nextLeaveType ? copyLeaveType(nextLeaveType) : null;
			previousSelectedID = draft?.id ?? '';
			validationAttempted = false;
			removalConfirmationOpen = false;
			message = text.attendanceSettings.removeSuccess;
		} catch (error) {
			message = userFacingFailure('admin attendance leave policy settings request failed', error, { failed: text.attendanceSettings.removeError });
		} finally {
			isSaving = false;
		}
	}
</script>

<div data-testid="attendance-leave-policy-settings" class="@container/leave space-y-5">
	{#if loadError}<PageNotice icon={TriangleAlertIcon} title={loadError} />{/if}
	{#if policy || isLoading}
		<AttendanceLeaveBalanceTracking
			mode={balanceTrackingMode}
			yearStart={leaveYearStart}
			saved={policy ? { mode: policy.balanceTrackingMode, yearStart: savedLeaveYearStart(policy) } : null}
			{isLocked}
			{text}
			onChange={(mode) => (balanceTrackingMode = mode)}
			onYearStartChange={(yearStart) => (leaveYearStart = yearStart)}
			onCancel={cancelLeaveOperation}
			onSave={requestLeaveOperationSave}
		/>
	{/if}

	<div
		class="grid gap-5 lg:h-[clamp(36rem,calc(100dvh-26rem),52rem)] @2xl/leave:grid-cols-[minmax(260px,0.8fr)_minmax(0,1.2fr)] lg:items-stretch"
	>
		<AttendanceLeavePolicyList
			{policy}
			pendingDraft={draft && !draft.id ? draft : null}
			selectedID={draft?.id ?? ''}
			{message}
			{isLoading}
			{isLocked}
			{text}
			onAdd={addLeaveType}
			onSelect={selectLeaveType}
		/>

		{#if draft || isLoading}
			<AttendanceLeavePolicyEditor
				draft={draft ?? createLeaveType(0)}
				isPending={!draft}
				{text}
				{isLocked}
				{validationAttempted}
				hasChanges={draftHasChanges()}
				onChange={(nextDraft) => (draft = nextDraft)}
				onCancel={cancelChanges}
				onRemove={() => (removalConfirmationOpen = true)}
				onSave={requestSave}
			/>
		{/if}
	</div>
</div>

<AlertDialog.Root
	open={expiryConfirmationOpen}
	onOpenChange={(open) => (expiryConfirmationOpen = open)}
>
	<AlertDialog.Content>
		<AlertDialog.Header>
			<AlertDialog.Title>{text.attendanceSettings.expiryConfirmationTitle}</AlertDialog.Title>
			<AlertDialog.Description>
				{text.attendanceSettings.expiryConfirmationDescription}
			</AlertDialog.Description>
		</AlertDialog.Header>
		<AlertDialog.Footer>
			<AlertDialog.Cancel>{text.attendanceSettings.expiryConfirmationCancel}</AlertDialog.Cancel>
			<AlertDialog.Action
				onclick={() => {
					expiryConfirmationOpen = false;
					void savePolicy();
				}}
			>
				{text.attendanceSettings.expiryConfirmationSave}
			</AlertDialog.Action>
		</AlertDialog.Footer>
	</AlertDialog.Content>
</AlertDialog.Root>

<AlertDialog.Root
	open={yearStartConfirmationOpen}
	onOpenChange={(open) => (yearStartConfirmationOpen = open)}
>
	<AlertDialog.Content>
		<AlertDialog.Header>
			<AlertDialog.Title>{text.attendanceSettings.yearStartConfirmationTitle}</AlertDialog.Title>
			<AlertDialog.Description>
				{text.attendanceSettings.yearStartConfirmationDescription}
			</AlertDialog.Description>
		</AlertDialog.Header>
		<AlertDialog.Footer>
			<AlertDialog.Cancel>{text.attendanceSettings.expiryConfirmationCancel}</AlertDialog.Cancel>
			<AlertDialog.Action
				onclick={() => {
					yearStartConfirmationOpen = false;
					void saveLeaveOperation();
				}}
			>
				{text.attendanceSettings.expiryConfirmationSave}
			</AlertDialog.Action>
		</AlertDialog.Footer>
	</AlertDialog.Content>
</AlertDialog.Root>

<AttendanceLeavePolicyRemoveDialog
	open={removalConfirmationOpen}
	leaveTypeName={draft
		? localizedLeaveTypeName(draft.id, draft.name, currentLocale.value)
		: ''}
	{isSaving}
	{text}
	onOpenChange={(open) => (removalConfirmationOpen = open)}
	onConfirm={() => void removeLeaveType()}
/>
