<script lang="ts">
	import { Button } from '$lib/components/ui/button';
	import * as DropdownMenu from '$lib/components/ui/dropdown-menu';
	import EllipsisIcon from '@lucide/svelte/icons/ellipsis';
	import TagsIcon from '@lucide/svelte/icons/tags';
	import UserPlusIcon from '@lucide/svelte/icons/user-plus';
	import { taskText } from './text';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import { taskInvitationText } from '$lib/task-invitation/text';
	import type { PageText } from '$lib/i18n/page-text.svelte';

	type Props = {
		text: PageText<typeof taskText>['settings'];
		canInvite: boolean;
		disabled: boolean;
		openDefinitions: () => void;
		openInvitations: () => void;
	};

	let { text, canInvite, disabled, openDefinitions, openInvitations }: Props = $props();
	const invitationText = createPageText(taskInvitationText);
</script>

<DropdownMenu.Root>
	<DropdownMenu.Trigger {disabled}>
		{#snippet child({ props })}
			<Button {...props} variant="ghost" size="icon" class="text-muted-foreground" aria-label={text.open}>
				<EllipsisIcon />
			</Button>
		{/snippet}
	</DropdownMenu.Trigger>
	<DropdownMenu.Content align="end" sideOffset={6} class="min-w-44">
		<DropdownMenu.Item onclick={openDefinitions}>
			<TagsIcon />
			{text.definitions}
		</DropdownMenu.Item>
		{#if canInvite}
			<DropdownMenu.Item onclick={openInvitations}>
				<UserPlusIcon />
				{invitationText.open}
			</DropdownMenu.Item>
		{/if}
	</DropdownMenu.Content>
</DropdownMenu.Root>
