<script lang="ts">
	import ArchiveIcon from '@lucide/svelte/icons/archive';
	import DoorOpenIcon from '@lucide/svelte/icons/door-open';
	import FileDownIcon from '@lucide/svelte/icons/file-down';
	import HashIcon from '@lucide/svelte/icons/hash';
	import LockIcon from '@lucide/svelte/icons/lock';
	import * as Avatar from '$lib/components/ui/avatar';
	import { CopyButton } from '$lib/components/ui/copy-button';
	import * as Item from '$lib/components/ui/item';
	import { Separator } from '$lib/components/ui/separator';
	import * as Sheet from '$lib/components/ui/sheet';
	import { channelText } from '$lib/i18n/channel-text';
	import { conversationExportText } from '$lib/i18n/conversation-export-text';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import type { ChannelSummary } from '$lib/components/channel/channel-api';
	import { displayPersonName } from '$lib/person-name.svelte';
	import { circleChannels } from '$lib/messenger/circle-channels.svelte';
	import { canChangeChannel } from './channel-change';
	import MessengerChannelMembersSection from './messenger-channel-members-section.svelte';
	import MessengerChannelNameEditor from './messenger-channel-name-editor.svelte';
	import MessengerChannelOwnersSection from './messenger-channel-owners-section.svelte';
	import MessengerChannelVisibilityRow from './messenger-channel-visibility-row.svelte';
	import MessengerChannelWebhooksSection from './messenger-channel-webhooks-section.svelte';

	let {
		open = $bindable(false),
		membersExpanded = $bindable(false),
		ownersExpanded = $bindable(false),
		channel,
		onMembersChanged,
		openExport,
		openLeave,
		openArchive
	}: {
		open?: boolean;
		membersExpanded?: boolean;
		ownersExpanded?: boolean;
		channel: ChannelSummary;
		onMembersChanged: () => void;
		openExport: () => void;
		openLeave: () => void;
		openArchive: () => void;
	} = $props();

	const text = createPageText(channelText);
	const exportText = createPageText(conversationExportText);
	const valueRowClass = 'text-muted-foreground h-7 min-w-0 justify-end text-sm';
	const actionRowClass = 'min-h-7 justify-center text-left';
	const members = $derived(channel.members ?? []);
	const amOwner = $derived(channel.myRole === 'owner');
	const keepingCircleName = $derived(circleChannels.circleNameOf(channel.id));
	const canChange = $derived(canChangeChannel(channel.myRole, Boolean(keepingCircleName)));
	const canManageWebhooks = $derived(channel.myRole === 'owner' || channel.myRole === 'admin');

	$effect(() => {
		if (!open) ownersExpanded = false;
	});

	const shortChannelID = $derived(
		channel.id.length > 14 ? `${channel.id.slice(0, 8)}…${channel.id.slice(-4)}` : channel.id
	);
</script>

<Sheet.Root bind:open>
	<Sheet.Content side="right" class="gap-0 p-0 sm:max-w-sm" closeLabel={text.closeChannelDetails}>
		<Sheet.Header class="border-b">
			<Sheet.Title>{text.channelDetails}</Sheet.Title>
		</Sheet.Header>
		<div class="min-h-0 flex-1 overflow-y-auto">
			<div class="flex flex-col items-center gap-3 px-6 py-6 text-center">
				<Avatar.Root class="size-16">
					<Avatar.Fallback>
						{#if channel.isPrivate}<LockIcon class="size-7" />{:else}<HashIcon class="size-7" />{/if}
					</Avatar.Fallback>
				</Avatar.Root>
				<MessengerChannelNameEditor channelID={channel.id} name={channel.name} canEdit={canChange} onChanged={onMembersChanged} />
				{#if channel.description}
					<p class="text-muted-foreground text-sm break-words whitespace-pre-line">{channel.description}</p>
				{/if}
			</div>

			<div class="grid gap-2 px-4 pb-6">
				<p class="text-muted-foreground px-2 text-xs font-medium">{text.channelDetailsSection}</p>
				<div class="rounded-lg border">
					<MessengerChannelVisibilityRow
						channelID={channel.id}
						isPrivate={channel.isPrivate ?? false}
						canChange={canChange}
						onStarted={() => (open = false)}
						onChanged={onMembersChanged}
					/>
					<Separator />
					<MessengerChannelOwnersSection
						bind:expanded={ownersExpanded}
						channelID={channel.id}
						{members}
						viewerRole={channel.myRole}
						onOwnersChanged={onMembersChanged}
					/>
					{#if keepingCircleName}
						<Item.Root>
							<Item.Content>
								<Item.Title>{text.channelKeptByCircle}</Item.Title>
								<Item.Description>{text.channelKeptByCircleDescription}</Item.Description>
							</Item.Content>
							<Item.Actions class={valueRowClass}><span class="truncate">{keepingCircleName}</span></Item.Actions>
						</Item.Root>
						<Separator />
					{/if}
					<MessengerChannelMembersSection
						bind:expanded={membersExpanded}
						channelID={channel.id}
						{members}
						viewerRole={channel.myRole}
						{onMembersChanged}
					/>
					{#if canManageWebhooks}
						{#key channel.id}<MessengerChannelWebhooksSection channelID={channel.id} />{/key}
					{/if}
					<Item.Root>
						<Item.Content>
							<Item.Title>{text.channelIDLabel}</Item.Title>
						</Item.Content>
						<Item.Actions class={valueRowClass}>
							<span class="font-mono" title={channel.id}>{shortChannelID}</span>
							<CopyButton text={channel.id} size="icon-sm" tabindex={0}>
								<span class="sr-only">{text.copyChannelID}</span>
							</CopyButton>
						</Item.Actions>
					</Item.Root>
				</div>

				<div class="mt-4 rounded-lg border">
					<Item.Root>
						{#snippet child({ props })}
							<button {...props} type="button" onclick={openExport}>
								<Item.Media variant="icon"><FileDownIcon /></Item.Media>
								<Item.Content class={actionRowClass}>
									<Item.Title>{exportText.exportConversation}</Item.Title>
								</Item.Content>
							</button>
						{/snippet}
					</Item.Root>
					{#if !keepingCircleName}
						<Separator />
						<Item.Root>
							{#snippet child({ props })}
								<button {...props} type="button" onclick={openLeave}>
									<Item.Media variant="icon"><DoorOpenIcon /></Item.Media>
									<Item.Content class={actionRowClass}>
										<Item.Title>{text.leaveChannel}</Item.Title>
									</Item.Content>
								</button>
							{/snippet}
						</Item.Root>
					{/if}
					{#if amOwner && !keepingCircleName}
						<Separator />
						<Item.Root>
							{#snippet child({ props })}
								<button {...props} type="button" onclick={openArchive}>
									<Item.Media variant="icon"><ArchiveIcon /></Item.Media>
									<Item.Content class={actionRowClass}>
										<Item.Title>{text.archiveChannel}</Item.Title>
									</Item.Content>
								</button>
							{/snippet}
						</Item.Root>
					{/if}
				</div>
			</div>
		</div>
	</Sheet.Content>
</Sheet.Root>
