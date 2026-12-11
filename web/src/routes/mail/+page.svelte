<script lang="ts">
	import AppFloatingActionButton from '$lib/components/app-floating-action-button.svelte';
	import { pageActions } from '$lib/components/app-page-actions.svelte';
	import PencilIcon from '@lucide/svelte/icons/pencil';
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
	import { createMailPageController } from './mail-page-controller.svelte';
	import MailSettingsSheet from './mail-settings-sheet.svelte';
	import MailSidebar from './mail-sidebar.svelte';
	import { mailText } from './text';
	import { mailMemberNames } from './mail-member-names.svelte';
	import { mailboxUnreadCount } from './mail-page-utils';
	import type { Mailbox } from './mail-types';

	const text = createPageText(mailText);
	const page = createMailPageController(text, navigationPage.data.workspaceScope ?? '');
	countUnreadFromOpenMail({
		hasLoadedAccount: () => page.hasLoadedAccount,
		account: () => page.account,
		mailboxes: () => page.mailboxes
	});
	const requestedMessage = $derived(requestedMailboxMessage(navigationPage.url.searchParams));
	let appliedMessageKey = '';

	function requestedMailboxMessage(searchParams: URLSearchParams) {
		const mailbox = searchParams.get('mailbox') ?? '';
		const uid = Number(searchParams.get('uid'));
		if (!mailbox || !Number.isFinite(uid) || uid <= 0) return null;
		return { mailbox, uid };
	}

	const fitsWideSidebar = new MediaQuery('min-width: 1280px');
	const fitsTwoPanes = new MediaQuery('min-width: 1024px');
	const fitsSidebarRail = new MediaQuery('min-width: 640px');
	const isDetailInline = $derived(fitsTwoPanes.current);
	const isStackedDetail = $derived(!isDetailInline && page.selectedMessage !== null);
	const paneColumns = $derived(isDetailInline ? 'grid-cols-[minmax(300px,380px)_minmax(0,1fr)]' : 'grid-cols-1');

	let isMailboxSidebarOpen = $state(true);
	const selectedMailboxUnreadCount = $derived(selectedMailboxUnread(page.pageMailboxes(), page.selectedMailbox));

	function selectedMailboxUnread(mailboxes: Mailbox[], selectedMailbox: string) {
		const mailbox = mailboxes.find((candidate) => candidate.name === selectedMailbox);
		return mailbox ? mailboxUnreadCount(mailbox) : 0;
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

	<main class="grid min-w-0 flex-1 overflow-hidden {paneColumns}">
		{#if !isStackedDetail}
			<MailMessageList
				account={page.account}
				selectedMailboxLabel={page.selectedMailboxLabel()}
				unreadCount={selectedMailboxUnreadCount}
				bind:searchText={page.searchText}
				activeSearchText={page.activeSearchText}
				isLoading={page.isLoading}
				isSyncing={page.isSyncing}
				hasLoadedAccount={page.hasLoadedAccount}
				isLoadingMessages={page.isLoadingMessages}
				isUnreadOnly={page.isUnreadOnly}
				canLoadMoreMessages={page.canLoadMoreMessages()}
				errorMessage={page.errorMessage}
				messages={page.visibleMessages()}
				selectedMessage={page.selectedMessage}
				isNarrow={!fitsSidebarRail.current}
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
			{@render messageDetail()}
		{:else if isStackedDetail}
			{@render messageDetail(page.clearSelectedMessage)}
		{/if}
	</main>
</Sidebar.Provider>

{#if !fitsSidebarRail.current && !isStackedDetail}
	<AppFloatingActionButton
		label={text.compose}
		disabled={!page.hasLoadedAccount || !page.account.isConfigured}
		onclick={page.openCompose}
	>
		<PencilIcon />
	</AppFloatingActionButton>
{/if}

{#snippet mailboxSidebar()}
	<MailSidebar
		account={page.account}
		mailboxes={page.pageMailboxes()}
		selectedMailbox={page.selectedMailbox}
		hasLoadedAccount={page.hasLoadedAccount}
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

{#snippet messageDetail(goBack?: () => void)}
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
		{goBack}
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
