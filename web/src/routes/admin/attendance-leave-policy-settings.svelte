<script lang="ts">
	import PageNotice from '$lib/components/page-notice.svelte';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import TriangleAlertIcon from '@lucide/svelte/icons/triangle-alert';
	import { onMount } from 'svelte';
	import LeaveOperationSettings from './leave-operation-settings.svelte';
	import { LeavePolicyState } from './leave-policy-state.svelte';
	import { LeaveTypeEditing } from './leave-type-editing.svelte';
	import LeaveTypeSettings from './leave-type-settings.svelte';
	import { adminText } from './text';

	const text = createPageText(adminText);
	const leavePolicy = new LeavePolicyState(text.attendanceSettings);
	const editing = new LeaveTypeEditing(leavePolicy, text.attendanceSettings);

	onMount(() => void leavePolicy.load());
</script>

{#if leavePolicy.loadError}<PageNotice icon={TriangleAlertIcon} title={leavePolicy.loadError} />{/if}

<LeaveOperationSettings {leavePolicy} {text} />
<LeaveTypeSettings {leavePolicy} {editing} text={text.attendanceSettings} />
