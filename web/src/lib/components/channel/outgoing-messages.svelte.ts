import { feelHaptic } from '$lib/native-shell/haptics';
import { attachmentKindOf } from '$lib/messenger/attachment-kind';
import { isGoneFromTheStore } from '$lib/transfer/host-transfer';
import { refusalOf, type FileRefusal } from '$lib/file-store/store';
import { HostUnreachableError, ServerOfflineError } from '$lib/host-presence';
import { MessengerRefusal } from '$lib/messenger/messenger-api';
import { blockedReason } from '../../../../../host/relay/blocked-reason';
import type {
	ChannelKeptAttachment,
	ChannelMessage,
	ChannelMessageAttachment,
	ChannelParticipant,
	ChannelStagedAttachment
} from './channel-api';
import type { OutgoingMessage } from './channel-composer.svelte';
import { keptAttachmentsOf, stagedPreviewsOf, type HeldDraft, type HeldMessage } from './held-messages.svelte';

export type SendRefusal = FileRefusal | 'blocked';

function sendRefusalOf(failure: unknown): SendRefusal | undefined {
	if (failure instanceof MessengerRefusal && failure.reason === blockedReason) return 'blocked';
	return refusalOf(failure);
}

export type OutgoingEntry = {
	message: ChannelMessage;
	draft: OutgoingMessage;
	sendID: string;
	staged?: ChannelStagedAttachment[];
	channelID: string | undefined;
	threadRootID: string | undefined;
	hasFailed: boolean;
	refusal?: SendRefusal;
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
	if (!entry.channelID || !entry.staged || entry.draft.isTemporary) return undefined;
	return {
		channelID: entry.channelID,
		threadRootID: entry.threadRootID,
		text: entry.draft.text,
		attachments: entry.staged,
		mentions: entry.draft.mentions,
		sender: entry.message.sender,
		sentAt: entry.message.sentAt,
		sendID: entry.sendID,
		isTranscribed: entry.draft.isTranscribed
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
		draft: { text: message.text, attachments: [], mentions: message.mentions, isTranscribed: message.isTranscribed },
		sendID: message.sendID,
		staged: message.attachments,
		channelID: message.channelID,
		threadRootID: message.threadRootID,
		hasFailed: true,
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

	async function stagedAgain(draft: OutgoingMessage, staged: ChannelStagedAttachment[]): Promise<ChannelStagedAttachment[] | undefined> {
		const hasEveryFileToStage = draft.attachments.length === staged.length;
		if (!hasEveryFileToStage) return undefined;
		const restaged = await options.stage(draft.attachments.filter((_attachment, index) => !staged[index]?.kept));
		return restaged && staged.map((file) => (file.kept ? file : (restaged.shift() ?? file)));
	}

	function settleFailure(entry: OutgoingEntry, failure: unknown): void {
		if (isHandedOver(entry, failure)) {
			forgetKeptFailureOf(entry);
			keepOnly((candidate) => candidate.message.id !== entry.message.id);
			return;
		}
		replace(entry.message.id, {
			hasFailed: true,
			refusal: sendRefusalOf(failure),
			isUnanswered: failure instanceof HostUnreachableError,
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
		const keepEvery = async (staged: ChannelStagedAttachment[]): Promise<ChannelKeptAttachment[]> => {
			remember(staged);
			return keptAttachmentsOf(staged, options.keep, remember);
		};
		const keepOrStageAgain = async (staged: ChannelStagedAttachment[]): Promise<ChannelKeptAttachment[]> => {
			try {
				return await keepEvery(staged);
			} catch (failure) {
				const restaged = isGoneFromTheStore(failure) && (await stagedAgain(entry.draft, current.staged ?? staged));
				if (!restaged) throw failure;
				return keepEvery(restaged);
			}
		};
		try {
			const staged = entry.staged ?? (await options.stage(entry.draft.attachments));
			const kept = staged && (await keepOrStageAgain(staged));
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
		refusalOf(messageID: string): SendRefusal | undefined {
			return entries.find((entry) => entry.message.id === messageID && entry.hasFailed)?.refusal;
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
				isUnanswered: false
			};
			entries = [...entries, entry];
			return attempt(entry);
		},
		retry(messageID: string): Promise<void> {
			const entry = entries.find((candidate) => candidate.message.id === messageID && candidate.hasFailed);
			if (!entry) return Promise.resolve();
			replace(messageID, { hasFailed: false, refusal: undefined, isUnanswered: false });
			return attempt({ ...entry, hasFailed: false, refusal: undefined, isUnanswered: false });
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
