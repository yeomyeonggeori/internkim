<script lang="ts">
	import PageNotice from '$lib/components/page-notice.svelte';
	import { Button } from '$lib/components/ui/button';
	import { currentLocale } from '$lib/i18n/locale.svelte';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import PlusIcon from '@lucide/svelte/icons/plus';
	import TriangleAlertIcon from '@lucide/svelte/icons/triangle-alert';
	import { onMount } from 'svelte';
	import SettingsBlock from '../settings/settings-block.svelte';
	import SettingsNote from '../settings/settings-note.svelte';
	import SettingsRow from '../settings/settings-row.svelte';
	import type { CompanyHoliday } from './admin-types';
	import CompanyHolidayDialog from './company-holiday-dialog.svelte';
	import { CompanyHolidaySettingsState } from './company-holiday-settings-state.svelte';
	import { adminText } from './text';

	const text = createPageText(adminText).companyHolidays;
	const holidaySettings = new CompanyHolidaySettingsState(text);

	onMount(() => void holidaySettings.load());

	function dayAndRecurrence(holiday: CompanyHoliday): string {
		const shape: Intl.DateTimeFormatOptions = holiday.recursAnnually ? { month: 'long', day: 'numeric' } : { dateStyle: 'medium' };
		const day = new Intl.DateTimeFormat(currentLocale.value, { ...shape, timeZone: 'UTC' }).format(new Date(holiday.date));
		return `${day} · ${holiday.recursAnnually ? text.annual : text.oneTime}`;
	}
</script>

{#if holidaySettings.loadError}<PageNotice icon={TriangleAlertIcon} title={holidaySettings.loadError} />{/if}

<SettingsBlock title={text.title} description={text.description} isList={holidaySettings.holidays.length > 0}>
	{#snippet actions()}
		<Button type="button" variant="outline" onclick={() => holidaySettings.startCreate()}><PlusIcon />{text.add}</Button>
	{/snippet}
	{#each holidaySettings.holidays as holiday (holiday.id)}
		<SettingsRow title={holiday.title} description={dayAndRecurrence(holiday)} isListItem>
			{#snippet control()}
				<Button
					type="button"
					variant="outline"
					aria-label={text.editNamed.replace('{name}', () => holiday.title)}
					disabled={holidaySettings.isSaving}
					onclick={() => holidaySettings.startEdit(holiday)}
				>
					{text.edit}
				</Button>
			{/snippet}
		</SettingsRow>
	{:else}
		{#if holidaySettings.loadError}<SettingsNote>{holidaySettings.loadError}</SettingsNote>
		{:else if holidaySettings.hasLoadedHolidays}<SettingsNote>{text.empty}</SettingsNote>
		{:else}<SettingsRow title={text.loading} isPending />{/if}
	{/each}
</SettingsBlock>

<CompanyHolidayDialog {holidaySettings} {text} />
