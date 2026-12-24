import { expect, test } from 'bun:test';
import { handoffConversationPathOf } from '../../../src/lib/browser-handoff/handoff-conversation';

test('a handoff asked for in the agent’s own conversation returns to that session', () => {
	const asked = { conversationID: 'conversation-1', threadID: 'buzz:conversation-1:message-1', isDirect: true };

	expect(handoffConversationPathOf('example-co', asked)).toBe('/example-co/assistant?session=message-1');
});

test('a handoff asked for in a channel returns to the message it was asked under', () => {
	const asked = { conversationID: 'conversation-2', threadID: 'buzz:conversation-2:message-7', isDirect: false };

	expect(handoffConversationPathOf('example-co', asked)).toBe('/example-co/messenger?channel=conversation-2&message=message-7');
});

test('a handoff asked for outside any thread returns to the conversation itself', () => {
	const asked = { conversationID: 'conversation-2', threadID: 'conversation-2', isDirect: false };

	expect(handoffConversationPathOf('example-co', asked)).toBe('/example-co/messenger?channel=conversation-2');
});
