<script lang="ts">
	import { Button } from '$lib/components/ui/button';
	import * as Field from '$lib/components/ui/field';
	import * as RadioGroup from '$lib/components/ui/radio-group';
	import { toast } from 'svelte-sonner';
	import SettingsBlock from '../settings/settings-block.svelte';
	import SettingsChoice from '../settings/settings-choice.svelte';
	import SettingsNote from '../settings/settings-note.svelte';
	import type { AdminPageText, AttendanceLeavePolicy, LeaveBalanceTrackingMode } from './admin-types';
	import LeaveChangeConfirmation from './leave-change-confirmation.svelte';
	import type { LeavePolicyState } from './leave-policy-state.svelte';
	import { leaveYearStartWithin, sameLeaveYearStart, type LeaveYearStart } from './leave-year-start-model';
	import LeaveYearStartRow from './leave-year-start-row.svelte';

	type LeaveOperation = { mode: LeaveBalanceTrackingMode; yearStart: LeaveYearStart };
	type ModeChoice = { mode: LeaveBalanceTrackingMode; title: string; description: string };

	let { leavePolicy, text }: { leavePolicy: LeavePolicyState; text: AdminPageText } = $props();

	let draft = $state<LeaveOperation | null>(null);
	let saveError = $state('');
	let isConfirmingYearStart = $state(false);

	const choices = $derived<ModeChoice[]>([
		{ mode: 'managed', title: text.leaveOperation.managed, description: text.leaveOperation.managedDescription },
		{ mode: 'unlimited', title: text.leaveOperation.unlimited, description: text.leaveOperation.unlimitedDescription }
	]);
	const saved = $derived(leavePolicy.policy ? operationOf(leavePolicy.policy) : null);
	const shown = $derived(draft ?? saved);
	const isUnavailable = $derived(!leavePolicy.policy && leavePolicy.loadError !== '');
	const isDisabled = $derived(!shown || leavePolicy.isLocked);
	const movesYearStart = $derived(Boolean(saved && draft && !sameLeaveYearStart(draft.yearStart, saved.yearStart)));
	const hasChanges = $derived(movesYearStart || Boolean(saved && draft && draft.mode !== saved.mode));

	function operationOf(policy: AttendanceLeavePolicy): LeaveOperation {
		return {
			mode: policy.balanceTrackingMode,
			yearStart: leaveYearStartWithin(policy.fiscalYearStartMonth, policy.fiscalYearStartDay)
		};
	}

	function change(part: Partial<LeaveOperation>): void {
		if (shown) draft = { ...shown, ...part };
	}

	function chooseMode(chosen: string): void {
		const choice = choices.find(({ mode }) => mode === chosen);
		if (choice) change({ mode: choice.mode });
	}

	function cancel(): void {
		draft = null;
		saveError = '';
	}

	function askToSave(): void {
		if (movesYearStart) isConfirmingYearStart = true;
		else void save();
	}

	async function save(): Promise<void> {
		if (!leavePolicy.policy || !draft) return;
		saveError = await leavePolicy.save({
			...leavePolicy.policy,
			balanceTrackingMode: draft.mode,
			fiscalYearStartMonth: draft.yearStart.month,
			fiscalYearStartDay: draft.yearStart.day
		});
		if (saveError) return;
		draft = null;
		toast.success(text.attendanceSettings.saveSuccess);
	}
</script>

{#snippet buttons()}
	{#if saveError}<Field.Error class="mr-auto">{saveError}</Field.Error>{/if}
	<Button type="button" variant="outline" disabled={leavePolicy.isLocked || !hasChanges} onclick={cancel}>
		{text.attendanceSettings.cancelChanges}
	</Button>
	<Button type="button" disabled={leavePolicy.isLocked || !hasChanges} onclick={askToSave}>{text.leaveOperation.save}</Button>
{/snippet}

<SettingsBlock
	title={text.leaveOperation.title}
	description={text.leaveOperation.description}
	footer={isUnavailable ? undefined : buttons}
>
	{#if isUnavailable}
		<SettingsNote>{leavePolicy.loadError}</SettingsNote>
	{:else}
		<RadioGroup.Root
			bind:value={() => shown?.mode ?? '', chooseMode}
			aria-label={text.leaveOperation.title}
			disabled={isDisabled}
			class="gap-0 divide-y"
		>
			{#each choices as { mode, title, description } (mode)}
				<SettingsChoice value={mode} {title} {description} />
			{/each}
		</RadioGroup.Root>
		<LeaveYearStartRow
			yearStart={shown?.yearStart}
			text={text.leaveOperation}
			disabled={isDisabled}
			onChange={(yearStart) => change({ yearStart })}
		/>
	{/if}
</SettingsBlock>

<LeaveChangeConfirmation
	bind:open={isConfirmingYearStart}
	title={text.attendanceSettings.yearStartConfirmationTitle}
	description={text.attendanceSettings.yearStartConfirmationDescription}
	text={text.attendanceSettings}
	onConfirm={() => void save()}
/>
