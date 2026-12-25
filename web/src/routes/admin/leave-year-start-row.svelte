<script lang="ts">
	import * as Select from '$lib/components/ui/select';
	import { currentLocale } from '$lib/i18n/locale.svelte';
	import PendingControl from '../settings/pending-control.svelte';
	import SettingsRow from '../settings/settings-row.svelte';
	import type { AdminPageText } from './admin-types';
	import { daysInLeaveYearStartMonth, leaveYearStartWithin, type LeaveYearStart } from './leave-year-start-model';

	type Props = {
		yearStart: LeaveYearStart | undefined;
		text: AdminPageText['leaveOperation'];
		disabled: boolean;
		onChange: (yearStart: LeaveYearStart) => void;
	};

	let { yearStart, text, disabled, onChange }: Props = $props();

	const shown = $derived(yearStart ?? leaveYearStartWithin(1, 1));
	const months = Array.from({ length: 12 }, (_, index) => index + 1);
	const days = $derived(Array.from({ length: daysInLeaveYearStartMonth(shown.month) }, (_, index) => index + 1));
	const monthNames = $derived(new Intl.DateTimeFormat(currentLocale.value, { month: 'long' }));
	const dayNames = $derived(new Intl.DateTimeFormat(currentLocale.value, { day: 'numeric' }));

	function monthNamed(month: number): string {
		return monthNames.format(new Date(2001, month - 1, 1));
	}

	function dayNamed(day: number): string {
		return dayNames.format(new Date(2001, 0, day));
	}
</script>

<SettingsRow title={text.yearStart} description={text.yearStartDescription} isField>
	{#snippet control()}
		<PendingControl isPending={!yearStart} line="w-10">
			<Select.Root
				type="single"
				bind:value={() => String(shown.month), (month) => onChange(leaveYearStartWithin(Number(month), shown.day))}
				{disabled}
			>
				<Select.Trigger class="min-w-26" aria-label={text.yearStartMonth}>{yearStart ? monthNamed(shown.month) : ''}</Select.Trigger>
				<Select.Content class="max-h-72">
					<Select.Group>
						{#each months as month (month)}
							<Select.Item value={String(month)}>{monthNamed(month)}</Select.Item>
						{/each}
					</Select.Group>
				</Select.Content>
			</Select.Root>
		</PendingControl>
		<PendingControl isPending={!yearStart} line="w-10">
			<Select.Root
				type="single"
				bind:value={() => String(shown.day), (day) => onChange(leaveYearStartWithin(shown.month, Number(day)))}
				{disabled}
			>
				<Select.Trigger class="min-w-26" aria-label={text.yearStartDay}>{yearStart ? dayNamed(shown.day) : ''}</Select.Trigger>
				<Select.Content class="max-h-72">
					<Select.Group>
						{#each days as day (day)}
							<Select.Item value={String(day)}>{dayNamed(day)}</Select.Item>
						{/each}
					</Select.Group>
				</Select.Content>
			</Select.Root>
		</PendingControl>
	{/snippet}
</SettingsRow>
