import { describe, expect, test } from 'bun:test';
import {
	askOnceAndGuide,
	finishHandoffsFromTheBar,
	holdDesktopSocket,
	needsAccessibility,
	serveDesktopWork,
	type DesktopAnswer,
	type DesktopSocketWiring,
	type DesktopWork,
	type DesktopWorkers,
	type HandoffFinishing,
	type WorkSocket
} from '$lib/native-shell/desktop-control';
import { desktopAnswerOf, desktopControlStateOf, handoffFinishingOf } from '$lib/native-shell/desktop-control-tauri';

type FakeSocket = WorkSocket & {
	url: string;
	protocols: string[];
	sent: unknown[];
	isClosed: boolean;
	open(): void;
	hand(frame: unknown): void;
	drop(): void;
};

function fakeSocket(url = '', protocols: string[] = []): FakeSocket {
	const opened: (() => void)[] = [];
	const framed: ((data: unknown) => void)[] = [];
	const closed: (() => void)[] = [];
	const socket: FakeSocket = {
		url,
		protocols,
		sent: [],
		isClosed: false,
		send: (frame) => socket.sent.push(JSON.parse(frame)),
		close: () => {
			socket.isClosed = true;
		},
		onOpen: (listener) => opened.push(listener),
		onFrame: (listener) => framed.push(listener),
		onClose: (listener) => closed.push(listener),
		open: () => opened.forEach((listener) => listener()),
		hand: (frame) => framed.forEach((listener) => listener(JSON.stringify(frame))),
		drop: () => closed.forEach((listener) => listener())
	};
	return socket;
}

function settled(): Promise<void> {
	return new Promise((resolve) => setTimeout(resolve, 0));
}

function heldOpen<Value>(): { promise: Promise<Value>; resolve: (value: Value) => void } {
	let resolve: (value: Value) => void = () => {};
	const promise = new Promise<Value>((settle) => {
		resolve = settle;
	});
	return { promise, resolve };
}

const snapshotWork = { arguments: ['snapshot', '--app', 'Finder', '-i'] };
const stationWork = { requestID: 'browser-1', requester: 'sample@example.com', kind: 'read', commands: [['snapshot']] };

function workers(run: DesktopWorkers['run'], answer: DesktopWorkers['answer'] = async () => ({})): DesktopWorkers {
	return { run, answer };
}

describe('a desktop answering work from the gateway', () => {
	test('says it has room once it is connected', () => {
		const socket = fakeSocket();
		serveDesktopWork(socket, workers(async () => ({ output: '' })));
		socket.open();
		expect(socket.sent).toEqual([{ kind: 'ready', free: 1 }]);
	});

	test('answers work with what the named program printed and has room again afterwards', async () => {
		const socket = fakeSocket();
		const ran: DesktopWork[] = [];
		serveDesktopWork(
			socket,
			workers(async (work) => {
				ran.push(work);
				return { output: '{"ok":true}' };
			})
		);
		socket.hand({ kind: 'work', requestID: 'request-1', work: { ...snapshotWork, program: 'agent-browser', text: 'hello' } });
		await settled();
		expect(ran).toEqual([{ ...snapshotWork, program: 'agent-browser', text: 'hello' }]);
		expect(socket.sent).toEqual([
			{ kind: 'ready', free: 0 },
			{ kind: 'result', requestID: 'request-1', status: 200, body: { output: '{"ok":true}' } },
			{ kind: 'ready', free: 1 }
		]);
	});

	test('has no room while the work is still running', async () => {
		const socket = fakeSocket();
		const running = heldOpen<DesktopAnswer>();
		serveDesktopWork(socket, workers(() => running.promise));
		socket.hand({ kind: 'work', requestID: 'request-1', work: snapshotWork });
		await settled();
		expect(socket.sent).toEqual([{ kind: 'ready', free: 0 }]);
		running.resolve({ output: 'done' });
		await settled();
		expect(socket.sent.at(-1)).toEqual({ kind: 'ready', free: 1 });
	});

	test('shows its screen while work runs, without saying it has room for more', async () => {
		const socket = fakeSocket();
		const running = heldOpen<DesktopAnswer>();
		serveDesktopWork(socket, workers(() => running.promise, async () => ({ requestID: 'screen-1', page: {} })));
		socket.hand({ kind: 'work', requestID: 'request-1', work: snapshotWork });
		socket.hand({ kind: 'work', requestID: 'screen-1', needs: 'browser-station', isAside: true, work: { kind: 'show_screen' } });
		await settled();
		expect(socket.sent).toEqual([
			{ kind: 'ready', free: 0 },
			{ kind: 'result', requestID: 'screen-1', status: 200, body: { requestID: 'screen-1', page: {} } }
		]);
	});

	test('says it is alive when the gateway asks', async () => {
		const socket = fakeSocket();
		serveDesktopWork(socket, workers(async () => ({ output: '' })));
		socket.hand({ kind: 'probe' });
		expect(socket.sent).toEqual([{ kind: 'alive' }]);
	});

	test('passes a refusal through as a refusal', async () => {
		const socket = fakeSocket();
		serveDesktopWork(socket, workers(async () => ({ refusal: 'the person has not let internkim use this computer' })));
		socket.hand({ kind: 'work', requestID: 'request-2', work: snapshotWork });
		await settled();
		expect(socket.sent).toContainEqual({
			kind: 'result',
			requestID: 'request-2',
			status: 200,
			body: { refusal: 'the person has not let internkim use this computer' }
		});
	});

	test('hands work that needs a capability to the plugin and returns what it answered', async () => {
		const socket = fakeSocket();
		const answered: [string, unknown][] = [];
		serveDesktopWork(
			socket,
			workers(
				async () => ({ refusal: 'not the desktop program' }),
				async (needs, work) => {
					answered.push([needs, work]);
					return { requestID: 'browser-1', run: { steps: [] } };
				}
			)
		);
		socket.hand({ kind: 'work', requestID: 'browser-1', needs: 'browser-station', work: stationWork });
		await settled();
		expect(answered).toEqual([['browser-station', stationWork]]);
		expect(socket.sent).toContainEqual({ kind: 'result', requestID: 'browser-1', status: 200, body: { requestID: 'browser-1', run: { steps: [] } } });
	});

	test('answers 502 when the plugin cannot say whether work that needed a capability ran', async () => {
		const socket = fakeSocket();
		serveDesktopWork(
			socket,
			workers(
				async () => ({ output: '' }),
				async () => Promise.reject('the browser station ended before it answered')
			)
		);
		socket.hand({ kind: 'work', requestID: 'browser-2', needs: 'browser-station', work: stationWork });
		await settled();
		expect(socket.sent).toContainEqual({
			kind: 'result',
			requestID: 'browser-2',
			status: 502,
			body: { error: 'the browser station ended before it answered' }
		});
	});

	test('refuses work it cannot read instead of leaving the gateway waiting', async () => {
		const socket = fakeSocket();
		serveDesktopWork(socket, workers(async () => ({ output: 'never' })));
		socket.hand({ kind: 'work', requestID: 'request-3', work: { arguments: [1, 2] } });
		await settled();
		expect(socket.sent).toContainEqual({
			kind: 'result',
			requestID: 'request-3',
			status: 200,
			body: { refusal: 'the work named no arguments' }
		});
	});
});

describe('reading what the desktop-control plugin answered', () => {
	test('keeps the usage the plugin attached to an output', () => {
		expect(desktopAnswerOf({ output: '{"ok":false}', usage: 'Usage: agent-desktop type <REF>' })).toEqual({
			output: '{"ok":false}',
			usage: 'Usage: agent-desktop type <REF>'
		});
	});

	test('reads an output with no usage and a refusal as they are', () => {
		expect(desktopAnswerOf({ output: '{"ok":true}' })).toEqual({ output: '{"ok":true}' });
		expect(desktopAnswerOf({ refusal: 'off' })).toEqual({ refusal: 'off' });
		expect(desktopAnswerOf({ usage: 'Usage: agent-desktop type <REF>' })).toEqual({
			refusal: 'the desktop-control plugin answered neither an output nor a refusal'
		});
	});
});

describe('reading what the desktop-control plugin says this computer runs', () => {
	test('reads the names an app announces', () => {
		expect(desktopControlStateOf({ is_allowed: true, permissions: null, runs: ['agent-desktop', 'browser-station'] }).runs).toEqual([
			'agent-desktop',
			'browser-station'
		]);
	});

	test('reads none from an app that names nothing it runs', () => {
		expect(desktopControlStateOf({ is_allowed: true, permissions: null }).runs).toEqual([]);
	});
});

describe('holding the desktop socket', () => {
	type Wired = {
		wiring: DesktopSocketWiring;
		dialled: FakeSocket[];
		changed: (isAllowed: boolean) => void;
		redials: number[];
		pingTimePasses: () => void;
	};

	function wired(isAllowed: boolean, runs: string[] = []): Wired {
		const wire: Wired = {
			dialled: [],
			redials: [],
			changed: () => {},
			pingTimePasses: () => {},
			wiring: {
				plugin: {
					state: async () => ({ isAllowed, accessibility: 'granted', runs }),
					run: async () => ({ output: '' }),
					answer: async () => ({}),
					onChanged: async (listener) => {
						wire.changed = listener;
						return () => {};
					}
				},
				owner: async () => ({ companyID: 'company-1', accessToken: 'token-1' }),
				gatewayURL: () => 'wss://gateway.example.com/',
				openSocket: (url, protocols) => {
					const socket = fakeSocket(url, protocols);
					wire.dialled.push(socket);
					return socket;
				},
				later: (callback, milliseconds) => {
					wire.redials.push(milliseconds);
					callback();
				},
				every: (callback) => {
					wire.pingTimePasses = callback;
					return () => {
						wire.pingTimePasses = () => {};
					};
				}
			}
		};
		return wire;
	}

	test('dials nothing while the person has not allowed it', async () => {
		const wire = wired(false);
		holdDesktopSocket(wire.wiring);
		await settled();
		expect(wire.dialled).toEqual([]);
	});

	test('dials the company desktop endpoint with the member token when allowed', async () => {
		const wire = wired(true);
		holdDesktopSocket(wire.wiring);
		await settled();
		expect(wire.dialled.map((socket) => [socket.url, socket.protocols])).toEqual([
			['wss://gateway.example.com/company/company-1/desktop?answersProbes=1', ['internkim.bearer.token-1']]
		]);
	});

	test('announces what this computer runs when it dials', async () => {
		const wire = wired(true, ['agent-desktop', 'browser-station']);
		holdDesktopSocket(wire.wiring);
		await settled();
		expect(wire.dialled.map((socket) => socket.url)).toEqual([
			'wss://gateway.example.com/company/company-1/desktop?answersProbes=1&runs=agent-desktop,browser-station'
		]);
	});

	test('hangs up when the switch is turned off and dials again when it is turned on', async () => {
		const wire = wired(true);
		holdDesktopSocket(wire.wiring);
		await settled();
		wire.changed(false);
		expect(wire.dialled[0]?.isClosed).toBe(true);
		wire.changed(true);
		await settled();
		expect(wire.dialled).toHaveLength(2);
	});

	test('redials with a growing wait after the socket drops', async () => {
		const wire = wired(true);
		holdDesktopSocket(wire.wiring);
		await settled();
		wire.dialled[0]?.drop();
		await settled();
		wire.dialled[1]?.drop();
		await settled();
		expect(wire.redials).toEqual([1_000, 2_000]);
		expect(wire.dialled).toHaveLength(3);
	});

	test('keeps the socket while its pings are answered and dials again once one is not', async () => {
		const wire = wired(true);
		holdDesktopSocket(wire.wiring);
		await settled();
		wire.dialled[0]?.open();
		wire.pingTimePasses();
		wire.dialled[0]?.hand({ kind: 'pong' });
		wire.pingTimePasses();
		expect(wire.dialled[0]?.sent.filter((frame) => JSON.stringify(frame) === '{"kind":"ping"}')).toHaveLength(2);
		expect(wire.dialled).toHaveLength(1);

		wire.pingTimePasses();
		await settled();

		expect(wire.dialled[0]?.isClosed).toBe(true);
		expect(wire.dialled).toHaveLength(2);
	});

	test('lets go of the socket when stopped', async () => {
		const wire = wired(true);
		const stop = holdDesktopSocket(wire.wiring);
		await settled();
		stop();
		wire.dialled[0]?.drop();
		await settled();
		expect(wire.dialled[0]?.isClosed).toBe(true);
		expect(wire.dialled).toHaveLength(1);
	});
});

describe('asking once whether internkim may use this computer', () => {
	type Asked = { languages: string[]; guides: number };

	function plugin(isAllowed: boolean, accessibility: string | null, wasAllowed = false) {
		const asked: Asked = { languages: [], guides: 0 };
		return {
			asked,
			plugin: {
				state: async () => ({ isAllowed: wasAllowed, accessibility: wasAllowed ? accessibility : null, runs: [] }),
				askOnce: async (language: 'ko' | 'en') => {
					asked.languages.push(language);
					return { isAllowed, accessibility, runs: [] };
				},
				openPermissionGuide: async (): Promise<DesktopAnswer> => {
					asked.guides += 1;
					return { output: '' };
				}
			}
		};
	}

	test('asks in the person\'s language and opens the Accessibility settings a Mac still lacks', async () => {
		const { asked, plugin: stand } = plugin(true, 'denied');
		const state = await askOnceAndGuide(stand, 'ko', 'macos');
		expect(state.isAllowed).toBe(true);
		expect(asked).toEqual({ languages: ['ko'], guides: 1 });
	});

	test('opens nothing on a computer already allowed, though the Mac still lacks Accessibility', async () => {
		const { asked, plugin: stand } = plugin(true, 'denied', true);
		const state = await askOnceAndGuide(stand, 'ko', 'macos');
		expect(state).toEqual({ isAllowed: true, accessibility: 'denied', runs: [] });
		expect(asked.guides).toBe(0);
	});

	test('opens nothing when the person declines', async () => {
		const { asked, plugin: stand } = plugin(false, null);
		await askOnceAndGuide(stand, 'en', 'macos');
		expect(asked.guides).toBe(0);
	});

	test('opens nothing when the Mac already granted it, or on a computer that has no such setting', async () => {
		const granted = plugin(true, 'granted');
		await askOnceAndGuide(granted.plugin, 'en', 'macos');
		const windows = plugin(true, null);
		await askOnceAndGuide(windows.plugin, 'en', 'windows');
		expect([granted.asked.guides, windows.asked.guides]).toEqual([0, 0]);
	});

	test('needs Accessibility only on a Mac that allowed it without granting it', () => {
		expect(needsAccessibility({ isAllowed: true, accessibility: 'denied', runs: [] }, 'macos')).toBe(true);
		expect(needsAccessibility({ isAllowed: true, accessibility: null, runs: [] }, 'macos')).toBe(true);
		expect(needsAccessibility({ isAllowed: false, accessibility: 'denied', runs: [] }, 'macos')).toBe(false);
		expect(needsAccessibility({ isAllowed: true, accessibility: 'denied', runs: [] }, 'linux')).toBe(false);
	});
});

describe('a browser handed over in a window on this computer', () => {
	test('is finished the way its bar says', async () => {
		let press: (finishing: HandoffFinishing) => void = () => {};
		const finished: string[] = [];
		finishHandoffsFromTheBar(
			{
				onHandoffFinishing: async (listener) => {
					press = listener;
					return () => {};
				}
			},
			async (handoffID, outcome) => {
				finished.push(`${handoffID} ${outcome}`);
			}
		);
		await settled();

		press({ handoffID: 'handoff-1', outcome: 'done' });
		press({ handoffID: 'handoff-2', outcome: 'abandoned' });

		expect(finished).toEqual(['handoff-1 done', 'handoff-2 abandoned']);
	});

	test('reads only a bar press that names a handoff and how it ended', () => {
		expect(handoffFinishingOf({ handoff_id: 'handoff-1', outcome: 'done' })).toEqual({ handoffID: 'handoff-1', outcome: 'done' });
		expect(handoffFinishingOf({ handoff_id: '', outcome: 'done' })).toBeNull();
		expect(handoffFinishingOf({ handoff_id: 'handoff-1', outcome: 'expired' })).toBeNull();
		expect(handoffFinishingOf(null)).toBeNull();
	});
});
