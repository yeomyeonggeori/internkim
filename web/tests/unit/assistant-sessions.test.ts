import { describe, expect, test } from 'bun:test';
import { sessionsOf } from '../../src/routes/assistant/assistant-sessions';
import type { ChannelMessage, ChannelParticipant } from '../../src/lib/components/channel/channel-api';

const person: ChannelParticipant = { id: 'person', name: '이샘플', email: 'person@example.com' };
const agent: ChannelParticipant = { id: 'agent', name: '김인턴', email: 'agent@example.com' };

function messageOf(id: string, sender: ChannelParticipant, text: string, sentAt: string, threadRootId?: string): ChannelMessage {
	return { id, sender, text, sentAt, threadRootId };
}

function conversationOf(messages: ChannelMessage[]) {
	return { conversationID: 'dm', currentUserID: person.id, messages, hasMoreBefore: false, historyCursor: '' };
}

describe('sessionsOf', () => {
	test('a root the person sent is a session titled by its first line', () => {
		const sessions = sessionsOf(conversationOf([messageOf('root', person, '\n  견적서 정리해줘  \n표로', '2026-12-01T09:00:00Z')]));
		expect(sessions).toEqual([{ rootID: 'root', title: '견적서 정리해줘', lastActivityAt: '2026-12-01T09:00:00Z' }]);
	});

	test('a thread is a session whoever opened it, and its replies are not', () => {
		const sessions = sessionsOf(
			conversationOf([
				messageOf('briefing', agent, '## **오늘의** 브리핑\n- 10시 주간 회의', '2026-12-01T09:00:00Z'),
				messageOf('root', person, '질문', '2026-12-01T10:00:00Z'),
				messageOf('reply', person, '추가', '2026-12-01T11:00:00Z', 'root')
			])
		);
		expect(sessions.map((session) => [session.rootID, session.title])).toEqual([
			['root', '질문'],
			['briefing', '오늘의 브리핑']
		]);
	});

	test('a session whose replies were not read is placed by when it was last answered', () => {
		const answered: ChannelMessage = { ...messageOf('older', person, '먼저 시작', '2026-12-01T09:00:00Z'), lastReplyAt: '2026-12-03T09:00:00Z' };
		const sessions = sessionsOf(conversationOf([answered, messageOf('newer', agent, '브리핑', '2026-12-02T09:00:00Z')]));
		expect(sessions.map((session) => session.rootID)).toEqual(['older', 'newer']);
	});

	test('the latest reply orders sessions, newest first', () => {
		const sessions = sessionsOf(
			conversationOf([
				messageOf('older', person, '먼저 시작', '2026-12-01T09:00:00Z'),
				messageOf('newer', person, '나중에 시작', '2026-12-01T10:00:00Z'),
				messageOf('answer', agent, '답', '2026-12-01T12:00:00Z', 'older')
			])
		);
		expect(sessions.map((session) => [session.rootID, session.lastActivityAt])).toEqual([
			['older', '2026-12-01T12:00:00Z'],
			['newer', '2026-12-01T10:00:00Z']
		]);
	});

	test('a temporary session is left out', () => {
		const temporary: ChannelMessage = { ...messageOf('temporary', person, '잠깐 물어볼게', '2026-12-01T11:00:00Z'), isTemporary: true };
		const sessions = sessionsOf(conversationOf([messageOf('kept', person, '남길 질문', '2026-12-01T10:00:00Z'), temporary]));
		expect(sessions.map((session) => session.rootID)).toEqual(['kept']);
	});
});
