import { describe, expect, test } from 'bun:test';
import {
	countingNamedAttachments,
	messengerNamesOf,
	namedAttachmentsRecordOf,
	namingRecordOf,
	readAttachmentNaming,
	type AttachmentNaming,
	type NamedAttachmentsRecord
} from './attachment-naming';

const kept = 'a'.repeat(64);
const other = 'b'.repeat(64);

function centralRecord() {
	const names = new Map<string, Set<string>>();
	const client = {
		rpc: async (_name: string, input: Record<string, unknown> = {}) => {
			const digests = input.named_digests;
			names.set(String(input.message), new Set(Array.isArray(digests) ? digests.map(String) : []));
			return { data: null, error: null };
		}
	};
	const isNamed = (digest: string) => [...names.values()].some((named) => named.has(digest));
	return { client, isNamed };
}

function heard(naming: AttachmentNaming): AttachmentNaming {
	const read = readAttachmentNaming(JSON.parse(JSON.stringify(naming)));
	if (!read) throw new Error('the relay refused what chatd said');
	return read;
}

describe('what a message names', () => {
	test('is read from what chatd tells, keeping only digests', () => {
		expect(readAttachmentNaming({ conversationID: 'dm-1', messageID: 'm-1', digests: [kept, 'x', 7] })).toEqual({
			conversationID: 'dm-1',
			messageID: 'm-1',
			digests: [kept]
		});
		expect(readAttachmentNaming({ conversationID: 'dm-1', digests: [] })).toBeNull();
		expect(readAttachmentNaming({ conversationID: 'dm-1', messageID: 'm-1' })).toBeNull();
	});

	test('a deletion heard by a relay started after the message was sent still lets its file go', async () => {
		const record = centralRecord();
		await namingRecordOf(record.client).name(heard({ conversationID: 'dm-1', messageID: 'm-1', digests: [kept] }));
		const restarted = namingRecordOf(record.client);
		await restarted.name(heard({ conversationID: 'dm-1', messageID: 'm-1', digests: [] }));
		expect(record.isNamed(kept)).toBe(false);
	});

	test('an edit that drops a file and a file another message names', async () => {
		const record = centralRecord();
		const names = namingRecordOf(record.client);
		await names.name(heard({ conversationID: 'room-1', messageID: 'm-1', digests: [kept, other] }));
		await names.name(heard({ conversationID: 'room-2', messageID: 'm-2', digests: [other] }));
		await names.name(heard({ conversationID: 'room-1', messageID: 'm-1', digests: [] }));
		expect(record.isNamed(kept)).toBe(false);
		expect(record.isNamed(other)).toBe(true);
	});

	test('a refusal from the record is said, not swallowed', async () => {
		const refusing = { rpc: async () => ({ data: null, error: { message: 'only the computer that holds the company' } }) };
		await expect(namingRecordOf(refusing).name({ conversationID: 'dm-1', messageID: 'm-1', digests: [] })).rejects.toThrow('m-1');
	});
});

function countingRecord(): NamedAttachmentsRecord & { sent: string[][] } {
	const sent: string[][] = [];
	return {
		sent,
		nameExactly: async (digests) => {
			sent.push(digests);
			return { released: 1, named: 0 };
		}
	};
}

describe('what every live message names, counted once a day', () => {
	test('sends the whole list admind read from the messenger', async () => {
		const record = countingRecord();
		const reported: string[] = [];
		const messenger = messengerNamesOf(async () => Response.json({ digests: [kept, other] }));
		await countingNamedAttachments(record, messenger, (line) => reported.push(line))();
		expect(record.sent).toEqual([[kept, other]]);
		expect(reported[0]).toContain('let go of 1');
	});

	test('sends an empty list when admind read the messenger and no live message names a file', async () => {
		const record = countingRecord();
		await countingNamedAttachments(record, messengerNamesOf(async () => Response.json({ digests: [] })), () => undefined)();
		expect(record.sent).toEqual([[]]);
	});

	test('sends nothing, not an empty list, when the messenger cannot be read', async () => {
		const record = countingRecord();
		const reported: string[] = [];
		const unread = messengerNamesOf(async () => new Response('the messenger database cannot be reached', { status: 503 }));
		await countingNamedAttachments(record, unread, (line) => reported.push(line))();
		expect(record.sent).toEqual([]);
		expect(reported[0]).toContain('503');
	});

	test('sends nothing when what admind answered is not a whole list of digests', async () => {
		const record = countingRecord();
		for (const answer of [{}, { digests: 'all' }, { digests: [kept, 'not-a-digest'] }]) {
			await countingNamedAttachments(record, messengerNamesOf(async () => Response.json(answer)), () => undefined)();
		}
		expect(record.sent).toEqual([]);
	});

	test('reads what the record let go and named', async () => {
		const asked: Record<string, unknown>[] = [];
		const client = {
			rpc: async (_name: string, input: Record<string, unknown> = {}) => {
				asked.push(input);
				return { data: [{ released: 2, named: 1 }], error: null };
			}
		};
		expect(await namedAttachmentsRecordOf(client).nameExactly([kept])).toEqual({ released: 2, named: 1 });
		expect(asked).toEqual([{ named_digests: [kept] }]);
	});
});
