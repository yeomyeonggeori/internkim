<script lang="ts">
	import * as Bubble from '$lib/components/ui/bubble/index.js';
	import * as Empty from '$lib/components/ui/empty/index.js';
	import * as Marker from '$lib/components/ui/marker/index.js';
	import * as Message from '$lib/components/ui/message/index.js';
	import * as Sheet from '$lib/components/ui/sheet/index.js';
	import { Button } from '$lib/components/ui/button/index.js';
	import ConversationDock from './conversation-dock.svelte';
	import { createChannelTyping } from './channel-typing.svelte';
	import ChannelTextBubble from './channel-text-bubble.svelte';
	import ChannelComposer, { type OutgoingMessage } from './channel-composer.svelte';
	import ChannelLightbox, { type LightboxView } from './channel-lightbox.svelte';
	import ChannelVideoPlayer from './channel-video-player.svelte';
	import ChannelLinkedText from './channel-linked-text.svelte';
	import FailedMessageActions from './failed-message-actions.svelte';
	import ReportDialog from './report-dialog.svelte';
	import { ReportFlow } from './report-flow.svelte';
	import { IsMobile } from '$lib/hooks/is-mobile.svelte';
	import { pageComposer } from '$lib/components/page-composer.svelte';
	import { messageReportTargetOf } from './message-report-target';
	import { currentLocale } from '$lib/i18n/locale.svelte';
	import HeldMessageNotice from './held-message-notice.svelte';
	import ChoiceCard from './choice-card.svelte';
	import A2uiCard from './a2ui-card.svelte';
	import { cardSurfaceOf, type PressedButton } from './a2ui-card';
	import {
		choiceFooterOf,
		hasReplyFromWhomItAsks,
		isAskingReader,
		pressedChoicesStillAwaited,
		textWithoutOptionLines,
		type ChoiceCardOption,
		type PressedChoice
	} from './choice-card';
	import { toast } from 'svelte-sonner';
	import { createOutgoingMessages } from './outgoing-messages.svelte';
	import { decideOnArrival } from './arrived-message-insert';
	import { withMessagesChanged, withMessagesReplaced } from './channel-message-changes';
	import { heldMessages } from './device-held-messages';
	import type { HeldMessage } from './held-messages.svelte';
	import MessageReactions from './message-reactions.svelte';
	import MessageRow from './message-row.svelte';
	import LiveWorkBubble from './live-work-bubble.svelte';
	import TypingBubble from './typing-bubble.svelte';
	import { bubbleArrival, takeOverLiveBubble } from './bubble-arrival';
	import AgentErrorBubble from './agent-error-bubble.svelte';
	import type { MessagePresentation } from './message-presentation';
	import * as sessionWork from '$lib/messenger/session-work';
	import { temporarySessions } from '$lib/messenger/temporary-sessions.svelte';
	import { typingPeople, typistsOf } from './typing-people';
	import SenderAvatar from './sender-avatar.svelte';
	import MessageCaptureBar from './message-capture-bar.svelte';
	import MessageCaptureOverlay from './message-capture-overlay.svelte';
	import { createMessageCapture } from './message-capture.svelte';
	import { chooseMessageOnClick } from './choose-message-on-click';
	import { messageTextBeside } from './message-text-beside';
	import { canEditMessage, editableTextOf, saveEditing, type EditOutcome } from './message-edit';
	import type { MessageEditTarget } from './composer-message-edit.svelte';
	import { ConversationFileDrag, receivesFileDrag } from './conversation-file-drag.svelte';
	import ConversationFileDropOverlay from './conversation-file-drop-overlay.svelte';
	import { clockTime, relativeTime } from './channel-time';
	import { threadRepliesByRoot, timelineMessages } from './channel-threads';
	import PersonAvatar from '$lib/components/person-avatar.svelte';
	import LoadingImage from '$lib/components/loading-image.svelte';
	import PersonAvatarStack from '$lib/components/person-avatar-stack.svelte';
	import { personOfKey } from '$lib/messenger/messenger-directory';
	import { channelText } from '$lib/i18n/channel-text';
	import { screenPathOf } from '$lib/app-shell';
	import { page } from '$app/state';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import {
		arrivedChannelMessage,
		canChangeMessages,
		fetchChannelChanges,
		fetchChannelConversation,
		fetchThread,
		applyCustomEmoji,
		sendChannelAnswer,
		sendOutgoingMessage,
		stageChannelAttachments,
		keepChannelAttachment,
		type ChannelInteraction,
		type ChannelConversation,
		type ChannelConversationChanges,
		type ChannelMessage,
		type ChannelParticipant,
		type ThreadSummary
	} from './channel-api';
	import {
		openableAttachments,
		attachmentsToOpen,
		messagePicturesOf,
		lightboxItemsOf
	} from './channel-attachments';
	import ChannelAttachmentGroup from './channel-attachment-group.svelte';
	import DownloadBadge from './download-badge.svelte';
	import { messageActionsFor } from './channel-message-actions';
	import { agentPicture } from '$lib/agent-picture';
	import { dayPeriodOf } from './session-greeting';
	import { agentName } from '$lib/messenger/messenger-people';
	import type { MentionPerson } from '$lib/messenger/mention-candidates';
	import type { DraftMentions } from '$lib/messenger/mention-draft';
	import { agentQuestion } from '$lib/messenger/agent-question.svelte';
	import { latestSettledOf, readThroughTarget } from '$lib/messenger/conversation-read-marker';
	import { mentionLabelsOf } from '$lib/messenger/mention-picker.svelte';
	import { activityLabel } from '$lib/messenger/typing-signal';
	import { answerTo, isAnswerAwaited, liveWorkAfterEvent, liveWorkShownIn, liveWorkShownInTimeline, withSteadyFirstKey, withWorkAwaited, workBubblesFromTheBottom, type LiveWork, type SessionWord, type ShownWork } from '$lib/messenger/agent-work';
	import { whatToCopy } from './message-copy';
	import { messagesWithReactions } from './channel-reactions';
	import {
		channelMessageCacheGeneration,
		getCachedHistoryStart,
		getCachedMessages,
		getCachedReadAt,
		getCachedReaderID,
		setCachedMessages,
		setCachedReaderID
	} from './channel-message-cache';
	import {
		datedTimeline,
		groupConsecutiveMessages,
		standaloneGroup,
		type ChannelTimelineItem
	} from './channel-message-groups';
	import { jumpToLatestLabel } from './channel-unseen-messages';
	import { createLatestAnchor } from './latest-anchor.svelte';
	import ChannelLoadFailure from './channel-load-failure.svelte';
	import JumpToLatestButton from './jump-to-latest-button.svelte';
	import {
		forgetOpenedThreadInHistory,
		leaveOpenedThreadThroughHistory,
		rememberOpenedThread,
		rememberThreadOpenedWhileLeaving,
		threadRootIDInHistory
	} from './thread-history';
	import { ThreadSwipeBack } from './thread-swipe-back.svelte';
	import { followFingerSwipe } from '$lib/components/follow-finger-swipe';
	import { handleBackSwipeInPage } from '$lib/components/page-back.svelte';
	import CornerDownRightIcon from '@lucide/svelte/icons/corner-down-right';
	import MessageSquareIcon from '@lucide/svelte/icons/message-square';
	import MessageCircleDashedIcon from '@lucide/svelte/icons/message-circle-dashed';
	import XIcon from '@lucide/svelte/icons/x';
	import ChannelLoadingSkeleton from './channel-loading-skeleton.svelte';
	import SessionLoadingSkeleton from './session-loading-skeleton.svelte';
	import { Spinner } from '$lib/components/ui/spinner/index.js';
	import { customEmoji } from '$lib/stores/custom-emoji.svelte';
	import {
		composerDraftStorageKey,
		isCurrentMessengerScope,
		messengerCacheKey,
		messengerCacheScope,
		onMessengerCacheReset,
		requireCurrentMessengerScope
	} from '$lib/messenger/cache-scope';
	import { prefetchConversationNow } from '$lib/messenger/channel-intent-prefetch';
	import { attachmentSource } from '$lib/stores/attachment-source.svelte';
	import { onCompanyEvent } from '$lib/host-bridge';
	import { messageArrivedEventKind, type CompanyEvent } from '$lib/company-event';
	import { isMessageChange } from '$lib/messenger/message-change';
	import { isRelayResumed } from '$lib/messenger/relay-resumed';
	import { isSupabaseConfigured } from '$lib/supabase';
	import { onDestroy, onMount, tick, untrack, type Snippet } from 'svelte';
	import { SvelteMap } from 'svelte/reactivity';
	import { loadHistoryUntilHeld, revealMessageElement } from './message-reveal';
	import { dismissKeyboardOnScrollBack } from './keyboard-dismissal';
	import { speechPlayback } from '$lib/voice/speech-playback.svelte';

	let {
		isActive = true,
		threadLayout = 'sheet',
		channelId,
		isAwaitingChannel = false,
		showSenderNames = false,
		canModerate = false,
		participants = [],
		isGroup = false,
		isThreadOpen = $bindable(false),
		isOfflineNoticeShown = false,
		currentUserEmail: providedUserEmail = '',
		threadSwipe = new ThreadSwipeBack(),
		hearsEveryChange = false,
		composerReplacement,
		sessionRootID = $bindable(null),
		composerPlaceholder,
		greetingName = '',
		greetingTitle,
		greetingActions = [],
		isComposerOutsideOnPhone = false,
		isDirectingPageComposer = false,
		isSessionView = false,
		showsDates = true,
		isSessionStoppable = $bindable(false),
		onReadThrough
	}: {
		isActive?: boolean;
		threadLayout?: 'sheet' | 'inline' | 'focus';
		channelId?: string;
		isAwaitingChannel?: boolean;
		showSenderNames?: boolean;
		canModerate?: boolean;
		participants?: MentionPerson[];
		isGroup?: boolean;
		isThreadOpen?: boolean;
		isOfflineNoticeShown?: boolean;
		currentUserEmail?: string;
		threadSwipe?: ThreadSwipeBack;
		hearsEveryChange?: boolean;
		composerReplacement?: Snippet;
		sessionRootID?: string | null;
		composerPlaceholder?: string;
		greetingName?: string;
		greetingTitle?: string;
		greetingActions?: Array<{ label: string; href: string }>;
		isComposerOutsideOnPhone?: boolean;
		isDirectingPageComposer?: boolean;
		isSessionView?: boolean;
		showsDates?: boolean;
		isSessionStoppable?: boolean;
		onReadThrough?: (messageID: string, threadRootID?: string, readChannelID?: string) => void;
	} = $props();

	const text = createPageText(channelText);
	const messageReport = new ReportFlow();
	const isPhone = new IsMobile();
	const greetingByPeriod = { morning: () => text.greetingMorning, afternoon: () => text.greetingAfternoon, evening: () => text.greetingEvening };
	const greeting = $derived(greetingByPeriod[dayPeriodOf(new Date().getHours())]());
	const agentWorkingRefreshIntervalMs = 1500;
	const idleRefreshIntervalMs = isSupabaseConfigured() ? 30_000 : 5000;

	let messages = $state<ChannelMessage[]>([]);
	let messagesChannelID = $state<string | undefined>(undefined);
	let currentUserID = $state(getCachedReaderID());
	let fetchedUserEmail = $state('');
	const currentUserEmail = $derived(providedUserEmail || fetchedUserEmail);
	let pressedChoices = $state<ReadonlyMap<string, PressedChoice>>(new Map());
	let liveWork = $state<LiveWork[]>([]);
	let agent = $state<ChannelParticipant | undefined>();
	const participantByExternalID = $derived(new Map(participants.map((person) => [person.externalID, person])));
	const typing = createChannelTyping(
		() => channelId,
		() => messages.map((message) => ({ senderExternalID: message.sender.externalID, sentAt: message.sentAt }))
	);
	const sendingCountByChannel = new SvelteMap<string, number>();
	const threadSendingCountByChannel = new SvelteMap<string, number>();
	function sendingKeyOf(targetChannelID: string | undefined): string {
		return targetChannelID ?? '__default__';
	}
	const isSending = $derived((sendingCountByChannel.get(sendingKeyOf(channelId)) ?? 0) > 0);
	const isThreadSending = $derived((threadSendingCountByChannel.get(sendingKeyOf(channelId)) ?? 0) > 0);
	let dockHeight = $state(0);
	let threadDockHeight = $state(0);
	let editingMessage = $state<MessageEditTarget | undefined>(undefined);
	let isEditingInThread = $state(false);
	let threadComposer = $state<ChannelComposer | null>(null);
	let conversationComposer = $state<ChannelComposer | null>(null);
	const hearsTheRequester = $derived(isActive && isSessionView);
	let spokenQuestionID = $state<string | null>(null);
	const fileDrag = new ConversationFileDrag({
		onFiles: (files) => void conversationComposer?.attach(files),
		isDisabled: () => capture.isCapturing || isAwaitingChannel
	});
	const threadFileDrag = new ConversationFileDrag({
		onFiles: (files) => void threadComposer?.attach(files),
		isDisabled: () => threadCapture.isCapturing
	});
	let loadFailed = $state(false);
	let hasLoadedOnce = $state(false);
	let olderMessages = $state<ChannelMessage[]>([]);
	let hasMoreBefore = $state(false);
	let historyCursor = $state('');
	let isLoadingOlder = $state(false);
	let lightbox = $state<LightboxView | null>(null);
	let refreshTimer: ReturnType<typeof setTimeout> | undefined;
	let isDestroyed = false;
	let channelGeneration = 0;
	let nextReadSequence = 0;
	let readsUnderWay = 0;
	let previousChannelID: string | undefined;

	function isCurrentChannel(
		requestedChannelID: string | undefined,
		generation: number,
		cacheGeneration: number
	): boolean {
		return !isDestroyed && channelId === requestedChannelID && channelGeneration === generation &&
			channelMessageCacheGeneration() === cacheGeneration;
	}

	function isCurrentRead(
		requestedChannelID: string | undefined,
		generation: number,
		cacheGeneration: number,
		readSequence: number
	): boolean {
		return readSequence === nextReadSequence && isCurrentChannel(requestedChannelID, generation, cacheGeneration);
	}

	function openLightbox(attachments: NonNullable<ChannelMessage['attachments']>, url: string) {
		const items = lightboxItemsOf(attachments);
		if (items.length === 0) return;
		lightbox = { items, index: Math.max(0, items.findIndex(item => item.identity === url)) };
	}
	let lastConversationSignature: string | undefined = '';
	let cacheGeneration = $state(0);
	let draftScopeKey = $state(messengerCacheKey());
	let openThreadRoot = $state<ChannelMessage | null>(null);
	let openThreadChannelID = $state<string | undefined>(undefined);

	const currentUser = $derived<ChannelParticipant>({
		...personOfKey(currentUserID),
		id: currentUserID,
		name: text.you,
		email: currentUserEmail
	});

	function profileOf(person: ChannelParticipant | undefined): MentionPerson | undefined {
		if (!person?.externalID && !person?.memberID) return undefined;
		return { externalID: person.externalID ?? '', memberID: person.memberID, name: person.name };
	}

	function isMyBrowser(work: ShownWork): boolean {
		return currentUserEmail !== '' && work.browserOf?.toLowerCase() === currentUserEmail.toLowerCase();
	}

	function isMine(message: ChannelMessage): boolean {
		return currentUserID !== '' && message.sender.id === currentUserID;
	}

	const canChange = canChangeMessages();
	const openableAddressOf = (url: string): string => attachmentSource.openable(url);
	$effect(() => {
		const shown = attachmentsToOpen(messages);
		untrack(() => attachmentSource.wants(shown));
	});
	const messageActions = messageActionsFor({
		channelID: () => channelId,
		reader: () => currentUser,
		text: () => text,
		showReactions: (messageID, reactions) => {
			messages = messagesWithReactions(messages, messageID, reactions);
			olderMessages = messagesWithReactions(olderMessages, messageID, reactions);
			if (openThreadRoot?.id === messageID) openThreadRoot = { ...openThreadRoot, reactions };
		},
		forgetMessage: (messageID) => {
			messages = messages.filter((message) => message.id !== messageID);
			olderMessages = olderMessages.filter((message) => message.id !== messageID);
			if (openThreadRoot?.id === messageID) closeThread();
		},
		readAgain: loadConversation
	});

	const outgoing = createOutgoingMessages({
		sender: () => currentUser,
		stage: stageChannelAttachments,
		keep: keepChannelAttachment,
		deliver: async (entry, attachments) => {
			const sentID = await sendOutgoingMessage(entry.draft, attachments, entry.channelID, entry.threadRootID, {
				sendID: entry.sendID,
				sentAt: entry.message.sentAt,
				isTemporary: entry.draft.isTemporary,
				isTranscribed: entry.draft.isTranscribed
			});
			if (entry.draft.isSpoken && sentID) spokenQuestionID = sentID;
			if (entry.draft.isTemporary && sentID && entry.channelID) {
				temporarySessions.begin({ conversationID: entry.channelID, threadRootID: sentID });
			}
		},
		hold: heldMessages.hold,
		keepFailed: heldMessages.keepFailed,
		replaceFailed: heldMessages.replaceFailed,
		forgetFailed: heldMessages.forgetFailed,
		afterDelivered: async (entry) => {
			if (entry.channelID !== channelId) {
				if (entry.channelID) {
					const deliveredAt = outgoing.deliveredSoFar();
					void prefetchConversationNow(entry.channelID, { force: true }).then((updated) => {
						if (updated) outgoing.forgetDeliveredThrough(deliveredAt, entry.channelID);
					});
				}
				return;
			}
			await loadConversation();
		}
	});

	function followHeldMessage(settled: HeldMessage): void {
		if (settled.channelID === channelId) void loadConversation();
	}

	const shownMessages = $derived([...messages, ...heldMessages.messagesIn(channelId), ...outgoing.messagesIn(channelId)]);
	const sentOrSendingMessages = $derived(shownMessages.filter((message) => !outgoing.hasFailed(message.id)));

	$effect(() => {
		for (const failure of heldMessages.failuresIn(channelId)) untrack(() => outgoing.adoptFailed(failure));
	});

	const repliesByRoot = $derived(threadRepliesByRoot(shownMessages));

	const visibleMessages = $derived(timelineMessages(shownMessages, repliesByRoot));

	const timeline = $derived(
		datedTimeline(groupConsecutiveMessages(isSessionView ? messagesNotYetRead(visibleMessages) : visibleMessages)).filter(
			(item) => showsDates || item.kind !== 'date'
		)
	);

	function messagesNotYetRead(list: ChannelMessage[]): ChannelMessage[] {
		const readIDs = new Set(messages.map((message) => message.id));
		return list.filter((message) => !readIDs.has(message.id));
	}

	const capture = createMessageCapture(() => visibleMessages.map((message) => message.id));

	$effect(() => {
		void channelId;
		untrack(() => capture.end());
	});

	const threadReplies = $derived(
		openThreadRoot ? (repliesByRoot.get(openThreadRoot.id) ?? []) : []
	);

	const threadCapture = createMessageCapture(() =>
		openThreadRoot ? [openThreadRoot, ...threadReplies].map((message) => message.id) : []
	);

	const openThreadRootID = $derived(openThreadRoot?.id);
	const conversationDraftKey = $derived(
		draftScopeKey === '' || channelId === undefined
			? undefined
			: composerDraftStorageKey(draftScopeKey, channelId, undefined)
	);
	const threadDraftKey = $derived(
		draftScopeKey === '' || channelId === undefined || openThreadRootID === undefined
			? undefined
			: composerDraftStorageKey(draftScopeKey, channelId, openThreadRootID)
	);

	$effect(() => {
		void channelId;
		void openThreadRootID;
		untrack(() => threadCapture.end());
	});

	const threadTimeline = $derived(
		openThreadRoot
			? datedTimeline([standaloneGroup(openThreadRoot), ...groupConsecutiveMessages(threadReplies)]).filter((item) => showsDates || item.kind !== 'date')
			: []
	);

	const loadedMessageIDs = $derived(new Set(messages.map((message) => message.id)));
	const wordsInThread = $derived(openThreadRoot ? [openThreadRoot, ...threadReplies].map(wordOfSession) : []);
	const workShownInThread = $derived(
		withAnswerAwaited(liveWorkShownIn(liveWork, openThreadRoot?.id, loadedMessageIDs), wordsInThread)
	);
	const workShownInTimeline = $derived(
		isSessionView
			? withAnswerAwaited([], messagesNotYetRead(visibleMessages).map(wordOfSession))
			: withSteadyFirstKey(liveWorkShownInTimeline(liveWork, openThreadRoot?.id, loadedMessageIDs))
	);
	const isWorkShown = $derived(workShownInThread.length > 0 || workShownInTimeline.length > 0);

	function withAnswerAwaited(shown: ShownWork[], words: SessionWord[]): ShownWork[] {
		const isAwaited = isSessionView && isAnswerAwaited(words, Date.now());
		return withSteadyFirstKey(withWorkAwaited(shown, isAwaited));
	}

	function wordOfSession(message: ChannelMessage) {
		const isUnsent = outgoing.hasFailed(message.id) || heldMessages.messagesIn(channelId).some((held) => held.id === message.id);
		return { ...message, isMine: isMine(message), isUnsent };
	}

	$effect(() => {
		isSessionStoppable = isSessionView && (workShownInThread.length > 0 || speechPlayback.isSpeaking);
	});

	const hasOutsideComposerReplacement = $derived(
		composerReplacement !== undefined || (openThreadRoot !== null ? threadCapture.isCapturing : capture.isCapturing)
	);

	$effect.pre(() => {
		if (!isDirectingPageComposer || !isComposerOutsideOnPhone || !isPhone.current || hasOutsideComposerReplacement) return;
		return pageComposer.register({
			get placeholder() {
				return openThreadRoot !== null
					? (composerPlaceholder ?? text.threadComposerPlaceholder)
					: (composerPlaceholder ?? text.composerPlaceholder);
			},
			get participants() {
				return participants;
			},
			get isGroup() {
				return isGroup;
			},
			get disabled() {
				return openThreadRoot === null && isAwaitingChannel;
			},
			get isSending() {
				return openThreadRoot !== null ? isThreadSending : isSending;
			},
			get editing() {
				return openThreadRoot !== null
					? (isEditingInThread ? editingMessage : undefined)
					: (isEditingInThread ? undefined : editingMessage);
			},
			get draftKey() {
				return openThreadRoot !== null ? threadDraftKey : conversationDraftKey;
			},
			get hearsRequester() {
				return hearsTheRequester;
			},
			send: (message) => (openThreadRoot !== null ? sendThreadReply(message) : sendToConversation(message)),
			onSaveEdit: saveMessageEdit,
			onCancelEdit: () => (editingMessage = undefined),
			onTyping: () => typing.announce(openThreadRoot?.id),
			onCapture: () => (openThreadRoot !== null ? threadCapture.begin() : capture.begin())
		});
	});

	$effect(() => {
		if (openThreadRootID === undefined) return;
		return () => {
			spokenQuestionID = null;
			speechPlayback.stop();
		};
	});

	$effect(() => {
		const answer = spokenQuestionID === null ? undefined : answerTo(spokenQuestionID, wordsInThread);
		if (!answer) return;
		spokenQuestionID = null;
		void speechPlayback.speak(answer.id, answer.text);
	});

	function presentationOf(mine: boolean): MessagePresentation {
		return isSessionView && !mine ? 'document' : 'bubble';
	}
	const peopleShownTyping = $derived(
		typingPeople(typing.typerExternalIDsIn(), messages, participants).filter(
			(person) => workShownInTimeline.length === 0 || person.externalID !== agent?.externalID
		)
	);
	const peopleTypingInThread = $derived(
		openThreadRoot
			? typingPeople(typing.typerExternalIDsIn(openThreadRoot.id), messages, participants).filter(
					(person) => workShownInThread.length === 0 || person.externalID !== agent?.externalID
				)
			: []
	);
	const activity = $derived(
		activityLabel(
			{ typists: typistsOf(peopleShownTyping, agent?.externalID), isAgentWorking: workShownInTimeline.length > 0 },
			text
		)
	);
	const threadActivity = $derived(
		activityLabel(
			{ typists: typistsOf(peopleTypingInThread, agent?.externalID), isAgentWorking: workShownInThread.length > 0 },
			text
		)
	);

	async function loadConversation() {
		if (isDestroyed || isAwaitingChannel) return;
		const requestedChannelID = channelId;
		const generation = channelGeneration;
		let messageCacheGeneration = channelMessageCacheGeneration();
		const readSequence = ++nextReadSequence;
		const deliveredBeforeReading = outgoing.deliveredSoFar();
		const heldDeliveredBeforeReading = heldMessages.deliveredSoFar();
		let scope: Awaited<ReturnType<typeof messengerCacheScope>> | undefined;
		readsUnderWay += 1;
		try {
			scope = await messengerCacheScope();
			draftScopeKey = scope.key;
			messageCacheGeneration = channelMessageCacheGeneration();
			if (!isCurrentRead(requestedChannelID, generation, messageCacheGeneration, readSequence)) return;
			const changes = await readChangesSinceShown(requestedChannelID);
			const conversation = changes ? undefined : await fetchChannelConversation(requestedChannelID);
			await requireCurrentMessengerScope(scope);
			if (!isCurrentRead(requestedChannelID, generation, messageCacheGeneration, readSequence)) return;
			if (changes && requestedChannelID) showChanges(requestedChannelID, changes);
			if (conversation) showConversation(requestedChannelID, conversation);
			outgoing.forgetDeliveredThrough(deliveredBeforeReading, requestedChannelID);
			heldMessages.forgetDeliveredThrough(heldDeliveredBeforeReading);
			loadFailed = false;
		} catch {
			if ((!scope || isCurrentMessengerScope(scope)) &&
				isCurrentRead(requestedChannelID, generation, messageCacheGeneration, readSequence)) loadFailed = true;
		} finally {
			readsUnderWay -= 1;
			if ((!scope || isCurrentMessengerScope(scope)) &&
				isCurrentRead(requestedChannelID, generation, messageCacheGeneration, readSequence)) hasLoadedOnce = true;
		}
	}

	async function readChangesSinceShown(channelID: string | undefined): Promise<ChannelConversationChanges | undefined> {
		if (!channelID || messagesChannelID !== channelID) return undefined;
		const since = getCachedReadAt(channelID);
		return since ? fetchChannelChanges(channelID, since) : undefined;
	}

	function learnFromRead(read: ChannelConversation | ChannelConversationChanges) {
		currentUserID = read.currentUserID;
		agent = read.agent ?? agent;
		setCachedReaderID(read.currentUserID);
	}

	function showConversation(channelID: string | undefined, conversation: ChannelConversation) {
		learnFromRead(conversation);
		if (olderMessages.length === 0) {
			hasMoreBefore = conversation.hasMoreBefore;
			historyCursor = conversation.historyCursor;
		}
		const signature = conversationSignature(conversation.messages);
		messagesChannelID = channelID;
		setCachedMessages(channelID, conversation.messages, { readAt: conversation.readAt, hasMoreBefore: conversation.hasMoreBefore });
		// Only replace the list when it actually changed. A poll that returns the
		// same messages must not reassign the array, or the re-render resets the
		// scroll position and the view keeps jumping.
		if (signature === lastConversationSignature) return;
		lastConversationSignature = signature;
		messages = mergeOlderMessages(olderMessages, conversation.messages);
		keepOpenThreadRootCurrent();
	}

	function showChanges(channelID: string, changes: ChannelConversationChanges) {
		learnFromRead(changes);
		setCachedMessages(channelID, withMessagesChanged(getCachedMessages(channelID) ?? [], changes.messages, changes.withdrawnIDs), { readAt: changes.readAt });
		if (!historyCursor) ({ hasMoreBefore, historyCursor } = getCachedHistoryStart(channelID));
		if (changes.messages.length === 0 && changes.withdrawnIDs.length === 0) return;
		olderMessages = withMessagesReplaced(olderMessages, changes.messages, changes.withdrawnIDs);
		messages = withMessagesChanged(messages, changes.messages, changes.withdrawnIDs);
		lastConversationSignature = undefined;
		keepOpenThreadRootCurrent();
	}

	function keepOpenThreadRootCurrent() {
		if (openThreadRoot) openThreadRoot = visibleMessages.find((message) => message.id === openThreadRoot?.id) ?? openThreadRoot;
	}

	function mergeOlderMessages(older: ChannelMessage[], latest: ChannelMessage[]): ChannelMessage[] {
		const latestIds = new Set(latest.map((message) => message.id));
		const head = older.filter((message) => !latestIds.has(message.id));
		return [...head, ...latest];
	}

	// The message list is a column-reverse scroller: newest at the bottom, scroll
	// origin at the bottom. Prepending older messages appends them to the far
	// (top) end, so the browser keeps the reading position natively — no scrollTop
	// math and nothing for an autoscroll to fight.
	let scrollContainer = $state<HTMLDivElement | null>(null);
	let threadScroller = $state<HTMLDivElement | null>(null);
	const reversedTimeline = $derived(timeline.slice().reverse());
	const reversedThreadTimeline = $derived(threadTimeline.slice().reverse());
	let isPageVisible = $state(typeof document === 'undefined' || document.visibilityState === 'visible');
	const latestSettledMessage = $derived(latestSettledOf(messages.filter((message) => !message.threadRootId)));
	const latestSettledReply = $derived(
		openThreadRoot ? latestSettledOf(messages.filter((message) => message.threadRootId === openThreadRoot?.id)) : undefined
	);
	const conversationAnchor = createLatestAnchor({
		settledMessages: () => messages.filter((message) => !message.threadRootId),
		isMine
	});
	const threadAnchor = createLatestAnchor({
		settledMessages: () => messages.filter((message) => openThreadRoot !== null && message.threadRootId === openThreadRoot.id),
		isMine
	});

	const isConversationBehindThread = $derived(threadLayout === 'focus' && openThreadRoot !== null);
	const sessionRootFromSomeoneElse = $derived(isSessionView && openThreadRoot && !isMine(openThreadRoot) ? openThreadRoot : undefined);

	$effect(() => {
		if (messagesChannelID !== channelId) return;
		const target = readThroughTarget({
			activeChannelID: channelId,
			messagesChannelID,
			isPageVisible,
			isSuppressed: !isSessionView && isConversationBehindThread,
			isAwayFromLatest: isSessionView ? threadAnchor.isAwayFromLatest : conversationAnchor.isAwayFromLatest,
			latestMessageID: isSessionView ? sessionRootFromSomeoneElse?.id : latestSettledMessage?.id
		});
		if (!onReadThrough || !target) return;
		onReadThrough(target.messageID, undefined, channelId);
	});

	$effect(() => {
		if (messagesChannelID !== channelId || openThreadChannelID !== channelId) return;
		const target = readThroughTarget({
			activeChannelID: channelId,
			messagesChannelID,
			isPageVisible,
			isSuppressed: !openThreadRoot,
			isAwayFromLatest: threadAnchor.isAwayFromLatest,
			latestMessageID: latestSettledReply?.id,
			threadChannelID: openThreadChannelID,
			threadRootID: openThreadRoot?.id
		});
		if (!onReadThrough || !target || !target.threadRootID) return;
		onReadThrough(target.messageID, target.threadRootID, channelId);
	});

	const olderPrefetchScreens = 3;

	function distanceFromOldestTop(container: HTMLElement): number {
		return container.scrollHeight - container.clientHeight - Math.abs(container.scrollTop);
	}

	function nextAnimationFrame(): Promise<void> {
		if (typeof requestAnimationFrame === 'undefined' || document.visibilityState !== 'visible') {
			return Promise.resolve();
		}
		return new Promise((resolve) => requestAnimationFrame(() => resolve()));
	}

	async function waitForPaint(): Promise<void> {
		await tick();
		await nextAnimationFrame();
		await nextAnimationFrame();
	}

	async function loadOlderMessages() {
		if (isLoadingOlder || !hasMoreBefore || !historyCursor) return;
		const requestedChannelID = channelId;
		const generation = channelGeneration;
		let messageCacheGeneration = channelMessageCacheGeneration();
		const requestedCursor = historyCursor;
		isLoadingOlder = true;
		try {
			const scope = await messengerCacheScope();
			draftScopeKey = scope.key;
			messageCacheGeneration = channelMessageCacheGeneration();
			if (!isCurrentChannel(requestedChannelID, generation, messageCacheGeneration) || historyCursor !== requestedCursor)
				return;
			const page = await fetchChannelConversation(requestedChannelID, requestedCursor);
			await requireCurrentMessengerScope(scope);
			if (!isCurrentChannel(requestedChannelID, generation, messageCacheGeneration) || historyCursor !== requestedCursor)
				return;
			hasMoreBefore = page.hasMoreBefore;
			historyCursor = page.historyCursor;
			const existingIds = new Set(messages.map((message) => message.id));
			const fresh = page.messages.filter((message) => !existingIds.has(message.id));
			if (fresh.length === 0) {
				hasMoreBefore = false;
				return;
			}
			olderMessages = [...fresh, ...olderMessages];
			messages = [...fresh, ...messages];
			await waitForPaint();
		} finally {
			if (isCurrentChannel(requestedChannelID, generation, messageCacheGeneration)) isLoadingOlder = false;
		}
		if (!isCurrentChannel(requestedChannelID, generation, messageCacheGeneration)) return;
		// Only keep a small buffer ahead of the fold as the user scrolls up — load
		// on demand, never speculatively, so we don't pay for history nobody reads.
		requestAnimationFrame(prefetchOlderIfNearTop);
	}

	function prefetchOlderIfNearTop() {
		const container = scrollContainer;
		if (!container || !hasMoreBefore) return;
		if (distanceFromOldestTop(container) < container.clientHeight * olderPrefetchScreens) {
			loadOlderMessages();
		}
	}

	function handleViewportScroll() {
		const container = scrollContainer;
		if (!container) return;
		conversationAnchor.follow(container);
		prefetchOlderIfNearTop();
	}

	function scrollToBottom() {
		scrollContainer?.scrollTo({ top: 0, behavior: 'smooth' });
	}

	function handleThreadScroll() {
		if (threadScroller) threadAnchor.follow(threadScroller);
	}

	function scrollThreadToBottom() {
		threadScroller?.scrollTo({ top: 0, behavior: 'smooth' });
	}

	function isHeld(messageID: string): boolean {
		return messages.some((message) => message.id === messageID);
	}

	async function loadHistoryHolding(messageID: string): Promise<boolean> {
		if (!isHeld(messageID)) await readAgain();
		return loadHistoryUntilHeld({
			holds: () => isHeld(messageID),
			hasMore: () => hasMoreBefore,
			isLoading: () => isLoadingOlder || (!hasLoadedOnce && !loadFailed && !isDestroyed),
			loadOlder: loadOlderMessages
		});
	}

	export async function revealMessageInItsThread(messageID: string): Promise<boolean> {
		if (!(await loadHistoryHolding(messageID))) return false;
		return revealMessage(messageID, messages.find((message) => message.id === messageID)?.threadRootId);
	}

	let revealSequence = 0;

	export async function revealMessage(messageID: string, threadRootID?: string): Promise<boolean> {
		const sequence = ++revealSequence;
		const timelineID = threadRootID ?? messageID;
		const held = await loadHistoryHolding(timelineID);
		if (sequence !== revealSequence || !held || !scrollContainer) return false;
		await tick();
		if (sequence !== revealSequence) return false;
		const revealedInTimeline = revealMessageElement(scrollContainer, timelineID);
		if (!threadRootID) {
			if (openThreadRoot) closeThread();
			return revealedInTimeline;
		}
		const threadRoot = visibleMessages.find((message) => message.id === threadRootID);
		if (!threadRoot) return false;
		openThread(threadRoot);
		await tick();
		await new Promise((resolve) => requestAnimationFrame(resolve));
		if (sequence !== revealSequence) return false;
		return threadScroller ? revealMessageElement(threadScroller, messageID) : false;
	}

	function conversationSignature(list: ChannelMessage[]): string {
		return list
			.map((message) => {
				const reactionTotal = (message.reactions ?? []).reduce((sum, reaction) => sum + reaction.count, 0);
				const resolution = message.interaction?.resolution;
				const answeredKey = resolution ? `answered=${resolution.key ?? ''}` : '';
				return `${message.id}:${message.sentAt}:${message.text.length}:${reactionTotal}:${(message.attachments ?? []).length}:${answeredKey}`;
			})
			.join('~');
	}

	async function loadCurrentUser() {
		if (providedUserEmail || isSupabaseConfigured()) return;
		const cacheGeneration = channelMessageCacheGeneration();
		try {
			const response = await fetch('/auth/session', { credentials: 'include', cache: 'no-store' });
			if (!response.ok) return;
			const session: { authenticated?: boolean; email?: string } = await response.json();
			if (!isDestroyed && cacheGeneration === channelMessageCacheGeneration() && session.authenticated) {
				fetchedUserEmail = session.email ?? '';
			}
		} catch {
			if (!isDestroyed && cacheGeneration === channelMessageCacheGeneration()) {
				fetchedUserEmail = '';
			}
		}
	}

	function openThread(rootMessage: ChannelMessage) {
		if (!isSessionView) rememberOpenedThread(rootMessage.id);
		openThreadRoot = rootMessage;
		openThreadChannelID = channelId;
		threadAnchor.reset();
		threadScroller?.scrollTo({ top: 0 });
	}

	export function sendFromOutside(draft: OutgoingMessage): Promise<void> {
		return openThreadRoot ? sendThreadReply(draft) : sendToConversation(draft);
	}

	export async function stopSession(): Promise<void> {
		speechPlayback.stop();
		if (!channelId || !openThreadRoot || workShownInThread.length === 0) return;
		try {
			await sessionWork.stopSessionWork({ conversationID: channelId, threadRootID: openThreadRoot.id });
		} catch (failure) {
			console.warn('the session work did not stop', failure);
			toast.error(text.stopFailed);
		}
	}

	async function sendThreadReply(draft: OutgoingMessage) {
		if (!openThreadRoot) return;
		const targetChannelID = channelId;
		const threadRootID = openThreadRoot.id;
		const key = sendingKeyOf(targetChannelID);
		threadSendingCountByChannel.set(key, (threadSendingCountByChannel.get(key) ?? 0) + 1);
		try {
			const sending = outgoing.send(draft, targetChannelID, threadRootID);
			threadScroller?.scrollTo({ top: 0 });
			await sending;
		} finally {
			const remaining = (threadSendingCountByChannel.get(key) ?? 1) - 1;
			if (remaining <= 0) threadSendingCountByChannel.delete(key);
			else threadSendingCountByChannel.set(key, remaining);
		}
	}

	function scheduleRefresh() {
		clearTimeout(refreshTimer);
		if (isDestroyed) return;
		pressedChoices = pressedChoicesStillAwaited(pressedChoices, Date.now());
		if (!isActive) return;
		const delay = isWorkShown ? agentWorkingRefreshIntervalMs : idleRefreshIntervalMs;
		refreshTimer = setTimeout(async () => {
			if (!hearsEveryChange) await loadConversation();
			scheduleRefresh();
		}, delay);
	}

	let readingAgain: Promise<void> | null = null;
	let isAnotherReadWanted = false;

	function hearCompanyEvent(event: CompanyEvent): void {
		liveWork = isRelayResumed(event) ? [] : liveWorkAfterEvent(liveWork, event, channelId);
		if (isRelayResumed(event) || (isMessageChange(event) && event.conversationID === channelId)) {
			void readAgain();
			return;
		}
		void readAgainOnArrival(event);
	}

	async function readAgainOnArrival(event: CompanyEvent) {
		if (event.kind !== messageArrivedEventKind || !channelId || event.conversationID !== channelId) return;
		if (await needsNoReadOnArrival(event)) return;
		await readAgain();
	}

	function readAgain(): Promise<void> {
		if (!channelId) return Promise.resolve();
		if (readingAgain) {
			isAnotherReadWanted = true;
			return readingAgain;
		}
		const reading = readUntilNoneWanted(channelGeneration).finally(() => {
			if (readingAgain === reading) readingAgain = null;
		});
		readingAgain = reading;
		return reading;
	}

	async function readUntilNoneWanted(generation: number): Promise<void> {
		do {
			isAnotherReadWanted = false;
			await loadConversation();
		} while (isAnotherReadWanted && channelGeneration === generation);
		if (channelGeneration === generation) scheduleRefresh();
	}

	async function needsNoReadOnArrival(event: CompanyEvent): Promise<boolean> {
		const decision = await decideOnArrival(event, {
			isShowingTheConversation: messagesChannelID === channelId,
			channelGeneration: () => channelGeneration,
			messages: () => messages,
			cachedMessages: () => getCachedMessages(channelId),
			isReadUnderWay: () => readingAgain !== null || readsUnderWay > 0,
			isMine,
			agentExternalID: () => agent?.externalID,
			decode: arrivedChannelMessage
		});
		if (decision.kind === 'read-again') return false;
		if (decision.kind === 'ignore') return true;
		messages = decision.messages;
		lastConversationSignature = undefined;
		if (decision.isReadAgainToo) return false;
		if (decision.cachedMessages) setCachedMessages(channelId, decision.cachedMessages);
		return true;
	}

	let rootIDsBeforeSessionStart: Set<string> | undefined;

	function rootIDsOf(list: ChannelMessage[]): Set<string> {
		return new Set(list.filter((message) => !message.threadRootId).map((message) => message.id));
	}

	$effect(() => {
		if (!isSessionView) return;
		const wantedRoot = sessionRootID ? visibleMessages.find((message) => message.id === sessionRootID) : undefined;
		untrack(() => {
			if (!wantedRoot) {
				if (openThreadRoot) dismissThread();
				return;
			}
			if (openThreadRoot?.id !== wantedRoot.id) openThread(wantedRoot);
		});
	});

	let sessionRootIDBeingRead = $state<string | null>(null);
	const missingSessionRootID = $derived(
		isSessionView && hasLoadedOnce && !visibleMessages.some((message) => message.id === sessionRootID) ? sessionRootID : null
	);
	const isSessionLoading = $derived(!hasLoadedOnce || (sessionRootID !== null && sessionRootIDBeingRead === sessionRootID));
	const hasNothingButFailure = $derived(loadFailed && shownMessages.length === 0);
	const isSessionGreetingShown = $derived(
		isSessionView && (hasLoadedOnce ? !isSessionLoading && !hasNothingButFailure && timeline.length === 0 : !sessionRootID)
	);
	const isTimelineShown = $derived(
		hasLoadedOnce && shownMessages.length > 0 && !(isSessionView && (isSessionLoading || timeline.length === 0))
	);

	$effect(() => {
		if (channelId && missingSessionRootID) void readSession(channelId, missingSessionRootID);
	});

	async function readSession(conversationID: string, rootID: string): Promise<void> {
		sessionRootIDBeingRead = rootID;
		try {
			const thread = await fetchThread(conversationID, rootID);
			if (isDestroyed || channelId !== conversationID || sessionRootID !== rootID) return;
			olderMessages = mergeOlderMessages(thread.messages, olderMessages);
			messages = mergeOlderMessages(thread.messages, messages);
		} catch (failure) {
			console.warn('the session was not read', failure);
			toast.error(text.loadMessagesFailed);
		} finally {
			if (sessionRootIDBeingRead === rootID) sessionRootIDBeingRead = null;
		}
	}

	$effect(() => {
		if (!isSessionView) return;
		const shown = messages;
		const rootsBefore = rootIDsBeforeSessionStart;
		const startedRoot = rootsBefore && shown.findLast((message) => !message.threadRootId && isMine(message) && !rootsBefore.has(message.id));
		if (!startedRoot) return;
		rootIDsBeforeSessionStart = undefined;
		sessionRootID = startedRoot.id;
	});

	async function sendToConversation(draft: OutgoingMessage) {
		if (isSessionView) rootIDsBeforeSessionStart ??= rootIDsOf(messages);
		const targetChannelID = channelId;
		const key = sendingKeyOf(targetChannelID);
		sendingCountByChannel.set(key, (sendingCountByChannel.get(key) ?? 0) + 1);
		try {
			const sending = outgoing.send(draft, targetChannelID);
			scrollContainer?.scrollTo({ top: 0 });
			await sending;
			if (channelId === targetChannelID) scheduleRefresh();
		} finally {
			const remaining = (sendingCountByChannel.get(key) ?? 1) - 1;
			if (remaining <= 0) sendingCountByChannel.delete(key);
			else sendingCountByChannel.set(key, remaining);
		}
	}

	$effect(() => {
		if (!channelId || !hasLoadedOnce) return;
		const question = agentQuestion.take(channelId);
		if (question) void sendToConversation(question);
	});

	async function sendAgain(messageID: string) {
		await outgoing.retry(messageID);
		scheduleRefresh();
	}

	function closeThread() {
		if (isSessionView) {
			sessionRootID = null;
			return;
		}
		leaveOpenedThreadThroughHistory();
		dismissThread();
	}

	function dismissThread() {
		threadComposer?.clear();
		if (isEditingInThread) editingMessage = undefined;
		openThreadRoot = null;
		openThreadChannelID = undefined;
	}

	$effect(() => {
		isThreadOpen = openThreadRoot !== null;
	});

	$effect(() => {
		if (openThreadRoot === null) threadSwipe.reset();
	});

	$effect(() => {
		if (threadLayout !== 'focus' || openThreadRoot === null || lightbox !== null || isSessionView) return;
		return handleBackSwipeInPage();
	});

	$effect(() => {
		if (isSessionView || threadRootIDInHistory() !== undefined || untrack(() => openThreadRoot) === null) return;
		if (!untrack(rememberThreadOpenedWhileLeaving)) dismissThread();
	});

	async function answerQuestion(question: ChannelMessage, interaction: ChannelInteraction, pressed: ChoiceCardOption | PressedButton) {
		const { interactionID } = interaction;
		if (pressedChoices.has(interactionID)) return;
		pressedChoices = new Map([...pressedChoices, [interactionID, { key: pressed.key, pressedAt: Date.now() }]]);
		try {
			await sendChannelAnswer(
				pressed.label,
				{ interactionID, key: pressed.key, ...('values' in pressed && { values: pressed.values }) },
				channelId,
				question.threadRootId
			);
		} catch {
			pressedChoices = new Map([...pressedChoices].filter(([pressedID]) => pressedID !== interactionID));
			toast.error(text.sendFailed);
			return;
		}
		await loadConversation();
		scheduleRefresh();
	}

	$effect(() => {
		if (isActive) scheduleRefresh();
		else clearTimeout(refreshTimer);
	});

	$effect.pre(() => {
		const activeChannelID = channelId;
		void isAwaitingChannel;
		untrack(() => {
			const switchedChannel = previousChannelID !== undefined && previousChannelID !== activeChannelID;
			const hadOpenThread = openThreadRoot !== null;
			previousChannelID = activeChannelID;
			channelGeneration += 1;
			nextReadSequence += 1;
			readingAgain = null;
			isAnotherReadWanted = false;
			messagesChannelID = undefined;
			olderMessages = [];
			hasMoreBefore = false;
			historyCursor = '';
			isLoadingOlder = false;
			loadFailed = false;
			openThreadRoot = null;
			openThreadChannelID = undefined;
			editingMessage = undefined;
			lightbox = null;
			pressedChoices = new Map();
			liveWork = [];
			conversationAnchor.reset();
			threadAnchor.reset();
			if (switchedChannel) {
				conversationComposer?.clear();
				threadComposer?.clear();
				if (hadOpenThread) forgetOpenedThreadInHistory();
			}
			const cached = getCachedMessages(activeChannelID);
			if (cached) {
				currentUserID ||= getCachedReaderID();
				messages = cached;
				messagesChannelID = activeChannelID;
				lastConversationSignature = conversationSignature(cached);
				hasLoadedOnce = true;
			} else {
				messages = [];
				lastConversationSignature = '';
				hasLoadedOnce = false;
			}
			const generation = channelGeneration;
			const resetCacheGeneration = channelMessageCacheGeneration();
			void tick().then(() => {
				if (!isCurrentChannel(activeChannelID, generation, resetCacheGeneration)) return;
				if (scrollContainer) scrollContainer.scrollTop = 0;
			});
			loadConversation();
			if (isActive) scheduleRefresh();
		});
	});

	let stopListeningForArrivals = () => {};
	let stopFollowingCacheScope = () => {};
	let stopFollowingHeldMessages = () => {};

	onMount(async () => {
		stopFollowingCacheScope = onMessengerCacheReset(() => {
			cacheGeneration += 1;
			draftScopeKey = messengerCacheKey();
			messages = [];
			messagesChannelID = undefined;
			olderMessages = [];
			currentUserID = '';
			fetchedUserEmail = '';
			hasLoadedOnce = false;
			if (openThreadRoot !== null) forgetOpenedThreadInHistory();
			openThreadRoot = null;
			openThreadChannelID = undefined;
			editingMessage = undefined;
			lightbox = null;
			liveWork = [];
			pressedChoices = new Map();
			isLoadingOlder = false;
			readingAgain = null;
			isAnotherReadWanted = false;
			hasMoreBefore = false;
			historyCursor = '';
			lastConversationSignature = '';
			sendingCountByChannel.clear();
			threadSendingCountByChannel.clear();
			outgoing.clear();
		});
		customEmoji.load();
		if (isSupabaseConfigured()) stopListeningForArrivals = onCompanyEvent(hearCompanyEvent);
		stopFollowingHeldMessages = heldMessages.onSettled(followHeldMessage);
		await loadCurrentUser();
		scheduleRefresh();
	});

	async function saveMessageEdit(editedText: string, mentions: DraftMentions): Promise<EditOutcome> {
		const edited = editingMessage;
		if (!edited) return 'unchanged';
		const outcome = await saveEditing(edited.messageID, edited.text, editedText, (id, text) =>
			messageActions.saveEdit(id, text, mentions)
		);
		if (outcome !== 'failed' && editingMessage?.messageID === edited.messageID) editingMessage = undefined;
		return outcome;
	}

	onDestroy(() => {
		threadSwipe.reset();
		isDestroyed = true;
		channelGeneration += 1;
		stopFollowingCacheScope();
		stopListeningForArrivals();
		stopFollowingHeldMessages();
		clearTimeout(refreshTimer);
	});
</script>

{#snippet ownReactions(message: ChannelMessage, openPicker: (anchor: HTMLElement) => void)}
	<MessageReactions
		reactions={message.reactions ?? []}
		canChange={canChange && !message.id.startsWith('pending-')}
		onToggle={(reaction) => messageActions.toggleReaction(message, reaction)}
		onAdd={openPicker}
	/>
{/snippet}

{#snippet messageBody(message: ChannelMessage, nameWidthPixels: number)}
	{@const attachments = openableAttachments(message.attachments ?? [], openableAddressOf)}
	{@const choice = message.interaction
		? choiceFooterOf(
				message.interaction,
				currentUserID,
				pressedChoices.has(message.interaction.interactionID) || hasReplyFromWhomItAsks(message, sentOrSendingMessages, isGroup),
				{ approve: text.approvalApprove, reject: text.approvalReject }
			)
		: undefined}
	{@const surface =
		message.interaction?.card && isAskingReader(message.interaction, currentUserID) ? cardSurfaceOf(message.interaction.card) : undefined}
	{@const mine = isMine(message)}
	{@const presentation = presentationOf(mine)}
	{#snippet choiceFooter()}
		{#if choice && message.interaction}
			{@const interaction = message.interaction}
			<ChoiceCard footer={choice} {presentation} onChoose={(option) => answerQuestion(message, interaction, option)} />
		{/if}
	{/snippet}
	{@const bodyText = textWithoutOptionLines(
		messageTextBeside(
			message.text,
			attachments.map((attachment) => attachment.url)
		),
		choice?.kind === 'choosing' ? choice.card.options : []
	)}
	{@const bodyTime = presentation === 'document' ? documentTimeStamp : timeStamp}
	{@const loneImage =
		attachments.length === 1 && attachments[0].kind === 'image' && attachments[0].source && !attachments[0].isUploading
			? attachments[0]
			: undefined}
	{@const loneVideo =
		attachments.length === 1 && attachments[0].kind === 'video' && attachments[0].source && !attachments[0].isUploading
			? attachments[0]
			: undefined}
	{#if message.isWordsOnlyAnswer}
		<AgentErrorBubble text={text.wordsOnlyAnswer} cause={message.failureCause} {presentation} />
	{/if}
	{#if message.isError && !message.isWordsOnlyAnswer}
		<AgentErrorBubble text={bodyText} isRawReason={message.isRawError === true} cause={message.failureCause} {presentation}>
			{@render bodyTime(message)}
		</AgentErrorBubble>
	{:else if bodyText}
		{@const footer = choice && !surface ? choiceFooter : undefined}
		{#snippet textTime()}
			{#if attachments.length === 0}{@render bodyTime(message)}{/if}
		{/snippet}
		<ChannelLinkedText text={bodyText} mustShowBubble={footer !== undefined} time={textTime}>
			{#snippet bubble(shownText: string)}
				<ChannelTextBubble
					{mine}
					source={applyCustomEmoji(shownText, message.customEmoji, customEmoji.nameToURL)}
					mentionLabels={mentionLabelsOf(message.mentions, (externalID) => participantByExternalID.get(externalID))}
					{footer}
					{presentation}
				>
					{@render textTime()}
				</ChannelTextBubble>
			{/snippet}
		</ChannelLinkedText>
	{/if}
	{#if loneVideo}
		<div class={`relative w-fit max-w-[80%] self-start group-data-[align=end]/message:self-end`}>
			<ChannelVideoPlayer
				source={loneVideo.source ?? ''}
				identity={loneVideo.url}
				width={loneVideo.widthPixels}
				height={loneVideo.heightPixels}
				variant="message"
				onOpen={() => openLightbox(attachments, loneVideo.url)}
				onFailed={() => attachmentSource.renew(loneVideo.url)}
			/>
			<DownloadBadge identity={loneVideo.url} />
			{@render timeStamp(message)}
		</div>
	{:else if loneImage}
		<!-- One photograph is a photograph, not a thumbnail in a grid: it keeps its
		     own proportions, bounded so a tall one cannot take the whole screen.
		     Attachment.Media squares whatever it holds, which is right for a row of
		     files and wrong for this.
		     A wide picture runs out of width first and a tall one runs out of height,
		     so both bounds are here. The height is read from the window as well as
		     fixed, because 26rem of a laptop is a picture and 26rem of a short
		     window is the whole conversation.
		     The proportions come from the message when the messenger reported them,
		     so the browser holds the space before the file arrives and nothing below
		     jumps when it does. -->
		<div class={`relative w-fit max-w-[80%] self-start group-data-[align=end]/message:self-end`}>
			<button
				type="button"
				class="block max-w-full cursor-zoom-in overflow-hidden rounded-lg"
				aria-label={attachmentSource.isNotShown(loneImage.url) ? `${text.attachmentUnavailable} · ${text.retry}` : (loneImage.filename ?? '이미지 크게 보기')}
				onclick={() => (attachmentSource.isNotShown(loneImage.url) ? attachmentSource.retry(loneImage.url) : openLightbox(attachments, loneImage.url))}
			>
				<LoadingImage
					messagePicture={loneImage.url}
					src={loneImage.source ?? ''}
					alt={loneImage.filename ?? ''}
					onFailed={() => attachmentSource.renew(loneImage.url)}
					width={loneImage.widthPixels}
					height={loneImage.heightPixels}
					loading="lazy"
					class="rounded-lg"
				/>
			</button>
			<DownloadBadge identity={loneImage.url} />
			{@render timeStamp(message)}
		</div>
	{:else if attachments.length > 0}
		<div class={`relative w-fit max-w-[80%] self-start group-data-[align=end]/message:self-end`}>
			<ChannelAttachmentGroup {attachments} openAttachment={(url) => openLightbox(attachments, url)} />
			{@render timeStamp(message)}
		</div>
	{/if}
	{#if surface && message.interaction}
		{@const interaction = message.interaction}
		<A2uiCard
			{surface}
			isAnswerable={choice?.kind === 'choosing'}
			onPress={(pressed) => answerQuestion(message, interaction, pressed)}
		/>
	{/if}
{/snippet}

{#snippet timeStamp(message: ChannelMessage)}
	<div
		class="pointer-events-none absolute bottom-0 left-full ml-1.5 flex items-end gap-1.5 group-data-[align=end]/message:right-full group-data-[align=end]/message:left-auto group-data-[align=end]/message:mr-1.5 group-data-[align=end]/message:ml-0 group-data-[align=end]/message:flex-row-reverse @max-[56rem]/conversation:contents"
	>
		<time
			class="text-muted-foreground/70 pb-0.5 text-[11px] whitespace-nowrap tabular-nums @max-[56rem]/conversation:absolute @max-[56rem]/conversation:bottom-0.5 @max-[56rem]/conversation:left-full @max-[56rem]/conversation:ml-1.5 @max-[56rem]/conversation:pb-0 @max-[56rem]/conversation:group-data-[align=end]/message:right-full @max-[56rem]/conversation:group-data-[align=end]/message:left-auto @max-[56rem]/conversation:group-data-[align=end]/message:mr-1.5 @max-[56rem]/conversation:group-data-[align=end]/message:ml-0"
		>
			{clockTime(message.sentAt)}{#if message.editedAt}&nbsp;· {text.edited}{/if}
		</time>
	</div>
{/snippet}

{#snippet documentTimeStamp(message: ChannelMessage)}
	<time class="text-muted-foreground/70 text-[11px] tabular-nums">
		{clockTime(message.sentAt)}{#if message.editedAt}&nbsp;· {text.edited}{/if}
	</time>
{/snippet}

{#snippet threadChip(message: ChannelMessage, thread: ThreadSummary)}
	<div class="group-data-[align=end]/message:self-end flex w-fit items-center gap-1.5">
		<CornerDownRightIcon class="text-border size-4 shrink-0" />
		<button
			type="button"
			onclick={() => openThread(message)}
			class="text-muted-foreground hover:bg-muted/60 hover:text-foreground flex w-fit items-center gap-2 rounded-full border py-1 pe-3 ps-1 text-xs transition-colors"
		>
			<PersonAvatarStack
				people={thread.participants.map((participant) => ({
					name: participant.name,
					email: participant.email,
					memberID: participant.memberID,
					externalID: participant.externalID
				}))}
				class="-space-x-1.5"
				avatarClass="ring-background size-5 ring-2"
			/>
			<span class="text-primary font-medium">{thread.replyCount}{text.repliesSuffix}</span>
			<span>{relativeTime(thread.lastReplyAt)}</span>
		</button>
	</div>
{/snippet}

{#snippet senderAvatar(sender: ChannelParticipant)}
	<SenderAvatar
		person={profileOf(sender)}
	>
		<PersonAvatar
			name={sender.name}
			email={sender.email ?? ''}
			memberID={sender.memberID ?? ''}
			externalID={sender.externalID ?? ''}
		/>
	</SenderAvatar>
{/snippet}

{#snippet messageRow(message: ChannelMessage, startsGroup: boolean, isInTimeline: boolean)}
	{@const replyChip = isInTimeline ? message.thread : undefined}
	{@const isUnsent = outgoing.hasFailed(message.id)}
	{@const isWaitingToSend = heldMessages.isHeld(message.id)}
	{@const pictures = messagePicturesOf(openableAttachments(message.attachments ?? [], openableAddressOf))}
	{@const reportTarget = messageReportTargetOf(message, { isMine: isMine(message), agentExternalID: agent?.externalID, conversationID: channelId, locale: currentLocale.value })}
	<MessageRow
		{message}
		mine={isMine(message)}
		{startsGroup}
		senderName={showSenderNames ? message.sender.name : ''}
		{canChange}
		canReply={isInTimeline && !composerReplacement}
		canDelete={isMine(message) || canModerate}
		canEdit={canEditMessage(message, isMine(message))}
		canReport={reportTarget !== undefined}
		isSettled={!message.id.startsWith('pending-')}
		hasFooter={replyChip !== undefined || isUnsent || isWaitingToSend || (message.reactions ?? []).length > 0}
		copyable={whatToCopy(
			messageTextBeside(
				message.text,
				(message.attachments ?? []).map((attachment) => attachment.url)
			),
			pictures
		)}
		{pictures}
		presentation={presentationOf(isMine(message))}
		onReply={() => openThread(message)}
		onEdit={() => {
			isEditingInThread = !isInTimeline;
			editingMessage = { messageID: message.id, text: editableTextOf(message), mentions: message.mentions };
		}}
		onCopy={(wanted) => messageActions.copy(wanted)}
		onDelete={() => messageActions.askToDelete(message)}
		onReact={(glyph) => messageActions.reactWith(message, glyph)}
		onCapture={isInTimeline ? capture.begin : threadCapture.begin}
		onReport={() => messageReport.open(reportTarget)}
	>
		{#snippet avatar()}
			{@render senderAvatar(message.sender)}
		{/snippet}
		{#snippet children({ nameWidthPixels })}
			<Bubble.Group class="w-full">
				{@render messageBody(message, nameWidthPixels)}
			</Bubble.Group>
		{/snippet}
		{#snippet footer({ openPicker })}
			{#if (message.reactions ?? []).length > 0}{@render ownReactions(message, openPicker)}{/if}
			{#if replyChip}{@render threadChip(message, replyChip)}{/if}
			{#if isWaitingToSend}<HeldMessageNotice canDiscard={!heldMessages.isSending(message.id)} onDiscard={() => heldMessages.discard(message.id)} />{/if}
			{#if isUnsent}
				<FailedMessageActions
					refusal={outgoing.refusalOf(message.id)}
					isUnanswered={outgoing.isUnanswered(message.id)}
					onRetry={() => void sendAgain(message.id)}
					onDiscard={() => outgoing.discard(message.id)}
				/>
			{/if}
		{/snippet}
	</MessageRow>
{/snippet}

{#snippet liveWorkRows(works: ShownWork[])}
	{#each workBubblesFromTheBottom(works) as work (work.key)}
		<div transition:bubbleArrival data-live-bubble={agent?.externalID} data-continues-above={work.continuesAbove || undefined} class="data-continues-above:-mt-4">
			<div class="py-1">
				<Message.Root align="start">
					{#if !isSessionView}
						{#if work.continuesAbove}
							<Message.Avatar />
						{:else}
							<SenderAvatar person={profileOf(agent)}>
								<PersonAvatar name={agentName()} image={agentPicture} />
							</SenderAvatar>
						{/if}
					{/if}
					<Message.Content>
						{#if !work.continuesAbove}{@render liveRowName(agentName())}{/if}
						<LiveWorkBubble presentation={presentationOf(false)} steps={work.steps} label={text.working} screen={isMyBrowser(work) ? { href: screenPathOf(page.url.pathname), label: text.showScreen } : undefined} />
					</Message.Content>
				</Message.Root>
			</div>
		</div>
	{/each}
{/snippet}

{#snippet typingRows(people: ChannelParticipant[], label: string)}
	{#each people as person (person.externalID)}
		<div transition:bubbleArrival data-live-bubble={person.externalID}>
			<div class="py-1">
				<Message.Root align="start">
					{#if !isSessionView}{@render senderAvatar(person)}{/if}
					<Message.Content>
						{@render liveRowName(person.name)}
						<TypingBubble {label} presentation={presentationOf(false)} />
					</Message.Content>
				</Message.Root>
			</div>
		</div>
	{/each}
{/snippet}

{#snippet sessionGreeting()}
	<Empty.Root class="h-full pb-[var(--dock-height)] max-sm:pt-[calc(var(--app-safe-top)+1.25rem)]">
		<Empty.Header>
			<PersonAvatar name={agentName()} image={agentPicture} class="size-14" />
			<div class="mt-4 grid gap-1">
				{#if greetingName}<p class="text-muted-foreground text-lg leading-snug">{greeting.replace('{name}', greetingName)}</p>{/if}
				<Empty.Title class="text-2xl leading-snug font-semibold tracking-tight">{greetingTitle || text.description}</Empty.Title>
			</div>
		</Empty.Header>
		{#if greetingActions.length > 0}
			<div class="mt-4 flex flex-wrap justify-center gap-2">
				{#each greetingActions as action (action.href)}
					<Button variant="outline" size="sm" class="rounded-full" href={action.href}>{action.label}</Button>
				{/each}
			</div>
		{/if}
	</Empty.Root>
{/snippet}

{#snippet liveRowName(name: string)}
	{#if showSenderNames && name}
		<Message.Header class="-mb-2 px-0">{name}</Message.Header>
	{/if}
{/snippet}

{#snippet timelineRows(items: ChannelTimelineItem[], isInTimeline: boolean)}
	{#each items as item (item.id)}
		{#if item.kind === 'date'}
			<Marker.Root variant="separator">
				<Marker.Content>{item.label}</Marker.Content>
			</Marker.Root>
		{:else}
			<Message.Group class="gap-0">
				{#each item.items as message, index (message.id)}
					<div in:takeOverLiveBubble|global={message.sender.externalID}>
						{@render messageRow(message, index === 0, isInTimeline)}
					</div>
				{/each}
			</Message.Group>
		{/if}
	{/each}
{/snippet}

{#snippet threadBody()}
	<div
		class="relative flex min-h-0 flex-1 flex-col"
		style:--dock-height="{threadDockHeight}px"
		use:receivesFileDrag={threadFileDrag}
	>
	<ConversationFileDropOverlay visible={threadFileDrag.isOver} title={text.dropFilesTitle} description={text.dropFilesDescription} />
	<div class="@container/conversation relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
		<div
			bind:this={threadScroller}
			data-page-scroll={isComposerOutsideOnPhone ? 'bottom' : undefined}
			onscroll={handleThreadScroll}
			use:dismissKeyboardOnScrollBack
			use:chooseMessageOnClick={{ enabled: threadCapture.isCapturing, onChoose: threadCapture.choose }}
			class={['isolate flex min-h-0 flex-1 flex-col-reverse gap-4 [&>:first-child]:mb-auto overflow-x-hidden overflow-y-auto overscroll-y-none px-4 pt-8 pb-[calc(var(--dock-height)+0.25rem)] [scrollbar-gutter:stable]', isSessionView && 'max-sm:pt-(--session-top-inset,4rem) max-sm:[mask-image:linear-gradient(to_bottom,transparent,black_var(--session-top-inset,4rem))]']}
		>
			{#if openThreadRoot}
				{@render typingRows(peopleTypingInThread, threadActivity)}
				{@render liveWorkRows(workShownInThread)}
				{@render timelineRows(reversedThreadTimeline, false)}
			{/if}
		</div>
		{#if threadCapture.isCapturing}
			<MessageCaptureOverlay scroller={threadScroller} firstID={threadCapture.firstID} lastID={threadCapture.lastID} />
		{:else}
			<div class={['pointer-events-none absolute inset-x-0 bottom-(--dock-height) z-10 flex justify-center', isComposerOutsideOnPhone && 'max-sm:bottom-[calc(var(--app-content-bottom-inset)+var(--dock-height))]']}>
				<JumpToLatestButton
					isVisible={threadAnchor.isAwayFromLatest}
					label={jumpToLatestLabel(threadAnchor.unseenCount, text)}
					onclick={scrollThreadToBottom}
				/>
			</div>
		{/if}
	</div>
	<ConversationDock activity={threadAnchor.isAwayFromLatest ? threadActivity : ''} bind:height={threadDockHeight} class={isComposerOutsideOnPhone ? 'max-sm:bottom-(--app-content-bottom-inset)' : undefined}>
		{#if threadCapture.isCapturing}
			<MessageCaptureBar
				scroller={threadScroller}
				chosenIDs={threadCapture.chosenIDs}
				onClearChoice={threadCapture.clearChoice}
				onCancel={threadCapture.end}
				onDone={threadCapture.end}
			/>
		{/if}
		<div class={threadCapture.isCapturing ? 'hidden' : ['contents', isComposerOutsideOnPhone && !composerReplacement && 'max-sm:hidden']}>
		{#if composerReplacement}
		{@render composerReplacement()}
		{:else if !(isComposerOutsideOnPhone && isPhone.current)}
		{#key cacheGeneration}<ChannelComposer
			bind:this={threadComposer}
			isSending={isThreadSending}
			name="thread"
			placeholder={composerPlaceholder ?? text.threadComposerPlaceholder}
			{participants}
			{isGroup}
			editing={isEditingInThread ? editingMessage : undefined}
			draftKey={threadDraftKey}
			onSend={sendThreadReply}
			isStoppable={isSessionStoppable}
			onStop={isSessionView ? stopSession : undefined}
			onSaveEdit={saveMessageEdit}
			onCancelEdit={() => (editingMessage = undefined)}
			onTyping={() => typing.announce(openThreadRoot?.id)}
			onCapture={threadCapture.begin}
			hearsRequester={hearsTheRequester}
		/>{/key}
		{/if}
		</div>
	</ConversationDock>
	</div>
{/snippet}

<div class="relative flex min-h-0 flex-1" data-page-composer={isDirectingPageComposer && hasOutsideComposerReplacement ? 'open' : undefined}>
<div
	class={['flex min-h-0 min-w-0 flex-1 flex-col', isConversationBehindThread && threadSwipe.isRevealingConversation ? 'absolute inset-0' : 'relative', isConversationBehindThread && !threadSwipe.isRevealingConversation && 'hidden']}
	style={isConversationBehindThread ? threadSwipe.conversationStyle : undefined}
	style:--dock-height="{dockHeight}px" use:receivesFileDrag={fileDrag}>
	<ConversationFileDropOverlay visible={fileDrag.isOver} title={text.dropFilesTitle} description={text.dropFilesDescription} />
	<div class="min-h-0 min-w-0 flex-1 overflow-hidden">
		{#if isTimelineShown}
			<div class="@container/conversation relative flex h-full flex-col">
				{#if isLoadingOlder}
					<div class="pointer-events-none absolute inset-x-0 top-2 z-10 flex justify-center">
						<span
							class="bg-background/80 text-muted-foreground inline-flex items-center gap-2 rounded-full px-3 py-1 text-xs shadow-sm backdrop-blur"
							role="status"
						>
							<Spinner class="size-3" />
							{text.loadingOlder}
						</span>
					</div>
				{/if}
				<div
					bind:this={scrollContainer}
					data-page-scroll={isComposerOutsideOnPhone ? 'bottom' : undefined}
					onscroll={handleViewportScroll}
					use:dismissKeyboardOnScrollBack
					use:chooseMessageOnClick={{ enabled: capture.isCapturing, onChoose: capture.choose }}
					class="isolate flex min-h-0 flex-1 flex-col-reverse gap-4 [&>:first-child]:mb-auto overflow-x-hidden overflow-y-auto overscroll-y-none px-4 pt-12 pb-[calc(var(--dock-height)+0.25rem)] [scrollbar-gutter:stable]"
				>
					{#if !isSessionView}
						{@render typingRows(peopleShownTyping, activity)}
					{/if}
					{@render liveWorkRows(workShownInTimeline)}
					{@render timelineRows(reversedTimeline, true)}
				</div>
				{#if capture.isCapturing}
					<MessageCaptureOverlay scroller={scrollContainer} firstID={capture.firstID} lastID={capture.lastID} />
				{/if}
				{#if !capture.isCapturing}
					<div class={['pointer-events-none absolute inset-x-0 bottom-(--dock-height) z-10 flex justify-center', isComposerOutsideOnPhone && 'max-sm:bottom-[calc(var(--app-content-bottom-inset)+var(--dock-height))]']}>
						<JumpToLatestButton
							isVisible={conversationAnchor.isAwayFromLatest}
							label={jumpToLatestLabel(conversationAnchor.unseenCount, text)}
							onclick={scrollToBottom}
						/>
					</div>
				{/if}
			</div>
		{:else}
			<div class="h-full" data-page-scroll={isComposerOutsideOnPhone ? 'bottom' : undefined}>
				{#if isSessionGreetingShown}
					{@render sessionGreeting()}
				{:else if isSessionView && isSessionLoading}
					<SessionLoadingSkeleton label={text.loadingMessages} />
				{:else if !hasLoadedOnce}
					<ChannelLoadingSkeleton label={text.loadingMessages} {showSenderNames} />
				{:else if hasNothingButFailure && isOfflineNoticeShown}
					<div class="h-full"></div>
				{:else if hasNothingButFailure}
					<ChannelLoadFailure class="h-full pb-[var(--dock-height)]" title={text.loadMessagesFailed} retry={loadConversation} />
				{:else}
					<Empty.Root class="h-full pb-[var(--dock-height)]">
						<Empty.Header>
							<Empty.Media variant="icon"><MessageCircleDashedIcon /></Empty.Media>
							<Empty.Title>{text.emptyTitle}</Empty.Title>
							<Empty.Description>{text.emptyDescription}</Empty.Description>
						</Empty.Header>
					</Empty.Root>
				{/if}
			</div>
		{/if}
	</div>
	<ConversationDock activity={conversationAnchor.isAwayFromLatest ? activity : ''} bind:height={dockHeight} class={isComposerOutsideOnPhone ? 'max-sm:bottom-(--app-content-bottom-inset)' : undefined}>
		{#if capture.isCapturing}
			<MessageCaptureBar
				scroller={scrollContainer}
				chosenIDs={capture.chosenIDs}
				onClearChoice={capture.clearChoice}
				onCancel={capture.end}
				onDone={capture.end}
			/>
		{/if}
		<div class={capture.isCapturing ? 'hidden' : ['contents', isComposerOutsideOnPhone && !composerReplacement && 'max-sm:hidden']} inert={isAwaitingChannel} aria-hidden={isAwaitingChannel ? 'true' : undefined}>
		{#if composerReplacement}
		{@render composerReplacement()}
		{:else if !(isComposerOutsideOnPhone && isPhone.current)}
		{#key cacheGeneration}
		<ChannelComposer
			bind:this={conversationComposer}
			disabled={isAwaitingChannel}
			{isSending}
			name="conversation"
			placeholder={composerPlaceholder ?? text.composerPlaceholder}
			{participants}
			{isGroup}
			editing={isEditingInThread ? undefined : editingMessage}
			draftKey={conversationDraftKey}
			onSend={sendToConversation}
			onSaveEdit={saveMessageEdit}
			onCancelEdit={() => (editingMessage = undefined)}
			onTyping={() => typing.announce()}
			onCapture={capture.begin}
			hearsRequester={hearsTheRequester}
		/>
		{/key}
		{/if}
		</div>
	</ConversationDock>
</div>
{#if threadLayout === 'focus' && openThreadRoot}
	<section
		bind:this={threadSwipe.threadElement}
		class="bg-background relative z-10 flex min-h-0 min-w-0 flex-1 flex-col"
		style={threadSwipe.threadStyle}
		aria-label={text.threadTitle}
		use:followFingerSwipe={threadSwipe.swipeOptions({ leave: closeThread, disabled: isSessionView })}
	>
		{@render threadBody()}
	</section>
{/if}
{#if threadLayout === 'inline' && openThreadRoot}
	<aside class="flex min-h-0 w-full max-w-md flex-col border-l">
		<header class="flex items-center justify-between gap-2 border-b p-3">
			<div class="flex flex-col gap-0.5">
				<div class="flex items-center gap-2 text-sm font-medium">
					<MessageSquareIcon class="size-4" />
					{text.threadTitle}
				</div>
				{#if openThreadRoot.thread}
					<span class="text-muted-foreground text-xs">
						{openThreadRoot.thread.replyCount}{text.repliesSuffix}
					</span>
				{/if}
			</div>
			<Button
				variant="ghost"
				size="icon-sm"
				aria-label={text.closeThread}
				onclick={closeThread}
			>
				<XIcon />
			</Button>
		</header>
		{@render threadBody()}
	</aside>
{/if}
</div>

<svelte:document onvisibilitychange={() => (isPageVisible = document.visibilityState === 'visible')} />
<ChannelLightbox bind:view={lightbox} />

{#if threadLayout === 'sheet'}
	<Sheet.Root
		open={!!openThreadRoot}
		onOpenChange={(open) => {
			if (!open) closeThread();
		}}
	>
		<Sheet.Content
			side="right"
			class="flex w-full flex-col gap-0 p-0 sm:max-w-md"
			onInteractOutside={(event) => {
				if (event.target instanceof Element && event.target.closest('[data-channel-lightbox]')) event.preventDefault();
			}}
			onEscapeKeydown={(event) => {
				if (lightbox) {
					event.preventDefault();
					lightbox = null;
					return;
				}
				if (!editingMessage) return;
				event.preventDefault();
				editingMessage = undefined;
			}}
		>
			<Sheet.Header class="border-b">
				<Sheet.Title>{text.threadTitle}</Sheet.Title>
			</Sheet.Header>
			{@render threadBody()}
		</Sheet.Content>
	</Sheet.Root>
{/if}

<ReportDialog flow={messageReport} />
