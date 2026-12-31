<script lang="ts">
	import PageFloatingAction from '$lib/components/page-floating-action.svelte';
	import { followPageTrail } from '$lib/components/page-back.svelte';
	import { pageActions } from '$lib/components/app-page-actions.svelte';
	import SquarePenIcon from '@lucide/svelte/icons/square-pen';
	import { breadcrumbMeta } from '$lib/stores/breadcrumb-meta.svelte';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import * as Sidebar from '$lib/components/ui/sidebar';
	import { page as navigationPage } from '$app/state';
	import { MediaQuery } from 'svelte/reactivity';
	import { onMount } from 'svelte';
	import MailComposeSheet from './mail-compose-sheet.svelte';
	import MailMessageDetail from './mail-message-detail.svelte';
	import MailMessageList from './mail-message-list.svelte';
	import { countUnreadFromOpenMail } from '$lib/mail/unread-total.svelte';
	import { followMailChanges } from '$lib/mail/follow-mail-changes';
	import { lastKnownMailConfigured } from './mail-account-memory';
	import { createMailPageController } from './mail-page-controller.svelte';
	import MailSettingsSheet from './mail-settings-sheet.svelte';
	import MailSidebar from './mail-sidebar.svelte';
	import { mailText } from './text';
	import { mailMemberNames } from './mail-member-names.svelte';
	import { mailMessageKey } from './mail-message-utils';
	import { mailboxUnreadCount } from './mail-page-utils';
	import type { Mailbox } from './mail-types';

	const text = createPageText(mailText);
	const page = createMailPageController(text, navigationPage.data.workspaceScope ?? '');
	countUnreadFromOpenMail({
		hasLoadedAccount: () => page.hasLoadedAccount,
		account: () => page.account,
		mailboxes: () => page.mailboxes
	});
	const isAccountConfigured = $derived(page.hasLoadedAccount || page.account.isConfigured ? page.account.isConfigured : $lastKnownMailConfigured);
	const isMailboxListPending = $derived(
		isAccountConfigured !== false && page.mailboxes.length === 0 && (!page.hasLoadedAccount || page.isLoadingMailboxes)
	);
	const requestedMessage = $derived(requestedMailboxMessage(navigationPage.url.searchParams));
	let appliedMessageKey = '';

	function requestedMailboxMessage(searchParams: URLSearchParams) {
		const mailbox = searchParams.get('mailbox') ?? '';
		const uid = Number(searchParams.get('uid'));
		if (!mailbox || !Number.isFinite(uid) || uid <= 0) return null;
		return { mailbox, uid };
	}

	const fitsWideSidebar = new MediaQuery('min-width: 1280px', true);
	const fitsTwoPanes = new MediaQuery('min-width: 1024px', true);
	const fitsSidebarRail = new MediaQuery('min-width: 640px', true);
	const isDetailInline = $derived(fitsTwoPanes.current);
	const isStackedDetail = $derived(!isDetailInline && page.selectedMessage !== null);
	const shownList = $derived(JSON.stringify([page.selectedMailbox, page.isUnreadOnly, page.activeSearchText]));
	const trail = followPageTrail(
		() => (isStackedDetail && page.selectedMessage ? [shownList, mailMessageKey(page.selectedMessage)] : [shownList]),
		page.clearSelectedMessage
	);

	let isMailboxSidebarOpen = $state(true);
	const expectedMessageCount = $derived(expectedMessages(page.mailboxes, page.selectedMailbox, page.isUnreadOnly));

	function expectedMessages(mailboxes: Mailbox[], selectedMailbox: string, isUnreadOnly: boolean) {
		const mailbox = mailboxes.find((candidate) => candidate.name === selectedMailbox);
		if (!mailbox) return undefined;
		return isUnreadOnly ? mailboxUnreadCount(mailbox) : mailbox.total;
	}

	$effect(() => {
		isMailboxSidebarOpen = fitsWideSidebar.current;
	});

	$effect(() => {
		page.canSelectFirstMessage = isDetailInline;
	});

	$effect(() => {
		breadcrumbMeta.value = page.selectedMailboxLabel();
		return () => {
			breadcrumbMeta.value = '';
		};
	});

	$effect(() => {
		if (!page.hasLoadedAccount || !requestedMessage) return;
		const messageKey = `${requestedMessage.mailbox}:${requestedMessage.uid}`;
		if (messageKey === appliedMessageKey) return;
		appliedMessageKey = messageKey;
		void page.openMailboxMessage(requestedMessage.mailbox, requestedMessage.uid);
	});

	onMount(() => {
		if (requestedMessage) {
			page.requestMailboxMessage(requestedMessage);
			appliedMessageKey = `${requestedMessage.mailbox}:${requestedMessage.uid}`;
		}
		void page.loadMail();
		void mailMemberNames.load();
		const composeTo = navigationPage.url.searchParams.get('to');
		if (composeTo) page.openComposeTo(composeTo);
		const stopRefreshing = followMailChanges({
			onChange: page.refreshInBackground,
			onReturn: page.refreshInBackgroundIfStale
		});
		const stopOfferingRefresh = pageActions.setRefresh(page.loadMail);
		return () => {
			stopRefreshing();
			stopOfferingRefresh();
		};
	});
</script>

<svelte:head>
	<title>{text.title}</title>
</svelte:head>

<Sidebar.Provider
	bind:open={isMailboxSidebarOpen}
	class="relative h-full min-h-0 w-full transform-gpu overflow-hidden bg-background text-foreground"
>
	{@render mailboxSidebar()}

	<main class="grid min-w-0 flex-1 grid-cols-1 overflow-hidden lg:grid-cols-[minmax(300px,380px)_minmax(0,1fr)]">
		{#if !isStackedDetail}
			<MailMessageList
				{isAccountConfigured}
				selectedMailboxLabel={page.selectedMailboxLabel()}
				{expectedMessageCount}
				bind:searchText={page.searchText}
				activeSearchText={page.activeSearchText}
				isSyncing={page.isSyncing}
				hasLoadedAccount={page.hasLoadedAccount}
				isLoadingMessages={page.isLoadingMessages}
				isUnreadOnly={page.isUnreadOnly}
				hasMoreMessages={page.hasMoreMessages}
				isLoadingNextPage={page.isLoadingNextPage}
				hasNextPageFailed={page.hasNextPageFailed}
				errorMessage={page.errorMessage}
				messages={page.visibleMessages()}
				selectedMessage={page.selectedMessage}
				{text}
				openSettings={page.openSettings}
				loadMoreMessages={page.loadMoreMessages}
				setUnreadOnly={page.setUnreadOnly}
				searchMessages={page.searchMessages}
				selectMessage={page.selectMessage}
				prefetchMessage={page.prefetchMessage}
			/>
		{/if}

		{#if isDetailInline}
			<div class="flex min-h-0 min-w-0 flex-col max-lg:hidden">{@render messageDetail()}</div>
		{:else if isStackedDetail}
			{@render messageDetail()}
		{/if}
	</main>
</Sidebar.Provider>

{#if !isStackedDetail}
	<PageFloatingAction
		label={text.compose}
		icon={SquarePenIcon}
		isPhoneOnly
		disabled={!page.hasLoadedAccount || !page.account.isConfigured}
		onclick={page.openCompose}
	/>
{/if}

{#snippet mailboxSidebar()}
	<MailSidebar
		account={page.account}
		mailboxes={page.pageMailboxes()}
		selectedMailbox={page.selectedMailbox}
		hasLoadedAccount={page.hasLoadedAccount}
		{isAccountConfigured}
		{isMailboxListPending}
		{text}
		openSettings={page.openSettings}
		openCompose={page.openCompose}
		prefetchMailbox={page.prefetchMailbox}
		selectMailbox={(mailboxName) => {
			if (!isDetailInline) page.clearSelectedMessage();
			page.selectMailbox(mailboxName);
		}}
	/>
{/snippet}

{#snippet messageDetail()}
	<MailMessageDetail
		selectedMessage={page.selectedMessage}
		hasVisibleMessages={page.visibleMessages().length > 0}
		isLoadingMessage={page.isLoadingMessage}
		messageBody={page.selectedMessageBody()}
		messageBodyHTML={page.selectedMessageBodyHTML()}
		moveTargets={page.moveTargets()}
		{text}
		moveSelectedMessage={page.moveSelectedMessage}
		markSelectedMessageUnread={page.markSelectedMessageUnread}
		openReply={page.openReply}
		openForward={page.openForward}
		writeTo={page.openComposeTo}
		{trail}
	/>
{/snippet}

<MailSettingsSheet
	bind:open={page.isSettingsOpen}
	bind:accountDraft={page.accountDraft}
	account={page.account}
	settingsMessage={page.settingsMessage}
	isSavingAccount={page.isSavingAccount}
	isTestingAccount={page.isTestingAccount}
	{text}
	saveAccount={page.saveAccount}
	testAccount={page.testAccount}
/>

<MailComposeSheet
	bind:open={page.isComposeOpen}
	bind:composeDraft={page.composeDraft}
	composeMessage={page.composeMessage}
	isSending={page.isSending}
	fromAddress={page.account.fromAddress || page.account.email}
	focusField={page.composeFocusField}
	{text}
	sendMessage={page.sendMessage}
/>
