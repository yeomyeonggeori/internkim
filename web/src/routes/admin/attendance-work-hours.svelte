<script lang="ts">
	import { Input } from '$lib/components/ui/input';
	import * as InputGroup from '$lib/components/ui/input-group';
	import { Switch } from '$lib/components/ui/switch';
	import * as ToggleGroup from '$lib/components/ui/toggle-group';
	import SettingsNote from '../settings/settings-note.svelte';
	import SettingsRow from '../settings/settings-row.svelte';
	import type { AdminPageText, AttendanceWorkPolicyRevision } from './admin-types';
	import AttendanceTimeRange from './attendance-time-range.svelte';
	import {
		changeAttendanceWorkPolicyRevision,
		setAttendanceWeeklyTargetMinutes,
		setAttendanceWorkingWeekdays
	} from './attendance-work-policy-model';

	type Props = {
		revision: AttendanceWorkPolicyRevision;
		text: AdminPageText['workSettings'];
		disabled: boolean;
		onChange: (revision: AttendanceWorkPolicyRevision) => void;
	};

	let { revision, text, disabled, onChange }: Props = $props();

	const fieldID = $props.id();

	function change(part: Partial<AttendanceWorkPolicyRevision>): void {
		onChange(changeAttendanceWorkPolicyRevision(revision, part));
	}

	function changeWeekdays(weekdays: string[]): void {
		onChange(setAttendanceWorkingWeekdays(revision, weekdays.map(Number)));
	}

	function changeWeeklyTarget(hours: number): void {
		onChange(setAttendanceWeeklyTargetMinutes(revision, Math.round(hours * 60)));
	}
</script>

{#if revision.workMode === 'autonomous'}
	<SettingsNote>{text.autonomousNotice}</SettingsNote>
{:else}
	<SettingsRow title={text.workingWeekdays}>
		{#snippet below()}
			<ToggleGroup.Root
				type="multiple"
				variant="outline"
				spacing={1.5}
				aria-label={text.workingWeekdays}
				bind:value={() => revision.workingWeekdays.map(String), changeWeekdays}
				{disabled}
				class="grid w-full max-w-81 grid-cols-7"
			>
				{#each text.weekdays as weekday, index (weekday)}
					<ToggleGroup.Item value={String(index + 1)}>{weekday}</ToggleGroup.Item>
				{/each}
			</ToggleGroup.Root>
		{/snippet}
	</SettingsRow>
{/if}

{#if revision.workMode === 'fixed'}
	<SettingsRow title={text.fixedHours} isField>
		{#snippet control()}
			<AttendanceTimeRange
				label={text.fixedHours}
				start={revision.fixedStartTime}
				end={revision.fixedEndTime}
				{text}
				{disabled}
				onStartChange={(fixedStartTime) => change({ fixedStartTime })}
				onEndChange={(fixedEndTime) => change({ fixedEndTime })}
			/>
		{/snippet}
	</SettingsRow>
{:else if revision.workMode === 'flexible'}
	<SettingsRow title={text.weeklyTarget} labelFor="{fieldID}-weekly-target" isField>
		{#snippet control()}
			<InputGroup.Root>
				<InputGroup.Input
					id="{fieldID}-weekly-target"
					type="number"
					min="0.25"
					max="167"
					step="0.25"
					value={revision.weeklyTargetMinutes / 60}
					oninput={(event) => changeWeeklyTarget(Number(event.currentTarget.value))}
					{disabled}
				/>
				<InputGroup.Addon align="inline-end"><InputGroup.Text>{text.hourUnit}</InputGroup.Text></InputGroup.Addon>
			</InputGroup.Root>
		{/snippet}
	</SettingsRow>
	<SettingsRow title={text.referenceStart} labelFor="{fieldID}-reference-start" isField>
		{#snippet control()}
			<Input
				id="{fieldID}-reference-start"
				type="time"
				bind:value={() => revision.referenceStartTime, (referenceStartTime: string) => change({ referenceStartTime })}
				{disabled}
			/>
		{/snippet}
	</SettingsRow>
	<SettingsRow title={text.coreTime} labelFor="{fieldID}-core-time">
		{#snippet control()}
			<Switch
				id="{fieldID}-core-time"
				aria-label={text.coreTimeEnabled}
				bind:checked={() => revision.coreTimeEnabled, (coreTimeEnabled) => change({ coreTimeEnabled })}
				{disabled}
			/>
		{/snippet}
	</SettingsRow>
	{#if revision.coreTimeEnabled}
		<SettingsRow title={text.coreTimeHours} isField>
			{#snippet control()}
				<AttendanceTimeRange
					label={text.coreTime}
					start={revision.coreStartTime}
					end={revision.coreEndTime}
					{text}
					{disabled}
					onStartChange={(coreStartTime) => change({ coreStartTime })}
					onEndChange={(coreEndTime) => change({ coreEndTime })}
				/>
			{/snippet}
		</SettingsRow>
	{/if}
{/if}
