<script lang="ts">
	import * as Empty from '$lib/components/ui/empty';
	import Channel from '$lib/components/channel/channel.svelte';
	import ChannelLoadingSkeleton from '$lib/components/channel/channel-loading-skeleton.svelte';
	import MessengerChannelList from './messenger-channel-list.svelte';
	import MessengerInbox from './messenger-inbox.svelte';
	import { MessengerInboxState } from './messenger-inbox-state.svelte';
	import { inboxPlaceOf, inboxThreadRootOf } from './messenger-inbox-place';
	import { linkedMessageIDOf, withoutLinkedMessage } from './messenger-linked-message';
	import { initialChannelOf } from './messenger-initial-channel';
	import MessengerInboxPlaceLink from './messenger-inbox-place-link.svelte';
	import MessengerOfflineBanner from './messenger-offline-banner.svelte';
	import MessengerThreadCrumbs from './messenger-thread-crumbs.svelte';
	import MessengerConversationTitle from './messenger-conversation-title.svelte';
	import { ThreadSwipeBack } from '$lib/components/channel/thread-swipe-back.svelte';
	import { leaveOpenedThreadThroughHistory } from '$lib/components/channel/thread-history';
	import { followFingerSwipe } from '$lib/components/follow-finger-swipe';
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
	import { muteConversation, mutedConversations, unmuteConversation } from '$lib/notifications/muted-conversations';
	import { toast } from 'svelte-sonner';
	import PersonAvatar from '$lib/components/person-avatar.svelte';
	import { displayPersonName } from '$lib/person-name.svelte';
	import { Button } from '$lib/components/ui/button/index.js';
	import * as Dialog from '$lib/components/ui/dialog/index.js';
	import * as Sheet from '$lib/components/ui/sheet/index.js';
	import { IsMobile } from '$lib/hooks/is-mobile.svelte';
	import PanelLeftIcon from '@lucide/svelte/icons/panel-left';
	import SearchIcon from '@lucide/svelte/icons/search';
	import MessageCircleWarningIcon from '@lucide/svelte/icons/message-circle-warning';
	import RefreshCwIcon from '@lucide/svelte/icons/refresh-cw';
	import UsersRoundIcon from '@lucide/svelte/icons/users-round';
	import { channelText } from '$lib/i18n/channel-text';
	import { mentionPeopleOf, type MentionPerson } from '$lib/messenger/mention-candidates';
	import { personProfileContext, type PersonProfileActions } from '$lib/messenger/person-profile';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import { messengerInboxText } from '$lib/i18n/messenger-inbox-text';
	import {
		ensureDirectMessage,
		ensureAgentConversation,
		fetchConversations,
		fetchPeople,
		type ChannelSummary,
		type Person
	} from '$lib/components/channel/channel-api';
	import { onDestroy, onMount, setContext, tick } from 'svelte';
	import { HostUnreachableError, onCompanyEvent } from '$lib/host-bridge';
	import type { CompanyEvent } from '$lib/company-event';
	import { isSupabaseConfigured } from '$lib/supabase';
	import { keepCentralBuzzIdentity } from '$lib/central-buzz-identity';
	import { hideDirectChannel, markReadThrough, revealDirectChannel } from '$lib/messenger/messenger-api';
	import { hiddenConversationAnsweredBy, shownConversations } from '$lib/messenger/hidden-direct-messages';
	import { createReadMarker } from '$lib/messenger/conversation-read-marker';
	import { page } from '$app/state';
	import { afterNavigate, replaceState } from '$app/navigation';
	import { buzzIdentity } from '$lib/stores/buzz-identity.svelte';
	import { breadcrumbMeta } from '$lib/stores/breadcrumb-meta.svelte';
	import { syncMattermostToBuzz } from '$lib/buzz-mm-sync';
	import { orderChannels, orderDirectMessages } from './channel-order';
	import { spokenDirectMessages } from '$lib/messenger/spoken-direct-messages';
	import { ChannelOrderState } from './channel-order-state.svelte';
	import { holdBackNotificationsFor } from '$lib/native-shell/open-conversation';
	import { adoptRememberedMessengerScope, isCurrentMessengerScope, messengerCacheScope, messengerCacheKey, onMessengerCacheReset, requireCurrentMessengerScope, type MessengerCacheScope } from '$lib/messenger/cache-scope';
	import { keepCachedConversations, readCachedConversations } from '$lib/messenger/conversation-list-cache';
	import { readCachedInbox } from '$lib/messenger/inbox-cache';
	import { heldMessages } from '$lib/components/channel/device-held-messages';
	import { followBuzzArrivals, stopBuzzArrivals } from '$lib/messenger/buzz-arrivals';
	import { isChannelChange } from '$lib/messenger/channel-change';
	import { messengerUnreadCount } from '$lib/messenger/unread-total';
	import { countUnreadFromOpenMessenger } from '$lib/messenger/unread-total.svelte';
	import { prefetchArrivedConversation } from '$lib/messenger/arrived-message-prefetch';

	const lastChannelKey = 'messenger-last-channel';

	function loadLastChannelID(): string | null {
		if (typeof localStorage === 'undefined') return null;
		const scope = messengerCacheKey();
		return scope ? localStorage.getItem(`${lastChannelKey}:${scope}`) : null;
	}

	function selectChannel(channelID: string) {
		activeID = channelID;
		const scope = messengerCacheKey();
		if (typeof localStorage !== 'undefined' && scope) localStorage.setItem(`${lastChannelKey}:${scope}`, channelID);
		const url = withoutLinkedMessage(new URL(location.href));
		url.searchParams.set('channel', channelID);
		replaceState(url, {});
	}

	const text = createPageText(channelText);
	const inboxText = createPageText(messengerInboxText);

	let conversations = $state<ChannelSummary[]>([]);
	let isLoadingConversations = $state(true);
	let hasLoadedConversations = $state(false);
	let hasConversationFailure = $state(false);
	let isCompanyComputerOffline = $state(false);
	let reconnectGeneration = $state(0);
	let conversationReadSequence = 0;
	let verifiedScope: MessengerCacheScope | null = null;
	let isDestroyed = false;
	let activeID = $state<string | undefined>(undefined);
	let isSearchOpen = $state(false);
	let channelView = $state<Channel | null>(null);

	let muted = $state<Set<string>>(new Set());
	let mutedReady: Promise<void> = Promise.resolve();
	const inbox = new MessengerInboxState();

	async function loadMutedFor(expectedGeneration: number): Promise<void> {
		if (!isSupabaseConfigured()) return;
		try {
			const scope = await messengerCacheScope();
			const held = await mutedConversations();
			await requireCurrentMessengerScope(scope);
			if (isDestroyed || expectedGeneration !== cacheGeneration) return;
			muted = held;
			inbox.setMuted(held);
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
	let isInboxOpen = $state(isSupabaseConfigured() && !page.url.searchParams.has('channel'));
	let chosenInboxEntryID = $state<string | undefined>(undefined);
	let pendingEmptyInboxToast = false;
	let revealsUnderway = $state(0);
	const isInboxEmpty = $derived(inbox.hasLoaded && inbox.visibleEntries.length === 0);
	const inboxUnread = $derived(messengerUnreadCount(conversations, inbox.visibleEntries, muted));
	const inboxEntry = $derived(
		isSupabaseConfigured()
			? { isActive: isInboxOpen, isEmpty: isInboxEmpty, unread: inboxUnread, open: openInbox }
			: undefined
	);

	function openInbox() {
		if (isInboxEmpty) {
			toast.info(inboxText.emptyToast);
			return;
		}
		isChannelSheetOpen = false;
		pendingEmptyInboxToast = !inbox.hasLoaded;
		isInboxOpen = true;
		if (!isSinglePane && hasLoadedConversations && inbox.visibleEntries.length > 0) {
			const current = chosenInboxEntryID ? inbox.visibleEntries.find((entry) => entry.id === chosenInboxEntryID) : undefined;
			const next = current ?? inbox.shown[0] ?? inbox.visibleEntries[0];
			if (next && next.id !== chosenInboxEntryID) void chooseInboxEntry(next);
		}
		void reloadInbox('refresh');
	}

	function chooseChannel(channelID: string) {
		isInboxOpen = false;
		chosenInboxEntryID = undefined;
		pendingEmptyInboxToast = false;
		selectChannel(channelID);
	}

	let inboxRevealSequence = 0;

	async function chooseInboxEntry(entry: InboxEntry) {
		const sequence = ++inboxRevealSequence;
		chosenInboxEntryID = entry.id;
		if (isSinglePane) isInboxOpen = false;
		const wasUnreadRoot = entry.isUnread && !entry.threadRootId;
		const markPromise = inbox.markRead(entry);
		if (
			wasUnreadRoot &&
			!inbox.visibleEntries.some(
				(candidate) => candidate.isUnread && candidate.conversationID === entry.conversationID && !candidate.threadRootId
			)
		) {
			markConversationUnreadCleared(entry.conversationID);
		}
		markPromise
			.then(() => {
				if (wasUnreadRoot) rereadConversationList();
			})
			.catch((failure: unknown) => {
				console.warn('the messenger did not record this thread as read', failure);
				if (wasUnreadRoot) rereadConversationList();
			});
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
		chosenInboxEntryID = undefined;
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
	const canManageChannels = isSupabaseConfigured();
	let isChannelSheetOpen = $state(false);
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

	const isMobile = new IsMobile();
	const singlePaneContainerWidth = 640;
	const threePaneContainerWidth = 960;
	let messengerWidth = $state(0);
	const isSinglePane = $derived(messengerWidth > 0 ? messengerWidth < singlePaneContainerWidth : isMobile.current);
	const isChannelSidebarCollapsed = $derived(
		isSinglePane || (isInboxOpen && messengerWidth > 0 && messengerWidth < threePaneContainerWidth)
	);
	let isThreadOpen = $state(false);
	const isThreadOpenOnPhone = $derived(isSinglePane && isThreadOpen);
	const isChannelCoveredByInbox = $derived(isInboxOpen && (isSinglePane || chosenInboxEntryID === undefined));

	$effect(() => {
		if (isChannelSidebarCollapsed) return;
		isChannelSheetOpen = false;
	});

	$effect(() => {
		if (!isInboxOpen || !inbox.hasLoaded) return;
		if (inbox.visibleEntries.length === 0) {
			isInboxOpen = false;
			chosenInboxEntryID = undefined;
			if (pendingEmptyInboxToast) {
				pendingEmptyInboxToast = false;
				toast.info(inboxText.emptyToast);
			}
			return;
		}
		pendingEmptyInboxToast = false;
		if (isSinglePane || !hasLoadedConversations) return;
		if (chosenInboxEntryID !== undefined && inbox.visibleEntries.some((entry) => entry.id === chosenInboxEntryID)) return;
		const newest = inbox.shown[0] ?? inbox.visibleEntries[0];
		if (newest) void chooseInboxEntry(newest);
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
		refreshConversations('the channel list did not refresh for the member list');
	}

	function openChannelDetails() {
		areChannelMembersExpanded = false;
		isChannelDetailsOpen = true;
		refreshConversations('the channel list did not refresh for the channel details');
	}

	function refreshConversations(why: string) {
		loadConversationList().catch((failure: unknown) => console.warn(why, failure));
	}

	function recordConversationFailure(failure: unknown) {
		isCompanyComputerOffline = failure instanceof HostUnreachableError;
		hasConversationFailure = !isCompanyComputerOffline;
	}

	function recordConversationsAnswered() {
		if (isCompanyComputerOffline) reconnectGeneration += 1;
		isCompanyComputerOffline = false;
	}

	function reconnect() {
		refreshConversations('the channel list did not refresh on reconnect');
		void reloadInbox('load');
	}

	async function leftChannel(channelID: string) {
		conversations = conversations.filter((conversation) => conversation.id !== channelID);
		if (activeID !== channelID) {
			refreshConversations('the channel list did not refresh after leaving');
			return;
		}
		const next = groupChannels[0] ?? conversations[0];
		if (next) selectChannel(next.id);
		refreshConversations('the channel list did not refresh after leaving');
	}

	async function showChannel(channelID: string) {
		try {
			await loadConversationList();
		} catch (failure) {
			console.warn('the channel list did not refresh', failure);
		}
		selectChannel(channelID);
	}

	async function loadConversationList() {
		if (isDestroyed) return;
		const sequence = ++conversationReadSequence;
		isLoadingConversations = true;
		hasConversationFailure = false;
		void circleChannels.load().catch((failure: unknown) =>
			console.warn('the channels circles keep were not read', failure)
		);
		try {
			const scope = await messengerCacheScope();
			const next = await fetchConversations();
			await requireCurrentMessengerScope(scope);
			if (sequence !== conversationReadSequence) return;
			verifiedScope = scope;
			conversations = next;
			hasLoadedConversations = true;
			recordConversationsAnswered();
			if (activeID === undefined) selectInitialChannel();
			keepCachedConversations(scope, conversations);
		} catch (failure) {
			if (sequence === conversationReadSequence) recordConversationFailure(failure);
			throw failure;
		} finally {
			if (sequence === conversationReadSequence) isLoadingConversations = false;
		}
	}

	function selectInitialChannel(isListSettled = true) {
		if (isDestroyed) return;
		const initial = initialChannelOf({
			url: page.url,
			conversations,
			lastChannelID: loadLastChannelID(),
			firstChannel: groupChannels[0],
			isListSettled
		});
		if (initial.kind === 'awaited' || !initial.conversation) return;
		selectChannel(initial.conversation.id);
		if (initial.kind !== 'requested') return;
		if (initial.conversation.isHidden === true) bringBackHiddenConversation(initial.conversation.id);
		void revealLinkedMessage(initial.linkedMessageID);
	}

	afterNavigate((navigation) => {
		const requested = navigation.to?.url;
		const requestedID = requested?.searchParams.get('channel');
		if (!requested || !requestedID) return;
		isInboxOpen = false;
		chosenInboxEntryID = undefined;
		if (activeID === undefined) return;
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
			.then(() => { if (buzzIdentity.revision === revision) return loadConversationList(); })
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
			await loadConversationList();
			selectChannel(channelID);
		} catch {
			return;
		}
	}

	async function startAgentConversation() {
		isNewDirectMessageOpen = false;
		try {
			const channelID = await ensureAgentConversation();
			await loadConversationList();
			selectChannel(channelID);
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
				shownConversations(conversations).filter((conversation) => conversation.kind === 'dm'),
				activeID
			),
			channelOrder.pinnedChannels
		)
	);

	async function hideDirectMessage(conversation: ChannelSummary) {
		try {
			await hideDirectChannel(conversation.id);
		} catch (failure) {
			toast.error(failure instanceof Error ? failure.message : text.hideConversationFailed);
			return;
		}
		conversations = conversations.map((candidate) =>
			candidate.id === conversation.id ? { ...candidate, isHidden: true } : candidate
		);
		void reloadInbox('refresh');
		toast.success(text.conversationHidden);
		if (activeID !== conversation.id) return;
		const next = groupChannels[0] ?? directMessages[0];
		if (next) selectChannel(next.id);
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
		breadcrumbMeta.value = isInboxOpen ? inboxText.inbox : (activeConversation?.name ?? '');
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
		inbox.setMuted(next);
		try {
			if (wasMuted) await unmuteConversation(conversationID);
			else await muteConversation(conversationID);
			if (isSupabaseConfigured()) void inbox.load();
		} catch (error) {
			const restored = new Set(muted);
			if (wasMuted) restored.add(conversationID);
			else restored.delete(conversationID);
			muted = restored;
			inbox.setMuted(restored);
			toast.error(error instanceof Error ? error.message : text.muteFailed);
		}
	}

	function bringBackHiddenConversation(conversationID: string): void {
		revealDirectChannel(conversationID)
			.then(() => loadConversationList())
			.catch((failure: unknown) => console.warn('a hidden conversation did not come back', failure));
	}

	const conversationsNotMine = new Set<string>();
	let isReadingList: Promise<void> | null = null;

	function readListOnChannelChange(): void {
		loadConversationList()
			.then(() => {
				if (activeID === undefined || conversations.some((conversation) => conversation.id === activeID)) return;
				const next = groupChannels[0] ?? conversations[0];
				if (next) selectChannel(next.id);
			})
			.catch((failure: unknown) => console.warn('the channel list did not refresh after a channel changed', failure));
	}

	function readListOnArrival(event: CompanyEvent): void {
		if (isChannelChange(event)) {
			if (event.conversationID) conversationsNotMine.delete(event.conversationID);
			readListOnChannelChange();
			return;
		}
		if (event.kind !== 'message.arrived' || !event.conversationID) return;
		const conversationID = event.conversationID;
		if (conversationsNotMine.has(conversationID)) return;
		const answered = hiddenConversationAnsweredBy(conversations, event);
		if (answered) {
			bringBackHiddenConversation(answered.id);
			return;
		}
		isReadingList ??= loadConversationList()
			.then(() => {
				if (!conversations.some((conversation) => conversation.id === conversationID)) {
					conversationsNotMine.add(conversationID);
				}
			})
			.catch(() => undefined)
			.finally(() => {
				isReadingList = null;
			});
		prefetchArrivedConversation(event, activeID);
		void reloadInbox('refresh');
	}

	$effect(() => {
		if (!isSupabaseConfigured()) return;
		followBuzzArrivals(buzzIdentity.secretHex, conversations.map((conversation) => conversation.id));
	});

	let stopListeningForArrivals = () => {};
	let stopFollowingCacheScope = () => {};

	countUnreadFromOpenMessenger({
		conversations: () => (hasLoadedConversations ? conversations : undefined),
		inboxEntries: () => (inbox.hasLoaded ? inbox.visibleEntries : undefined),
		mutedIDs: () => muted
	});

	const markRead = createReadMarker(markReadThrough);

	function keepCachedConversationList(): void {
		if (!verifiedScope || !isCurrentMessengerScope(verifiedScope)) return;
		keepCachedConversations(verifiedScope, conversations);
	}

	function markConversationUnreadCleared(conversationID: string): void {
		const target = conversations.find((conversation) => conversation.id === conversationID);
		if (!target) return;
		if (target.unread?.status === 'exact' && target.unread.value === 0) return;
		conversations = conversations.map((conversation) =>
			conversation.id === conversationID
				? { ...conversation, unread: { status: 'exact', value: 0 } }
				: conversation
		);
		keepCachedConversationList();
	}

	function readThrough(conversationID: string | undefined, messageID: string, threadRootID?: string): void {
		if (!conversationID || !isSupabaseConfigured()) return;
		if (!threadRootID) markConversationUnreadCleared(conversationID);
		markRead(conversationID, messageID, threadRootID)
			.then((isNewlyRead) => {
				if (!isNewlyRead) return;
				if (!threadRootID) markConversationUnreadCleared(conversationID);
				inbox.showReadThrough(conversationID, threadRootID);
			})
			.catch((failure: unknown) => {
				console.warn('the messenger did not record how far this conversation was read', failure);
				rereadConversationList();
			});
	}

	function markEveryConversationUnreadCleared(): void {
		conversations = conversations.map((conversation) => ({
			...conversation,
			unread: { status: 'exact', value: 0 }
		}));
		keepCachedConversationList();
		refreshConversations('the channel list did not refresh after marking everything read');
	}

	function rereadConversationList(): void {
		isReadingList ??= loadConversationList()
			.catch(() => undefined)
			.finally(() => {
				isReadingList = null;
			});
	}

	$effect(() => {
		holdBackNotificationsFor(activeID).catch((failure: unknown) =>
			console.warn('the shell is not holding back this conversation', failure)
		);
	});

	onDestroy(() => {
		isDestroyed = true;
		channelListSwipe.destroy();
		conversationReadSequence += 1;
		peopleReadSequence += 1;
		stopListeningForArrivals();
		stopBuzzArrivals();
		stopFollowingCacheScope();
		holdBackNotificationsFor(undefined).catch((failure: unknown) =>
			console.warn('the shell is still holding back a closed conversation', failure)
		);
	});

	onMount(keepCentralBuzzIdentity);
	onMount(async () => {
		stopFollowingCacheScope = onMessengerCacheReset(() => {
			cacheGeneration += 1;
			conversationReadSequence += 1;
			peopleReadSequence += 1;
			verifiedScope = null;
			hasLoadedConversations = false;
			hasConversationFailure = false;
			isCompanyComputerOffline = false;
			isLoadingPeople = false;
			hasPeopleFailure = false;
			conversations = [];
			people = [];
			activeID = undefined;
			muted = new Set();
			channelOrder.reset();
			profilePerson = undefined;
			isPersonProfileOpen = false;
			isNewDirectMessageOpen = false;
			isBrowseChannelsOpen = false;
			isNewChannelOpen = false;
			conversationsNotMine.clear();
			inbox.reset();
			chosenInboxEntryID = undefined;
			mutedReady = loadMutedFor(cacheGeneration);
			void reloadInbox('load', cacheGeneration);
			void channelOrder.load();
			void loadConversationList().then(() => selectInitialChannel()).catch(() => undefined);
		});
		if (isSupabaseConfigured()) stopListeningForArrivals = onCompanyEvent(readListOnArrival);

		const mountedGeneration = cacheGeneration;
		const remembered = await adoptRememberedMessengerScope();
		if (isDestroyed || mountedGeneration !== cacheGeneration) return;
		if (isSupabaseConfigured()) {
			if (remembered) inbox.showCached(remembered, readCachedInbox(remembered));
			mutedReady = loadMutedFor(mountedGeneration);
			void reloadInbox('load', mountedGeneration);
		}
		if (remembered) {
			verifiedScope = remembered;
			channelOrder.showCached(remembered);
		}
		const cached = remembered ? readCachedConversations(remembered) : [];
		if (cached.length > 0) {
			conversations = cached;
			hasLoadedConversations = true;
			selectInitialChannel(false);
		}
		let scope: MessengerCacheScope;
		try { scope = await messengerCacheScope(); } catch (failure) {
			if (isDestroyed || mountedGeneration !== cacheGeneration) return;
			recordConversationFailure(failure);
			isLoadingConversations = false;
			if (activeID === undefined) selectInitialChannel();
			return;
		}
		if (isDestroyed || mountedGeneration !== cacheGeneration) return;
		verifiedScope = scope;
		heldMessages.restore(scope.key);
		void channelOrder.load();
		try {
			await loadConversationList();
			if (!conversations.some((conversation) => conversation.id === activeID)) {
				selectInitialChannel();
			}
		} catch {
			if (activeID === undefined) selectInitialChannel();
			return;
		}
	});
</script>

<svelte:head>
	<title>{text.messenger}</title>
</svelte:head>


{#snippet channelListTrigger()}
	{#if isChannelSidebarCollapsed}
		<Sheet.Trigger>
			{#snippet child({ props })}
				<Button {...props} variant="ghost" size="icon-sm" class="shrink-0" aria-label={text.openChannelList}>
					<PanelLeftIcon />
				</Button>
			{/snippet}
		</Sheet.Trigger>
	{/if}
{/snippet}

<Sheet.Root bind:open={isChannelSheetOpen}>
	<Sheet.Content bind:ref={channelListSwipe.sheetElement} side="left" class="gap-0 bg-sidebar p-0 pt-[var(--app-safe-top)]" style={channelListSwipe.sheetStyle} overlayProps={{ style: channelListSwipe.overlayStyle, class: 'bg-black/40 backdrop-blur-none' }} showCloseButton={false}>
		<Sheet.Header class="sr-only">
			<Sheet.Title>{text.channelListTitle}</Sheet.Title>
			<Sheet.Description>{text.channelListDescription}</Sheet.Description>
		</Sheet.Header>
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
			openNewDirectMessage={openNewDirectMessageFromSheet}
			openNewChannel={canManageChannels ? openNewChannel : undefined}
			openBrowseChannels={canManageChannels ? openBrowseChannels : undefined}
			{openOnPlatform}
			{channelOrder}
			selectChannel={selectChannelFromSheet}
			sidebarWidth="100%"
		/>
	</Sheet.Content>

	<div bind:clientWidth={messengerWidth} class="@container/messenger flex min-h-0 w-full flex-1 flex-col">
		{#if isCompanyComputerOffline}
			<MessengerOfflineBanner
				isShowingSavedConversations={hasLoadedConversations}
				isReconnecting={isLoadingConversations}
				{reconnect}
			/>
		{/if}
		<div class="flex min-h-0 w-full flex-1 flex-row overflow-hidden">
			<MessengerChannelList
				class={isChannelSidebarCollapsed ? 'hidden' : 'border-r'}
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
				{openNewDirectMessage}
				openNewChannel={canManageChannels ? openNewChannel : undefined}
				openBrowseChannels={canManageChannels ? openBrowseChannels : undefined}
				{openOnPlatform}
				{channelOrder}
				selectChannel={chooseChannel}
			/>
			{#if isInboxOpen}
				<div
					class={[
						'flex min-h-0 shrink-0 flex-col border-r',
						isSinglePane ? 'w-full border-r-0' : 'w-72 @[720px]/messenger:w-80'
					]}
					use:followFingerSwipe={channelListSwipe.swipeOptions({ open: () => (isChannelSheetOpen = true), close: () => (isChannelSheetOpen = false), disabled: !isChannelSidebarCollapsed })}
				>
					<MessengerInbox
						class="min-h-0 flex-1"
						{inbox}
						{conversations}
						hasAnythingUnread={inboxUnread.value > 0}
						{hasLoadedConversations}
						isOfflineNoticeShown={isCompanyComputerOffline}
						chosenID={chosenInboxEntryID}
						choose={chooseInboxEntry}
						openChannel={chooseChannel}
						onAllRead={markEveryConversationUnreadCleared}
					>
						{#snippet leading()}{@render channelListTrigger()}{/snippet}
					</MessengerInbox>
				</div>
			{/if}
			{#if isInboxOpen && chosenInboxEntryID === undefined}
				<div class={['flex min-h-0 min-w-0 flex-1 flex-col', isSinglePane && 'hidden']}>
					{#if isCompanyComputerOffline}
						<div class="flex-1"></div>
					{:else}
						<ChannelLoadingSkeleton label={text.loadingConversations} />
					{/if}
				</div>
			{/if}
			<div
				class={['flex min-h-0 min-w-0 flex-1 flex-col', isInboxOpen && isSinglePane && 'hidden', isChannelCoveredByInbox && 'hidden']}
				use:followFingerSwipe={channelListSwipe.swipeOptions({ open: () => (isChannelSheetOpen = true), close: () => (isChannelSheetOpen = false), disabled: !isSinglePane || isThreadOpen })}
			>
				<header class="flex h-12 shrink-0 items-center gap-2 border-b px-2 sm:h-14 sm:pl-6 sm:pr-3">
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
						<MessengerConversationTitle conversation={activeConversation} {showPersonProfile} />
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
				{#if !hasLoadedConversations && isLoadingConversations}
					<ChannelLoadingSkeleton label={text.loadingConversations} />
				{:else if !hasLoadedConversations && isCompanyComputerOffline}
					<div class="flex-1"></div>
				{:else if !hasLoadedConversations && hasConversationFailure}
					<Empty.Root class="flex-1">
						<Empty.Header>
							<Empty.Media variant="icon"><MessageCircleWarningIcon /></Empty.Media>
							<Empty.Title role="alert">{text.loadConversationsFailed}</Empty.Title>
							<Empty.Description>{text.unavailableDescription}</Empty.Description>
						</Empty.Header>
						<Empty.Content>
							<Button variant="outline" size="sm" onclick={() => refreshConversations('the channel list did not refresh')}>
								<RefreshCwIcon data-icon="inline-start" />
								{text.retry}
							</Button>
						</Empty.Content>
					</Empty.Root>
				{:else}
				{#key `${cacheGeneration}:${reconnectGeneration}`}
					<Channel
						bind:this={channelView}
						bind:isThreadOpen
						{threadSwipe}
						channelId={activeID}
						currentUserEmail={page.data.session?.authenticated ? page.data.session.email : ''}
						currentUserImage={page.data.session?.authenticated ? page.data.session.image : ''}
						participants={mentionPeopleOf(activeConversation)}
						isGroup={activeConversation?.kind === 'group'}
						isOfflineNoticeShown={isCompanyComputerOffline}
						showSenderNames={activeConversation?.kind === 'group'}
						canModerate={activeConversation?.myRole === 'owner' || activeConversation?.myRole === 'admin'}
						isWithTheAgent={activeConversation?.isWithTheAgent === true}
						threadLayout={isInboxOpen || isMobile.current ? 'focus' : 'sheet'}
						onReadThrough={isChannelCoveredByInbox || revealsUnderway > 0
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

<MessengerLeaveChannelDialog bind:open={isLeaveOpen} channel={leavingChannel} onLeft={leftChannel} />

<MessengerArchiveChannelDialog bind:open={isArchiveOpen} channel={archivingChannel} onArchived={leftChannel} />
<MessengerRenameChannelDialog
	bind:open={isRenameOpen}
	channel={renamingChannel}
	onRenamed={() => refreshConversations('the channel list did not refresh after renaming a channel')}
/>

<MessengerPersonProfile bind:open={isPersonProfileOpen} person={profilePerson} onMessage={messagePerson} />

{#if activeConversation?.kind === 'group'}
	<MessengerChannelDetails
		bind:open={isChannelDetailsOpen}
		bind:membersExpanded={areChannelMembersExpanded}
		channel={activeConversation}
		onMembersChanged={() => refreshConversations('the channel list did not refresh after changing members')}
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
					<Empty.Root class="gap-4 p-6">
						<Empty.Header>
							<Empty.Media variant="icon"><UsersRoundIcon /></Empty.Media>
							<Empty.Title role="alert">{text.loadPeopleFailed}</Empty.Title>
							<Empty.Description>{text.unavailableDescription}</Empty.Description>
						</Empty.Header>
						<Empty.Content>
							<Button variant="outline" size="sm" onclick={openNewDirectMessage}>
								<RefreshCwIcon data-icon="inline-start" />
								{text.retry}
							</Button>
						</Empty.Content>
					</Empty.Root>
				{/if}
				{#if isLoadingPeople && !people.length}
					<MessengerListSkeleton label={text.loadingPeople} />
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
						image={person.avatarURL ?? ''}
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
