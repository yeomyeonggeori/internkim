import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { postOfArrival } from '$lib/messenger/arrived-post';

const carriedByChatd: unknown = JSON.parse(
	readFileSync(
		new URL('../../../../.dependency/blueclaw/chatd/tests/fixtures/carried-arrival-message.json', import.meta.url),
		'utf8'
	)
);

const carried = {
	id: 'm-1',
	conversationID: 'c-1',
	authorExternalID: 'person-sample',
	body: '이샘플의 안부',
	postedAt: '2026-12-04T09:00:00.000Z',
	reactions: [{ emoji: 'thumbsup', byExternalIDs: ['person-sample'] }],
	attachments: [{ id: 'file-1', filename: 'a.pdf', contentType: 'application/pdf', sizeBytes: 12 }]
};

function arrivalOf(message: unknown, conversationID = 'c-1', messageID = 'm-1') {
	return { kind: 'message.arrived', conversationID, messageID, message };
}

describe('postOfArrival', () => {
	test('a carried message belonging to the arrival becomes a post', () => {
		expect(postOfArrival(arrivalOf(carried))).toMatchObject({
			id: 'm-1',
			channelID: 'c-1',
			body: '이샘플의 안부',
			reactions: [{ emoji: 'thumbsup', people: [{ externalID: 'person-sample' }] }],
			attachments: [{ url: 'file-1', filename: 'a.pdf' }]
		});
	});

	test('the message chatd carries with an arrival becomes a post', () => {
		const arrival = { kind: 'message.arrived', conversationID: 'channel-1', messageID: 'm-carried', message: carriedByChatd };

		expect(postOfArrival(arrival)).toMatchObject({
			id: 'm-carried',
			channelID: 'channel-1',
			parentID: 'root-1',
			author: { externalID: 'author-sample' },
			body: '@박예시 회의록 확인 부탁드립니다\n[minutes.pdf](https://relay.example.com/media/cccc.pdf)',
			postedAt: '2027-01-15T08:00:00.000Z',
			mentions: { externalIDs: ['mentioned-sample'], isEveryone: false },
			reactions: [],
			attachments: [
				{
					url: 'https://relay.example.com/media/cccc.pdf',
					filename: 'minutes.pdf',
					contentType: 'application/pdf',
					sizeBytes: 4096,
					digest: 'digest-minutes'
				}
			]
		});
	});

	test('mentions that do not say whether everyone is meant are refused', () => {
		expect(postOfArrival(arrivalOf({ ...carried, mentions: { externalIDs: ['person-sample'] } }))).toBeUndefined();
	});

	test('a thread root that is not text is refused', () => {
		expect(postOfArrival(arrivalOf({ ...carried, parentID: 7 }))).toBeUndefined();
	});

	test('an edit time that is not text is refused', () => {
		expect(postOfArrival(arrivalOf({ ...carried, editedAt: 7 }))).toBeUndefined();
	});

	test('a carried message from another conversation is refused', () => {
		expect(postOfArrival(arrivalOf(carried, 'c-2'))).toBeUndefined();
	});

	test('a carried message other than the one that arrived is refused', () => {
		expect(postOfArrival(arrivalOf(carried, 'c-1', 'm-2'))).toBeUndefined();
	});

	test('an arrival carrying no message gives no post', () => {
		expect(postOfArrival({ kind: 'message.arrived', conversationID: 'c-1', messageID: 'm-1' })).toBeUndefined();
	});

	test('a reaction without the people who made it is refused', () => {
		expect(postOfArrival(arrivalOf({ ...carried, reactions: [{ emoji: 'thumbsup' }] }))).toBeUndefined();
	});

	test('a reaction that is not an object is refused', () => {
		expect(postOfArrival(arrivalOf({ ...carried, reactions: ['thumbsup'] }))).toBeUndefined();
	});

	test('an attachment without an id is refused', () => {
		const withoutID = { filename: 'a.pdf', contentType: 'application/pdf', sizeBytes: 12 };
		expect(postOfArrival(arrivalOf({ ...carried, attachments: [withoutID] }))).toBeUndefined();
	});

	test('an attachment with a size that is not a number is refused', () => {
		expect(postOfArrival(arrivalOf({ ...carried, attachments: [{ ...carried.attachments[0], sizeBytes: '12' }] }))).toBeUndefined();
	});
});
