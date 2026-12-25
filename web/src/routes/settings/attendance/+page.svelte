<script lang="ts">
	import * as UnderlineTabs from '$lib/components/ui/underline-tabs';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import AttendanceLeavePolicySettings from '../../admin/attendance-leave-policy-settings.svelte';
	import AttendanceWorkSettingsSection from '../../admin/attendance-work-settings-section.svelte';
	import CompanyHolidaySettings from '../../admin/company-holiday-settings.svelte';
	import { adminText } from '../../admin/text';
	import SettingsSectionPage from '../settings-section-page.svelte';

	const text = createPageText(adminText).attendanceTabs;

	let part = $state('work');
</script>

<SettingsSectionPage section="attendance">
	<UnderlineTabs.Root bind:value={part} class="min-w-0 gap-8">
		<UnderlineTabs.List aria-label={text.label} class="*:flex-1">
			<UnderlineTabs.Trigger value="work" class="w-full">{text.work}</UnderlineTabs.Trigger>
			<UnderlineTabs.Trigger value="holiday" class="w-full">{text.holiday}</UnderlineTabs.Trigger>
			<UnderlineTabs.Trigger value="leave" class="w-full">{text.leave}</UnderlineTabs.Trigger>
		</UnderlineTabs.List>
		<UnderlineTabs.Content value="work" class="grid min-w-0 gap-8"><AttendanceWorkSettingsSection /></UnderlineTabs.Content>
		<UnderlineTabs.Content value="holiday" class="grid min-w-0 gap-8"><CompanyHolidaySettings /></UnderlineTabs.Content>
		<UnderlineTabs.Content value="leave" class="grid min-w-0 gap-8"><AttendanceLeavePolicySettings /></UnderlineTabs.Content>
	</UnderlineTabs.Root>
</SettingsSectionPage>
