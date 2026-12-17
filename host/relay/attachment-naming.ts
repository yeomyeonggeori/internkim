import { reasonOf } from './failure';

export const attachmentsPath = '/attachments';

export type AttachmentNaming = { conversationID: string; messageID: string; digests: string[] };

export type NamingRecord = { name: (naming: AttachmentNaming) => Promise<void> };

export type NamedCount = { released: number; named: number };

export type NamedAttachmentsRecord = { nameExactly: (digests: string[]) => Promise<NamedCount> };

export type MessengerNames = () => Promise<string[]>;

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

function countIn(data: unknown): NamedCount {
	const [row] = Array.isArray(data) ? data : [];
	if (!isRecord(row)) return { released: 0, named: 0 };
	return { released: typeof row.released === 'number' ? row.released : 0, named: typeof row.named === 'number' ? row.named : 0 };
}

export function namedAttachmentsRecordOf(client: RecordCaller): NamedAttachmentsRecord {
	return {
		nameExactly: async (digests) => {
			const { data, error } = await client.rpc('file_messages_name_exactly', { named_digests: digests });
			if (error) throw new Error(`the record would not take the ${digests.length} digests live messages name: ${error.message}`);
			return countIn(data);
		}
	};
}

function wholeDigestList(answer: unknown): string[] {
	const digests = isRecord(answer) ? answer.digests : undefined;
	if (!Array.isArray(digests)) throw new Error('admind answered without the list of digests live messages name');
	const malformed = digests.find((digest) => typeof digest !== 'string' || !digestPattern.test(digest));
	if (malformed !== undefined) throw new Error(`admind named ${JSON.stringify(malformed)}, which is no digest`);
	return digests;
}

export function messengerNamesOf(ask: () => Promise<Response>): MessengerNames {
	return async () => {
		const response = await ask();
		if (!response.ok) throw new Error(`admind would not say what live messages name: ${response.status} ${await response.text()}`);
		return wholeDigestList(await response.json());
	};
}

export function countingNamedAttachments(record: NamedAttachmentsRecord, messengerNames: MessengerNames, report: (line: string) => void): () => Promise<void> {
	return async () => {
		try {
			const { released, named } = await record.nameExactly(await messengerNames());
			report(`the record let go of ${released} attachments no live message names and named ${named} it had missed`);
		} catch (failure) {
			report(`nothing was counted this time, so the record keeps what it holds: ${reasonOf(failure)}`);
		}
	};
}
