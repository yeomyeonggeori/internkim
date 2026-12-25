<script lang="ts">
	import PageNotice from '$lib/components/page-notice.svelte';
	import { Button } from '$lib/components/ui/button';
	import * as Field from '$lib/components/ui/field';
	import { Spinner } from '$lib/components/ui/spinner';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import TriangleAlertIcon from '@lucide/svelte/icons/triangle-alert';
	import { onMount } from 'svelte';
	import SettingsBlock from '../settings/settings-block.svelte';
	import SettingsNote from '../settings/settings-note.svelte';
	import SettingsRow from '../settings/settings-row.svelte';
	import type { AttendanceWorkMode, AttendanceWorkPolicyRevision } from './admin-types';
	import AttendanceCommonRules from './attendance-common-rules.svelte';
	import AttendanceWorkHours from './attendance-work-hours.svelte';
	import AttendanceWorkModeSelector from './attendance-work-mode-selector.svelte';
	import { setAttendanceWorkMode } from './attendance-work-policy-model';
	import AttendanceWorkPolicyPreview from './attendance-work-policy-preview.svelte';
	import { AttendanceWorkPolicyState } from './attendance-work-policy-state.svelte';
	import { adminText } from './text';

	const text = createPageText(adminText).workSettings;
	const workPolicy = new AttendanceWorkPolicyState(text);

	onMount(() => void workPolicy.load());

	function change(revision: AttendanceWorkPolicyRevision): void {
		workPolicy.draft = revision;
	}

	function chooseMode(mode: AttendanceWorkMode): void {
		if (workPolicy.draft) change(setAttendanceWorkMode(workPolicy.draft, mode));
	}
</script>

{#if workPolicy.loadError}<PageNotice icon={TriangleAlertIcon} title={workPolicy.loadError} />{/if}

{#if workPolicy.draft || !workPolicy.loadError}
	<AttendanceWorkModeSelector chosen={workPolicy.draft?.workMode} {text} disabled={workPolicy.isLocked} onChange={chooseMode} />
	<SettingsBlock title={text.workHours}>
		{#if workPolicy.draft}
			<AttendanceWorkHours revision={workPolicy.draft} {text} disabled={workPolicy.isLocked} onChange={change} />
		{:else}
			<SettingsRow title={text.loading} isPending />
			<SettingsRow title={text.loading} isPending />
		{/if}
	</SettingsBlock>
	<AttendanceCommonRules revision={workPolicy.draft} {text} disabled={workPolicy.isLocked} onChange={change} />
	<AttendanceWorkPolicyPreview
		revision={workPolicy.draft}
		{text}
		currentMonth={workPolicy.currentMonth}
		holidayDates={workPolicy.holidayDates}
	>
		{#snippet footer()}
			{#if workPolicy.saveError}<Field.Error class="mr-auto">{workPolicy.saveError}</Field.Error>{/if}
			<Button type="button" disabled={!workPolicy.hasChanges || workPolicy.isSaving} onclick={() => void workPolicy.save()}>
				{#if workPolicy.isSaving}<Spinner data-icon="inline-start" />{/if}{text.save}
			</Button>
		{/snippet}
	</AttendanceWorkPolicyPreview>
{:else}
	<SettingsBlock title={text.workMode}>
		<SettingsNote>{workPolicy.loadError}</SettingsNote>
	</SettingsBlock>
{/if}
