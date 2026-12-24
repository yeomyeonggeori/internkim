<script lang="ts">
	import * as Field from '$lib/components/ui/field';
	import { Input } from '$lib/components/ui/input';
	import type { AdminPageText, LeaveExpiryMode, LeaveGrantCadence, LeaveType } from './admin-types';
	import {
		daysFromMilliDays,
		leaveTypeAccrues,
		milliDaysFromDays,
		optionalDaysFromMilliDays,
		optionalMilliDaysFromDays
	} from './attendance-leave-policy-model';
	import LabelledSwitch from './labelled-switch.svelte';
	import LeaveDayField from './leave-day-field.svelte';
	import LeaveSelectField from './leave-select-field.svelte';

	type Props = {
		leaveType: LeaveType;
		text: AdminPageText['attendanceSettings'];
		disabled: boolean;
		validationAttempted: boolean;
		onChange: (part: Partial<LeaveType>) => void;
	};

	let { leaveType, text, disabled, validationAttempted, onChange }: Props = $props();

	const fieldID = $props.id();
	const cadences: LeaveGrantCadence[] = ['annual', 'monthly', 'none'];
	const expiryModes: LeaveExpiryMode[] = ['fiscalYearEnd', 'monthsAfterGrant', 'none'];
	const usualExpiryMonths = 12;

	const accrues = $derived(leaveTypeAccrues(leaveType));
	const areMonthsMissing = $derived(validationAttempted && (leaveType.expiryMonths ?? 0) < 1);

	function changeCadence(grantCadence: LeaveGrantCadence): void {
		onChange({ grantCadence, grantAmountMilliDays: grantCadence === 'none' ? 0 : leaveType.grantAmountMilliDays });
	}

	function changeExpiryMode(expiryMode: LeaveExpiryMode): void {
		const expiryMonths = expiryMode === 'monthsAfterGrant' ? (leaveType.expiryMonths ?? usualExpiryMonths) : undefined;
		onChange({ expiryMode, expiryMonths });
	}

	function changeCarryover(carryoverEnabled: boolean): void {
		onChange({ carryoverEnabled, carryoverLimitMilliDays: carryoverEnabled ? leaveType.carryoverLimitMilliDays : undefined });
	}
</script>

<LeaveSelectField
	label={text.grantCadence}
	value={leaveType.grantCadence}
	options={cadences.map((cadence) => ({ value: cadence, label: text.grantCadenceLabels[cadence] }))}
	disabled={disabled || !accrues}
	onChange={changeCadence}
/>
{#if accrues && leaveType.grantCadence !== 'none'}
	<LeaveDayField
		label={leaveType.grantCadence === 'monthly' ? text.monthlyAmount : text.annualAmount}
		days={daysFromMilliDays(leaveType.grantAmountMilliDays)}
		{text}
		{disabled}
		onChange={(days) => onChange({ grantAmountMilliDays: milliDaysFromDays(days) })}
	/>
{/if}

<LeaveSelectField
	label={text.expiryMode}
	value={leaveType.expiryMode}
	options={expiryModes.map((mode) => ({ value: mode, label: text.expiryModeLabels[mode] }))}
	disabled={disabled || !accrues}
	onChange={changeExpiryMode}
/>
{#if accrues && leaveType.expiryMode === 'monthsAfterGrant'}
	<Field.Field data-invalid={areMonthsMissing}>
		<Field.Label for="{fieldID}-expiry-months">{text.expiryMonths}</Field.Label>
		<Input
			id="{fieldID}-expiry-months"
			type="number"
			min="1"
			step="1"
			value={leaveType.expiryMonths ?? usualExpiryMonths}
			oninput={(event) => onChange({ expiryMonths: Math.max(0, Math.round(Number(event.currentTarget.value))) })}
			{disabled}
			aria-invalid={areMonthsMissing}
		/>
	</Field.Field>
{/if}

{#if accrues}
	<LabelledSwitch
		label={text.carryover}
		description={text.carryoverDescription}
		isOn={leaveType.carryoverEnabled}
		{disabled}
		onChange={changeCarryover}
	/>
	{#if leaveType.carryoverEnabled}
		<LeaveDayField
			label={text.carryoverLimit}
			description={text.carryoverLimitDescription}
			days={optionalDaysFromMilliDays(leaveType.carryoverLimitMilliDays)}
			{text}
			{disabled}
			onChange={(days) => onChange({ carryoverLimitMilliDays: optionalMilliDaysFromDays(days) })}
		/>
	{/if}
{/if}
