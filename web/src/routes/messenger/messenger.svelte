<script lang="ts">
	import SideSheet from '$lib/components/side-sheet.svelte';
	import * as Empty from '$lib/components/ui/empty';
	import PageBar from '$lib/components/page-bar.svelte';
	import PageScroll from '$lib/components/page-scroll.svelte';
	import Channel from '$lib/components/channel/channel.svelte';
	import ChannelLoadFailure from '$lib/components/channel/channel-load-failure.svelte';
	import MessengerChannelList from './messenger-channel-list.svelte';
	import MessengerInbox from './messenger-inbox.svelte';
	import { MessengerInboxState } from './messenger-inbox-state.svelte';
	import { inboxPlaceOf, inboxThreadRootOf } from './messenger-inbox-place';
	import { linkedMessageIDOf, withoutLinkedMessage } from './messenger-linked-message';
	import { initialChannelOf } from './messenger-initial-channel';
	import {
		forgetRememberedMessengerPlace,
		initialMessengerPlaceOf,
		readRememberedMessengerPlace,
		rememberMessengerPlace
	} from './messenger-session-place';
	import type { ReturnPlace } from './messenger-return-place';
	import MessengerInboxPlaceLink from './messenger-inbox-place-link.svelte';
	import MessengerOfflineBanner from './messenger-offline-banner.svelte';
	import MessengerThreadCrumbs from './messenger-thread-crumbs.svelte';
	import MessengerConversationTitle from './messenger-conversation-title.svelte';
	import { ThreadSwipeBack } from '$lib/components/channel/thread-swipe-back.svelte';
	import { leaveOpenedThreadThroughHistory } from '$lib/components/channel/thread-history';
	import { followFingerSwipe } from '$lib/components/follow-finger-swipe';
	import { blurTypingElement } from '$lib/components/channel/keyboard-dismissal';
	import { ChannelListSwipe } from './channel-list-swipe.svelte';
	import type { InboxEntry } from '$lib/messenger/channel-over-bridge';
	import MessengerListSkeleton from './messenger-list-skeleton.svelte';
	import MessengerBrowseChannelsDialog from './messenger-browse-channels-dialog.svelte';
	import MessengerChannelDetails from './messenger-channel-details.svelte';
	import MessengerChannelHeaderActions from './messenger-channel-header-actions.svelte';
	import MessengerConversationExportDialog from './messenger-conversation-export-dialog.svelte';
	import MessengerConversationSearch from './messenger-conversation-search.svelte';
	import type { ConversationSearchMatch } from '$lib/messenger/channel-over-bridge';
	import MessengerLeaveChannelDialog from './messenger-leave-channel-dialog.svelte';
	import MessengerArchiveChannelDialog from './messenger-archive-channel-dialog.svelte';
	import MessengerRenameChannelDialog from './messenger-rename-channel-dialog.svelte';
	import { circleChannels } from '$lib/messenger/circle-channels.svelte';
	import MessengerNewChannelDialog from './messenger-new-channel-dialog.svelte';
	import MessengerPersonProfile from './messenger-person-profile.svelte';
	import MessengerBlockMemberDialog from './messenger-block-member-dialog.svelte';
	import MessengerBlockedBanner from './messenger-blocked-banner.svelte';
	import { BlockConfirmation } from './block-confirmation.svelte';
	import ReportDialog from '$lib/components/channel/report-dialog.svelte';
	import { ReportFlow } from '$lib/components/channel/report-flow.svelte';
	import { partnerReportTargetOf } from '$lib/components/channel/message-report-target';
	import { blockedMembers } from '$lib/messenger/blocked-members.svelte';
	import { blockablePartnerOf, blockedConversationIDsOf, withoutBlockedPartners } from '$lib/messenger/blocked-direct-messages';
	import { muteConversation, mutedConversations, unmuteConversation } from '$lib/notifications/muted-conversations';
	import { toast } from 'svelte-sonner';
	import { userFacingFailure } from '$lib/user-facing-failure';
	import PersonAvatar from '$lib/components/person-avatar.svelte';
	import { displayPersonName } from '$lib/person-name.svelte';
	import { cn } from '$lib/utils';
	import { Button } from '$lib/components/ui/button/index.js';
	import * as Dialog from '$lib/components/ui/dialog/index.js';
	import * as Sheet from '$lib/components/ui/sheet/index.js';
	import { Skeleton } from '$lib/components/ui/skeleton';
	import { IsMobile } from '$lib/hooks/is-mobile.svelte';
	import ChevronLeftIcon from '@lucide/svelte/icons/chevron-left';
	import MenuIcon from '@lucide/svelte/icons/menu';
	import SearchIcon from '@lucide/svelte/icons/search';
	import { channelText } from '$lib/i18n/channel-text';
	import { mentionPeopleOf, type MentionPerson } from '$lib/messenger/mention-candidates';
	import { personProfileContext, type PersonProfileActions } from '$lib/messenger/person-profile';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import { messengerInboxText } from '$lib/i18n/messenger-inbox-text';
	import {
		ensureDirectMessage,
		ensureAgentConversation,
		fetchPeople,
		type ChannelSummary,
		type Person
	} from '$lib/components/channel/channel-api';
	import { onDestroy, onMount, setContext, tick, untrack } from 'svelte';
	import { onCompanyEvent } from '$lib/host-bridge';
	import { messageArrivedEventKind, type CompanyEvent } from '$lib/company-event';
	import { isSupabaseConfigured, servesCompanies } from '$lib/supabase';
	import { keepCentralBuzzIdentity } from '$lib/central-buzz-identity';
	import { hideDirectChannel, revealDirectChannel } from '$lib/messenger/messenger-api';
	import { hiddenConversationAnsweredBy, shownConversations } from '$lib/messenger/hidden-direct-messages';
	import { createConversationReading } from '$lib/messenger/conversation-reading';
	import { page } from '$app/state';
	import { afterNavigate, goto, replaceState } from '$app/navigation';
	import { appNavigation } from '$lib/components/app-navigation.svelte';
	import { isAgentDirectMessage, leftOutOfMessenger } from '$lib/messenger/agent-direct-message';
	import { buzzIdentity } from '$lib/stores/buzz-identity.svelte';
	import { breadcrumbMeta } from '$lib/stores/breadcrumb-meta.svelte';
	import { syncMattermostToBuzz } from '$lib/buzz-mm-sync';
	import { orderChannels, orderDirectMessages } from './channel-order';
	import { spokenDirectMessages } from '$lib/messenger/spoken-direct-messages';
	import { ChannelOrderState } from './channel-order-state.svelte';
	import { holdBackNotificationsFor } from '$lib/native-shell/open-conversation';
	import { adoptRememberedMessengerScope, messengerCacheScope, messengerCacheKey, onMessengerCacheReset, requireCurrentMessengerScope } from '$lib/messenger/cache-scope';
	import { conversationList } from '$lib/messenger/conversation-list.svelte';
	import { hiddenConversation, leftConversation } from '$lib/messenger/conversation-changes';
	import { readCachedInbox, remembersEmptyInbox } from '$lib/messenger/inbox-cache';
	import { heldMessages } from '$lib/components/channel/device-held-messages';
	import { followBuzzArrivals, stopBuzzArrivals } from '$lib/messenger/buzz-arrivals';
	import { messengerUnreadCount } from '$lib/messenger/unread-total';
	import { countUnreadFromOpenMessenger } from '$lib/messenger/unread-total.svelte';
	import { prefetchArrivedConversation } from '$lib/messenger/arrived-message-prefetch';

	const lastChannelKey = 'messenger-last-channel';

	function loadLastChannelID(): string | null {
		if (typeof localStorage === 'undefined') return null;
		const scope = messengerCacheKey();
		return scope ? localStorage.getItem(`${lastChannelKey}:${scope}`) : null;
	}

	function isAgentDirectMessageID(conversationID: string): boolean {
		const conversation = conversationOf(conversationID);
		return conversation !== undefined && isAgentDirectMessage(conversation);
	}

	function openAgentTab(sessionRootID?: string) {
		const tab = appNavigation.link('/assistant/');
		void goto(sessionRootID ? `${tab}?session=${encodeURIComponent(sessionRootID)}` : tab, { replaceState: true });
	}

	function previewableEntryOf(entries: readonly InboxEntry[]): InboxEntry | undefined {
		return entries.find((entry) => !isAgentDirectMessageID(entry.conversationID));
	}

	function openInboxEntry(entry: InboxEntry) {
		if (!isAgentDirectMessageID(entry.conversationID)) return chooseInboxEntry(entry);
		void inbox.markRead(entry);
		openAgentTab(entry.threadRootId ?? entry.id);
	}

	function selectChannel(channelID: string) {
		if (isAgentDirectMessageID(channelID)) return openAgentTab();
		activeID = channelID;
		const scope = messengerCacheKey();
		if (typeof localStorage !== 'undefined' && scope) localStorage.setItem(`${lastChannelKey}:${scope}`, channelID);
		const url = withoutLinkedMessage(new URL(location.href));
		url.searchParams.set('channel', channelID);
		replaceState(url, {});
	}

	const text = createPageText(channelText);
	const inboxText = createPageText(messengerInboxText);

	const conversations = $derived(conversationList.conversations);
	const hasLoadedConversations = $derived(conversationList.hasArrived);
	const isLoadingConversations = $derived(!conversationList.hasArrived && conversationList.failure === undefined);
	const isCompanyComputerOffline = $derived(conversationList.failure === 'offline');
	const hasConversationFailure = $derived(conversationList.failure === 'unreadable');
	const isConversationListSettled = $derived(conversationList.hasReadWhole || conversationList.failure !== undefined);
	let reconnectGeneration = $state(0);
	let wasCompanyComputerOffline = false;
	let isDestroyed = false;
	let activeID = $state<string | undefined>(undefined);
	const isConversationAwaited = $derived(isLoadingConversations || (activeID === undefined && !isConversationListSettled));
	let isSearchOpen = $state(false);
	let channelView = $state<Channel | null>(null);

	let muted = $state<Set<string>>(new Set());
	let mutedReady: Promise<void> = Promise.resolve();
	const blockedConversationIDs = $derived(blockedConversationIDsOf(conversations, blockedMembers.memberIDs));
	const inbox = new MessengerInboxState(() => blockedConversationIDs);
	$effect(() => {
		const blocked = blockedConversationIDs;
		untrack(() => inbox.noticeBlockedConversations(blocked));
	});
	$effect(() => inbox.setMuted(leftOutOfMessenger(conversationList.conversations, muted)));
	const blockConfirmation = new BlockConfirmation();
	const partnerReport = new ReportFlow();

	async function loadMutedFor(expectedGeneration: number): Promise<void> {
		if (!isSupabaseConfigured()) return;
		try {
			const scope = await messengerCacheScope();
			const held = await mutedConversations();
			await requireCurrentMessengerScope(scope);
			if (isDestroyed || expectedGeneration !== cacheGeneration) return;
			muted = held;
		} catch {
			return;
		}
	}

	async function reloadInbox(mode: 'load' | 'refresh', expectedGeneration = cacheGeneration): Promise<void> {
		if (!isSupabaseConfigured()) return;
		await mutedReady;
		if (isDestroyed || expectedGeneration !== cacheGeneration) return;
		await inbox[mode]();
	}
	const isMobile = new IsMobile();
	const singlePaneContainerWidth = 640;
	const threePaneContainerWidth = 960;
	let messengerWidth = $state(0);
	const isWidthUnknown = $derived(messengerWidth === 0);
	const isSinglePane = $derived(messengerWidth > 0 ? messengerWidth < singlePaneContainerWidth : isMobile.current);

	const isInboxRememberedEmpty = remembersEmptyInbox();
	const initialPlace = initialMessengerPlaceOf({
		hasRequestedChannel: page.url.searchParams.has('channel'),
		isSinglePane: isMobile.current,
		canUseInbox: servesCompanies() && !isInboxRememberedEmpty,
		remembered: readRememberedMessengerPlace()
	});
	let isInboxOpen = $state(initialPlace.isInboxOpen);
	let isShowingChannelListOnPhone = $state(initialPlace.isShowingChannelListOnPhone);
	let chosenInboxEntryID = $state<string | undefined>(initialPlace.rememberedInboxEntryID);
	let revealedInboxEntryID = $state<string | undefined>(undefined);

	let pendingEmptyInboxToast = false;
	let revealsUnderway = $state(0);
	const isInboxEmpty = $derived(inbox.hasLoaded && inbox.visibleEntries.length === 0);
	const inboxUnread = $derived(messengerUnreadCount(withoutBlockedPartners(conversations, blockedMembers.memberIDs), inbox.visibleEntries, muted));
	const isInboxUnreadPending = $derived(isLoadingConversations || (!inbox.hasLoaded && !inbox.hasFailed && !isInboxRememberedEmpty));
	const inboxEntry = $derived(
		servesCompanies()
			? { isActive: isInboxOpen, isEmpty: isInboxEmpty, unread: inboxUnread, isUnreadPending: isInboxUnreadPending, open: openInbox }
			: undefined
	);

	function openInbox() {
		if (isInboxEmpty) {
			toast.info(inboxText.emptyToast);
			return;
		}
		if (activeID === undefined) forgetRequestedChannel();
		isChannelSheetOpen = false;
		isShowingChannelListOnPhone = false;
		channelListSwipe.reset();
		pendingEmptyInboxToast = !inbox.hasLoaded;
		if (!isInboxOpen) inbox.forgetReadInView();
		isInboxOpen = true;
		rememberMessengerPlace({ kind: 'inbox', entryID: chosenInboxEntryID });
		if (!isSinglePane && hasLoadedConversations && inbox.visibleEntries.length > 0) {
			const current = chosenInboxEntryID ? inbox.visibleEntries.find((entry) => entry.id === chosenInboxEntryID) : undefined;
			const next = current ?? previewableEntryOf(inbox.shown) ?? previewableEntryOf(inbox.visibleEntries);
			if (next && next.id !== chosenInboxEntryID) void chooseInboxEntry(next);
		}
		void reloadInbox('refresh');
	}

	function showChannelListOnPhone() {
		blurTypingElement();
		isInboxOpen = false;
		isShowingChannelListOnPhone = true;
		chosenInboxEntryID = undefined;
		revealedInboxEntryID = undefined;
		pendingEmptyInboxToast = false;
		channelListSwipe.reset();
		rememberMessengerPlace({ kind: 'channel-list' });
		forgetRequestedChannel();
	}

	function forgetRequestedChannel() {
		const url = withoutLinkedMessage(new URL(location.href));
		url.searchParams.delete('channel');
		replaceState(url, {});
	}

	export function returnPlace(): ReturnPlace {
		return { isInboxOpen, chosenInboxEntryID, isShowingChannelListOnPhone };
	}

	export function returnTo(place: ReturnPlace) {
		isInboxOpen = place.isInboxOpen;
		chosenInboxEntryID = place.chosenInboxEntryID;
		revealedInboxEntryID = undefined;
		isShowingChannelListOnPhone = place.isShowingChannelListOnPhone;
	}

	function chooseChannel(channelID: string) {
		isInboxOpen = false;
		isShowingChannelListOnPhone = false;
		chosenInboxEntryID = undefined;
		revealedInboxEntryID = undefined;
		pendingEmptyInboxToast = false;
		channelListSwipe.reset();
		selectChannel(channelID);
		if (!isAgentDirectMessageID(channelID)) rememberMessengerPlace({ kind: 'channel', channelID });
	}

	let inboxRevealSequence = 0;

	async function chooseInboxEntry(entry: InboxEntry) {
		const sequence = ++inboxRevealSequence;
		chosenInboxEntryID = entry.id;
		revealedInboxEntryID = entry.id;
		if (isSinglePane) {
			isInboxOpen = false;
			isShowingChannelListOnPhone = false;
			rememberMessengerPlace({ kind: 'channel', channelID: entry.conversationID });
		} else {
			rememberMessengerPlace({ kind: 'inbox', entryID: entry.id });
		}
		const wasUnreadRoot = entry.isUnread && !entry.threadRootId;
		const writing = inbox.markRead(entry);
		if (
			wasUnreadRoot &&
			!inbox.visibleEntries.some(
				(candidate) => candidate.isUnread && candidate.conversationID === entry.conversationID && !candidate.threadRootId
			)
		) {
			showConversationRead(entry.conversationID, writing);
		}
		writing.then(
			() => {
				if (wasUnreadRoot) void conversationList.readChanged([entry.conversationID]);
			},
			(failure: unknown) => console.warn('the messenger did not record this thread as read', failure)
		);
		if (activeID !== entry.conversationID) selectChannel(entry.conversationID);
		if (conversations.some((conversation) => conversation.id === entry.conversationID && conversation.isHidden === true)) {
			bringBackHiddenConversation(entry.conversationID);
		}
		revealsUnderway += 1;
		try {
			await tick();
			if (sequence !== inboxRevealSequence) return;
			await channelView?.revealMessage(entry.id, inboxThreadRootOf(entry, conversationOf(entry.conversationID), !isSinglePane));
		} finally {
			revealsUnderway -= 1;
		}
	}

	async function leaveInboxForChosenPlace() {
		const entry = chosenInboxEntry;
		if (!entry) return;
		isInboxOpen = false;
		isShowingChannelListOnPhone = false;
		chosenInboxEntryID = undefined;
		revealedInboxEntryID = undefined;
		rememberMessengerPlace({ kind: 'channel', channelID: entry.conversationID });
		await tick();
		await channelView?.revealMessage(entry.id, inboxThreadRootOf(entry, conversationOf(entry.conversationID), true));
	}

	function conversationOf(conversationID: string): ChannelSummary | undefined {
		return conversations.find((conversation) => conversation.id === conversationID);
	}

	async function revealSearchMatch(match: ConversationSearchMatch): Promise<boolean> {
		const isRevealed = (await channelView?.revealMessage(match.id, match.threadRootId)) ?? false;
		if (isRevealed && isMobile.current) isSearchOpen = false;
		return isRevealed;
	}
	let cacheGeneration = $state(0);
	let isNewDirectMessageOpen = $state(false);
	let isNewChannelOpen = $state(false);
	let isBrowseChannelsOpen = $state(false);
	let isChannelDetailsOpen = $state(false);
	let isExportOpen = $state(false);
	let exportingConversation = $state<ChannelSummary | null>(null);

	function exportConversation(conversation: ChannelSummary) {
		exportingConversation = conversation;
		isExportOpen = true;
	}
	let isLeaveOpen = $state(false);
	let leavingChannel = $state<ChannelSummary | null>(null);

	function leaveChannel(channel: ChannelSummary) {
		leavingChannel = channel;
		isLeaveOpen = true;
	}
	let isArchiveOpen = $state(false);
	let archivingChannel = $state<ChannelSummary | null>(null);

	function archiveChannel(channel: ChannelSummary) {
		archivingChannel = channel;
		isArchiveOpen = true;
	}
	let isRenameOpen = $state(false);
	let renamingChannel = $state<ChannelSummary | null>(null);

	function renameChannel(channel: ChannelSummary) {
		renamingChannel = channel;
		isRenameOpen = true;
	}
	let areChannelMembersExpanded = $state(false);
	const canManageChannels = servesCompanies();
	let isChannelSheetOpen = $state(false);
	function setChannelSheetOpen(isOpen: boolean): void {
		if (isOpen) blurTypingElement();
		isChannelSheetOpen = isOpen;
	}
	const channelListSwipe = new ChannelListSwipe();
	const threadSwipe = new ThreadSwipeBack();
	let people = $state<Person[]>([]);
	let isLoadingPeople = $state(false);
	let hasPeopleFailure = $state(false);
	let peopleReadSequence = 0;
	let syncedIdentityRevision = -1;
	const channelOrder = new ChannelOrderState();
	let profilePerson = $state<MentionPerson | undefined>(undefined);
	let isPersonProfileOpen = $state(false);

	function messagePerson(person: MentionPerson) {
		isPersonProfileOpen = false;
		void startDirectMessage({ id: person.externalID, name: person.name });
	}

	function showPersonProfile(person: MentionPerson) {
		profilePerson = person;
		isPersonProfileOpen = true;
	}

	setContext<PersonProfileActions>(personProfileContext, {
		show: showPersonProfile,
		message: messagePerson
	});

	const isMediumSheetCollapsed = $derived(
		!isSinglePane && isInboxOpen && messengerWidth > 0 && messengerWidth < threePaneContainerWidth
	);
	const hiddenWhenCollapsedClass = $derived(
		isInboxOpen
			? '@max-[960px]/messenger:hidden remembered-empty-inbox:@min-[640px]/messenger:flex'
			: '@max-[640px]/messenger:hidden'
	);
	const hiddenBesideChannelListClass = $derived(
		isInboxOpen
			? '@min-[960px]/messenger:hidden remembered-empty-inbox:@min-[640px]/messenger:hidden'
			: '@min-[640px]/messenger:hidden'
	);
	let isThreadOpen = $state(false);
	const isThreadOpenOnPhone = $derived(isSinglePane && isThreadOpen);
	const isChannelCoveredByInbox = $derived(isInboxOpen && (isSinglePane || chosenInboxEntryID === undefined));
	const isChannelCovered = $derived(isChannelCoveredByInbox || (isSinglePane && isShowingChannelListOnPhone));
	const isFullScreenListVisibleOnPhone = $derived(
		isSinglePane && (isShowingChannelListOnPhone || channelListSwipe.isRevealingList)
	);

	$effect(() => {
		if (isMediumSheetCollapsed) return;
		isChannelSheetOpen = false;
	});

	$effect(() => {
		if (!isSinglePane && isShowingChannelListOnPhone) {
			isShowingChannelListOnPhone = false;
			if (activeID === undefined && hasLoadedConversations) selectInitialChannel(isConversationListSettled);
		}
	});

	$effect(() => {
		if (!isInboxOpen || !inbox.hasLoaded) return;
		if (inbox.visibleEntries.length === 0) {
			isInboxOpen = false;
			chosenInboxEntryID = undefined;
			revealedInboxEntryID = undefined;
			if (isSinglePane) {
				isShowingChannelListOnPhone = true;
				rememberMessengerPlace({ kind: 'channel-list' });
			}
			if (pendingEmptyInboxToast) {
				pendingEmptyInboxToast = false;
				toast.info(inboxText.emptyToast);
			}
			return;
		}
		pendingEmptyInboxToast = false;
		if (isSinglePane || !hasLoadedConversations) return;
		if (
			chosenInboxEntryID !== undefined &&
			revealedInboxEntryID === chosenInboxEntryID &&
			inbox.visibleEntries.some((entry) => entry.id === chosenInboxEntryID)
		) return;
		const preferred = chosenInboxEntryID
			? inbox.visibleEntries.find((entry) => entry.id === chosenInboxEntryID)
			: undefined;
		const next = preferred ?? previewableEntryOf(inbox.shown) ?? previewableEntryOf(inbox.visibleEntries);
		if (next) void chooseInboxEntry(next);
	});

	function selectChannelFromSheet(channelID: string) {
		isChannelSheetOpen = false;
		chooseChannel(channelID);
	}

	function openNewDirectMessageFromSheet() {
		isChannelSheetOpen = false;
		openNewDirectMessage();
	}

	function openNewChannel() {
		isChannelSheetOpen = false;
		isNewChannelOpen = true;
	}

	function openBrowseChannels() {
		isChannelSheetOpen = false;
		isBrowseChannelsOpen = true;
	}

	function openChannelMembers() {
		areChannelMembersExpanded = true;
		isChannelDetailsOpen = true;
	}

	function openChannelDetails() {
		areChannelMembersExpanded = false;
		isChannelDetailsOpen = true;
	}

	function loadCircleChannels(): void {
		circleChannels.load().catch((failure: unknown) => console.warn('the channels circles keep were not read', failure));
	}

	function readWholeConversationList(): Promise<void> {
		loadCircleChannels();
		return conversationList.readWhole();
	}

	$effect(() => {
		if (wasCompanyComputerOffline && !isCompanyComputerOffline) untrack(() => (reconnectGeneration += 1));
		wasCompanyComputerOffline = isCompanyComputerOffline;
	});

	$effect(() => {
		if (!hasLoadedConversations) return;
		const isSettled = isConversationListSettled;
		if (activeID !== undefined && (conversationList.has(activeID) || !isSettled)) return;
		untrack(() => selectInitialChannel(isSettled));
	});

	function reconnect() {
		void readWholeConversationList();
		void reloadInbox('load');
	}

	function leftChannel(channelID: string) {
		conversationList.change(channelID, leftConversation);
		if (activeID !== channelID) return;
		const next = groupChannels[0] ?? conversations[0];
		if (next) chooseChannel(next.id);
		else if (isSinglePane) showChannelListOnPhone();
	}

	async function showChannel(channelID: string) {
		await conversationList.readChanged([channelID]);
		chooseChannel(channelID);
	}

	function selectInitialChannel(isListSettled = true) {
		if (isDestroyed) return;
		const url = new URL(location.href);
		if (isSinglePane && isShowingChannelListOnPhone && !url.searchParams.has('channel')) return;
		const initial = initialChannelOf({
			url,
			conversations,
			lastChannelID: initialPlace.rememberedChannelID ?? loadLastChannelID(),
			firstChannel: groupChannels[0],
			isListSettled
		});
		if (initial.kind === 'awaited' || !initial.conversation) return;
		selectChannel(initial.conversation.id);
		if (initial.kind === 'requested') {
			isInboxOpen = false;
			isShowingChannelListOnPhone = false;
			if (!isAgentDirectMessageID(initial.conversation.id)) {
				rememberMessengerPlace({ kind: 'channel', channelID: initial.conversation.id });
			}
			if (initial.conversation.isHidden === true) bringBackHiddenConversation(initial.conversation.id);
			void revealLinkedMessage(initial.linkedMessageID);
		}
	}

	afterNavigate((navigation) => {
		const requested = navigation.to?.url;
		const requestedID = requested?.searchParams.get('channel');
		if (!requested || !requestedID) return;
		isInboxOpen = false;
		isShowingChannelListOnPhone = false;
		chosenInboxEntryID = undefined;
		revealedInboxEntryID = undefined;
		if (!isAgentDirectMessageID(requestedID)) rememberMessengerPlace({ kind: 'channel', channelID: requestedID });
		if (!hasLoadedConversations) return;
		void openRequestedChannel(requestedID, linkedMessageIDOf(requested));
	});

	async function openRequestedChannel(channelID: string, linkedMessageID: string | undefined) {
		if (channelID === activeID) selectChannel(channelID);
		else await showChannel(channelID);
		if (conversationOf(channelID)?.isHidden === true) bringBackHiddenConversation(channelID);
		await revealLinkedMessage(linkedMessageID);
	}

	async function revealLinkedMessage(messageID: string | undefined) {
		if (!messageID) return;
		revealsUnderway += 1;
		try {
			await tick();
			await channelView?.revealMessageInItsThread(messageID);
		} finally {
			revealsUnderway -= 1;
		}
	}

	$effect(() => {
		const revision = buzzIdentity.revision;
		if (!buzzIdentity.secretHex || syncedIdentityRevision === revision) return;
		syncedIdentityRevision = revision;
		syncMattermostToBuzz(buzzIdentity.secretHex, () => buzzIdentity.revision === revision)
			.then(() => { if (buzzIdentity.revision === revision) return readWholeConversationList(); })
			.catch(() => {});
	});

	async function openNewDirectMessage() {
		isNewDirectMessageOpen = true;
		const sequence = ++peopleReadSequence;
		isLoadingPeople = true;
		hasPeopleFailure = false;
		try {
			const scope = await messengerCacheScope();
			const next = await fetchPeople();
			await requireCurrentMessengerScope(scope);
			if (sequence !== peopleReadSequence) return;
			people = next;
		} catch (failure) {
			if (sequence === peopleReadSequence) {
				people = [];
				hasPeopleFailure = true;
				console.warn('the people to message were not read', failure);
			}
		} finally {
			if (sequence === peopleReadSequence) isLoadingPeople = false;
		}
	}

	async function startDirectMessage(person: Person) {
		isNewDirectMessageOpen = false;
		try {
			const channelID = await ensureDirectMessage(person.id);
			if (!channelID) return;
			await showChannel(channelID);
		} catch {
			return;
		}
	}

	async function startAgentConversation() {
		isNewDirectMessageOpen = false;
		try {
			const channelID = await ensureAgentConversation();
			await showChannel(channelID);
		} catch {
			toast.error(text.unavailableTitle);
		}
	}

	const groupChannels = $derived(
		orderChannels(
			conversations.filter((conversation) => conversation.kind === 'group'),
			channelOrder.channelOrder
		)
	);
	const directMessages = $derived(
		orderDirectMessages(
			spokenDirectMessages(
				withoutBlockedPartners(shownConversations(conversations), blockedMembers.memberIDs).filter((conversation) => conversation.kind === 'dm' && !isAgentDirectMessage(conversation)),
				activeID
			),
			channelOrder.pinnedChannels
		)
	);

	async function hideDirectMessage(conversation: ChannelSummary) {
		try {
			await hideDirectChannel(conversation.id);
		} catch (failure) {
			toast.error(userFacingFailure('the conversation was not hidden', failure, { failed: text.hideConversationFailed }));
			return;
		}
		conversationList.change(conversation.id, hiddenConversation(true));
		void reloadInbox('refresh');
		toast.success(text.conversationHidden);
		if (activeID !== conversation.id) return;
		const next = groupChannels[0] ?? directMessages[0];
		if (next) chooseChannel(next.id);
		else if (isSinglePane) showChannelListOnPhone();
	}

	const activeConversation = $derived(
		conversations.find((conversation) => conversation.id === activeID)
	);
	const chosenInboxEntry = $derived(isInboxOpen ? inbox.visibleEntries.find((entry) => entry.id === chosenInboxEntryID) : undefined);
	const chosenInboxPlace = $derived(chosenInboxEntry && inboxPlaceOf(chosenInboxEntry, conversationOf(chosenInboxEntry.conversationID)));

	function platformLabel(platform: string): string {
		return platform.charAt(0).toUpperCase() + platform.slice(1);
	}

	const openOnPlatform = $derived.by(() => {
		if (!activeConversation?.webURL || !activeConversation.platform) return null;
		return {
			url: activeConversation.webURL,
			label: text.openInPlatform.replace('{platform}', platformLabel(activeConversation.platform))
		};
	});

	$effect(() => {
		breadcrumbMeta.value = isSinglePane && isShowingChannelListOnPhone ? '' : isInboxOpen ? inboxText.inbox : (activeConversation?.name ?? '');
		return () => {
			breadcrumbMeta.value = '';
		};
	});

	async function switchMuted(conversationID: string) {
		const wasMuted = muted.has(conversationID);
		const next = new Set(muted);
		if (wasMuted) next.delete(conversationID);
		else next.add(conversationID);
		muted = next;
		try {
			if (wasMuted) await unmuteConversation(conversationID);
			else await muteConversation(conversationID);
			if (isSupabaseConfigured()) void inbox.load();
		} catch (error) {
			const restored = new Set(muted);
			if (wasMuted) restored.add(conversationID);
			else restored.delete(conversationID);
			muted = restored;
			toast.error(userFacingFailure('the mute setting did not change', error, { failed: text.muteFailed }));
		}
	}

	function bringBackHiddenConversation(conversationID: string): void {
		revealDirectChannel(conversationID)
			.then(() => conversationList.change(conversationID, hiddenConversation(false)))
			.catch((failure: unknown) => console.warn('a hidden conversation did not come back', failure));
	}

	function followArrival(event: CompanyEvent): void {
		if (event.kind !== messageArrivedEventKind || !event.conversationID) return;
		if (conversationList.isNotMine(event.conversationID)) return;
		const answered = hiddenConversationAnsweredBy(conversations, event);
		if (answered) {
			bringBackHiddenConversation(answered.id);
			return;
		}
		prefetchArrivedConversation(event, activeID);
		void reloadInbox('refresh');
	}

	$effect(() => {
		if (!isSupabaseConfigured()) return;
		followBuzzArrivals(buzzIdentity.secretHex, conversations.map((conversation) => conversation.id));
	});

	let stopListeningForArrivals = () => {};
	let stopFollowingConversationList = () => {};
	let stopFollowingCacheScope = () => {};

	countUnreadFromOpenMessenger({
		inboxEntries: () => (inbox.hasLoaded ? inbox.visibleEntries : undefined),
		mutedIDs: () => muted
	});

	const { readThrough, showConversationRead } = createConversationReading((conversationID, threadRootID, writing) =>
		inbox.showReadThrough(conversationID, threadRootID, writing)
	);

	$effect(() => {
		holdBackNotificationsFor(isChannelCovered ? undefined : activeID).catch((failure: unknown) =>
			console.warn('the shell is not holding back this conversation', failure)
		);
	});

	onDestroy(() => {
		isDestroyed = true;
		channelListSwipe.destroy();
		peopleReadSequence += 1;
		stopFollowingConversationList();
		stopListeningForArrivals();
		stopBuzzArrivals();
		stopFollowingCacheScope();
		holdBackNotificationsFor(undefined).catch((failure: unknown) =>
			console.warn('the shell is still holding back a closed conversation', failure)
		);
	});

	onMount(keepCentralBuzzIdentity);
	onMount(blockedMembers.load);
	onMount(async () => {
		stopFollowingConversationList = conversationList.follow();
		loadCircleChannels();
		stopFollowingCacheScope = onMessengerCacheReset(() => {
			cacheGeneration += 1;
			peopleReadSequence += 1;
			isLoadingPeople = false;
			hasPeopleFailure = false;
			people = [];
			activeID = undefined;
			muted = new Set();
			channelOrder.reset();
			profilePerson = undefined;
			isPersonProfileOpen = false;
			isNewDirectMessageOpen = false;
			isBrowseChannelsOpen = false;
			isNewChannelOpen = false;
			inbox.reset();
			forgetRememberedMessengerPlace();
			chosenInboxEntryID = undefined;
			revealedInboxEntryID = undefined;
			isShowingChannelListOnPhone = isSinglePane;
			isInboxOpen = !isSinglePane && servesCompanies() && !remembersEmptyInbox();
			mutedReady = loadMutedFor(cacheGeneration);
			void reloadInbox('load', cacheGeneration);
			void channelOrder.load();
		});
		if (isSupabaseConfigured()) stopListeningForArrivals = onCompanyEvent(followArrival);

		const mountedGeneration = cacheGeneration;
		const remembered = await adoptRememberedMessengerScope();
		if (isDestroyed || mountedGeneration !== cacheGeneration) return;
		if (isSupabaseConfigured()) {
			if (remembered) inbox.showCached(remembered, readCachedInbox(remembered));
			mutedReady = loadMutedFor(mountedGeneration);
			void reloadInbox('load', mountedGeneration);
		}
		if (remembered) channelOrder.showCached(remembered);
		const scope = await messengerCacheScope().catch((failure: unknown) => {
			console.warn('the messenger did not learn whose it is', failure);
			return null;
		});
		if (!scope || isDestroyed || mountedGeneration !== cacheGeneration) return;
		heldMessages.restore(scope.key);
		void channelOrder.load();
	});
</script>

<svelte:head>
	<title>{text.messenger}</title>
</svelte:head>


{#snippet channelListTrigger()}
	{#if isSinglePane}
		<Button variant="ghost" size="icon-sm" class="shrink-0" aria-label={text.openChannelList} onclick={showChannelListOnPhone}>
			<ChevronLeftIcon />
		</Button>
	{:else if isMediumSheetCollapsed || isWidthUnknown}
		<Sheet.Trigger>
			{#snippet child({ props })}
				<Button {...props} variant="ghost" size="icon-sm" class={cn('shrink-0', isWidthUnknown && hiddenBesideChannelListClass)} aria-label={text.openChannelList}>
					<MenuIcon />
				</Button>
			{/snippet}
		</Sheet.Trigger>
	{/if}
{/snippet}

<Sheet.Root bind:open={() => isChannelSheetOpen, setChannelSheetOpen}>
	<SideSheet title={text.channelListTitle} description={text.channelListDescription} overlayProps={{ class: 'bg-black/40 backdrop-blur-none' }}>
		<MessengerChannelList
			isLoading={isLoadingConversations && !hasLoadedConversations}
			{activeID}
			inbox={inboxEntry}
			{directMessages}
			{groupChannels}
			{muted}
			{switchMuted}
			{exportConversation}
			{leaveChannel}
			{archiveChannel}
			{renameChannel}
			hideDirectMessage={canManageChannels ? hideDirectMessage : undefined}
			reportPartner={(conversation) => partnerReport.open(partnerReportTargetOf(conversation))}
			blockPartner={(conversation) => blockConfirmation.ask(blockablePartnerOf(conversation))}
			openNewDirectMessage={openNewDirectMessageFromSheet}
			openNewChannel={canManageChannels ? openNewChannel : undefined}
			openBrowseChannels={canManageChannels ? openBrowseChannels : undefined}
			{openOnPlatform}
			{channelOrder}
			selectChannel={selectChannelFromSheet}
			sidebarWidth="100%"
		/>
	</SideSheet>

	<div bind:clientWidth={messengerWidth} class="@container/messenger flex min-h-0 w-full flex-1 flex-col">
		{#if isCompanyComputerOffline}
			<MessengerOfflineBanner
				isShowingSavedConversations={hasLoadedConversations}
				isReconnecting={conversationList.isReadingWhole}
				{reconnect}
			/>
		{/if}
		<div bind:this={channelListSwipe.containerElement} class="relative flex min-h-0 w-full flex-1 flex-row overflow-hidden">
			<div
				data-messenger-channel-list
				class={cn(
					'flex min-h-0 flex-col',
					isSinglePane
						? isFullScreenListVisibleOnPhone
							? channelListSwipe.isRevealingList
								? 'absolute inset-0 z-0 w-full'
								: 'w-full'
							: 'hidden'
						: isMediumSheetCollapsed
							? 'hidden'
							: 'shrink-0 border-r',
					!isSinglePane && isWidthUnknown && hiddenWhenCollapsedClass
				)}
				style={isSinglePane ? channelListSwipe.listStyle : undefined}
			>
				<MessengerChannelList
					class={isSinglePane ? 'w-full' : undefined}
					isLoading={isLoadingConversations && !hasLoadedConversations}
					activeID={isSinglePane ? undefined : activeID}
					inbox={inboxEntry}
					{directMessages}
					{groupChannels}
					{muted}
					{switchMuted}
					{exportConversation}
					{leaveChannel}
					{archiveChannel}
					{renameChannel}
					hideDirectMessage={canManageChannels ? hideDirectMessage : undefined}
					reportPartner={(conversation) => partnerReport.open(partnerReportTargetOf(conversation))}
					blockPartner={(conversation) => blockConfirmation.ask(blockablePartnerOf(conversation))}
					{openNewDirectMessage}
					openNewChannel={canManageChannels ? openNewChannel : undefined}
					openBrowseChannels={canManageChannels ? openBrowseChannels : undefined}
					openOnPlatform={isSinglePane ? null : openOnPlatform}
					{channelOrder}
					selectChannel={chooseChannel}
					sidebarWidth={isSinglePane ? '100%' : '16rem'}
					isFullScreen={isSinglePane}
				/>
			</div>
			{#if isInboxOpen}
				<div
					class={[
						'remembered-empty-inbox:hidden flex min-h-0 w-full shrink-0 flex-col @[640px]/messenger:w-72 @[640px]/messenger:border-r @[720px]/messenger:w-80',
						isSinglePane && channelListSwipe.isRevealingList && 'relative z-10 bg-background'
					]}
					style={isSinglePane ? channelListSwipe.foregroundStyle : undefined}
					use:followFingerSwipe={channelListSwipe.swipeOptions({ leave: showChannelListOnPhone, disabled: !isSinglePane })}
				>
					<MessengerInbox
						class="min-h-0 flex-1"
						{inbox}
						{conversations}
						{isLoadingConversations}
						isOfflineNoticeShown={isCompanyComputerOffline}
						chosenID={chosenInboxEntryID}
						choose={openInboxEntry}
						openChannel={chooseChannel}
					>
						{#snippet leading()}{@render channelListTrigger()}{/snippet}
					</MessengerInbox>
				</div>
			{/if}
			{#if isInboxOpen && chosenInboxEntryID === undefined}
				<div class="remembered-empty-inbox:hidden hidden min-h-0 min-w-0 flex-1 @[640px]/messenger:block">
					<div class="h-12 border-b sm:h-14"></div>
				</div>
			{/if}
			<div
				class={[
					'flex min-h-0 min-w-0 flex-1 flex-col',
					!isSinglePane && 'remembered-empty-inbox:flex',
					isSinglePane && channelListSwipe.isRevealingList && 'relative z-10 bg-background',
					isChannelCovered && 'hidden'
				]}
				style={isSinglePane && !isInboxOpen ? channelListSwipe.foregroundStyle : undefined}
				use:followFingerSwipe={channelListSwipe.swipeOptions({ leave: showChannelListOnPhone, disabled: !isSinglePane || isThreadOpen })}
			>
				<PageBar>
					<header class="flex h-12 shrink-0 items-center gap-2 border-b px-2 sm:h-14 sm:pl-4 sm:pr-3">
						{#if chosenInboxPlace}
							{#if isSinglePane}{@render channelListTrigger()}{/if}
							<MessengerInboxPlaceLink place={chosenInboxPlace} go={leaveInboxForChosenPlace} />
						{:else if isThreadOpenOnPhone && activeConversation}
							<div class="relative flex min-w-0 flex-1 items-center self-stretch overflow-hidden">
								{#if threadSwipe.isRevealingConversation}
									<div class="flex min-w-0 items-center gap-2" style={threadSwipe.conversationStyle}>
										{@render channelListTrigger()}
										<MessengerConversationTitle conversation={activeConversation} {showPersonProfile} />
									</div>
								{/if}
								<div
									class={['flex min-w-0 items-center gap-2', threadSwipe.isRevealingConversation && 'bg-background absolute inset-0']}
									style={threadSwipe.crumbsStyle}
								>
									<MessengerThreadCrumbs conversationName={activeConversation.name} isGroup={activeConversation.kind !== 'dm'} back={leaveOpenedThreadThroughHistory} />
								</div>
							</div>
						{:else}
							{@render channelListTrigger()}
							{#if isConversationAwaited}
								<Skeleton aria-hidden="true" class="h-4 w-28" />
							{:else}
								<MessengerConversationTitle conversation={activeConversation} {showPersonProfile} />
							{/if}
						{/if}
						{#if activeConversation}
							<Button
								variant={isSearchOpen ? 'secondary' : 'ghost'}
								size="icon-sm"
								class="ml-auto shrink-0"
								aria-label={text.conversationSearch}
								aria-pressed={isSearchOpen}
								onclick={() => (isSearchOpen = !isSearchOpen)}
							>
								<SearchIcon />
							</Button>
						{/if}
						{#if activeConversation?.kind === 'group' && activeConversation.members}
							<MessengerChannelHeaderActions
								memberCount={activeConversation.members.length}
								openMembers={openChannelMembers}
								openDetails={openChannelDetails}
							/>
						{/if}
					</header>
				</PageBar>
				{#if !hasLoadedConversations && isCompanyComputerOffline}
					<div class="flex-1"></div>
				{:else if !hasLoadedConversations && hasConversationFailure}
					<PageScroll class="flex flex-col">
						<ChannelLoadFailure title={text.loadConversationsFailed} retry={readWholeConversationList} />
					</PageScroll>
				{:else}
				{#key `${cacheGeneration}:${reconnectGeneration}`}
					<Channel
						bind:this={channelView}
						bind:isThreadOpen
						{threadSwipe}
						channelId={activeID}
						isAwaitingChannel={isConversationAwaited}
						currentUserEmail={page.data.session?.authenticated ? page.data.session.email : ''}
						participants={mentionPeopleOf(activeConversation)}
						isGroup={activeConversation?.kind === 'group'}
						isOfflineNoticeShown={isCompanyComputerOffline}
						hearsEveryChange={isSupabaseConfigured()}
						showSenderNames={activeConversation?.kind === 'group'}
						canModerate={activeConversation?.myRole === 'owner' || activeConversation?.myRole === 'admin'}
						composerReplacement={blockedMembers.has(blockablePartnerOf(activeConversation)?.memberID) ? blockedBanner : undefined}
						isComposerOutsideOnPhone
						isDirectingPageComposer={!isChannelCovered}
						threadLayout={isInboxOpen || isMobile.current ? 'focus' : 'sheet'}
						onReadThrough={isChannelCovered || revealsUnderway > 0
							? undefined
							: (messageID, threadRootID, readChannelID) => {
									if (readChannelID !== undefined && readChannelID !== activeID) return;
									readThrough(activeID, messageID, threadRootID);
								}}
					/>
				{/key}
				{/if}
			</div>
			{#if isSearchOpen && activeID}
				{#key activeID}
					<MessengerConversationSearch
						channelID={activeID}
						choose={revealSearchMatch}
						close={() => (isSearchOpen = false)}
					/>
				{/key}
			{/if}
		</div>
	</div>
</Sheet.Root>

<MessengerConversationExportDialog bind:open={isExportOpen} conversation={exportingConversation} />

<MessengerLeaveChannelDialog
	bind:open={isLeaveOpen}
	channel={leavingChannel}
	onLeaving={leftChannel}
	onFailed={(channelID) => conversationList.readChanged([channelID])}
/>

<MessengerArchiveChannelDialog bind:open={isArchiveOpen} channel={archivingChannel} onArchived={leftChannel} />
<MessengerRenameChannelDialog
	bind:open={isRenameOpen}
	channel={renamingChannel}
	onRenamed={() => renamingChannel && conversationList.readChanged([renamingChannel.id])}
/>

<MessengerPersonProfile bind:open={isPersonProfileOpen} person={profilePerson} onMessage={messagePerson} />
<ReportDialog flow={partnerReport} />
<MessengerBlockMemberDialog bind:open={blockConfirmation.isOpen} partner={blockConfirmation.partner} />

{#snippet blockedBanner()}
	{@const partner = blockablePartnerOf(activeConversation)}
	{#if partner}<MessengerBlockedBanner {partner} />{/if}
{/snippet}

{#if activeConversation?.kind === 'group'}
	<MessengerChannelDetails
		bind:open={isChannelDetailsOpen}
		bind:membersExpanded={areChannelMembersExpanded}
		channel={activeConversation}
		onMembersChanged={() => conversationList.readChanged([activeConversation.id])}
		openExport={() => ((isChannelDetailsOpen = false), exportConversation(activeConversation))}
		openLeave={() => ((isChannelDetailsOpen = false), leaveChannel(activeConversation))}
		openArchive={() => ((isChannelDetailsOpen = false), archiveChannel(activeConversation))}
	/>
{/if}
<MessengerNewChannelDialog bind:open={isNewChannelOpen} onCreated={showChannel} />
<MessengerBrowseChannelsDialog bind:open={isBrowseChannelsOpen} onJoined={showChannel} />

<Dialog.Root bind:open={isNewDirectMessageOpen}>
	<Dialog.Content class="sm:max-w-sm">
		<Dialog.Header>
			<Dialog.Title>{text.newDirectMessage}</Dialog.Title>
		</Dialog.Header>
		<div class="-mx-2 max-h-80 overflow-y-auto">
				<Button variant="ghost" class="w-full justify-start" onclick={startAgentConversation}>{text.openLabel}</Button>
				{#if hasPeopleFailure}
					<ChannelLoadFailure title={text.loadPeopleFailed} retry={openNewDirectMessage} />
				{/if}
				{#if isLoadingPeople && !people.length}
					<MessengerListSkeleton label={text.loadingPeople} kind="person" />
				{:else}
				{#each people as person (person.id)}
				<button
					type="button"
					class="hover:bg-muted/60 flex w-full items-center gap-3 rounded-md px-2 py-2 text-left"
					onclick={() => startDirectMessage(person)}
				>
					<PersonAvatar
						name={person.name}
						memberID={person.id}
						class="size-8"
					/>
					<span class="truncate text-sm font-medium">{displayPersonName(person.name)}</span>
				</button>
			{/each}
				{#if people.length === 0 && !hasPeopleFailure}
					<Empty.Root><Empty.Header><Empty.Title>{text.noPeople}</Empty.Title></Empty.Header></Empty.Root>
				{/if}
				{/if}
		</div>
	</Dialog.Content>
</Dialog.Root>
