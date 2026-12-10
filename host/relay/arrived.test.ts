import { describe, expect, test } from 'bun:test';
import { notifyRequestOf, readArrivedMessage, tellingOf } from './arrived';

const posted = {
	conversationID: 'channel-1',
	messageID: 'post-7',
	authorExternalID: 'U-author',
	authorName: '이샘플',
	recipientExternalIDs: ['U-first', 'U-second'],
	preview: '오늘 회의 30분 미뤄도 될까요',
	attachmentKinds: ['image'],
	pictureDigest: 'a'.repeat(64),
	pictureContentType: 'image/png'
};

describe('readArrivedMessage', () => {
	test('what the messenger reported is what gets notified', () => {
		expect(readArrivedMessage(posted)).toEqual(posted);
	});

	test('nobody is told about their own message', () => {
		const arrived = readArrivedMessage({ ...posted, recipientExternalIDs: ['U-author', 'U-first'] });

		expect(arrived?.recipientExternalIDs).toEqual(['U-first']);
	});

	test('a name repeated in the channel list is one person', () => {
		const arrived = readArrivedMessage({ ...posted, recipientExternalIDs: ['U-first', 'U-first', ' U-first '] });

		expect(arrived?.recipientExternalIDs).toEqual(['U-first']);
	});

	test('an older messenger that reports no name still reports an arrival', () => {
		const { authorName: _absent, ...withoutTheName } = posted;

		expect(readArrivedMessage(withoutTheName)?.authorName).toBe('');
	});

	test('a report with no author or no message is not one', () => {
		expect(readArrivedMessage({ ...posted, authorExternalID: '' })).toBeNull();
		expect(readArrivedMessage({ ...posted, messageID: '' })).toBeNull();
		expect(readArrivedMessage(null)).toBeNull();
		expect(readArrivedMessage('a message')).toBeNull();
	});

	test('the message itself travels as the messenger wrote it', () => {
		const message = { id: 'post-7', conversationID: 'channel-1', body: '오늘 회의 30분 미뤄도 될까요', attachments: [] };

		expect(readArrivedMessage({ ...posted, message })?.message).toEqual(message);
	});

	test('a message field that is not an object is treated as absent', () => {
		expect(readArrivedMessage({ ...posted, message: 'post-7' })).not.toHaveProperty('message');
		expect(readArrivedMessage({ ...posted, message: ['post-7'] })).not.toHaveProperty('message');
		expect(readArrivedMessage({ ...posted, message: null })).not.toHaveProperty('message');
	});

	test('a long message is cut before it travels, because a push has a ceiling', () => {
		const arrived = readArrivedMessage({ ...posted, preview: '가'.repeat(500) });

		expect(arrived?.preview).toBe(`${'가'.repeat(139)}…`);
	});

	test('a message that fits the ceiling travels whole, with no cut mark', () => {
		const arrived = readArrivedMessage({ ...posted, preview: '가'.repeat(140) });

		expect(arrived?.preview).toBe('가'.repeat(140));
	});

	test('the ceiling counts what the person reads, not the markdown around it', () => {
		const arrived = readArrivedMessage({ ...posted, preview: `**${'가'.repeat(140)}**` });

		expect(arrived?.preview).toBe('가'.repeat(140));
	});

	test('the preview carries the words without the markdown', () => {
		const arrived = readArrivedMessage({ ...posted, preview: '## 회의\n\n**30분** 미뤄도 될까요' });

		expect(arrived?.preview).toBe('회의\n30분 미뤄도 될까요');
	});

	test('a cut never splits an emoji', () => {
		const arrived = readArrivedMessage({ ...posted, preview: `${'가'.repeat(138)}😀😀😀` });

		expect(arrived?.preview).toBe(`${'가'.repeat(138)}😀…`);
		expect(Array.from(arrived?.preview ?? '').length).toBe(140);
	});

	test('an older messenger that reports no files reports a message without any', () => {
		const { attachmentKinds: _absent, ...withoutFiles } = posted;

		expect(readArrivedMessage(withoutFiles)?.attachmentKinds).toEqual([]);
	});

	test('an older messenger that reports no picture reports a message without one', () => {
		const { pictureDigest: _digest, pictureContentType: _contentType, ...withoutPicture } = posted;
		const arrived = readArrivedMessage(withoutPicture);

		expect(arrived?.pictureDigest).toBe('');
		expect(arrived?.pictureContentType).toBe('');
	});

	test('a picture field of the wrong type is treated as absent', () => {
		const arrived = readArrivedMessage({ ...posted, pictureDigest: 7, pictureContentType: ['image/png'] });

		expect(arrived?.pictureDigest).toBe('');
		expect(arrived?.pictureContentType).toBe('');
	});

	test('the kind of conversation travels when the messenger names one it knows', () => {
		expect(readArrivedMessage({ ...posted, conversationKind: 'dm' })?.conversationKind).toBe('dm');
		expect(readArrivedMessage({ ...posted, conversationKind: 'group' })?.conversationKind).toBe('group');
	});

	test('a kind of conversation that is missing or unknown is treated as absent', () => {
		expect(readArrivedMessage(posted)).not.toHaveProperty('conversationKind');
		expect(readArrivedMessage({ ...posted, conversationKind: 'channel' })).not.toHaveProperty('conversationKind');
		expect(readArrivedMessage({ ...posted, conversationKind: true })).not.toHaveProperty('conversationKind');
	});

	test('that the agent wrote a message travels only when the messenger says so plainly', () => {
		expect(readArrivedMessage({ ...posted, authorIsTheAgent: true })?.authorIsTheAgent).toBe(true);
		expect(readArrivedMessage(posted)).not.toHaveProperty('authorIsTheAgent');
		expect(readArrivedMessage({ ...posted, authorIsTheAgent: 'true' })).not.toHaveProperty('authorIsTheAgent');
		expect(readArrivedMessage({ ...posted, authorIsTheAgent: false })).not.toHaveProperty('authorIsTheAgent');
	});

	test('a recipient list of the wrong shape leaves nobody to tell', () => {
		expect(readArrivedMessage({ ...posted, recipientExternalIDs: 'U-first' })?.recipientExternalIDs).toEqual([]);
		expect(readArrivedMessage({ ...posted, recipientExternalIDs: [7, null] })?.recipientExternalIDs).toEqual([]);
	});
});

describe('tellingOf', () => {
	test('the notification says who spoke and what they said', () => {
		const arrived = readArrivedMessage(posted);

		expect(tellingOf(arrived!, '이샘플')).toEqual({
			title: '이샘플',
			body: '오늘 회의 30분 미뤄도 될까요',
			openPath: '/messenger/?channel=channel-1&message=post-7',
			tag: 'message:channel-1'
		});
	});

	test('messages in one conversation replace each other rather than stacking', () => {
		const first = tellingOf(readArrivedMessage(posted)!, '이샘플');
		const second = tellingOf(readArrivedMessage({ ...posted, messageID: 'post-8' })!, '박예시');

		expect(first.tag).toBe(second.tag);
	});

	test('a sender we cannot name still says something', () => {
		expect(tellingOf(readArrivedMessage(posted)!, '').title).toBe('internkim');
	});
});

describe('notifyRequestOf', () => {
	test('the push never carries the message itself', () => {
		const arrived = readArrivedMessage({ ...posted, message: { id: 'post-7', body: 'secret words' } });

		expect(arrived && notifyRequestOf(arrived, '이샘플', 'buzz', '', [], '')).not.toHaveProperty('message');
	});

	test('the project is told who wrote the message, so it can show their picture', () => {
		const picturePath = '43000000-0000-0000-0000-0000000000a0/shared/sender-picture/ab.png';
		const messagePicturePath = `43000000-0000-0000-0000-0000000000a0/shared/transfer/${'a'.repeat(64)}`;
		expect(
			notifyRequestOf(readArrivedMessage(posted)!, '이샘플', 'buzz', picturePath, ['post-3'], messagePicturePath)
		).toEqual({
			platform: 'buzz',
			externalIDs: ['U-first', 'U-second'],
			senderExternalID: 'U-author',
			category: 'message',
			conversationID: 'channel-1',
			messageID: 'post-7',
			withdrawnMessageIDs: ['post-3'],
			senderPicturePath: picturePath,
			attachmentKinds: ['image'],
			messagePicturePath,
			title: '이샘플',
			body: '오늘 회의 30분 미뤄도 될까요',
			openPath: '/messenger/?channel=channel-1&message=post-7',
			tag: 'message:channel-1'
		});
	});

	test('the project is told the kind of conversation, so the device knows where a reply goes', () => {
		const arrived = readArrivedMessage({ ...posted, conversationKind: 'group' });

		const withoutKind = readArrivedMessage(posted);

		expect(arrived && notifyRequestOf(arrived, '이샘플', 'buzz', '', [], '')).toHaveProperty('conversationKind', 'group');
		expect(withoutKind && notifyRequestOf(withoutKind, '이샘플', 'buzz', '', [], '')).not.toHaveProperty('conversationKind');
	});

	test('the project is told when the agent wrote the message, so a reply goes back to the agent', () => {
		const fromTheAgent = readArrivedMessage({ ...posted, conversationKind: 'dm', authorIsTheAgent: true });
		const fromAPerson = readArrivedMessage({ ...posted, conversationKind: 'dm' });

		expect(fromTheAgent && notifyRequestOf(fromTheAgent, '김인턴', 'buzz', '', [], '')).toHaveProperty('senderIsTheAgent', true);
		expect(fromAPerson && notifyRequestOf(fromAPerson, '이샘플', 'buzz', '', [], '')).not.toHaveProperty('senderIsTheAgent');
	});
});
