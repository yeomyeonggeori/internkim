import { afterEach, expect, jest, test } from 'bun:test';
import { liveWorkLifetimeMilliseconds } from '../../web/src/lib/messenger/agent-work';
import { ToolProgress, type WorkSeen } from './tool-progress';

afterEach(() => void jest.useRealTimers());

test('a call that runs longer than a browser remembers work is told again until it ends', async () => {
	jest.useFakeTimers();
	const told: WorkSeen[] = [];
	const progress = new ToolProgress({
		postToConversation: async () => 'message-1',
		editInConversation: async () => undefined,
		deleteInConversation: async () => undefined,
		postsProgressMessages: false,
		work: { working: (_addressing, work) => void told.push(work), said: () => undefined }
	});
	const addressing = { platform: 'buzz', conversationID: 'conversation-1' };
	const call = { toolCallID: 'call-1', title: 'browser_act', requesterEmail: 'sample@example.com' };
	await progress.showToolCall('turn-1', addressing, { ...call, status: 'in_progress' });

	jest.advanceTimersByTime(liveWorkLifetimeMilliseconds);
	const whileItRan = told.length;
	await progress.showToolCall('turn-1', addressing, { ...call, status: 'completed' });
	const onceItEnded = told.length;
	jest.advanceTimersByTime(liveWorkLifetimeMilliseconds);

	expect(whileItRan).toBeGreaterThan(1);
	expect(told[1]).toEqual({ deliveryID: 'turn-1', requesterEmail: 'sample@example.com', steps: [{ title: 'browser_act', status: 'in_progress' }] });
	expect(told).toHaveLength(onceItEnded);
});
