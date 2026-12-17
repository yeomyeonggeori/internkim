import { describe, expect, test } from 'bun:test';
import { agentRunPathOf, calendarPathOf, conversationPathOf, runsPathOf, taskListPathOf, taskPathOf } from '../../../src/lib/menu-bar/menu-bar-paths';

describe('the paths the menu bar opens in the main window', () => {
	test('open a run in its conversation by the bare ID, or its detail when it has none', () => {
		expect(agentRunPathOf('samplecompany', { taskRunID: 'run-1', conversationID: 'conversation-1' })).toBe('/samplecompany/messenger?channel=conversation-1');
		expect(agentRunPathOf('samplecompany', { taskRunID: 'run 1', conversationID: undefined })).toBe('/samplecompany/runs/run%201');
		expect(conversationPathOf('samplecompany', 'buzz:conversation-1')).toBe('/samplecompany/messenger?channel=conversation-1');
	});

	test('open a task on the task page, and each section on its own page', () => {
		expect(taskPathOf('samplecompany', 'task-1')).toBe('/samplecompany/task?task=task-1');
		expect(runsPathOf('samplecompany')).toBe('/samplecompany/runs');
		expect(taskListPathOf('samplecompany')).toBe('/samplecompany/task');
		expect(calendarPathOf('samplecompany')).toBe('/samplecompany/calendar');
	});
});
