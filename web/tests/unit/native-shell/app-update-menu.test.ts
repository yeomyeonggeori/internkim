import { describe, expect, test } from 'bun:test';
import {
	answerAppMenuUpdateChecks,
	appUpdateCheckHeardEvent,
	appUpdateCheckRequestedEvent,
	type AppMenuEvents
} from '../../../src/lib/native-shell/app-update-menu';

type FakeShell = { events: AppMenuEvents; click: () => void; emitted: string[]; listening: () => boolean };

function fakeShell(): FakeShell {
	const handlers = new Map<string, () => void>();
	const emitted: string[] = [];
	return {
		events: {
			listen: async (event, handler) => {
				handlers.set(event, handler);
				return () => handlers.delete(event);
			},
			emit: async (event) => {
				emitted.push(event);
			}
		},
		click: () => handlers.get(appUpdateCheckRequestedEvent)?.(),
		emitted,
		listening: () => handlers.has(appUpdateCheckRequestedEvent)
	};
}

describe('the page answering the Mac app menu', () => {
	test('tells the app it heard before the check finishes, then checks', async () => {
		const shell = fakeShell();
		let checks = 0;
		let finishChecking = () => {};
		await answerAppMenuUpdateChecks(shell.events, () => {
			checks += 1;
			return new Promise<void>((resolve) => {
				finishChecking = resolve;
			});
		});
		shell.click();
		expect(shell.emitted).toEqual([appUpdateCheckHeardEvent]);
		expect(checks).toBe(1);
		finishChecking();
	});

	test('stops answering once the page lets go', async () => {
		const shell = fakeShell();
		const stop = await answerAppMenuUpdateChecks(shell.events, async () => {});
		expect(shell.listening()).toBe(true);
		stop();
		expect(shell.listening()).toBe(false);
	});
});
