import { describe, expect, test } from 'bun:test';
import type { ChannelMessage } from '../../../src/lib/components/channel/channel-api';
import { messageReportTargetOf, type MessageReportFacts } from '../../../src/lib/components/channel/message-report-target';

const parkMemberID = '10000000-0000-4000-8000-000000000002';
const facts: MessageReportFacts = { isMine: false, agentExternalID: 'agent', conversationID: 'channel-1', locale: 'ko' };
const fromPark: ChannelMessage = {
	id: 'message-1',
	sender: { id: 'park', name: '박예시', memberID: parkMemberID, externalID: 'park' },
	text: '[불쾌한 메시지 예시]',
	sentAt: '2026-12-17T05:20:00.000Z'
};
const fromTheAgent: ChannelMessage = { ...fromPark, id: 'answer-1', sender: { id: 'agent', name: '김인턴', externalID: 'agent' } };

describe('what a report of a message names', () => {
	test('a colleague\'s message names the message and shows its text and its writer', () => {
		expect(messageReportTargetOf(fromPark, facts)).toEqual({
			reportedKind: 'message',
			conversationID: 'channel-1',
			messageID: 'message-1',
			previewText: '[불쾌한 메시지 예시]',
			reportedName: '박예시'
		});
	});

	test('an answer from the agent names the answer and no member', () => {
		expect(messageReportTargetOf(fromTheAgent, facts)).toEqual({
			reportedKind: 'agent',
			conversationID: 'channel-1',
			messageID: 'answer-1',
			previewText: '[불쾌한 메시지 예시]',
			reportedName: '김인턴'
		});
	});

	test('a picture sent without words is described the way the inbox describes it', () => {
		const picture: ChannelMessage = { ...fromPark, text: '', attachments: [{ kind: 'image', url: 'picture.png', filename: 'picture.png' }] };

		expect(messageReportTargetOf(picture, facts)).toMatchObject({ previewText: '[사진]' });
	});

	test('nothing is offered for one\'s own message, an error row, or a writer who is not a member', () => {
		const fromAStranger: ChannelMessage = { ...fromPark, sender: { id: 'stranger', name: '외부' } };

		expect(messageReportTargetOf(fromPark, { ...facts, isMine: true })).toBeUndefined();
		expect(messageReportTargetOf({ ...fromTheAgent, isError: true }, facts)).toBeUndefined();
		expect(messageReportTargetOf(fromAStranger, facts)).toBeUndefined();
	});
});
