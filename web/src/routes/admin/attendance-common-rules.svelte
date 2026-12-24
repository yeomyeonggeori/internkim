<script lang="ts">
	import { Button } from '$lib/components/ui/button';
	import PlusIcon from '@lucide/svelte/icons/plus';
	import SettingsBlock from '../settings/settings-block.svelte';
	import SettingsRow from '../settings/settings-row.svelte';
	import type { AdminPageText, AttendanceWorkBreakPeriod, AttendanceWorkPolicyRevision } from './admin-types';
	import AttendanceTimeRange from './attendance-time-range.svelte';
	import { changeAttendanceWorkPolicyRevision } from './attendance-work-policy-model';

	type Props = {
		revision: AttendanceWorkPolicyRevision | null;
		text: AdminPageText['workSettings'];
		disabled: boolean;
		onChange: (revision: AttendanceWorkPolicyRevision) => void;
	};

	let { revision, text, disabled, onChange }: Props = $props();

	const addedBreakPeriod: AttendanceWorkBreakPeriod = { startTime: '15:00', endTime: '15:15' };
	const pendingBreakPeriods: AttendanceWorkBreakPeriod[] = [{ startTime: '', endTime: '' }];

	const breakPeriods = $derived(revision?.breakPeriods ?? pendingBreakPeriods);

	function change(part: Partial<AttendanceWorkPolicyRevision>): void {
		if (revision) onChange(changeAttendanceWorkPolicyRevision(revision, part));
	}

	function changeBreakPeriod(changedIndex: number, part: Partial<AttendanceWorkBreakPeriod>): void {
		change({ breakPeriods: breakPeriods.map((period, index) => (index === changedIndex ? { ...period, ...part } : period)) });
	}

	function removeBreakPeriod(removedIndex: number): void {
		change({ breakPeriods: breakPeriods.filter((_, index) => index !== removedIndex) });
	}

	function breakPeriodLabel(index: number): string {
		return `${text.breakPeriods} ${index + 1}`;
	}
</script>

<SettingsBlock title={text.commonRules} description={text.commonRulesDescription}>
	<SettingsRow title={text.nightHours} isField>
		{#snippet control()}
			<AttendanceTimeRange
				label={text.nightHours}
				start={revision?.nightStartTime ?? ''}
				end={revision?.nightEndTime ?? ''}
				{text}
				{disabled}
				isPending={!revision}
				onStartChange={(nightStartTime) => change({ nightStartTime })}
				onEndChange={(nightEndTime) => change({ nightEndTime })}
			/>
		{/snippet}
	</SettingsRow>
	{#each breakPeriods as period, index (index)}
		<SettingsRow title={text.breakPeriods} isField>
			{#snippet tags()}
				<Button
					type="button"
					variant="ghost"
					size="sm"
					aria-label="{breakPeriodLabel(index)} {text.remove}"
					{disabled}
					onclick={() => removeBreakPeriod(index)}
				>
					{text.remove}
				</Button>
			{/snippet}
			{#snippet control()}
				<AttendanceTimeRange
					label={breakPeriodLabel(index)}
					start={period.startTime}
					end={period.endTime}
					{text}
					{disabled}
					isPending={!revision}
					onStartChange={(startTime) => changeBreakPeriod(index, { startTime })}
					onEndChange={(endTime) => changeBreakPeriod(index, { endTime })}
				/>
			{/snippet}
		</SettingsRow>
	{/each}
	<div class="px-2 py-1.5">
		<Button type="button" variant="ghost" {disabled} onclick={() => change({ breakPeriods: [...breakPeriods, addedBreakPeriod] })}>
			<PlusIcon />{text.addBreak}
		</Button>
	</div>
</SettingsBlock>
