<script lang="ts">
	import { Button } from '$lib/components/ui/button';
	import { confirmDelete } from '$lib/components/ui/confirm-delete-dialog';
	import * as Dialog from '$lib/components/ui/dialog';
	import * as Field from '$lib/components/ui/field';
	import { Input } from '$lib/components/ui/input';
	import { Spinner } from '$lib/components/ui/spinner';
	import { localizedLeaveTypeName } from '$lib/i18n/leave-type-name';
	import { currentLocale } from '$lib/i18n/locale.svelte';
	import type { AdminPageText, LeaveBalanceMode } from './admin-types';
	import {
		leaveTypeAccrues,
		leaveTypeSharesAnnualBalance,
		optionalDaysFromMilliDays,
		optionalMilliDaysFromDays
	} from './attendance-leave-policy-model';
	import LabelledSwitch from './labelled-switch.svelte';
	import LeaveAccrualFields from './leave-accrual-fields.svelte';
	import LeaveChangeConfirmation from './leave-change-confirmation.svelte';
	import LeaveDayField from './leave-day-field.svelte';
	import LeaveSelectField from './leave-select-field.svelte';
	import type { LeaveTypeEditing } from './leave-type-editing.svelte';
	import { leaveBalanceLabel } from './leave-type-labels';
	import LeaveUnitChoice from './leave-unit-choice.svelte';

	let { editing, text }: { editing: LeaveTypeEditing; text: AdminPageText['attendanceSettings'] } = $props();

	const fieldID = $props.id();
	const balanceModes: LeaveBalanceMode[] = ['annual', 'separate', 'none'];

	const draft = $derived(editing.draft);
	const shownName = $derived(localizedLeaveTypeName(draft.id, draft.name, currentLocale.value));
	const canSave = $derived(!draft.id || editing.hasChanges);
	const isNameMissing = $derived(editing.validationAttempted && !draft.name.trim());
	const areUnitsMissing = $derived(editing.validationAttempted && draft.allowedUnits.length === 0);

	function closeUnlessOpen(isOpen: boolean): void {
		if (!isOpen) editing.cancel();
	}

	function keepWhatWasTyped(event: Event): void {
		if (editing.hasChanges) event.preventDefault();
	}

	function save(event: SubmitEvent): void {
		event.preventDefault();
		editing.requestSave();
	}

	function askToRemove(): void {
		confirmDelete({
			title: text.removeConfirmationTitle,
			description: text.removeConfirmationDescription.replace('{name}', () => shownName),
			confirm: { text: text.remove },
			cancel: { text: text.cancel },
			onConfirm: () => editing.remove()
		});
	}
</script>

<Dialog.Root bind:open={() => editing.isOpen, closeUnlessOpen}>
	<Dialog.Content
		class="max-h-[85vh] overflow-auto sm:max-w-md"
		closeLabel={text.close}
		onEscapeKeydown={keepWhatWasTyped}
		onInteractOutside={keepWhatWasTyped}
	>
		<form class="grid gap-4" novalidate onsubmit={save}>
			<Dialog.Header>
				<Dialog.Title>{draft.id ? text.editTitle : text.add}</Dialog.Title>
			</Dialog.Header>
			<Field.Field data-invalid={isNameMissing}>
				<Field.Label for="{fieldID}-name">{text.name}</Field.Label>
				<Input
					id="{fieldID}-name"
					placeholder={text.namePlaceholder}
					bind:value={() => shownName, (name: string) => editing.change({ name })}
					disabled={editing.isSaving}
					aria-invalid={isNameMissing}
				/>
			</Field.Field>
			<LabelledSwitch label={text.paid} isOn={draft.paid} disabled={editing.isSaving} onChange={(paid) => editing.change({ paid })} />
			<LeaveSelectField
				label={text.balanceMode}
				value={draft.balanceMode}
				options={balanceModes.map((mode) => ({
					value: mode,
					label: leaveBalanceLabel(mode, text),
					isUnavailable: mode === 'separate'
				}))}
				disabled={editing.isSaving}
				onChange={(mode) => editing.changeBalanceMode(mode)}
			/>
			{#if leaveTypeSharesAnnualBalance(draft)}<p class="text-muted-foreground">{text.annualBalanceDescription}</p>{/if}
			<LeaveUnitChoice
				units={draft.allowedUnits}
				{text}
				disabled={editing.isSaving}
				invalid={areUnitsMissing}
				onChange={(allowedUnits) => editing.change({ allowedUnits })}
			/>
			<LeaveAccrualFields
				leaveType={draft}
				{text}
				disabled={editing.isSaving}
				validationAttempted={editing.validationAttempted}
				onChange={(part) => editing.change(part)}
			/>
			{#if !draft.isSystem}
				<LeaveDayField
					label={text.usageLimit}
					description={text.usageLimitDescription}
					days={optionalDaysFromMilliDays(draft.usageLimitMilliDays)}
					{text}
					disabled={editing.isSaving}
					onChange={(days) => editing.change({ usageLimitMilliDays: optionalMilliDaysFromDays(days) })}
				/>
			{/if}
			{#if leaveTypeAccrues(draft)}
				<LabelledSwitch
					label={text.includeInSummary}
					description={text.includeInSummaryDescription}
					isOn={draft.isActive && draft.includeInSummary}
					disabled={editing.isSaving || !draft.isActive}
					onChange={(includeInSummary) => editing.change({ includeInSummary })}
				/>
			{/if}
			<LabelledSwitch
				label={text.inUse}
				description={editing.mustStayActive ? text.annualStaysInUse : undefined}
				isOn={draft.isActive}
				disabled={editing.isSaving || editing.mustStayActive}
				onChange={(isActive) => editing.change({ isActive })}
			/>
			{#if editing.saveError}<Field.Error>{editing.saveError}</Field.Error>{/if}
			<Dialog.Footer class="flex-row justify-end">
				{#if draft.id}
					<Button
						type="button"
						variant="outline"
						class="mr-auto text-destructive hover:text-destructive"
						disabled={editing.isSaving}
						onclick={askToRemove}
					>
						{text.remove}
					</Button>
				{/if}
				<Button type="button" variant="outline" disabled={editing.isSaving} onclick={() => editing.cancel()}>{text.cancel}</Button>
				<Button type="submit" disabled={editing.isSaving || !canSave}>
					{#if editing.isSaving}<Spinner data-icon="inline-start" />{/if}{text.save}
				</Button>
			</Dialog.Footer>
		</form>
	</Dialog.Content>
</Dialog.Root>

<LeaveChangeConfirmation
	bind:open={editing.isConfirmingExpiry}
	title={text.expiryConfirmationTitle}
	description={text.expiryConfirmationDescription}
	{text}
	onConfirm={() => void editing.save()}
/>
