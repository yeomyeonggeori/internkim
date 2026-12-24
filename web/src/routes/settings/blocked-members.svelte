<script lang="ts">
	import PageNotice from '$lib/components/page-notice.svelte';
	import PersonAvatar from '$lib/components/person-avatar.svelte';
	import { Button } from '$lib/components/ui/button';
	import { Skeleton } from '$lib/components/ui/skeleton';
	import { channelText } from '$lib/i18n/channel-text';
	import { currentLocale } from '$lib/i18n/locale.svelte';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import { blockedMembers } from '$lib/messenger/blocked-members.svelte';
	import type { BlockedMember } from '$lib/messenger/member-blocks';
	import { displayPersonName } from '$lib/person-name.svelte';
	import TriangleAlertIcon from '@lucide/svelte/icons/triangle-alert';
	import { onMount } from 'svelte';
	import { toast } from 'svelte-sonner';
	import SettingsBlock from './settings-block.svelte';
	import SettingsNote from './settings-note.svelte';
	import SettingsRow from './settings-row.svelte';
	import { companySettingsText } from './text';

	const text = createPageText(companySettingsText);
	const blockText = createPageText(channelText);

	const listed = $derived(blockedMembers.members);
	let workingMemberID = $state<string | null>(null);

	const dayFormat = $derived(new Intl.DateTimeFormat(currentLocale.value, { dateStyle: 'medium' }));

	async function unblock(member: BlockedMember): Promise<void> {
		workingMemberID = member.memberID;
		try {
			await blockedMembers.unblock(member.memberID);
			toast.success(blockText.memberUnblocked.replace('{name}', member.name));
		} catch (failure) {
			console.error('a member was not unblocked', { memberID: member.memberID, failure });
			toast.error(blockText.unblockFailed);
		} finally {
			workingMemberID = null;
		}
	}

	onMount(blockedMembers.load);
</script>

{#if blockedMembers.hasLoadFailed}<PageNotice icon={TriangleAlertIcon} title={text.blockedMembersLoadFailed} />{/if}

<SettingsBlock title={text.blockedMembers} description={text.blockedMembersDescription} isList={Boolean(listed?.length)}>
	{#if !listed}
		{#if blockedMembers.hasLoadFailed}
			<SettingsNote>{text.blockedMembersLoadFailed}</SettingsNote>
		{:else}
			<SettingsRow title={text.blockedMembers} isPending>
				{#snippet lead()}<Skeleton aria-hidden="true" class="size-9 rounded-full" />{/snippet}
			</SettingsRow>
		{/if}
	{:else if listed.length === 0}
		<SettingsNote>{text.noBlockedMembers}</SettingsNote>
	{/if}
	{#each listed ?? [] as member (member.memberID)}
		<SettingsRow
			title={displayPersonName(member.name)}
			description={text.blockedOn.replace('{date}', dayFormat.format(new Date(member.blockedAt)))}
			isListItem
		>
			{#snippet lead()}<PersonAvatar name={displayPersonName(member.name)} seed={member.memberID} class="size-9" />{/snippet}
			{#snippet control()}
				<Button
					variant="outline"
					aria-label={blockText.unblockNamedMember.replace('{name}', member.name)}
					disabled={workingMemberID === member.memberID}
					onclick={() => unblock(member)}
				>
					{blockText.unblockMember}
				</Button>
			{/snippet}
		</SettingsRow>
	{/each}
</SettingsBlock>
