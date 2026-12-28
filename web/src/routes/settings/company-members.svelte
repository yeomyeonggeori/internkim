<script lang="ts">
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import PageNotice from '$lib/components/page-notice.svelte';
	import { Button } from '$lib/components/ui/button';
	import { dataRoomText } from '$lib/data-room/text';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import { servesCompanies } from '$lib/supabase';
	import PlusIcon from '@lucide/svelte/icons/plus';
	import TriangleAlertIcon from '@lucide/svelte/icons/triangle-alert';
	import { onMount } from 'svelte';
	import OrganizationInviteDialog from '../organization/organization-invite-dialog.svelte';
	import { CompanyCirclesState } from './company-circles-state.svelte';
	import type { CompanyMember, MemberDialog } from './company-member';
	import CompanyMemberTable from './company-member-table.svelte';
	import { CompanyPeopleState } from './company-people-state.svelte';
	import MemberCirclesDialog from './member-circles-dialog.svelte';
	import MemberMessageWipeDialog from './member-message-wipe-dialog.svelte';
	import MemberPasswordResetDialog from './member-password-reset-dialog.svelte';
	import MemberRemovalDialog from './member-removal-dialog.svelte';
	import SettingsBlock from './settings-block.svelte';
	import SettingsNote from './settings-note.svelte';
	import { settingsRole } from './settings-role.svelte';
	import { companySettingsText } from './text';

	let { title, description }: { title?: string; description?: string } = $props();

	const text = createPageText(companySettingsText);
	const people = new CompanyPeopleState(text);
	const role = settingsRole();
	const circles = servesCompanies() ? new CompanyCirclesState(createPageText(dataRoomText)) : undefined;

	let isInviteOpen = $state(false);

	$effect(() => {
		if (role.isLoading || !role.isAdmin) return;
		if (page.url.searchParams.get('invite') !== '1') return;
		isInviteOpen = true;
		const nextURL = new URL(page.url);
		nextURL.searchParams.delete('invite');
		void goto(nextURL.pathname + nextURL.search + nextURL.hash, { replaceState: true, noScroll: true, keepFocus: true });
	});
	let asked = $state.raw<{ member: CompanyMember; dialog: MemberDialog }>();
	let isAsking = $state(false);

	const label = $derived(title ?? text.everyMember);

	function ask(member: CompanyMember, dialog: MemberDialog): void {
		asked = { member, dialog };
		isAsking = true;
	}

	async function readAgain(): Promise<void> {
		await Promise.all([people.reload(), circles?.reload()]);
	}

	onMount(() => {
		void people.load();
		void circles?.load();
	});
</script>

{#if people.loadError}<PageNotice icon={TriangleAlertIcon} title={people.loadError} />{/if}
{#if circles?.loadError}<PageNotice icon={TriangleAlertIcon} title={circles.loadError} />{/if}

{#snippet memberCount()}
	{#if !title && people.members}
		<span class="text-base leading-6 text-muted-foreground">{text.memberCount.replace('{count}', String(people.members.length))}</span>
	{/if}
{/snippet}

{#snippet invite()}
	<Button onclick={() => (isInviteOpen = true)}><PlusIcon />{text.inviteMember}</Button>
{/snippet}

<SettingsBlock title={label} {description} tags={memberCount} actions={invite}>
	{#if !people.members && people.loadError}
		<SettingsNote>{people.loadError}</SettingsNote>
	{:else if people.members?.length === 0}
		<SettingsNote>{text.membersEmpty}</SettingsNote>
	{:else}
		<CompanyMemberTable {label} members={people.members} {circles} {ask} />
	{/if}
</SettingsBlock>

<OrganizationInviteDialog
	bind:isOpen={isInviteOpen}
	onInvited={readAgain}
	placeholders={{ name: text.inviteNamePlaceholder, email: text.inviteEmailPlaceholder }}
	isFormExplained={false}
/>

{#if asked}
	{#key asked}
		{#if asked.dialog === 'circles' && circles}
			<MemberCirclesDialog member={asked.member} {circles} bind:isOpen={isAsking} />
		{:else if asked.dialog === 'password'}
			<MemberPasswordResetDialog member={asked.member} bind:isOpen={isAsking} />
		{:else if asked.dialog === 'messages'}
			<MemberMessageWipeDialog member={asked.member} bind:isOpen={isAsking} />
		{:else if asked.dialog === 'removal'}
			<MemberRemovalDialog member={asked.member} bind:isOpen={isAsking} onRemoved={readAgain} />
		{/if}
	{/key}
{/if}
