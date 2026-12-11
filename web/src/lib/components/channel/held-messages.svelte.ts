import { ServerOfflineError } from '$lib/host-presence';
import type { DraftMentions } from '$lib/messenger/mention-draft';
import type {
	ChannelKeptAttachment,
	ChannelMessage,
	ChannelMessageAttachment,
	ChannelParticipant,
	ChannelStagedAttachment
} from './channel-api';
import { attachmentKindOf } from '$lib/messenger/attachment-kind';

export type HeldDraft = {
	channelID: string;
	threadRootID?: string;
	text: string;
	attachments: ChannelStagedAttachment[];
	mentions: DraftMentions;
	sender: ChannelParticipant;
	sentAt: string;
	sendID: string;
};

export type HeldMessage = HeldDraft & { id: string; scopeKey: string };

export type StoredHeldMessage = HeldMessage & { hasFailed: boolean };

export type HeldMessageStorage = {
	read: (scopeKey: string) => StoredHeldMessage[];
	add: (message: HeldMessage) => void;
	replace: (message: HeldMessage) => void;
	remove: (scopeKey: string, messageID: string) => void;
	markFailed: (scopeKey: string, messageID: string) => void;
	forgetScope: (scopeKey: string) => void;
};

export type HeldMessageClaim = (scopeKey: string, work: () => Promise<void>) => Promise<void>;

export type SettledHeldMessage = { message: HeldMessage; isDeliveredHere: boolean };

type HeldEntry = { message: HeldMessage; isSending: boolean; deliveredSerial?: number };

export type HeldMessages = ReturnType<typeof createHeldMessages>;

export function stagedPreviewsOf(messageID: string, staged: ChannelStagedAttachment[]): ChannelMessageAttachment[] {
	return staged.map((attachment, index) => ({
		kind: attachmentKindOf(attachment.contentType),
		url: `${messageID}-attachment-${index}`,
		filename: attachment.filename,
		mimeType: attachment.contentType,
		sizeBytes: attachment.sizeBytes,
		isUploading: true
	}));
}

export async function keptAttachmentsOf(
	files: ChannelStagedAttachment[],
	keep: (file: ChannelStagedAttachment) => Promise<ChannelKeptAttachment>,
	remember: (files: ChannelStagedAttachment[]) => void
): Promise<ChannelKeptAttachment[]> {
	let current = files;
	const kept: ChannelKeptAttachment[] = [];
	for (const [index, file] of files.entries()) {
		const keptFile = file.kept ?? (await keep(file));
		kept.push(keptFile);
		if (file.kept) continue;
		current = current.map((candidate, at) => (at === index ? { ...candidate, kept: keptFile } : candidate));
		remember(current);
	}
	return kept;
}

function shownMessageOf(entry: HeldEntry): ChannelMessage {
	const { message } = entry;
	return {
		id: message.id,
		threadRootId: message.threadRootID,
		sender: message.sender,
		text: message.text,
		sentAt: message.sentAt,
		attachments: stagedPreviewsOf(message.id, message.attachments)
	};
}

function withoutStatus(stored: StoredHeldMessage): HeldMessage {
	const { hasFailed: _hasFailed, ...message } = stored;
	return message;
}

export function createHeldMessages(options: {
	keep: (file: ChannelStagedAttachment) => Promise<ChannelKeptAttachment>;
	deliver: (message: HeldMessage, attachments: ChannelKeptAttachment[]) => Promise<void>;
	waitForCompanyApp: () => Promise<void>;
	storage: HeldMessageStorage;
	claim: HeldMessageClaim | undefined;
	currentScopeKey: () => string;
	newID: () => string;
}) {
	let entries = $state<HeldEntry[]>([]);
	let failures = $state<HeldMessage[]>([]);
	let deliveredSerial = $state(0);
	let resending = Promise.resolve();
	const knownScopeKeys = new Set<string>();
	const settledListeners = new Set<(settled: SettledHeldMessage) => void>();

	function entryOf(messageID: string): HeldEntry | undefined {
		return entries.find((entry) => entry.message.id === messageID);
	}

	function isWaiting(messageID: string): boolean {
		const entry = entryOf(messageID);
		return entry !== undefined && entry.deliveredSerial === undefined;
	}

	function isStillStoredWaiting(message: HeldMessage): boolean {
		return options.storage.read(message.scopeKey).some((stored) => stored.id === message.id && !stored.hasFailed);
	}

	function setSending(messageID: string, isSending: boolean): void {
		entries = entries.map((entry) => (entry.message.id === messageID ? { ...entry, isSending } : entry));
	}

	function announce(settled: SettledHeldMessage): void {
		for (const listener of settledListeners) listener(settled);
	}

	function markDelivered(message: HeldMessage): void {
		options.storage.remove(message.scopeKey, message.id);
		deliveredSerial += 1;
		const serial = deliveredSerial;
		entries = entries.map((entry) =>
			entry.message.id === message.id ? { ...entry, isSending: false, deliveredSerial: serial } : entry
		);
		announce({ message, isDeliveredHere: true });
	}

	function remember(message: HeldMessage): void {
		options.storage.replace(message);
		entries = entries.map((entry) => (entry.message.id === message.id ? { ...entry, message } : entry));
	}

	function markFailed(message: HeldMessage): void {
		options.storage.markFailed(message.scopeKey, message.id);
		entries = entries.filter((entry) => entry.message.id !== message.id);
		failures = [...failures, message];
	}

	function dropTakenElsewhere(message: HeldMessage): void {
		entries = entries.filter((entry) => entry.message.id !== message.id);
		announce({ message, isDeliveredHere: false });
	}

	async function deliverClaimed(message: HeldMessage): Promise<boolean> {
		if (!isWaiting(message.id)) return false;
		if (!isStillStoredWaiting(message)) {
			dropTakenElsewhere(message);
			return false;
		}
		setSending(message.id, true);
		const stored = options.storage.read(message.scopeKey).find((candidate) => candidate.id === message.id);
		let current = stored ? withoutStatus(stored) : message;
		try {
			const kept = await keptAttachmentsOf(current.attachments, options.keep, (attachments) => {
				current = { ...current, attachments };
				remember(current);
			});
			await options.deliver(current, kept);
		} catch (failure) {
			if (failure instanceof ServerOfflineError) {
				setSending(message.id, false);
				return true;
			}
			markFailed(current);
			return false;
		}
		markDelivered(current);
		return false;
	}

	async function resendWhenCompanyAppIsBack(claim: HeldMessageClaim, message: HeldMessage): Promise<void> {
		let isRefusedWhileOffline = true;
		while (isRefusedWhileOffline && isWaiting(message.id)) {
			await options.waitForCompanyApp();
			if (!isWaiting(message.id) || message.scopeKey !== options.currentScopeKey()) return;
			await claim(message.scopeKey, async () => {
				isRefusedWhileOffline = await deliverClaimed(message);
			});
		}
	}

	function resendInOrder(claim: HeldMessageClaim, message: HeldMessage): void {
		resending = resending
			.then(() => resendWhenCompanyAppIsBack(claim, message))
			.catch((failure: unknown) => console.warn('a held message could not be sent again', failure));
	}

	return {
		hold(draft: HeldDraft): boolean {
			const scopeKey = options.currentScopeKey();
			const { claim } = options;
			if (!scopeKey || !claim) return false;
			const message: HeldMessage = { ...draft, id: options.newID(), scopeKey };
			knownScopeKeys.add(scopeKey);
			options.storage.add(message);
			entries = [...entries, { message, isSending: false }];
			resendInOrder(claim, message);
			return true;
		},
		restore(scopeKey: string): void {
			const { claim } = options;
			if (!claim || !scopeKey || scopeKey !== options.currentScopeKey()) return;
			knownScopeKeys.add(scopeKey);
			const knownIDs = new Set([...entries.map((entry) => entry.message.id), ...failures.map((message) => message.id)]);
			const stored = options.storage.read(scopeKey).filter((message) => message.scopeKey === scopeKey && !knownIDs.has(message.id));
			const waiting = stored.filter((message) => !message.hasFailed).map(withoutStatus);
			const failed = stored.filter((message) => message.hasFailed).map(withoutStatus);
			if (failed.length > 0) failures = [...failures, ...failed];
			if (waiting.length === 0) return;
			entries = [...entries, ...waiting.map((message) => ({ message, isSending: false }))];
			for (const message of waiting) resendInOrder(claim, message);
		},
		messagesIn(channelID: string | undefined): ChannelMessage[] {
			return entries.filter((entry) => entry.message.channelID === channelID).map(shownMessageOf);
		},
		isHeld(messageID: string): boolean {
			return isWaiting(messageID);
		},
		isSending(messageID: string): boolean {
			return entryOf(messageID)?.isSending === true;
		},
		discard(messageID: string): void {
			const discarded = entryOf(messageID);
			if (!discarded || discarded.isSending) return;
			entries = entries.filter((entry) => entry.message.id !== messageID);
			options.storage.remove(discarded.message.scopeKey, messageID);
		},
		onSettled(listener: (settled: SettledHeldMessage) => void): () => void {
			settledListeners.add(listener);
			return () => {
				settledListeners.delete(listener);
			};
		},
		deliveredSoFar(): number {
			return deliveredSerial;
		},
		forgetDeliveredThrough(serialSeen: number): void {
			entries = entries.filter((entry) => entry.deliveredSerial === undefined || entry.deliveredSerial > serialSeen);
		},
		keepFailed(draft: HeldDraft): HeldMessage | undefined {
			const scopeKey = options.currentScopeKey();
			if (!scopeKey) return undefined;
			const message: HeldMessage = { ...draft, id: options.newID(), scopeKey };
			knownScopeKeys.add(scopeKey);
			options.storage.add(message);
			options.storage.markFailed(scopeKey, message.id);
			failures = [...failures, message];
			return message;
		},
		replaceFailed(messageID: string, draft: HeldDraft): void {
			const earlier = failures.find((failure) => failure.id === messageID);
			if (!earlier) return;
			const message: HeldMessage = { ...draft, id: messageID, scopeKey: earlier.scopeKey };
			options.storage.replace(message);
			failures = failures.map((failure) => (failure.id === messageID ? message : failure));
		},
		forgetFailed(messageID: string): void {
			const forgotten = failures.find((message) => message.id === messageID);
			if (!forgotten) return;
			failures = failures.filter((message) => message.id !== messageID);
			options.storage.remove(forgotten.scopeKey, messageID);
		},
		failuresIn(channelID: string | undefined): HeldMessage[] {
			return failures.filter((message) => message.channelID === channelID);
		},
		forgetAll(): void {
			entries = [];
			failures = [];
			for (const scopeKey of knownScopeKeys) options.storage.forgetScope(scopeKey);
			knownScopeKeys.clear();
		}
	};
}
