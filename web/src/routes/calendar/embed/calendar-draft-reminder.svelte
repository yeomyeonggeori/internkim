<script lang="ts">
	import * as Select from '$lib/components/ui/select';
	import { Switch } from '$lib/components/ui/switch';
	import { defaultEventReminderLead, eventReminderLeadLabel, eventReminderLeads } from '$lib/calendar/event-reminder-lead';

	let {
		id,
		minutesBefore,
		label,
		leadText,
		localeCode,
		class: className,
		onChange
	}: {
		id: string;
		minutesBefore: number | null;
		label: string;
		leadText: string;
		localeCode: string;
		class?: string;
		onChange: (minutesBefore: number | null) => void;
	} = $props();

	const leadName = (minutes: number) => eventReminderLeadLabel(minutes, localeCode, leadText);
</script>

<div class="flex items-center gap-2">
	{#if minutesBefore !== null}
		<Select.Root type="single" value={String(minutesBefore)} onValueChange={(chosen) => onChange(Number(chosen))}>
			<Select.Trigger size="sm" aria-label={label} class={className}>{leadName(minutesBefore)}</Select.Trigger>
			<Select.Content portalProps={{ disabled: true }}>
				<Select.Group>
					{#each eventReminderLeads as lead (lead)}
						<Select.Item value={String(lead)} label={leadName(lead)}>{leadName(lead)}</Select.Item>
					{/each}
				</Select.Group>
			</Select.Content>
		</Select.Root>
	{/if}
	<Switch {id} checked={minutesBefore !== null} onCheckedChange={(wanted) => onChange(wanted ? defaultEventReminderLead : null)} />
</div>
