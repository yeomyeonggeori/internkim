<script lang="ts">
	import { Button } from '$lib/components/ui/button';
	import * as DropdownMenu from '$lib/components/ui/dropdown-menu';
	import { dataRoomText } from '$lib/data-room/text';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import EllipsisIcon from '@lucide/svelte/icons/ellipsis';
	import type { CompanyCirclesState } from './company-circles-state.svelte';
	import { memberLabel, type CompanyMember, type MemberDialog } from './company-member';
	import { companySettingsText } from './text';

	let {
		member,
		circles,
		ask
	}: {
		member: CompanyMember;
		circles?: CompanyCirclesState;
		ask: (member: CompanyMember, dialog: MemberDialog) => void;
	} = $props();

	const text = createPageText(companySettingsText);
	const circleText = createPageText(dataRoomText);
</script>

<DropdownMenu.Root>
	<DropdownMenu.Trigger>
		{#snippet child({ props })}
			<Button {...props} variant="ghost" size="icon" aria-label={text.namedMemberActions.replace('{name}', memberLabel(member))}>
				<EllipsisIcon />
			</Button>
		{/snippet}
	</DropdownMenu.Trigger>
	<DropdownMenu.Content align="end" class="w-48">
		{#if circles}
			<DropdownMenu.Item disabled={!circles.isFresh} onSelect={() => ask(member, 'circles')}>{circleText.chooseCircles}</DropdownMenu.Item>
		{/if}
		<DropdownMenu.Item onSelect={() => ask(member, 'password')}>{text.resetPassword}</DropdownMenu.Item>
		<DropdownMenu.Item variant="destructive" onSelect={() => ask(member, 'messages')}>{text.wipeMessages}</DropdownMenu.Item>
		<DropdownMenu.Item variant="destructive" onSelect={() => ask(member, 'removal')}>{text.removeMember}</DropdownMenu.Item>
	</DropdownMenu.Content>
</DropdownMenu.Root>
