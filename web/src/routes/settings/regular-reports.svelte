<script lang="ts">
	import { Input } from '$lib/components/ui/input';
	import * as Select from '$lib/components/ui/select';
	import { Skeleton } from '$lib/components/ui/skeleton';
	import { Switch } from '$lib/components/ui/switch';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import { weeklyReportDays, type MorningBriefingSettings, type WeeklyReportSettings } from '$lib/persona/user-schema-defaults';
	import { onMount } from 'svelte';
	import type { MyAgentDocument } from './my-agent-document.svelte';
	import SettingsBlock from './settings-block.svelte';
	import { companyTimeZoneRead } from './settings-reads';
	import SettingsRow from './settings-row.svelte';
	import { companySettingsText } from './text';

	let { agentDocument }: { agentDocument: MyAgentDocument } = $props();

	const text = createPageText(companySettingsText);
	const dayLabels: Record<string, string> = text.persona.weeklyReportDays;
	const fieldID = $props.id();

	const morningBriefing = $derived(agentDocument.reports.morningBriefing);
	const weeklyReport = $derived(agentDocument.reports.weeklyReport);
	const timeZone = $derived(companyTimeZoneRead.value);
	const description = $derived(
		timeZone ? text.persona.reportsDescriptionInTimeZone.replace('{timeZone}', timeZone) : text.persona.reportsDescription
	);

	onMount(() => {
		companyTimeZoneRead.read().catch((failure) => console.error('the company time zone was not read', { failure }));
	});

	function changeBriefing(change: Partial<MorningBriefingSettings>): void {
		void agentDocument.changeReports({ morningBriefing: { ...morningBriefing, ...change } });
	}

	function changeWeeklyReport(change: Partial<WeeklyReportSettings>): void {
		void agentDocument.changeReports({ weeklyReport: { ...weeklyReport, ...change } });
	}
</script>

{#snippet onOff(id: string, isOn: boolean, choose: (wanted: boolean) => void)}
	{#if agentDocument.hasLoaded}
		<Switch {id} bind:checked={() => isOn, choose} disabled={!agentDocument.isFresh} />
	{:else}
		<Skeleton aria-hidden="true" class="h-[18.4px] w-8 rounded-full" />
	{/if}
{/snippet}

{#snippet clock(id: string, label: string, time: string, choose: (wanted: string) => void)}
	<Input
		{id}
		type="time"
		aria-label={label}
		value={time}
		onchange={(event) => {
			if (event.currentTarget.value) choose(event.currentTarget.value);
		}}
		onblur={(event) => (event.currentTarget.value = time)}
		required
		disabled={!agentDocument.isFresh}
		class="w-31"
	/>
{/snippet}

<SettingsBlock title={text.persona.reportsTitle} {description}>
	<SettingsRow title={text.persona.morningBriefingTitle} labelFor="{fieldID}-briefing" description={text.persona.morningBriefingDescription}>
		{#snippet control()}
			{@render onOff(`${fieldID}-briefing`, morningBriefing.enabled, (enabled) => changeBriefing({ enabled }))}
		{/snippet}
	</SettingsRow>
	{#if agentDocument.hasLoaded && morningBriefing.enabled}
		<SettingsRow title={text.persona.morningBriefingTime} labelFor="{fieldID}-briefing-time">
			{#snippet control()}
				{@render clock(`${fieldID}-briefing-time`, text.persona.morningBriefingTime, morningBriefing.time, (time) => changeBriefing({ time }))}
			{/snippet}
		</SettingsRow>
	{/if}
	<SettingsRow title={text.persona.weeklyReportTitle} labelFor="{fieldID}-weekly" description={text.persona.weeklyReportDescription}>
		{#snippet control()}
			{@render onOff(`${fieldID}-weekly`, weeklyReport.enabled, (enabled) => changeWeeklyReport({ enabled }))}
		{/snippet}
	</SettingsRow>
	{#if agentDocument.hasLoaded && weeklyReport.enabled}
		<SettingsRow title={text.persona.weeklyReportWhen}>
			{#snippet control()}
				<Select.Root type="single" bind:value={() => weeklyReport.day, (day) => changeWeeklyReport({ day })} disabled={!agentDocument.isFresh}>
					<Select.Trigger aria-label={text.persona.weeklyReportDay} class="w-27.5">{dayLabels[weeklyReport.day] ?? weeklyReport.day}</Select.Trigger>
					<Select.Content>
						<Select.Group>
							{#each weeklyReportDays as day (day)}
								<Select.Item value={day} label={dayLabels[day]} />
							{/each}
						</Select.Group>
					</Select.Content>
				</Select.Root>
				{@render clock(`${fieldID}-weekly-time`, text.persona.weeklyReportTime, weeklyReport.time, (time) => changeWeeklyReport({ time }))}
			{/snippet}
		</SettingsRow>
	{/if}
</SettingsBlock>
