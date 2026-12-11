import { feelHaptic } from '$lib/native-shell/haptics';
import { attachmentKindOf } from '$lib/messenger/attachment-kind';
import { isRefusedAsTooLarge } from '$lib/transfer/store-upload';
import { HostUnreachableError, ServerOfflineError } from '$lib/host-presence';
import type {
	ChannelKeptAttachment,
	ChannelMessage,
	ChannelMessageAttachment,
	ChannelParticipant,
	ChannelStagedAttachment
} from './channel-api';
import type { OutgoingMessage } from './channel-composer.svelte';
import { keptAttachmentsOf, stagedPreviewsOf, type HeldDraft, type HeldMessage } from './held-messages.svelte';

export type OutgoingEntry = {
	message: ChannelMessage;
	draft: OutgoingMessage;
	sendID: string;
	staged?: ChannelStagedAttachment[];
	isStagingSpent?: boolean;
	channelID: string | undefined;
	threadRootID: string | undefined;
	hasFailed: boolean;
	isTooLarge: boolean;
	isUnanswered: boolean;
	deliveredSerial?: number;
	keptFailureID?: string;
};

function previewsOf(messageID: string, draft: OutgoingMessage): ChannelMessageAttachment[] {
	return draft.attachments.map((attachment, index) => ({
		kind: attachmentKindOf(attachment.contentType),
		url: `${messageID}-attachment-${index}`,
		source: URL.createObjectURL(attachment.content),
		filename: attachment.filename,
		mimeType: attachment.contentType,
		sizeBytes: attachment.content.size
	}));
}

function releasePreviews(entry: OutgoingEntry): void {
	for (const attachment of entry.message.attachments ?? []) URL.revokeObjectURL(attachment.source ?? '');
}

function heldDraftOf(entry: OutgoingEntry): HeldDraft | undefined {
	if (!entry.channelID || !entry.staged) return undefined;
	return {
		channelID: entry.channelID,
		threadRootID: entry.threadRootID,
		text: entry.draft.text,
		attachments: entry.staged,
		mentions: entry.draft.mentions,
		sender: entry.message.sender,
		sentAt: entry.message.sentAt,
		sendID: entry.sendID
	};
}

function failedEntryOf(message: HeldMessage): OutgoingEntry {
	return {
		message: {
			id: message.id,
			threadRootId: message.threadRootID,
			sender: message.sender,
			text: message.text,
			sentAt: message.sentAt,
			attachments: stagedPreviewsOf(message.id, message.attachments)
		},
		draft: { text: message.text, attachments: [], mentions: message.mentions },
		sendID: message.sendID,
		staged: message.attachments,
		channelID: message.channelID,
		threadRootID: message.threadRootID,
		hasFailed: true,
		isTooLarge: false,
		isUnanswered: false,
		keptFailureID: message.id
	};
}

function shownMessageOf(entry: OutgoingEntry): ChannelMessage {
	const isUploading = !entry.hasFailed && entry.deliveredSerial === undefined;
	return {
		...entry.message,
		attachments: entry.message.attachments?.map((attachment) => ({ ...attachment, isUploading }))
	};
}

export function createOutgoingMessages(options: {
	sender: () => ChannelParticipant;
	stage: (attachments: OutgoingMessage['attachments']) => Promise<ChannelStagedAttachment[] | undefined>;
	keep: (file: ChannelStagedAttachment) => Promise<ChannelKeptAttachment>;
	deliver: (entry: OutgoingEntry, attachments: ChannelKeptAttachment[] | undefined) => Promise<void>;
	hold: (draft: HeldDraft) => boolean;
	afterDelivered: (entry: OutgoingEntry) => Promise<void>;
	keepFailed: (draft: HeldDraft) => HeldMessage | undefined;
	replaceFailed: (messageID: string, draft: HeldDraft) => void;
	forgetFailed: (messageID: string) => void;
}) {
	let entries = $state<OutgoingEntry[]>([]);
	let serial = 0;
	let deliveredSerial = 0;

	function replace(messageID: string, change: Partial<OutgoingEntry>): void {
		entries = entries.map((entry) => (entry.message.id === messageID ? { ...entry, ...change } : entry));
	}

	function keepOnly(isKept: (entry: OutgoingEntry) => boolean): void {
		for (const entry of entries) if (!isKept(entry)) releasePreviews(entry);
		entries = entries.filter(isKept);
	}

	function isHandedOver(entry: OutgoingEntry, failure: unknown): boolean {
		if (!(failure instanceof ServerOfflineError)) return false;
		const draft = heldDraftOf(entry);
		return draft !== undefined && options.hold(draft);
	}

	function keptFailureIDOf(entry: OutgoingEntry): string | undefined {
		const draft = heldDraftOf(entry);
		if (entry.keptFailureID) {
			if (draft) options.replaceFailed(entry.keptFailureID, draft);
			return entry.keptFailureID;
		}
		if (!entries.some((candidate) => candidate.message.id === entry.message.id)) return undefined;
		if (!draft) return undefined;
		return options.keepFailed(draft)?.id;
	}

	function forgetKeptFailureOf(entry: OutgoingEntry): void {
		if (!entry.keptFailureID) return;
		options.forgetFailed(entry.keptFailureID);
	}

	async function stagedFilesOf(entry: OutgoingEntry): Promise<ChannelStagedAttachment[] | undefined> {
		const { staged } = entry;
		if (!staged) return options.stage(entry.draft.attachments);
		const restaged = await options.stage(entry.draft.attachments.filter((_attachment, index) => !staged[index]?.kept));
		if (!restaged) return undefined;
		return staged.map((file) => (file.kept ? file : (restaged.shift() ?? file)));
	}

	async function stagedEntryOf(entry: OutgoingEntry): Promise<OutgoingEntry> {
		if (entry.staged && !entry.isStagingSpent) return entry;
		const staged = await stagedFilesOf(entry);
		replace(entry.message.id, { staged, isStagingSpent: false });
		return { ...entry, staged, isStagingSpent: false };
	}

	function isStagingSpentBy(entry: OutgoingEntry, failure: unknown): boolean {
		if (failure instanceof ServerOfflineError || !entry.staged) return false;
		const hasEveryFileToRestage = entry.draft.attachments.length === entry.staged.length;
		return hasEveryFileToRestage && entry.staged.some((file) => !file.kept);
	}

	function settleFailure(entry: OutgoingEntry, failure: unknown): void {
		if (isHandedOver(entry, failure)) {
			forgetKeptFailureOf(entry);
			keepOnly((candidate) => candidate.message.id !== entry.message.id);
			return;
		}
		replace(entry.message.id, {
			hasFailed: true,
			isTooLarge: isRefusedAsTooLarge(failure),
			isUnanswered: failure instanceof HostUnreachableError,
			isStagingSpent: isStagingSpentBy(entry, failure),
			keptFailureID: keptFailureIDOf(entry)
		});
		feelHaptic('failure');
	}

	function settleDelivered(entry: OutgoingEntry): void {
		forgetKeptFailureOf(entry);
		deliveredSerial++;
		replace(entry.message.id, { deliveredSerial });
		void options.afterDelivered(entry);
	}

	async function attempt(entry: OutgoingEntry): Promise<void> {
		let current = entry;
		const remember = (staged: ChannelStagedAttachment[]): void => {
			current = { ...current, staged };
			replace(entry.message.id, { staged });
		};
		try {
			current = await stagedEntryOf(entry);
			const kept = current.staged ? await keptAttachmentsOf(current.staged, options.keep, remember) : undefined;
			await options.deliver(current, kept);
		} catch (failure) {
			settleFailure(current, failure);
			return;
		}
		settleDelivered(current);
	}

	return {
		messagesIn(channelID: string | undefined): ChannelMessage[] {
			return entries.filter((entry) => entry.channelID === channelID).map(shownMessageOf);
		},
		deliveredSoFar(): number {
			return deliveredSerial;
		},
		forgetDeliveredThrough(serialSeen: number, channelID?: string): void {
			keepOnly(
				(entry) =>
					entry.deliveredSerial === undefined ||
					entry.deliveredSerial > serialSeen ||
					(channelID !== undefined && entry.channelID !== channelID)
			);
		},
		clear(): void {
			keepOnly(() => false);
		},
		hasFailed(messageID: string): boolean {
			return entries.some((entry) => entry.message.id === messageID && entry.hasFailed);
		},
		isTooLarge(messageID: string): boolean {
			return entries.some((entry) => entry.message.id === messageID && entry.hasFailed && entry.isTooLarge);
		},
		isUnanswered(messageID: string): boolean {
			return entries.some((entry) => entry.message.id === messageID && entry.hasFailed && entry.isUnanswered);
		},
		send(draft: OutgoingMessage, channelID: string | undefined, threadRootID?: string): Promise<void> {
			const messageID = `pending-${serial++}`;
			const entry: OutgoingEntry = {
				message: {
					id: messageID,
					threadRootId: threadRootID,
					sender: options.sender(),
					text: draft.text,
					sentAt: new Date().toISOString(),
					attachments: previewsOf(messageID, draft)
				},
				draft,
				sendID: crypto.randomUUID(),
				channelID,
				threadRootID,
				hasFailed: false,
				isTooLarge: false,
				isUnanswered: false
			};
			entries = [...entries, entry];
			return attempt(entry);
		},
		retry(messageID: string): Promise<void> {
			const entry = entries.find((candidate) => candidate.message.id === messageID && candidate.hasFailed);
			if (!entry) return Promise.resolve();
			replace(messageID, { hasFailed: false, isTooLarge: false, isUnanswered: false });
			return attempt({ ...entry, hasFailed: false, isTooLarge: false, isUnanswered: false });
		},
		adoptFailed(message: HeldMessage): void {
			if (entries.some((entry) => entry.keptFailureID === message.id)) return;
			entries = [...entries, failedEntryOf(message)];
		},
		discard(messageID: string): void {
			const discarded = entries.find((entry) => entry.message.id === messageID);
			if (discarded) forgetKeptFailureOf(discarded);
			keepOnly((entry) => entry.message.id !== messageID);
		}
	};
}
