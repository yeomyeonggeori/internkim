import { describe, expect, test } from 'bun:test';
import { agentRunPathOf, assistantSessionPathOf, calendarPathOf, conversationPathOf, runsPathOf, taskListPathOf, taskPathOf } from '../../../src/lib/menu-bar/menu-bar-paths';

describe('the paths the menu bar opens in the main window', () => {
	test('open a conversation by the bare ID, and a run without one at its detail', () => {
		expect(agentRunPathOf('samplecompany', 'run 1')).toBe('/samplecompany/runs/run%201');
		expect(conversationPathOf('samplecompany', 'buzz:conversation-1')).toBe('/samplecompany/messenger?channel=conversation-1');
		expect(assistantSessionPathOf('samplecompany', 'session 1')).toBe('/samplecompany/assistant?session=session%201');
		expect(assistantSessionPathOf('samplecompany')).toBe('/samplecompany/assistant');
	});

	test('open a task on the task page, and each section on its own page', () => {
		expect(taskPathOf('samplecompany', 'task-1')).toBe('/samplecompany/task?task=task-1');
		expect(runsPathOf('samplecompany')).toBe('/samplecompany/runs');
		expect(taskListPathOf('samplecompany')).toBe('/samplecompany/task');
		expect(calendarPathOf('samplecompany')).toBe('/samplecompany/calendar');
	});
});
