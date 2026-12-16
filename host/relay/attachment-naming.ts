export const attachmentsPath = '/attachments';

export type AttachmentNaming = { conversationID: string; messageID: string; digests: string[] };

export type NamingRecord = { name: (naming: AttachmentNaming) => Promise<void> };

type RecordAnswer = { data: unknown; error: { message: string } | null };

type RecordCaller = { rpc: (name: string, input?: Record<string, unknown>) => PromiseLike<RecordAnswer> };

const digestPattern = /^[0-9a-f]{64}$/;

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function readAttachmentNaming(offered: unknown): AttachmentNaming | null {
	if (!isRecord(offered)) return null;
	const { conversationID, messageID, digests } = offered;
	if (typeof conversationID !== 'string' || !conversationID || typeof messageID !== 'string' || !messageID) return null;
	if (!Array.isArray(digests)) return null;
	return { conversationID, messageID, digests: digests.filter((digest): digest is string => typeof digest === 'string' && digestPattern.test(digest)) };
}

export function namingRecordOf(client: RecordCaller): NamingRecord {
	return {
		name: async ({ conversationID, messageID, digests }) => {
			const { error } = await client.rpc('file_message_names', { conversation: conversationID, message: messageID, named_digests: digests });
			if (error) throw new Error(`the record would not take what message ${messageID} names: ${error.message}`);
		}
	};
}
