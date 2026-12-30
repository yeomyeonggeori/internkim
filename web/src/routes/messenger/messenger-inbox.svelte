<script lang="ts">
	import HashIcon from '@lucide/svelte/icons/hash';
	import InboxIcon from '@lucide/svelte/icons/inbox';
	import LockIcon from '@lucide/svelte/icons/lock';
	import ChannelLoadFailure from '$lib/components/channel/channel-load-failure.svelte';
	import PageBar from '$lib/components/page-bar.svelte';
	import PageScroll from '$lib/components/page-scroll.svelte';
	import PersonAvatar from '$lib/components/person-avatar.svelte';
	import UnreadDot from '$lib/components/unread-dot.svelte';
	import * as Empty from '$lib/components/ui/empty/index.js';
	import * as Item from '$lib/components/ui/item/index.js';
	import { Skeleton } from '$lib/components/ui/skeleton';
	import * as Tabs from '$lib/components/ui/tabs/index.js';
	import ViewTabs, { type ViewTab } from '$lib/components/view-tabs.svelte';
	import type { Snippet } from 'svelte';
	import type { ChannelSummary } from '$lib/components/channel/channel-api';
	import { relativeTime } from '$lib/components/channel/channel-time';
	import { messengerInboxText } from '$lib/i18n/messenger-inbox-text';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import type { InboxEntry } from '$lib/messenger/channel-over-bridge';
	import { currentLocale } from '$lib/i18n/locale.svelte';
	import { inboxPreviewOf } from '$lib/messenger/inbox-preview';
	import { cn } from '$lib/utils.js';
	import { inboxPlaceOf } from './messenger-inbox-place';
	import ListContinuation from '$lib/components/list-continuation.svelte';
	import MessengerInboxSkeleton from './messenger-inbox-skeleton.svelte';
	import MessengerInboxSkeletonRows from './messenger-inbox-skeleton-rows.svelte';
	import type { MessengerInboxState } from './messenger-inbox-state.svelte';

	let {
		inbox,
		conversations,
		isLoadingConversations = false,
		isOfflineNoticeShown = false,
		chosenID,
		choose,
		openChannel,
		leading,
		class: className = ''
	}: {
		inbox: MessengerInboxState;
		conversations: ChannelSummary[];
		isLoadingConversations?: boolean;
		isOfflineNoticeShown?: boolean;
		chosenID: string | undefined;
		choose: (entry: InboxEntry) => void;
		openChannel?: (conversationID: string) => void;
		leading?: Snippet;
		class?: string;
	} = $props();

	const text = createPageText(messengerInboxText);

	const conversationOf = $derived(new Map(conversations.map((conversation) => [conversation.id, conversation])));
	const filterTabs: ViewTab[] = $derived([
		{ value: 'all', label: text.all },
		{ value: 'unread', label: text.unread }
	]);

	function showFilter(value: string) {
		inbox.showOnly(value === 'unread' ? 'unread' : 'all');
	}
</script>

<aside class={cn('flex min-h-0 flex-col', className)} aria-label={text.inbox}>
	<PageBar>
		<header class="flex h-12 shrink-0 items-center gap-2 border-b px-2 sm:h-14 @[960px]/messenger:px-4">
			{@render leading?.()}
			<h2 class="min-w-0 flex-1 truncate text-base font-semibold">{text.inbox}</h2>
			<Tabs.Root value={inbox.filter} onValueChange={showFilter} class="shrink-0">
				<ViewTabs tabs={filterTabs} value={inbox.filter} label={text.filter} select={showFilter} />
			</Tabs.Root>
		</header>
	</PageBar>
	<PageScroll class="flex flex-col">
		{#if inbox.hasFailed && !inbox.hasLoaded && isOfflineNoticeShown}
			<div class="flex-1"></div>
		{:else if inbox.hasFailed && !inbox.hasLoaded}
			<ChannelLoadFailure title={text.loadFailed} retry={() => inbox.load()} />
		{:else if !inbox.hasLoaded || (inbox.shown.length === 0 && inbox.shownFeed.isLoading && !inbox.shownFeed.hasLoaded)}
			<MessengerInboxSkeleton label={text.loading} />
		{:else if inbox.shown.length === 0}
			<Empty.Root>
				<Empty.Header>
					<Empty.Media variant="icon"><InboxIcon /></Empty.Media>
					<Empty.Title>{inbox.filter === 'unread' ? text.emptyUnread : text.empty}</Empty.Title>
				</Empty.Header>
			</Empty.Root>
		{:else}
			<Item.Group class="relative gap-1 p-2" aria-busy={isLoadingConversations}>
				{#each inbox.shown as entry (entry.id)}
					{@const place = inboxPlaceOf(entry, conversationOf.get(entry.conversationID))}
					<Item.Root
						size="sm"
						data-inbox-entry={entry.id}
						class={cn('relative hover:bg-muted text-left', entry.id === chosenID && 'bg-muted')}
					>
						<button
							type="button"
							class="absolute inset-0 cursor-pointer rounded-[inherit] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
							aria-label={entry.sender.name || text.unknownAuthor}
							disabled={isLoadingConversations}
							onclick={() => choose(entry)}
						></button>
						<Item.Media class="pointer-events-none relative">
							<PersonAvatar
								name={entry.sender.name}
								memberID={entry.sender.memberID ?? ''}
								externalID={entry.sender.externalID ?? ''}
								class="size-8"
							/>
						</Item.Media>
						<Item.Content class="pointer-events-none relative min-w-0">
							<Item.Title class="w-full">
								<span class={cn('truncate', entry.isUnread && 'font-semibold')}>{entry.sender.name || text.unknownAuthor}</span>
								{#if entry.isUnread}
									<UnreadDot label={text.unread} />
								{/if}
								<time class="text-muted-foreground ml-auto shrink-0 text-xs font-normal">{relativeTime(entry.sentAt)}</time>
							</Item.Title>
							{#if place?.kind === 'direct'}
								<p class="text-muted-foreground flex h-5 items-center truncate text-xs">{text.direct}</p>
							{:else if place}
								<div class="text-muted-foreground flex min-w-0 items-center gap-1.5 text-xs">
									<span class="shrink-0">{place.kind === 'thread' ? text.threadIn : text.channelIn}</span>
									<button
										type="button"
										class="pointer-events-auto relative z-10 inline-flex h-5 min-w-0 cursor-pointer items-center gap-0.5 rounded-[5px] border border-border bg-background pl-1 pr-1.5 text-[11px] font-medium text-foreground transition-colors hover:bg-accent hover:border-foreground/25 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
										onclick={(event) => {
											event.stopPropagation();
											openChannel?.(entry.conversationID);
										}}
									>
										{#if place.isPrivate}
											<LockIcon class="text-muted-foreground size-3 shrink-0" />
										{:else}
											<HashIcon class="text-muted-foreground size-3 shrink-0" />
										{/if}
										<span class="truncate">{place.channelName}</span>
									</button>
								</div>
							{:else if isLoadingConversations}
								<div aria-hidden="true" class="flex h-5 items-center"><Skeleton class="h-3 w-28" /></div>
							{/if}
							<Item.Description class={cn('line-clamp-2', entry.isUnread && 'text-foreground')}>{inboxPreviewOf(entry, currentLocale.value)}</Item.Description>
						</Item.Content>
					</Item.Root>
				{/each}
				<ListContinuation
					hasMore={inbox.shownFeed.hasMoreBefore}
					isContinuing={inbox.shownFeed.isLoadingOlder}
					hasFailed={inbox.shownFeed.hasOlderFailed}
					continueList={inbox.loadOlder}
					loadingLabel={text.loadingOlder}
					failureLabel={text.olderFailed}
					retryLabel={text.retry}
				>
					{#snippet placeholder()}<MessengerInboxSkeletonRows count={2} />{/snippet}
				</ListContinuation>
			</Item.Group>
		{/if}
	</PageScroll>
</aside>
