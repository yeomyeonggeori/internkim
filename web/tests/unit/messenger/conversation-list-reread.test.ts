import { describe, expect, test } from 'bun:test';
import type { ChannelSummary } from '../../../src/lib/components/channel/channel-api';
import { withConversationsReread } from '../../../src/lib/messenger/conversation-list-reread';

const channel = (id: string, name = id): ChannelSummary => ({ id, name, kind: 'group' });
const idsOf = (conversations: ChannelSummary[]) => conversations.map((conversation) => conversation.id);

describe('a conversation list that reads again only the conversations an event named', () => {
	const current = [channel('first'), channel('second'), channel('third')];

	test('takes the reread conversation in its place and leaves the others as they were', () => {
		const reread = withConversationsReread(current, ['second'], [channel('second', 'renamed')]);
		expect(reread.map((conversation) => conversation.name)).toEqual(['first', 'renamed', 'third']);
		expect(reread[0]).toBe(current[0]);
	});

	test('adds a conversation the reader has just joined at the end', () => {
		expect(idsOf(withConversationsReread(current, ['joined'], [channel('joined')]))).toEqual(['first', 'second', 'third', 'joined']);
	});

	test('drops a named conversation the answer no longer holds', () => {
		expect(idsOf(withConversationsReread(current, ['second'], []))).toEqual(['first', 'third']);
	});

	test('takes nothing it did not ask for, as from a host that answers with the whole list', () => {
		const whole = [channel('first', 'changed elsewhere'), channel('second', 'renamed'), channel('unasked')];
		const reread = withConversationsReread(current, ['second'], whole);
		expect(reread.map((conversation) => conversation.name)).toEqual(['first', 'renamed', 'third']);
	});
});
