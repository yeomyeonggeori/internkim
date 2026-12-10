import { describe, expect, test } from 'bun:test';
import { fcmMessage } from '../../../supabase/functions/_shared/fcm.ts';

const token = 'device-token-sample';
const taskMove = {
	title: '진행 중: 예시프로젝트 정리',
	body: '박예시님이 옮겼습니다',
	openPath: '/task/',
	tag: 'task-a'
};

function dataOf(message: Record<string, unknown>): Record<string, unknown> {
	return (message.message as { data: Record<string, unknown> }).data;
}

describe('the FCM message for a notification with a sender picture', () => {
	test('carries the sender name and picture to the app as data', () => {
		const message = fcmMessage(token, {
			...taskMove,
			senderID: 'member-2',
			senderName: '박예시',
			icon: 'https://example.com/picture.png'
		});
		expect(dataOf(message)).toEqual({
			title: '진행 중: 예시프로젝트 정리',
			body: '박예시님이 옮겼습니다',
			openPath: '/task/',
			tag: 'task-a',
			senderID: 'member-2',
			senderName: '박예시',
			pictureURL: 'https://example.com/picture.png'
		});
	});

	test('carries no sender id when the notification names none, so the app groups by name', () => {
		const message = fcmMessage(token, { ...taskMove, senderName: '박예시', icon: 'https://example.com/picture.png' });
		expect(dataOf(message)).not.toHaveProperty('senderID');
	});

	test('names the title as the sender when no sender name was given', () => {
		const message = fcmMessage(token, { ...taskMove, icon: 'https://example.com/picture.png' });
		expect(dataOf(message).senderName).toBe('진행 중: 예시프로젝트 정리');
	});

	test('carries no sender when there is no picture', () => {
		const message = fcmMessage(token, { ...taskMove, senderName: '박예시' });
		expect(dataOf(message)).toEqual({
			title: '진행 중: 예시프로젝트 정리',
			body: '박예시님이 옮겼습니다',
			openPath: '/task/',
			tag: 'task-a'
		});
	});

	test('ignores a picture address that is not https', () => {
		const message = fcmMessage(token, { ...taskMove, senderName: '박예시', icon: 'http://example.com/picture.png' });
		expect(dataOf(message)).not.toHaveProperty('pictureURL');
	});

	test('carries the message picture to the app as data', () => {
		const message = fcmMessage(token, { ...taskMove, imageURL: 'https://example.com/message-picture.png' });
		expect(dataOf(message)).toEqual({
			title: '진행 중: 예시프로젝트 정리',
			body: '박예시님이 옮겼습니다',
			openPath: '/task/',
			tag: 'task-a',
			imageURL: 'https://example.com/message-picture.png'
		});
	});

	test('ignores a message picture address that is not https', () => {
		const message = fcmMessage(token, { ...taskMove, imageURL: 'http://example.com/message-picture.png' });
		expect(dataOf(message)).not.toHaveProperty('imageURL');
	});

	test('keeps every data value a string, as FCM requires', () => {
		const message = fcmMessage(token, { ...taskMove, senderName: '박예시', icon: 'https://example.com/picture.png' });
		for (const value of Object.values(dataOf(message))) expect(typeof value).toBe('string');
	});

	test('leaves the drawing to the app by carrying no notification block', () => {
		const message = fcmMessage(token, { ...taskMove, senderName: '박예시', icon: 'https://example.com/picture.png' });
		expect(message.message).not.toHaveProperty('notification');
	});
});

describe('the FCM message for a message a person can answer from the notification', () => {
	const sent = { title: '이샘플', body: '보냈어요', openPath: '/messenger/', tag: 'message:channel-a' };

	test('carries where a reply in a group goes, even with no sender picture', () => {
		const message = fcmMessage(token, {
			...sent,
			reply: { conversationID: 'channel-a', kind: 'group', senderID: 'member-2' }
		});
		expect(dataOf(message)).toEqual({
			title: '이샘플',
			body: '보냈어요',
			openPath: '/messenger/',
			tag: 'message:channel-a',
			replyConversationID: 'channel-a',
			replyKind: 'group',
			replySenderID: 'member-2'
		});
	});

	test('carries who wrote a direct message, beside the sender picture', () => {
		const message = fcmMessage(token, {
			...sent,
			senderID: 'member-2',
			icon: 'https://example.com/picture.png',
			reply: { conversationID: 'dm-a', kind: 'dm', senderID: 'member-2' }
		});
		expect(dataOf(message)).toEqual({
			title: '이샘플',
			body: '보냈어요',
			openPath: '/messenger/',
			tag: 'message:channel-a',
			senderID: 'member-2',
			senderName: '이샘플',
			pictureURL: 'https://example.com/picture.png',
			replyConversationID: 'dm-a',
			replyKind: 'dm',
			replySenderID: 'member-2'
		});
	});

	test('leaves out the sender when a group message names none', () => {
		const message = fcmMessage(token, { ...sent, reply: { conversationID: 'channel-a', kind: 'group', senderID: '' } });
		expect(dataOf(message)).not.toHaveProperty('replySenderID');
	});

	test('carries a direct conversation with the agent without any sender', () => {
		const message = fcmMessage(token, { ...sent, reply: { conversationID: 'dm-agent', kind: 'agent', senderID: '' } });
		expect(dataOf(message)).not.toHaveProperty('replySenderID');
		expect(dataOf(message)).toMatchObject({ replyConversationID: 'dm-agent', replyKind: 'agent' });
	});

	test('carries no reply target when the notification has none', () => {
		expect(dataOf(fcmMessage(token, sent))).toEqual({
			title: '이샘플',
			body: '보냈어요',
			openPath: '/messenger/',
			tag: 'message:channel-a'
		});
	});
});
