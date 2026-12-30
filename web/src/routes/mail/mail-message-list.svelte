<script lang="ts">
	import { Button } from '$lib/components/ui/button';
	import * as Sidebar from '$lib/components/ui/sidebar';
	import { Input } from '$lib/components/ui/input';
	import * as Tabs from '$lib/components/ui/tabs';
	import ViewTabs, { type ViewTab } from '$lib/components/view-tabs.svelte';
	import { groupMailMessagesByDate } from './mail-message-utils';
	import * as Empty from '$lib/components/ui/empty';
	import ListContinuation from '$lib/components/list-continuation.svelte';
	import MailMessageRow from './mail-message-row.svelte';
	import { Skeleton } from '$lib/components/ui/skeleton';
	import MailOpenIcon from '@lucide/svelte/icons/mail-open';
	import TriangleAlertIcon from '@lucide/svelte/icons/triangle-alert';
	import PageBar from '$lib/components/page-bar.svelte';
	import PageNotice from '$lib/components/page-notice.svelte';
	import PageScroll from '$lib/components/page-scroll.svelte';
	import SearchIcon from '@lucide/svelte/icons/search';
	import SettingsIcon from '@lucide/svelte/icons/settings';
	import type { MailMessage } from './mail-types';
	import type { mailText } from './text';
	import type { PageText } from '$lib/i18n/page-text.svelte';

	type Props = {
		isAccountConfigured: boolean | undefined;
		selectedMailboxLabel: string;
		expectedMessageCount: number | undefined;
		isSyncing: boolean;
		hasLoadedAccount: boolean;
		isLoadingMessages: boolean;
		isUnreadOnly: boolean;
		hasMoreMessages: boolean;
		isLoadingNextPage: boolean;
		hasNextPageFailed: boolean;
		errorMessage: string;
		messages: MailMessage[];
		selectedMessage: MailMessage | null;
		searchText: string;
		activeSearchText?: string;
		text: PageText<typeof mailText>;
		openSettings: () => void;
		loadMoreMessages: () => void | Promise<void>;
		setUnreadOnly: (isUnreadOnly: boolean) => void | Promise<void>;
		searchMessages: () => void | Promise<void>;
		selectMessage: (message: MailMessage) => void;
		prefetchMessage?: (message: MailMessage) => void;
	};

	let {
		isAccountConfigured,
		selectedMailboxLabel,
		expectedMessageCount,
		isSyncing,
		hasLoadedAccount,
		isLoadingMessages,
		isUnreadOnly,
		hasMoreMessages,
		isLoadingNextPage,
		hasNextPageFailed,
		errorMessage,
		messages,
		selectedMessage,
		searchText = $bindable(''),
		activeSearchText = '',
		text,
		openSettings,
		loadMoreMessages,
		setUnreadOnly,
		searchMessages,
		selectMessage,
		prefetchMessage
	}: Props = $props();

	function submitSearch(event: SubmitEvent) {
		event.preventDefault();
		searchMessages();
	}

	async function clearFilters() {
		searchText = '';
		if (isUnreadOnly) await setUnreadOnly(false);
		if (activeSearchText) await searchMessages();
	}

	const filterTabs: ViewTab[] = $derived([
		{ value: 'all', label: text.all },
		{ value: 'unread', label: text.unread }
	]);
	const maximumPendingRows = 3;
	const isAwaitingMessages = $derived(!messages.length && isAccountConfigured !== false && (!hasLoadedAccount || isLoadingMessages));
	const pendingRowCount = $derived(
		activeSearchText ? 1 : Math.min(Math.max(expectedMessageCount ?? maximumPendingRows, 1), maximumPendingRows)
	);
	const messageGroups = $derived(groupMailMessagesByDate(messages, text.dateGroups, new Date(), text.dateLocale));

	function messageKey(message: MailMessage | null) {
		if (!message) return '';
		return `${message.mailbox}:${message.uid}`;
	}
</script>

{#snippet readFilter()}
	<Tabs.Root value={isUnreadOnly ? 'unread' : 'all'} onValueChange={(value) => setUnreadOnly(value === 'unread')} class="shrink-0">
		<ViewTabs tabs={filterTabs} value={isUnreadOnly ? 'unread' : 'all'} label={text.mailFilter} select={(value) => setUnreadOnly(value === 'unread')} />
	</Tabs.Root>
{/snippet}

{#snippet searchForm(className: string)}
	<form class={className} onsubmit={submitSearch}>
		<div class="relative">
			<SearchIcon class="absolute left-2.5 top-[50%] size-4 translate-y-[-50%] text-muted-foreground" />
			<Input aria-label={text.searchMail} placeholder={text.searchMail} class="pl-8" bind:value={searchText} />
		</div>
	</form>
{/snippet}

<section class="flex min-h-0 flex-col border-r bg-background max-md:border-r-0">
	<PageBar>
		<div class="flex flex-col gap-2 px-3 pt-3 pb-2 sm:px-4">
			<div data-page-header class="flex min-h-9 items-center gap-2">
				<Sidebar.Trigger class="-ml-1 shrink-0 sm:hidden" />
				<h1 class="min-w-0 flex-1 truncate text-base font-semibold">{selectedMailboxLabel}</h1>
				{@render readFilter()}
			</div>
			{@render searchForm('')}
		</div>
	</PageBar>

	<PageScroll class="flex flex-col">
		{#if errorMessage}
			<PageNotice icon={TriangleAlertIcon} title={text.needsAttention} detail={errorMessage} />
		{/if}

		{#if isAwaitingMessages}
			<div role="status" aria-label={text.loadingMessages} aria-busy="true" class="flex flex-col">
				<div class="flex h-7 items-center px-3 sm:px-4"><Skeleton class="h-3 w-8" /></div>
				{#each { length: pendingRowCount } as _, row (row)}<MailMessageRow isPlaceholder {text} />{/each}
			</div>
		{:else if !messages.length && !errorMessage}
			<Empty.Root>
				<Empty.Header>
					<Empty.Media variant="icon"><MailOpenIcon /></Empty.Media>
					<Empty.Title>{!isAccountConfigured ? text.connectMail : activeSearchText ? text.noSearchResults : isUnreadOnly ? text.noUnreadMessages : text.noMessages}</Empty.Title>
					<Empty.Description>{!isAccountConfigured ? text.emptyUnconfigured : activeSearchText || isUnreadOnly ? text.emptySearch : text.emptyMailbox}</Empty.Description>
				</Empty.Header>
				{#if !isAccountConfigured}
					<Empty.Content><Button variant="secondary" onclick={openSettings}><SettingsIcon />{text.connectAccount}</Button></Empty.Content>
				{:else if activeSearchText || isUnreadOnly}
					<Empty.Content><Button variant="outline" size="sm" onclick={clearFilters}>{text.resetFilters}</Button></Empty.Content>
				{/if}
			</Empty.Root>
		{:else if messages.length}
			<div class="flex flex-col">
				{#each messageGroups as group (group.key)}
					<section aria-label={group.label}>
						<h2 class="sticky top-0 z-10 bg-background/95 px-3 py-1.5 text-xs sm:px-4 font-medium text-muted-foreground backdrop-blur supports-[backdrop-filter]:bg-background/80">{group.label}</h2>
						{#each group.messages as message (messageKey(message))}
							<MailMessageRow {message} isActive={messageKey(selectedMessage) === messageKey(message)} {text} {selectMessage} {prefetchMessage} />
						{/each}
					</section>
				{/each}

				<ListContinuation
					hasMore={hasMoreMessages}
					isContinuing={isLoadingNextPage}
					hasFailed={hasNextPageFailed}
					continueList={loadMoreMessages}
					loadingLabel={text.loadingOlderMessages}
					failureLabel={text.olderMessagesFailed}
					retryLabel={text.retry}
				>
					{#snippet placeholder()}{#each [0, 1] as row (row)}<MailMessageRow isPlaceholder {text} />{/each}{/snippet}
				</ListContinuation>
			</div>
		{/if}
	</PageScroll>
</section>
