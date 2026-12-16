import { describe, expect, test } from 'bun:test';
import { namingRecordOf, readAttachmentNaming, type AttachmentNaming } from './attachment-naming';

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
