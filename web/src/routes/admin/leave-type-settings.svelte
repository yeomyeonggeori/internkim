<script lang="ts">
	import { Badge } from '$lib/components/ui/badge';
	import { Button } from '$lib/components/ui/button';
	import { localizedLeaveTypeName } from '$lib/i18n/leave-type-name';
	import { currentLocale } from '$lib/i18n/locale.svelte';
	import PlusIcon from '@lucide/svelte/icons/plus';
	import SettingsBlock from '../settings/settings-block.svelte';
	import SettingsFold from '../settings/settings-fold.svelte';
	import SettingsNote from '../settings/settings-note.svelte';
	import SettingsRow from '../settings/settings-row.svelte';
	import type { AdminPageText, LeaveType } from './admin-types';
	import type { LeavePolicyState } from './leave-policy-state.svelte';
	import LeaveTypeDialog from './leave-type-dialog.svelte';
	import type { LeaveTypeEditing } from './leave-type-editing.svelte';
	import { leaveTypeSummary } from './leave-type-labels';

	type Props = {
		leavePolicy: LeavePolicyState;
		editing: LeaveTypeEditing;
		text: AdminPageText['attendanceSettings'];
	};

	let { leavePolicy, editing, text }: Props = $props();

	const pendingRows = [0, 1, 2];

	const leaveTypes = $derived(leavePolicy.policy?.leaveTypes ?? []);
	const activeLeaveTypes = $derived(leaveTypes.filter((leaveType) => leaveType.isActive));
	const inactiveLeaveTypes = $derived(leaveTypes.filter((leaveType) => !leaveType.isActive));
	const inactiveLabel = $derived(text.inactiveTypes.replace('{count}', String(inactiveLeaveTypes.length)));

	function nameOf(leaveType: LeaveType): string {
		return localizedLeaveTypeName(leaveType.id, leaveType.name, currentLocale.value);
	}
</script>

{#snippet leaveTypeRows(label: string, listed: LeaveType[])}
	<div role="list" aria-label={label}>
		{#each listed as leaveType (leaveType.id)}
			<SettingsRow title={nameOf(leaveType)} description={leaveTypeSummary(leaveType, text)} isListItem>
				{#snippet tags()}
					{#if leaveType.isSystem}<Badge variant="secondary">{text.systemBadge}</Badge>{/if}
				{/snippet}
				{#snippet control()}
					<Button
						type="button"
						variant="outline"
						aria-label={text.editNamed.replace('{name}', () => nameOf(leaveType))}
						disabled={leavePolicy.isLocked}
						onclick={() => editing.edit(leaveType)}
					>
						{text.edit}
					</Button>
				{/snippet}
			</SettingsRow>
		{/each}
	</div>
{/snippet}

<SettingsBlock title={text.title} description={text.description}>
	{#snippet actions()}
		<Button type="button" variant="outline" disabled={leavePolicy.isLocked} onclick={() => editing.add()}><PlusIcon />{text.add}</Button>
	{/snippet}
	{#if leavePolicy.policy}
		{#if activeLeaveTypes.length > 0}{@render leaveTypeRows(text.title, activeLeaveTypes)}
		{:else}<SettingsNote>{text.noActiveTypes}</SettingsNote>{/if}
		{#if inactiveLeaveTypes.length > 0}
			<SettingsFold label={inactiveLabel}>{@render leaveTypeRows(inactiveLabel, inactiveLeaveTypes)}</SettingsFold>
		{/if}
	{:else if leavePolicy.loadError}
		<SettingsNote>{leavePolicy.loadError}</SettingsNote>
	{:else}
		{#each pendingRows as row (row)}<SettingsRow title={text.loading} isPending />{/each}
	{/if}
</SettingsBlock>

<LeaveTypeDialog {editing} {text} />
