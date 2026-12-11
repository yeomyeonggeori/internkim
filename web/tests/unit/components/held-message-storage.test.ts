import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { heldMessageStorage } from '../../../src/lib/components/channel/held-message-storage';
import { heldMessageStorageKey } from '../../../src/lib/messenger/cache-scope';

const originalStorage: unknown = Reflect.get(globalThis, 'localStorage');
const kept = new Map<string, string>();

beforeAll(() => {
	Reflect.set(globalThis, 'localStorage', {
		getItem: (key: string) => kept.get(key) ?? null,
		setItem: (key: string, value: string) => kept.set(key, value),
		removeItem: (key: string) => kept.delete(key)
	});
});

afterAll(() => {
	if (originalStorage === undefined) Reflect.deleteProperty(globalThis, 'localStorage');
	else Reflect.set(globalThis, 'localStorage', originalStorage);
});

const heldByAnEarlierRelease = {
	id: 'pending-held-1',
	scopeKey: 'scope-a',
	channelID: 'channel-1',
	text: 'hello',
	mentions: { externalIDs: [], isEveryone: false },
	sender: { id: 'member-1', name: '이샘플' },
	sentAt: '2026-12-03T00:00:00.000Z',
	hasFailed: false
};

describe('a message held by an earlier release', () => {
	test('is read back with no attachment, sent under its own id', () => {
		kept.set(heldMessageStorageKey('scope-a'), JSON.stringify([heldByAnEarlierRelease]));

		expect(heldMessageStorage.read('scope-a')).toEqual([{ ...heldByAnEarlierRelease, attachments: [], sendID: 'pending-held-1' }]);
	});
});

describe('a held message with an attachment', () => {
	test('is read back with the attachment it staged', () => {
		const attachments = [{ object: 'upload/notes.txt', filename: 'notes.txt', contentType: 'text/plain', sizeBytes: 5 }];
		const { hasFailed: _hasFailed, ...message } = heldByAnEarlierRelease;
		heldMessageStorage.add({ ...message, attachments, sendID: 'send-1' });

		expect(heldMessageStorage.read('scope-a')).toEqual([expect.objectContaining({ attachments, sendID: 'send-1' })]);
	});

	test('records in place what the box took of it', () => {
		const attachments = [{ object: 'upload/notes.txt', filename: 'notes.txt', contentType: 'text/plain', sizeBytes: 5 }];
		const kept = { address: 'https://media.example.com/notes.txt', digest: 'd1', filename: 'notes.txt', contentType: 'text/plain', sizeBytes: 5 };
		const { hasFailed: _hasFailed, ...message } = heldByAnEarlierRelease;
		heldMessageStorage.forgetScope('scope-a');
		heldMessageStorage.add({ ...message, id: 'first', attachments, sendID: 'send-1' });
		heldMessageStorage.add({ ...message, id: 'second', attachments: [], sendID: 'send-2' });

		heldMessageStorage.replace({ ...message, id: 'first', attachments: [{ ...attachments[0], kept }], sendID: 'send-1' });

		expect(heldMessageStorage.read('scope-a').map((stored) => [stored.id, stored.attachments])).toEqual([
			['first', [{ ...attachments[0], kept }]],
			['second', []]
		]);
	});
});
