<script lang="ts">
	import PersonAvatar from '$lib/components/person-avatar.svelte';
	import UnreadBadge from '$lib/components/unread-badge.svelte';
	import * as Sidebar from '$lib/components/ui/sidebar/index.js';
	import * as DropdownMenu from '$lib/components/ui/dropdown-menu/index.js';
	import { Skeleton } from '$lib/components/ui/skeleton';
	import CompassIcon from '@lucide/svelte/icons/compass';
	import ExternalLinkIcon from '@lucide/svelte/icons/external-link';
	import HashIcon from '@lucide/svelte/icons/hash';
	import InboxIcon from '@lucide/svelte/icons/inbox';
	import LockIcon from '@lucide/svelte/icons/lock';
	import PinIcon from '@lucide/svelte/icons/pin';
	import PlusIcon from '@lucide/svelte/icons/plus';
	import { channelText } from '$lib/i18n/channel-text';
	import { conversationExportText } from '$lib/i18n/conversation-export-text';
	import { messengerInboxText } from '$lib/i18n/messenger-inbox-text';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import { cn } from '$lib/utils';
	import ConversationMenu from '$lib/components/channel/conversation-menu.svelte';
	import MessengerChannelSection from './messenger-channel-section.svelte';
	import MessengerListSkeleton from './messenger-list-skeleton.svelte';
	import { isSectionOpen, setSectionOpen } from './channel-sections.svelte';
	import type { ChannelSummary } from '$lib/components/channel/channel-api';
	import { conversationNameClass, unreadBadgeLabel } from '$lib/messenger/unread-badge';
	import type { MessengerReadCount } from '$lib/messenger/messenger-api';
	import { avatarPresenceOf } from '$lib/messenger/member-presence.svelte';
	import { circleChannels } from '$lib/messenger/circle-channels.svelte';
	import { pinnedChannelsOf } from './channel-order';
	import { canChangeChannel } from './channel-change';
	import { noticeWhenChannelOrderFails } from './channel-order-notice';
	import type { ChannelOrderState } from './channel-order-state.svelte';
	import { ChannelListReorder, type ChannelListSection } from './channel-list-reorder.svelte';
	import { reorderRowProps, slideRowsOnReorder } from './reorder-slide.svelte';
	import { PointerHeldOrder } from './pointer-held-order.svelte';
	import { cancelChannelPrefetch, scheduleChannelPrefetch } from '$lib/messenger/channel-intent-prefetch';
	import { blockablePartnerOf } from '$lib/messenger/blocked-direct-messages';
	import { onDestroy } from 'svelte';

	let {
		activeID,
		inbox,
		isLoading = false,
		class: className = '',
		directMessages,
		groupChannels,
		muted,
		switchMuted,
		exportConversation,
		leaveChannel,
		archiveChannel,
		renameChannel,
		hideDirectMessage,
		reportPartner,
		blockPartner,
		openNewDirectMessage,
		openNewChannel,
		openBrowseChannels,
		openOnPlatform,
		channelOrder,
		selectChannel,
		sidebarWidth = '16rem',
		isFullScreen = false,
		isPageScroll = false
	}: {
		activeID: string | undefined;
		inbox?: { isActive: boolean; isEmpty?: boolean; unread: MessengerReadCount; isUnreadPending: boolean; open: () => void };
		isLoading?: boolean;
		class?: string;
		directMessages: ChannelSummary[];
		groupChannels: ChannelSummary[];
		muted: Set<string>;
		switchMuted: (conversationID: string) => void;
		exportConversation: (conversation: ChannelSummary) => void;
		leaveChannel: (channel: ChannelSummary) => void;
		archiveChannel: (channel: ChannelSummary) => void;
		renameChannel: (channel: ChannelSummary) => void;
		hideDirectMessage?: (conversation: ChannelSummary) => void;
		reportPartner?: (conversation: ChannelSummary) => void;
		blockPartner?: (conversation: ChannelSummary) => void;
		openNewDirectMessage: () => void;
		openNewChannel?: () => void;
		openBrowseChannels?: () => void;
		openOnPlatform: { url: string; label: string } | null;
		channelOrder: ChannelOrderState;
		selectChannel: (channelID: string) => void;
		sidebarWidth?: string;
		isFullScreen?: boolean;
		isPageScroll?: boolean;
	} = $props();

	const text = createPageText(channelText);
	const exportText = createPageText(conversationExportText);
	const inboxText = createPageText(messengerInboxText);
	const shownActiveID = $derived(inbox?.isActive ? undefined : activeID);
	const pinnedChannels = $derived(pinnedChannelsOf(groupChannels, channelOrder.pinnedChannels));
	const unpinnedChannels = $derived(groupChannels.filter((channel) => !channelOrder.isPinned(channel.id)));
	const reorder = new ChannelListReorder(dropChannel);
	let directMessageList = $state<HTMLUListElement | null>(null);
	const directMessageOrder = new PointerHeldOrder(() => directMessages);
	slideRowsOnReorder(
		() => directMessageList,
		() => directMessageOrder.shown.map((conversation) => conversation.id)
	);

	function dropChannel(section: ChannelListSection, draggedID: string, targetID: string) {
		const moved =
			section === 'pinned'
				? channelOrder.movePinned(draggedID, targetID)
				: channelOrder.moveChannel(groupChannels.map((channel) => channel.id), draggedID, targetID);
		noticeWhenChannelOrderFails(moved, text.reorderFailed);
	}

	const givesWayToMenuClass =
		'group-hover/menu-item:opacity-0 [@media(hover:hover)]:group-focus-within/menu-item:opacity-0 group-has-[[data-sidebar=menu-action][data-state=open]]/menu-item:opacity-0';
	const stepsAsideForMenuClass =
		'group-hover/menu-item:-translate-x-6 [@media(hover:hover)]:group-focus-within/menu-item:-translate-x-6 group-has-[[data-sidebar=menu-action][data-state=open]]/menu-item:-translate-x-6';

	function switchPinned(channel: ChannelSummary) {
		const notice = channelOrder.isPinned(channel.id) ? text.unpinFailed : text.pinFailed;
		noticeWhenChannelOrderFails(channelOrder.switchPinned(channel.id), notice);
	}

	function switchPinnedDirectMessage(conversation: ChannelSummary) {
		const notice = channelOrder.isPinned(conversation.id) ? text.unpinConversationFailed : text.pinConversationFailed;
		noticeWhenChannelOrderFails(channelOrder.switchPinned(conversation.id), notice);
	}

	function openConversation(conversationID: string) {
		cancelChannelPrefetch(conversationID);
		selectChannel(conversationID);
	}

	onDestroy(() => {
		cancelChannelPrefetch();
	});
</script>

{#snippet channelRow(channel: ChannelSummary, section: ChannelListSection)}
	<ConversationMenu
		isMuted={muted.has(channel.id)}
		muteLabel={text.muteConversation}
		unmuteLabel={text.unmuteConversation}
		menuLabel={text.conversationMenu}
		onSwitchMuted={() => switchMuted(channel.id)}
		isPinned={section === 'pinned'}
		pinLabel={text.pinChannel}
		unpinLabel={text.unpinChannel}
		onSwitchPinned={() => switchPinned(channel)}
		renameLabel={text.renameChannel}
		onRename={canChangeChannel(channel.myRole, Boolean(circleChannels.circleNameOf(channel.id))) ? () => renameChannel(channel) : undefined}
		leaveLabel={text.leaveChannel}
		onLeave={circleChannels.circleNameOf(channel.id) ? undefined : () => leaveChannel(channel)}
		archiveLabel={text.archiveChannel}
		onArchive={channel.myRole === 'owner' && !circleChannels.circleNameOf(channel.id) ? () => archiveChannel(channel) : undefined}
		itemProps={reorder.rowProps(section, channel.id)}
		holdMoves={reorder.holdMoves(section, channel.id)}
	>
		<Sidebar.MenuButton
			isActive={shownActiveID === channel.id}
			onclick={() => openConversation(channel.id)}
			onpointerenter={() => scheduleChannelPrefetch(channel.id, activeID)}
			onpointerleave={() => cancelChannelPrefetch(channel.id)}
			onfocus={() => scheduleChannelPrefetch(channel.id, activeID)}
			onblur={() => cancelChannelPrefetch(channel.id)}
		>
			{#if channel.isPrivate}<LockIcon />{:else}<HashIcon />{/if}
			<span class={conversationNameClass(channel.unread, muted.has(channel.id), shownActiveID === channel.id)}>{channel.name}</span>
		</Sidebar.MenuButton>
		{@render unreadBadge(channel.unread, true)}
	</ConversationMenu>
{/snippet}

{#snippet unreadBadge(unread: MessengerReadCount | undefined, givesWayToMenu: boolean)}
	{@const label = unreadBadgeLabel(unread)}
	{#if label}
		<Sidebar.MenuBadge class={cn('px-0', givesWayToMenu && givesWayToMenuClass)}>
			<UnreadBadge {label} srLabel={text.unreadMessages} />
		</Sidebar.MenuBadge>
	{/if}
{/snippet}

{#snippet pinnedDirectMessageBadge(unread: MessengerReadCount | undefined)}
	{@const label = unreadBadgeLabel(unread)}
	<Sidebar.MenuBadge class="gap-1 px-0">
		<PinIcon
			role="img"
			aria-hidden="false"
			aria-label={text.pinnedConversation}
			class={cn('size-3.5 text-muted-foreground transition-transform', !label && stepsAsideForMenuClass)}
		/>
		{#if label}
			<UnreadBadge {label} srLabel={text.unreadMessages} class={givesWayToMenuClass} />
		{/if}
	</Sidebar.MenuBadge>
{/snippet}

<Sidebar.Provider class={cn('messenger-channel-list h-full min-h-0 w-auto', className)} style="--sidebar-width: {sidebarWidth};">
	<Sidebar.Root collapsible="none" class={isFullScreen ? 'bg-background' : undefined}>
		<Sidebar.Content data-page-scroll={isPageScroll || undefined} class="pt-2">
			{#if inbox}
			<Sidebar.Group class="pb-0">
				<Sidebar.Menu>
					<Sidebar.MenuItem>
						<Sidebar.MenuButton
							isActive={inbox.isActive}
							data-empty={inbox.isEmpty ? 'true' : undefined}
							class={inbox.isEmpty ? 'text-sidebar-foreground/45 hover:bg-transparent hover:text-sidebar-foreground/45 active:bg-transparent active:text-sidebar-foreground/45' : undefined}
							onclick={inbox.open}
						>
							<InboxIcon />
							<span class={cn(conversationNameClass(inbox.unread, false, inbox.isActive), inbox.isEmpty && 'text-sidebar-foreground/45')}>{inboxText.inbox}</span>
						</Sidebar.MenuButton>
						{#if inbox.isUnreadPending}
							<Sidebar.MenuBadge aria-hidden="true" class="px-0"><Skeleton class="bg-foreground/8 h-[18px] w-5 rounded-[6px]" /></Sidebar.MenuBadge>
						{:else}
							{@render unreadBadge(inbox.unread, false)}
						{/if}
					</Sidebar.MenuItem>
				</Sidebar.Menu>
			</Sidebar.Group>
			{/if}
			{#if pinnedChannels.length > 0}
				<MessengerChannelSection
					title={text.pinnedChannelsTitle}
					open={isSectionOpen('pinned')}
					onOpenChange={(open) => setSectionOpen('pinned', open)}
				>
					<Sidebar.Menu>
						{#each pinnedChannels as channel (channel.id)}
							{@render channelRow(channel, 'pinned')}
						{/each}
					</Sidebar.Menu>
				</MessengerChannelSection>
			{/if}
			<MessengerChannelSection
				title={text.channelListTitle}
				open={isSectionOpen('channels')}
				onOpenChange={(open) => setSectionOpen('channels', open)}
			>
				{#snippet action()}
					{#if openNewChannel && openBrowseChannels}
						<DropdownMenu.Root>
							<DropdownMenu.Trigger>
								{#snippet child({ props })}
									<Sidebar.GroupAction {...props} aria-label={text.channelActions}>
										<PlusIcon />
									</Sidebar.GroupAction>
								{/snippet}
							</DropdownMenu.Trigger>
							<DropdownMenu.Content align="end">
								<DropdownMenu.Item onclick={openNewChannel}>
									<PlusIcon />
									{text.newChannel}
								</DropdownMenu.Item>
								<DropdownMenu.Item onclick={openBrowseChannels}>
									<CompassIcon />
									{text.browseChannels}
								</DropdownMenu.Item>
							</DropdownMenu.Content>
						</DropdownMenu.Root>
					{/if}
				{/snippet}
				<Sidebar.Menu>
					{#if isLoading}<li><MessengerListSkeleton label={text.loadingConversations} kind="channel" /></li>{/if}
					{#each unpinnedChannels as channel (channel.id)}
						{@render channelRow(channel, 'channels')}
					{/each}
				</Sidebar.Menu>
			</MessengerChannelSection>
			<MessengerChannelSection
				title={text.directMessagesTitle}
				open={isSectionOpen('directMessages')}
				onOpenChange={(open) => setSectionOpen('directMessages', open)}
			>
				{#snippet action()}
					<Sidebar.GroupAction aria-label={text.newDirectMessage} onclick={openNewDirectMessage}>
						<PlusIcon />
					</Sidebar.GroupAction>
				{/snippet}
				<Sidebar.Menu
					bind:ref={directMessageList}
					onpointerenter={directMessageOrder.hold}
					onpointerleave={directMessageOrder.release}
				>
					{#if isLoading}<li><MessengerListSkeleton label={text.loadingConversations} kind="directMessage" /></li>{/if}
					{#each directMessageOrder.shown as conversation (conversation.id)}
						{@const hasPin = channelOrder.isPinned(conversation.id)}
						{@const isBlockable = blockablePartnerOf(conversation) !== undefined}
						<ConversationMenu
							itemProps={reorderRowProps(conversation.id)}
							isMuted={muted.has(conversation.id)}
							muteLabel={text.muteConversation}
							unmuteLabel={text.unmuteConversation}
							menuLabel={text.conversationMenu}
							onSwitchMuted={() => switchMuted(conversation.id)}
							isPinned={hasPin}
							pinLabel={text.pinChannel}
							unpinLabel={text.unpinChannel}
							onSwitchPinned={conversation.isWithTheAgent ? undefined : () => switchPinnedDirectMessage(conversation)}
							exportLabel={exportText.exportConversation}
							onExport={() => exportConversation(conversation)}
							hideLabel={text.hideConversation}
							onHide={hideDirectMessage ? () => hideDirectMessage(conversation) : undefined}
							reportLabel={text.report}
							onReport={isBlockable && reportPartner ? () => reportPartner(conversation) : undefined}
							blockLabel={text.blockMember}
							onBlock={isBlockable && blockPartner ? () => blockPartner(conversation) : undefined}
						>
							<Sidebar.MenuButton
								isActive={shownActiveID === conversation.id}
								onclick={() => openConversation(conversation.id)}
								onpointerenter={() => scheduleChannelPrefetch(conversation.id, activeID)}
								onpointerleave={() => cancelChannelPrefetch(conversation.id)}
								onfocus={() => scheduleChannelPrefetch(conversation.id, activeID)}
								onblur={() => cancelChannelPrefetch(conversation.id)}
							>
								<PersonAvatar
									name={conversation.name}
									memberID={conversation.counterpart?.memberID ?? ''}
									externalID={conversation.counterpart?.externalID ?? ''}
									{...avatarPresenceOf(conversation.counterpart, text)}
									class="size-4 max-sm:size-6"
								/>

								<span class={cn(conversationNameClass(conversation.unread, muted.has(conversation.id), shownActiveID === conversation.id), hasPin && 'pr-6')}>{conversation.name}</span>
							</Sidebar.MenuButton>
							{#if hasPin}
								{@render pinnedDirectMessageBadge(conversation.unread)}
							{:else}
								{@render unreadBadge(conversation.unread, true)}
							{/if}
						</ConversationMenu>
					{/each}
				</Sidebar.Menu>
			</MessengerChannelSection>
		</Sidebar.Content>
		{#if openOnPlatform}
			<Sidebar.Footer>
				<Sidebar.Menu>
					<Sidebar.MenuItem>
						<Sidebar.MenuButton>
							{#snippet child({ props })}
								<a
									{...props}
									href={openOnPlatform.url}
									target="_blank"
									rel="noreferrer noopener"
								>
									<ExternalLinkIcon />
									<span>{openOnPlatform.label}</span>
								</a>
							{/snippet}
						</Sidebar.MenuButton>
					</Sidebar.MenuItem>
				</Sidebar.Menu>
			</Sidebar.Footer>
		{/if}
	</Sidebar.Root>
</Sidebar.Provider>