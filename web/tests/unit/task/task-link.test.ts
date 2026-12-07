import { expect, test } from 'bun:test';
import { taskLinkOf } from '../../../src/routes/task/task-link';

test('a task link opens the task on the page it was copied from, whatever else the address carried', () => {
	const page = new URL('https://intern.kim/example-co/task?week=26W50#board');
	expect(taskLinkOf('task-id', page)).toBe('https://intern.kim/example-co/task?task=task-id');
});
