import { afterEach, describe, expect, jest, setSystemTime, test } from 'bun:test';
import {
	busyDesktopHoldMilliseconds,
	desktopAnswersProbesParameter,
	desktopOwnerHeader,
	desktopProbeMilliseconds,
	desktopRunsParameter,
	screenHeader,
	screenSideHeader,
	streamAddressHeader,
	streamHostHeader,
	streamPathHeader,
	messengerCallsPerCompany,
	membersSettleMilliseconds,
	workHoldMilliseconds,
	workerBoxHeader
} from './company-connection';
import { hostHoldMilliseconds, hostSeenRecentlyMilliseconds } from './host-arrivals';
import { hostSilenceLapseMilliseconds } from './host-liveness';
import { largestStreamFrameBytes, pingFrame, pongFrame, probeFrame } from './host-protocol';
import { ConnectionObject, TestSocket, TestState, socketHeldByTheObject } from './test-durable-object';

const companyID = 'c1';
const publicHost = 'acme.example.test';

function heldSocket(): TestSocket {
	if (!socketHeldByTheObject) throw new Error('the object accepted no socket');
	return socketHeldByTheObject;
}

async function connectHost(object: ConnectionObject, query = ''): Promise<TestSocket> {
	const accepted = await object.fetch(
		new Request(`https://connection-gateway/company/${companyID}/host-session${query}`, { headers: { Upgrade: 'websocket' } })
	);
	expect(accepted.status).toBe(101);
	return heldSocket();
}

async function connectMember(object: ConnectionObject, memberID: string, query = ''): Promise<TestSocket> {
	await object.fetch(
		new Request(`https://connection-gateway/company/${companyID}/client${query}`, {
			headers: { Upgrade: 'websocket', 'x-internkim-member': memberID }
		})
	);
	return heldSocket();
}

async function openApp(object: ConnectionObject, path = '/'): Promise<{ app: TestSocket; response: Response }> {
	const response = await object.fetch(
		new Request(`https://connection-gateway/company/${companyID}/stream-session`, {
			headers: {
				Upgrade: 'websocket',
				[streamHostHeader]: publicHost,
				[streamPathHeader]: path,
				[streamAddressHeader]: '192.0.2.10'
			}
		})
	);
	return { app: heldSocket(), response };
}

function streamIDOpenedOn(host: TestSocket): string {
	const opened = host.documents().filter(isRecordOfKind('stream.open'));
	const last = opened.at(-1);
	if (!last || typeof last.streamID !== 'string') throw new Error('the host was told of no stream');
	return last.streamID;
}

function openStream(object: ConnectionObject): Promise<Response> {
	return object.fetch(
		new Request(`https://connection-gateway/company/${companyID}/stream-session`, {
			headers: { Upgrade: 'websocket', [streamHostHeader]: publicHost }
		})
	);
}

async function aComputerThatJustLeft(object: ConnectionObject): Promise<void> {
	await (await connectHost(object)).drop();
}

async function flushMicrotasks(): Promise<void> {
	for (let round = 0; round < 20; round += 1) await Promise.resolve();
}

afterEach(() => {
	jest.useRealTimers();
});

function isRecordOfKind(kind: string): (document: unknown) => document is Record<string, unknown> {
	return (document): document is Record<string, unknown> =>
		typeof document === 'object' && document !== null && 'kind' in document && document.kind === kind;
}

describe('an app stream', () => {
	test('is refused at once while no company computer has been seen lately', async () => {
		const response = await openStream(new ConnectionObject(new TestState()));
		expect(response.status).toBe(503);
	});

	test('is refused once no company computer came back within the hold', async () => {
		jest.useFakeTimers();
		const object = new ConnectionObject(new TestState());
		await aComputerThatJustLeft(object);
		const opening = openStream(object);
		await flushMicrotasks();
		jest.advanceTimersByTime(hostHoldMilliseconds);
		expect((await opening).status).toBe(503);
	});

	test('waits for a company computer that connects within the hold and opens on it', async () => {
		jest.useFakeTimers();
		const state = new TestState();
		const object = new ConnectionObject(state);
		await aComputerThatJustLeft(object);
		const opening = openStream(object);
		await flushMicrotasks();
		jest.advanceTimersByTime(hostHoldMilliseconds - 1);
		await object.fetch(new Request(`https://connection-gateway/company/${companyID}/host-session`, { headers: { Upgrade: 'websocket' } }));
		expect((await opening).status).toBe(101);
		const [host] = state.getWebSockets('host');
		expect(host?.documents().filter(isRecordOfKind('stream.open'))).toHaveLength(1);
	});

	test('opens on the host socket naming the address the app dialled', async () => {
		const object = new ConnectionObject(new TestState());
		const host = await connectHost(object);
		const { response } = await openApp(object, '/huddle/channel-1/audio');
		expect(response.status).toBe(101);
		expect(host.documents().filter(isRecordOfKind('stream.open'))).toEqual([
			{
				kind: 'stream.open',
				streamID: streamIDOpenedOn(host),
				host: publicHost,
				path: '/huddle/channel-1/audio',
				forwardedFor: '192.0.2.10'
			}
		]);
	});

	test('carries frames both ways untouched, keyed by its stream', async () => {
		const object = new ConnectionObject(new TestState());
		const host = await connectHost(object);
		const { app } = await openApp(object);
		const streamID = streamIDOpenedOn(host);

		app.receive('["REQ","s1",{"kinds":[1]}]');
		expect(host.documents().filter(isRecordOfKind('stream.frame'))).toEqual([
			{ kind: 'stream.frame', streamID, data: '["REQ","s1",{"kinds":[1]}]' }
		]);

		host.receive(JSON.stringify({ kind: 'stream.frame', streamID, data: '["EOSE","s1"]' }));
		expect(app.sent).toEqual(['["EOSE","s1"]']);
	});

	test('carries a binary frame as bytes', async () => {
		const object = new ConnectionObject(new TestState());
		const host = await connectHost(object);
		const { app } = await openApp(object);
		const streamID = streamIDOpenedOn(host);

		app.receive(new Uint8Array([1, 2, 255]).buffer);
		expect(host.documents().filter(isRecordOfKind('stream.frame'))).toEqual([
			{ kind: 'stream.frame', streamID, data: 'AQL/', isBinary: true }
		]);

		host.receive(JSON.stringify({ kind: 'stream.frame', streamID, data: 'AQL/', isBinary: true }));
		expect(app.sentBinary.map((bytes) => [...bytes])).toEqual([[1, 2, 255]]);
	});

	test('keeps two apps apart', async () => {
		const object = new ConnectionObject(new TestState());
		const host = await connectHost(object);
		const first = await openApp(object);
		const firstID = streamIDOpenedOn(host);
		const second = await openApp(object);
		const secondID = streamIDOpenedOn(host);
		expect(firstID).not.toBe(secondID);

		host.receive(JSON.stringify({ kind: 'stream.frame', streamID: secondID, data: 'for the second' }));
		expect(first.app.sent).toEqual([]);
		expect(second.app.sent).toEqual(['for the second']);
	});

	test('closes with the code the relay closed with', async () => {
		const object = new ConnectionObject(new TestState());
		const host = await connectHost(object);
		const { app } = await openApp(object);
		host.receive(JSON.stringify({ kind: 'stream.close', streamID: streamIDOpenedOn(host), code: 4001, reason: 'restricted' }));
		expect(app.closedWith).toEqual({ code: 4001, reason: 'restricted' });
	});

	test('tells the host when the app goes', async () => {
		const object = new ConnectionObject(new TestState());
		const host = await connectHost(object);
		const { app } = await openApp(object);
		const streamID = streamIDOpenedOn(host);
		await app.drop(1001, 'going away');
		expect(host.documents().filter(isRecordOfKind('stream.close'))).toEqual([
			{ kind: 'stream.close', streamID, code: 1001, reason: 'going away' }
		]);
	});

	test('answers a frame for an app that has gone with a close, once', async () => {
		const object = new ConnectionObject(new TestState());
		const host = await connectHost(object);
		host.receive(JSON.stringify({ kind: 'stream.frame', streamID: 'gone', data: 'late' }));
		host.receive(JSON.stringify({ kind: 'stream.close', streamID: 'gone', code: 1000, reason: '' }));
		expect(host.documents().filter(isRecordOfKind('stream.close'))).toEqual([
			{ kind: 'stream.close', streamID: 'gone', code: 1000, reason: 'the app has gone' }
		]);
	});
});

describe('a frame over the relay limit', () => {
	test('never enters the envelope and closes the stream as too big', async () => {
		const object = new ConnectionObject(new TestState());
		const host = await connectHost(object);
		const { app } = await openApp(object);
		const streamID = streamIDOpenedOn(host);

		app.receive('x'.repeat(largestStreamFrameBytes + 1));

		expect(host.documents().filter(isRecordOfKind('stream.frame'))).toEqual([]);
		expect(app.closedWith?.code).toBe(1009);
		expect(host.documents().filter(isRecordOfKind('stream.close'))).toEqual([
			{ kind: 'stream.close', streamID, code: 1009, reason: 'a frame may carry at most 512 KiB' }
		]);
	});

	test('is measured in bytes, so a frame of multibyte text that fits in characters is still refused', async () => {
		const object = new ConnectionObject(new TestState());
		const host = await connectHost(object);
		const { app } = await openApp(object);
		app.receive('가'.repeat(Math.ceil(largestStreamFrameBytes / 3) + 1));
		expect(host.documents().filter(isRecordOfKind('stream.frame'))).toEqual([]);
		expect(app.closedWith?.code).toBe(1009);
	});

	test('a frame exactly at the limit is carried', async () => {
		const object = new ConnectionObject(new TestState());
		const host = await connectHost(object);
		const { app } = await openApp(object);
		app.receive('x'.repeat(largestStreamFrameBytes));
		expect(host.documents().filter(isRecordOfKind('stream.frame'))).toHaveLength(1);
		expect(app.closedWith).toBeNull();
	});
});

describe('when the company computer drops', () => {
	test('every app stream closes as a restart, so the apps reconnect', async () => {
		const object = new ConnectionObject(new TestState());
		const host = await connectHost(object);
		const first = await openApp(object);
		const second = await openApp(object);
		const member = await connectMember(object, 'm1');

		await host.drop();

		expect(first.app.closedWith?.code).toBe(1012);
		expect(second.app.closedWith?.code).toBe(1012);
		expect(member.closedWith).toBeNull();
		expect(member.documents().at(-1)).toMatchObject({ kind: 'presence', isServerConnected: false });
	});

	test('a computer connecting tells every member already connected that it is back', async () => {
		const object = new ConnectionObject(new TestState());
		const member = await connectMember(object, 'm1');

		await connectHost(object);

		expect(member.documents().filter(isRecordOfKind('presence'))).toEqual([
			expect.objectContaining({ kind: 'presence', isServerConnected: false }),
			expect.objectContaining({ kind: 'presence', isServerConnected: true })
		]);
	});

	test('a second computer taking over closes the first one\'s streams', async () => {
		const object = new ConnectionObject(new TestState());
		const first = await connectHost(object);
		const { app } = await openApp(object);
		const second = await connectHost(object);

		expect(first.closedWith?.code).toBe(1012);
		expect(app.closedWith?.code).toBe(1012);
		first.receive(JSON.stringify({ kind: 'result', requestID: 'late', status: 200, body: null }));
		await first.drop();
		const member = await connectMember(object, 'm1');
		expect(member.documents().filter(isRecordOfKind('presence'))).toEqual([expect.objectContaining({ kind: 'presence', isServerConnected: true })]);
		expect(second.closedWith).toBeNull();
	});
});

describe('when the company computer stops answering without its socket closing', () => {
	const connectedAt = 1_800_000_000_000;
	const pastTheLapse = connectedAt + hostSilenceLapseMilliseconds + 1;

	afterEach(() => {
		setSystemTime();
	});

	function askRuns(member: TestSocket, requestID: string): void {
		member.receive(JSON.stringify({ kind: 'call', requestID, capability: 'person.runs.list', body: {} }));
	}

	test('a member\'s call is held instead of going into the dead socket, and answered as offline when no computer comes', async () => {
		jest.useFakeTimers();
		setSystemTime(new Date(connectedAt));
		const object = new ConnectionObject(new TestState());
		const host = await connectHost(object);
		const member = await connectMember(object, 'm1');

		setSystemTime(new Date(pastTheLapse));
		askRuns(member, 'r1');
		await flushMicrotasks();
		expect(member.documents().filter(isRecordOfKind('result'))).toEqual([]);
		jest.advanceTimersByTime(hostHoldMilliseconds);
		await flushMicrotasks();

		expect(host.documents().filter(isRecordOfKind('call'))).toEqual([]);
		expect(host.closedWith?.code).toBe(1012);
		expect(member.documents().filter(isRecordOfKind('result'))).toEqual([
			{ kind: 'result', requestID: 'r1', status: 503, body: { error: 'server_offline' } }
		]);
		expect(member.documents().filter(isRecordOfKind('presence')).at(-1)).toEqual({
			kind: 'presence',
			isServerConnected: false,
			serverSeenAt: connectedAt
		});
	});

	test('a one-shot call is answered as offline once the hold passes with no computer', async () => {
		jest.useFakeTimers();
		setSystemTime(new Date(connectedAt));
		const object = new ConnectionObject(new TestState());
		const host = await connectHost(object);

		setSystemTime(new Date(pastTheLapse));
		const answered = postToTheObject(object, 'call', { requestID: 'r2', capability: 'person.runs.list', body: {} });
		await flushMicrotasks();
		jest.advanceTimersByTime(hostHoldMilliseconds);

		expect(await (await answered).json()).toMatchObject({ requestID: 'r2', status: 503 });
		expect(host.documents().filter(isRecordOfKind('call'))).toEqual([]);
	});

	test('a call still goes to a computer whose ping was answered within the lapse', async () => {
		setSystemTime(new Date(connectedAt));
		const state = new TestState();
		const object = new ConnectionObject(state);
		const host = await connectHost(object);
		const member = await connectMember(object, 'm1');

		setSystemTime(new Date(pastTheLapse));
		state.pongedAt.set(host, new Date(pastTheLapse - 1_000));
		askRuns(member, 'r3');
		await flushMicrotasks();

		expect(host.documents().filter(isRecordOfKind('call'))).toHaveLength(1);
		expect(host.closedWith).toBeNull();
	});

	test('a computer connecting after the silent one was let go takes the call held meanwhile, then the next', async () => {
		setSystemTime(new Date(connectedAt));
		const object = new ConnectionObject(new TestState());
		await connectHost(object);
		const member = await connectMember(object, 'm1');

		setSystemTime(new Date(pastTheLapse));
		askRuns(member, 'r4');
		await flushMicrotasks();
		const returned = await connectHost(object);
		await flushMicrotasks();
		askRuns(member, 'r5');
		await flushMicrotasks();

		expect(returned.documents().filter(isRecordOfKind('call'))).toEqual([
			expect.objectContaining({ kind: 'call', requestID: 'r4', capability: 'person.runs.list' }),
			expect.objectContaining({ kind: 'call', requestID: 'r5', capability: 'person.runs.list' })
		]);
		expect(member.documents().filter(isRecordOfKind('presence')).at(-1)).toMatchObject({ isServerConnected: true });
	});
});

describe('while the company computer that just left is away', () => {
	test('a one-shot call is held and carried to the computer that connects within the hold', async () => {
		jest.useFakeTimers();
		const state = new TestState();
		const object = new ConnectionObject(state);
		await aComputerThatJustLeft(object);
		const answered = postToTheObject(object, 'messenger-call', { requestID: 'm1', capability: 'messenger.event', body: {} });
		await flushMicrotasks();
		jest.advanceTimersByTime(hostHoldMilliseconds - 1);

		await object.fetch(new Request(`https://connection-gateway/company/${companyID}/host-session`, { headers: { Upgrade: 'websocket' } }));
		await flushMicrotasks();
		const [host] = state.getWebSockets('host');
		expect(host?.documents().filter(isRecordOfKind('call'))).toEqual([
			{ kind: 'call', requestID: 'm1', capability: 'messenger.event', body: {} }
		]);

		host?.receive(JSON.stringify({ kind: 'result', requestID: 'm1', status: 200, body: { accepted: true } }));
		expect(await (await answered).json()).toEqual({ requestID: 'm1', status: 200, body: { accepted: true } });
	});

	test('a member who asks the same call again while it is held has it carried once', async () => {
		jest.useFakeTimers();
		const state = new TestState();
		const object = new ConnectionObject(state);
		await aComputerThatJustLeft(object);
		const member = await connectMember(object, 'm1');
		const ask = JSON.stringify({ kind: 'call', requestID: 'r1', capability: 'person.runs.list', body: {} });
		member.receive(ask);
		await flushMicrotasks();
		member.receive(ask);
		await flushMicrotasks();

		await object.fetch(new Request(`https://connection-gateway/company/${companyID}/host-session`, { headers: { Upgrade: 'websocket' } }));
		await flushMicrotasks();
		const [host] = state.getWebSockets('host');
		expect(host?.documents().filter(isRecordOfKind('call'))).toHaveLength(1);
	});

	test('a call is answered offline at once when the hold already keeps as many as it may', async () => {
		jest.useFakeTimers();
		const object = new ConnectionObject(new TestState());
		await aComputerThatJustLeft(object);
		const member = await connectMember(object, 'm1');
		for (let index = 0; index < messengerCallsPerCompany; index += 1) {
			member.receive(JSON.stringify({ kind: 'call', requestID: `held-${index}`, capability: 'person.runs.list', body: {} }));
		}
		await flushMicrotasks();

		member.receive(JSON.stringify({ kind: 'call', requestID: 'one-too-many', capability: 'person.runs.list', body: {} }));
		await flushMicrotasks();

		expect(member.documents().filter(isRecordOfKind('result'))).toEqual([
			{ kind: 'result', requestID: 'one-too-many', status: 503, body: { error: 'server_offline' } }
		]);
	});

	test('a media head is held once and answered offline when no computer comes back', async () => {
		jest.useFakeTimers();
		const object = new ConnectionObject(new TestState());
		await aComputerThatJustLeft(object);
		const answered = postToTheObject(object, 'messenger-call', { requestID: 'h1', capability: 'messenger.media.head', body: {} });
		await flushMicrotasks();
		jest.advanceTimersByTime(hostHoldMilliseconds);

		const response = await answered;
		expect(response.headers.has('x-internkim-host-lacks')).toBe(false);
		expect(await response.json()).toEqual({ requestID: 'h1', status: 503, body: { error: 'server_offline' } });
	});

	test('a call long after the computer left is answered offline at once', async () => {
		jest.useFakeTimers();
		const object = new ConnectionObject(new TestState());
		await aComputerThatJustLeft(object);
		jest.advanceTimersByTime(hostSeenRecentlyMilliseconds);

		const response = await postToTheObject(object, 'call', { requestID: 'late', capability: 'person.runs.list', body: {} });
		expect(await response.json()).toMatchObject({ requestID: 'late', status: 503 });
	});
});

describe('hibernation', () => {
	test('answers the ping the host keeps the connection alive with, without waking the object', () => {
		const state = new TestState();
		new ConnectionObject(state);
		expect(state.autoResponse).toEqual(expect.objectContaining({ request: pingFrame, response: pongFrame }));
	});

	test('a member\'s call outlives the object sleeping, and its answer still reaches them', async () => {
		const state = new TestState();
		const object = new ConnectionObject(state);
		const host = await connectHost(object);
		const member = await connectMember(object, 'm1');
		member.receive(JSON.stringify({ kind: 'call', requestID: 'r1', capability: 'person.runs.list', body: {} }));
		await flushMicrotasks();
		expect(host.documents().filter(isRecordOfKind('call'))).toHaveLength(1);

		const woken = state.wake();
		new ConnectionObject(woken);
		member.receive(JSON.stringify({ kind: 'call', requestID: 'r1', capability: 'person.runs.list', body: {} }));
		await flushMicrotasks();
		expect(host.documents().filter(isRecordOfKind('call'))).toHaveLength(1);

		host.receive(JSON.stringify({ kind: 'result', requestID: 'r1', status: 200, body: { runs: [] } }));
		expect(member.documents().filter(isRecordOfKind('result'))).toEqual([
			{ kind: 'result', requestID: 'r1', status: 200, body: { runs: [] } }
		]);
	});

	test('an app stream keeps flowing after the object sleeps', async () => {
		const state = new TestState();
		const object = new ConnectionObject(state);
		const host = await connectHost(object);
		const { app } = await openApp(object);
		const streamID = streamIDOpenedOn(host);

		new ConnectionObject(state.wake());
		app.receive('["EVENT",{}]');
		host.receive(JSON.stringify({ kind: 'stream.frame', streamID, data: '["OK"]' }));

		expect(host.documents().filter(isRecordOfKind('stream.frame'))).toEqual([
			{ kind: 'stream.frame', streamID, data: '["EVENT",{}]' }
		]);
		expect(app.sent).toEqual(['["OK"]']);
	});

	test('when the computer was last heard is still known after it left and the object slept', async () => {
		const state = new TestState();
		const object = new ConnectionObject(state);
		const host = await connectHost(object);
		state.pongedAt.set(host, new Date(4_102_444_800_000));
		await host.drop();

		const woken = state.wake();
		const member = await connectMember(new ConnectionObject(woken), 'm1');
		expect(member.documents().filter(isRecordOfKind('presence'))).toEqual([{ kind: 'presence', isServerConnected: false, serverSeenAt: 4_102_444_800_000 }]);
	});
});

async function connectWorker(object: ConnectionObject, boxKey: string): Promise<TestSocket> {
	const accepted = await object.fetch(
		new Request(`https://connection-gateway/company/${companyID}/worker-session`, {
			headers: { Upgrade: 'websocket', [workerBoxHeader]: boxKey }
		})
	);
	expect(accepted.status).toBe(101);
	return heldSocket();
}

function postWork(object: ConnectionObject, requestID: string, affinityKey = 'person-1'): Promise<Response> {
	return object.fetch(
		new Request(`https://connection-gateway/company/${companyID}/work`, {
			method: 'POST',
			body: JSON.stringify({ requestID, affinityKey, work: { toolName: 'browser_act', input: { commands: [['open', 'https://example.com']] } } })
		})
	);
}

function sayFree(worker: TestSocket, free: number): void {
	worker.receive(JSON.stringify({ kind: 'ready', free }));
}

async function untilWorkIsSent(worker: TestSocket): Promise<Record<string, unknown>> {
	for (let attempt = 0; attempt < 50; attempt += 1) {
		const work = worker.documents().find(isRecordOfKind('work'));
		if (work) return work;
		await Bun.sleep(1);
	}
	throw new Error('the worker was given no work');
}

describe('work taken from the company queue', () => {
	test('goes to a box that said it has room and comes back as its answer', async () => {
		const object = new ConnectionObject(new TestState());
		const annex = await connectWorker(object, 'annex');
		sayFree(annex, 1);

		const answered = postWork(object, 'work-1');
		const work = await untilWorkIsSent(annex);
		expect(work).toEqual({ kind: 'work', requestID: 'work-1', work: { toolName: 'browser_act', input: { commands: [['open', 'https://example.com']] } } });
		annex.receive(JSON.stringify({ kind: 'result', requestID: 'work-1', status: 200, body: { outcome: 'succeeded' } }));

		const response = await answered;
		expect(response.status).toBe(200);
		expect(await response.json()).toMatchObject({ requestID: 'work-1', status: 200, body: { outcome: 'succeeded' } });
	});

	test('never names a box: work waits for whichever box frees up first', async () => {
		const object = new ConnectionObject(new TestState());
		const busy = await connectWorker(object, 'busy');
		const idle = await connectWorker(object, 'idle');
		sayFree(busy, 0);
		void postWork(object, 'work-2');
		sayFree(idle, 1);
		expect((await untilWorkIsSent(idle)).requestID).toBe('work-2');
		expect(busy.documents()).toEqual([]);
	});

	test('is answered as refused when no box has room in time, so the asker does it itself', async () => {
		const object = new ConnectionObject(new TestState());
		await connectWorker(object, 'annex');
		const response = await postWork(object, 'work-3');
		expect(await response.json()).toMatchObject({ requestID: 'work-3', status: 503 });
	}, 10_000);

	test('stops going to a box once its socket closes', async () => {
		const object = new ConnectionObject(new TestState());
		const annex = await connectWorker(object, 'annex');
		sayFree(annex, 2);
		await annex.drop();
		const response = await postWork(object, 'work-4');
		expect(await response.json()).toMatchObject({ requestID: 'work-4', status: 503 });
	}, 10_000);

	test('an answer from a worker never reaches a member as if the host had sent it', async () => {
		const object = new ConnectionObject(new TestState());
		const member = await connectMember(object, 'member-1');
		const annex = await connectWorker(object, 'annex');
		annex.receive(JSON.stringify({ kind: 'deliver', event: { kind: 'forged' } }));
		expect(member.documents().filter(isRecordOfKind('deliver'))).toEqual([]);
	});
});

async function connectDesktop(object: ConnectionObject, ownerEmail: string, runs?: string): Promise<TestSocket> {
	return connectDesktopAnnouncing(object, ownerEmail, runs === undefined ? '' : `?${desktopRunsParameter}=${encodeURIComponent(runs)}`);
}

async function connectDesktopAnnouncing(object: ConnectionObject, ownerEmail: string, announced: string): Promise<TestSocket> {
	const accepted = await object.fetch(
		new Request(`https://connection-gateway/company/${companyID}/desktop-session${announced}`, {
			headers: { Upgrade: 'websocket', [desktopOwnerHeader]: ownerEmail }
		})
	);
	expect(accepted.status).toBe(101);
	return heldSocket();
}

function postToTheObject(object: ConnectionObject, endpoint: string, body: Record<string, unknown>): Promise<Response> {
	return object.fetch(
		new Request(`https://connection-gateway/company/${companyID}/${endpoint}`, { method: 'POST', body: JSON.stringify(body) })
	);
}

function postDesktopWork(object: ConnectionObject, requestID: string, desktopOwner: string): Promise<Response> {
	return postToTheObject(object, 'desktop-work', { requestID, desktopOwner, work: { arguments: ['snapshot'] } });
}

function postBrowserWork(object: ConnectionObject, requestID: string, desktopOwner: string): Promise<Response> {
	return postToTheObject(object, 'desktop-work', { requestID, desktopOwner, needs: 'browser-station', work: { requester: desktopOwner } });
}

function joinScreen(object: ConnectionObject, side: 'watcher' | 'shown', screenID = 'screen-1'): Promise<Response> {
	return object.fetch(
		new Request(`https://connection-gateway/company/${companyID}/screen-session`, {
			headers: { Upgrade: 'websocket', [screenHeader]: screenID, [screenSideHeader]: side }
		})
	);
}

describe('a screen shown to the company computer', () => {
	async function bothSides(): Promise<{ watcher: TestSocket; shown: TestSocket; object: ConnectionObject }> {
		const object = new ConnectionObject(new TestState());
		expect((await joinScreen(object, 'watcher')).status).toBe(101);
		const watcher = heldSocket();
		expect((await joinScreen(object, 'shown')).status).toBe(101);
		return { watcher, shown: heldSocket(), object };
	}

	test('carries what each side says to the other and to nobody else', async () => {
		const { watcher, shown, object } = await bothSides();
		const member = await connectMember(object, 'member-1');
		const heardBefore = member.sent.length;

		watcher.receive('{"id":1,"method":"Page.enable"}');
		shown.receive('{"id":1,"result":{}}');

		expect(shown.sent).toEqual(['{"id":1,"method":"Page.enable"}']);
		expect(watcher.sent).toEqual(['{"id":1,"result":{}}']);
		expect(member.sent).toHaveLength(heardBefore);
	});

	test('is joined only by a desktop the company computer is waiting for, and only once', async () => {
		const object = new ConnectionObject(new TestState());
		expect((await joinScreen(object, 'shown')).status).toBe(404);
		expect((await joinScreen(object, 'watcher')).status).toBe(101);
		expect((await joinScreen(object, 'shown', 'screen-guessed')).status).toBe(404);
		expect((await joinScreen(object, 'shown')).status).toBe(101);
		expect((await joinScreen(object, 'shown')).status).toBe(404);
	});

	test('closes on one side when the other goes away', async () => {
		const { watcher, shown } = await bothSides();
		await shown.drop();
		expect(watcher.closedWith).not.toBeNull();
	});
});

describe('work for a person\'s own desktop', () => {
	test('that needs what the person\'s desktop did not announce is refused at once and never sent', async () => {
		for (const runs of [undefined, 'agent-desktop']) {
			const object = new ConnectionObject(new TestState());
			const desktop = await connectDesktop(object, 'sample@example.com', runs);
			sayFree(desktop, 1);
			const askedAt = Date.now();

			const response = await postBrowserWork(object, 'browser-1', 'sample@example.com');

			expect(await response.json()).toMatchObject({ requestID: 'browser-1', status: 503, body: { reason: 'cannot_run' } });
			expect(Date.now() - askedAt).toBeLessThan(workHoldMilliseconds);
			expect(desktop.documents()).toEqual([]);
		}
	});

	test('goes to the desktop that announced what it needs, naming what that is', async () => {
		const object = new ConnectionObject(new TestState());
		const desktop = await connectDesktop(object, 'sample@example.com', 'agent-desktop,browser-station');
		sayFree(desktop, 1);

		const answered = postBrowserWork(object, 'browser-2', 'sample@example.com');
		expect(await untilWorkIsSent(desktop)).toEqual({ kind: 'work', requestID: 'browser-2', needs: 'browser-station', work: { requester: 'sample@example.com' } });
		desktop.receive(JSON.stringify({ kind: 'result', requestID: 'browser-2', status: 200, body: { run: { planned: 1 } } }));

		expect(await (await answered).json()).toMatchObject({ requestID: 'browser-2', status: 200, body: { run: { planned: 1 } } });
	});

	test('with no need named needs agent-desktop from a desktop that announced what it runs', async () => {
		const object = new ConnectionObject(new TestState());
		const desktop = await connectDesktop(object, 'sample@example.com', 'browser-station');
		sayFree(desktop, 1);

		const response = await postDesktopWork(object, 'desk-8', 'sample@example.com');

		expect(await response.json()).toMatchObject({ requestID: 'desk-8', status: 503, body: { error: 'this person has no desktop that can run this' } });
		expect(desktop.documents()).toEqual([]);
	});

	test('names what it needs as a word, or is refused', async () => {
		const object = new ConnectionObject(new TestState());
		const desktop = await connectDesktop(object, 'sample@example.com', 'agent-desktop,browser-station');
		sayFree(desktop, 1);
		for (const needs of ['', 7, null]) {
			const response = await postToTheObject(object, 'desktop-work', { requestID: 'desk-9', desktopOwner: 'sample@example.com', needs, work: {} });
			expect(response.status).toBe(400);
		}
		expect(desktop.documents()).toEqual([]);
	});

	test('keeps what a desktop announced through hibernation', async () => {
		const state = new TestState();
		const desktop = await connectDesktop(new ConnectionObject(state), 'sample@example.com', 'browser-station');
		sayFree(desktop, 1);
		const woken = new ConnectionObject(state.wake());

		const answered = postBrowserWork(woken, 'browser-after-sleep', 'sample@example.com');
		expect((await untilWorkIsSent(desktop)).requestID).toBe('browser-after-sleep');
		desktop.receive(JSON.stringify({ kind: 'result', requestID: 'browser-after-sleep', status: 200, body: {} }));

		expect(await (await answered).json()).toMatchObject({ requestID: 'browser-after-sleep', status: 200 });
	});

	test('goes to the desktop that person signed into and comes back as its answer', async () => {
		const object = new ConnectionObject(new TestState());
		const desktop = await connectDesktop(object, 'sample@example.com');
		sayFree(desktop, 1);

		const answered = postDesktopWork(object, 'desk-1', 'sample@example.com');
		expect(await untilWorkIsSent(desktop)).toEqual({ kind: 'work', requestID: 'desk-1', work: { arguments: ['snapshot'] } });
		desktop.receive(JSON.stringify({ kind: 'result', requestID: 'desk-1', status: 200, body: { exitCode: 0 } }));
		expect(await (await answered).json()).toMatchObject({ requestID: 'desk-1', status: 200, body: { exitCode: 0 } });
	});

	test('never reaches another person\'s desktop or a company box, however much room they have', async () => {
		const object = new ConnectionObject(new TestState());
		const colleague = await connectDesktop(object, 'colleague@example.com');
		const annex = await connectWorker(object, 'annex');
		sayFree(colleague, 1);
		sayFree(annex, 4);

		const response = await postDesktopWork(object, 'desk-2', 'sample@example.com');
		expect(await response.json()).toMatchObject({ requestID: 'desk-2', status: 503, body: { reason: 'not_connected' } });
		expect(colleague.documents()).toEqual([]);
		expect(annex.documents()).toEqual([]);
	});

	test('keeps company work off every desktop', async () => {
		const object = new ConnectionObject(new TestState());
		const desktop = await connectDesktop(object, 'sample@example.com');
		sayFree(desktop, 1);
		const response = await postWork(object, 'work-9');
		expect(await response.json()).toMatchObject({ requestID: 'work-9', status: 503 });
		expect(desktop.documents()).toEqual([]);
	}, 10_000);

	test('follows the person to the desktop they opened last', async () => {
		const object = new ConnectionObject(new TestState());
		const earlier = await connectDesktop(object, 'sample@example.com');
		sayFree(earlier, 1);
		const later = await connectDesktop(object, 'sample@example.com');
		sayFree(later, 1);
		await earlier.drop();

		void postDesktopWork(object, 'desk-3', 'sample@example.com');
		expect((await untilWorkIsSent(later)).requestID).toBe('desk-3');
	});

	test('waits its turn on a desktop that is busy, because no other machine may take it', async () => {
		const object = new ConnectionObject(new TestState());
		const desktop = await connectDesktop(object, 'sample@example.com');
		sayFree(desktop, 0);

		const answered = postDesktopWork(object, 'desk-4', 'sample@example.com');
		await Bun.sleep(3_200);
		expect(desktop.documents()).toEqual([]);
		sayFree(desktop, 1);
		expect((await untilWorkIsSent(desktop)).requestID).toBe('desk-4');
		desktop.receive(JSON.stringify({ kind: 'result', requestID: 'desk-4', status: 200, body: { output: '{}' } }));
		expect(await (await answered).json()).toMatchObject({ requestID: 'desk-4', status: 200 });
	}, 10_000);

	test('set aside from the work reaches a desktop in the middle of something, and leaves its turn alone', async () => {
		const object = new ConnectionObject(new TestState());
		const desktop = await connectDesktop(object, 'sample@example.com', 'browser-station');
		sayFree(desktop, 0);

		const answered = postToTheObject(object, 'desktop-work', {
			requestID: 'show-1',
			desktopOwner: 'sample@example.com',
			needs: 'browser-station',
			isAside: true,
			work: { kind: 'show_screen' }
		});

		expect(await untilWorkIsSent(desktop)).toMatchObject({ requestID: 'show-1', isAside: true });
		desktop.receive(JSON.stringify({ kind: 'result', requestID: 'show-1', status: 200, body: { page: {} } }));
		expect(await (await answered).json()).toMatchObject({ requestID: 'show-1', status: 200 });
	});

	test('names the person it is for, or is refused', async () => {
		const object = new ConnectionObject(new TestState());
		const desktop = await connectDesktop(object, 'sample@example.com');
		sayFree(desktop, 1);
		for (const desktopOwner of [undefined, '', '  ']) {
			const response = await postToTheObject(object, 'desktop-work', { requestID: 'desk-6', desktopOwner, work: { arguments: ['snapshot'] } });
			expect(response.status).toBe(400);
		}
		expect(desktop.documents()).toEqual([]);
	});

	test('is never taken through the entry for work any box may take', async () => {
		const object = new ConnectionObject(new TestState());
		const desktop = await connectDesktop(object, 'sample@example.com');
		const annex = await connectWorker(object, 'annex');
		sayFree(desktop, 1);
		sayFree(annex, 1);
		const response = await postToTheObject(object, 'work', {
			requestID: 'desk-7',
			affinityKey: 'desktop:sample@example.com',
			desktopOwner: 'sample@example.com',
			work: { arguments: ['snapshot'] }
		});
		expect(response.status).toBe(400);
		expect(desktop.documents()).toEqual([]);
		expect(annex.documents()).toEqual([]);
	});

	test('is refused at once when the desktop it waits for closes', async () => {
		const object = new ConnectionObject(new TestState());
		const desktop = await connectDesktop(object, 'sample@example.com');
		sayFree(desktop, 0);

		const answered = postDesktopWork(object, 'desk-5', 'sample@example.com');
		await desktop.drop();
		expect(await (await answered).json()).toMatchObject({ requestID: 'desk-5', status: 503, body: { reason: 'not_connected' } });
	});

	test('is let go as busy, never as work that may have run, when the desktop stays occupied', async () => {
		const object = new ConnectionObject(new TestState());
		const desktop = await connectDesktop(object, 'sample@example.com');
		sayFree(desktop, 0);
		jest.useFakeTimers();

		const answered = postDesktopWork(object, 'desk-busy', 'sample@example.com');
		await flushMicrotasks();
		jest.advanceTimersByTime(busyDesktopHoldMilliseconds);
		jest.useRealTimers();

		expect(await (await answered).json()).toMatchObject({ requestID: 'desk-busy', status: 503, body: { reason: 'busy' } });
		expect(desktop.documents()).toEqual([]);
	});

	test('is sent once a desktop not heard from lately answers the probe', async () => {
		const object = new ConnectionObject(new TestState());
		const desktop = await connectDesktopAnnouncing(object, 'sample@example.com', `?${desktopAnswersProbesParameter}=1`);
		sayFree(desktop, 1);

		const answered = postDesktopWork(object, 'desk-awake', 'sample@example.com');
		await flushMicrotasks();
		expect(desktop.sent).toEqual([probeFrame]);
		desktop.receive(JSON.stringify({ kind: 'alive' }));
		expect((await untilWorkIsSent(desktop)).requestID).toBe('desk-awake');
		desktop.receive(JSON.stringify({ kind: 'result', requestID: 'desk-awake', status: 200, body: {} }));

		expect(await (await answered).json()).toMatchObject({ requestID: 'desk-awake', status: 200 });
	});

	test('is not sent to a desktop that does not answer the probe, whose socket only looks open', async () => {
		jest.useFakeTimers();
		const object = new ConnectionObject(new TestState());
		const desktop = await connectDesktopAnnouncing(object, 'sample@example.com', `?${desktopAnswersProbesParameter}=1`);
		desktop.isPeerAsleep = true;
		sayFree(desktop, 1);

		const answered = postDesktopWork(object, 'desk-asleep', 'sample@example.com');
		await flushMicrotasks();
		jest.advanceTimersByTime(desktopProbeMilliseconds);

		expect(await (await answered).json()).toMatchObject({ requestID: 'desk-asleep', status: 503, body: { reason: 'not_connected' } });
		expect(desktop.sent).toEqual([probeFrame]);
		expect(desktop.closedWith).not.toBeNull();

		const askedAgain = await postDesktopWork(object, 'desk-still-asleep', 'sample@example.com');
		expect(await askedAgain.json()).toMatchObject({ status: 503, body: { reason: 'not_connected' } });
	});

	test('goes to the desktop that came back while the one that slept still holds a closing socket', async () => {
		jest.useFakeTimers();
		const object = new ConnectionObject(new TestState());
		const asleep = await connectDesktopAnnouncing(object, 'sample@example.com', `?${desktopAnswersProbesParameter}=1`);
		asleep.isPeerAsleep = true;
		sayFree(asleep, 1);
		const missed = postDesktopWork(object, 'desk-missed', 'sample@example.com');
		await flushMicrotasks();
		jest.advanceTimersByTime(desktopProbeMilliseconds);
		expect(await (await missed).json()).toMatchObject({ status: 503 });
		jest.useRealTimers();

		const back = await connectDesktop(object, 'sample@example.com');
		sayFree(back, 1);
		void postDesktopWork(object, 'desk-back', 'sample@example.com');

		expect((await untilWorkIsSent(back)).requestID).toBe('desk-back');
	});

	test('is refused after the hold window when the desktop never announced capacity', async () => {
		const object = new ConnectionObject(new TestState());
		await connectDesktop(object, 'sample@example.com');

		const response = await postDesktopWork(object, 'desk-unready', 'sample@example.com');
		expect(await response.json()).toMatchObject({ requestID: 'desk-unready', status: 503, body: { reason: 'busy' } });
	}, 10_000);

	test('rebuilds worker and desktop free slots after hibernation without stalling', async () => {
		const state = new TestState();
		const object = new ConnectionObject(state);
		const annex = await connectWorker(object, 'annex');
		const desktop = await connectDesktop(object, 'sample@example.com');
		sayFree(annex, 1);
		sayFree(desktop, 1);

		const woken = new ConnectionObject(state.wake());

		const workAnswered = postWork(woken, 'work-after-sleep');
		expect((await untilWorkIsSent(annex)).requestID).toBe('work-after-sleep');
		annex.receive(JSON.stringify({ kind: 'result', requestID: 'work-after-sleep', status: 200, body: { ok: true } }));
		expect(await (await workAnswered).json()).toMatchObject({ requestID: 'work-after-sleep', status: 200 });

		const desktopAnswered = postDesktopWork(woken, 'desk-after-sleep', 'sample@example.com');
		expect((await untilWorkIsSent(desktop)).requestID).toBe('desk-after-sleep');
		desktop.receive(JSON.stringify({ kind: 'result', requestID: 'desk-after-sleep', status: 200, body: { exitCode: 0 } }));
		expect(await (await desktopAnswered).json()).toMatchObject({ requestID: 'desk-after-sleep', status: 200 });
	});

	test('does not double-dispatch to a worker that was busy before hibernation', async () => {
		const state = new TestState();
		const object = new ConnectionObject(state);
		const annex = await connectWorker(object, 'annex');
		sayFree(annex, 1);
		void postWork(object, 'work-in-flight');
		expect((await untilWorkIsSent(annex)).requestID).toBe('work-in-flight');

		const woken = new ConnectionObject(state.wake());
		const second = postWork(woken, 'work-while-busy');
		expect(await (await second).json()).toMatchObject({ requestID: 'work-while-busy', status: 503 });
		expect(annex.documents().filter(isRecordOfKind('work'))).toHaveLength(1);
	}, 10_000);
});

describe('a member who comes back', () => {
	const arrivalFor = (messageID: string, audienceMemberIDs: string[]) =>
		JSON.stringify({ kind: 'deliver', event: { kind: 'message.arrived', conversationID: 'conversation-1', messageID }, audienceMemberIDs });

	test('is sent every event numbered as it passes, and someone typing unnumbered', async () => {
		const object = new ConnectionObject(new TestState());
		const host = await connectHost(object);
		const member = await connectMember(object, 'member-1');
		host.receive(arrivalFor('message-1', ['member-1']));
		host.receive(JSON.stringify({ kind: 'deliver', event: { kind: 'typing.started', conversationID: 'conversation-1' }, audienceMemberIDs: ['member-1'] }));
		expect(member.documents().filter(isRecordOfKind('deliver'))).toEqual([
			{ kind: 'deliver', sequence: 1, event: { kind: 'message.arrived', conversationID: 'conversation-1', messageID: 'message-1' } },
			{ kind: 'deliver', event: { kind: 'typing.started', conversationID: 'conversation-1' } }
		]);
	});

	test('is told the latest number when it asks for nothing missed', async () => {
		const object = new ConnectionObject(new TestState());
		const host = await connectHost(object);
		host.receive(arrivalFor('message-1', ['member-2']));
		const member = await connectMember(object, 'member-1');
		expect(member.documents().filter(isRecordOfKind('resumed'))).toEqual([{ kind: 'resumed', sequence: 1, isGap: false }]);
	});

	test('receives what was meant for it after the last number it heard, in order, before it is told it is caught up', async () => {
		const object = new ConnectionObject(new TestState());
		const host = await connectHost(object);
		host.receive(arrivalFor('message-1', ['member-1']));
		host.receive(arrivalFor('message-2', ['member-1']));
		host.receive(arrivalFor('message-3', ['member-2']));
		host.receive(arrivalFor('message-4', ['member-1', 'member-2']));
		const member = await connectMember(object, 'member-1', '?after=1');
		expect(member.documents().map((document) => (isRecordOfKind('deliver')(document) ? document.sequence : document))).toEqual([
			2,
			4,
			{ kind: 'resumed', sequence: 4, isGap: false },
			{ kind: 'members', online: ['member-1'], isWhole: true },
			{ kind: 'presence', isServerConnected: true, serverSeenAt: expect.any(Number), delivers: [] }
		]);
	});

	test('is told it missed too much when the events after its number are no longer kept', async () => {
		const object = new ConnectionObject(new TestState());
		const host = await connectHost(object);
		host.receive(arrivalFor('message-1', ['member-1']));
		host.receive(arrivalFor('message-2', ['member-1']));
		setSystemTime(new Date(Date.now() + 31 * 60_000));
		try {
			const member = await connectMember(object, 'member-1', '?after=1');
			expect(member.documents().filter(isRecordOfKind('resumed'))).toEqual([{ kind: 'resumed', sequence: 2, isGap: true }]);
			expect(member.documents().filter(isRecordOfKind('deliver'))).toEqual([]);
		} finally {
			setSystemTime();
		}
	});

	test('that names no number it could have heard is told it missed too much', async () => {
		const object = new ConnectionObject(new TestState());
		const member = await connectMember(object, 'member-1', '?after=soon');
		expect(member.documents().filter(isRecordOfKind('resumed'))).toEqual([{ kind: 'resumed', sequence: 0, isGap: true }]);
	});

	test('still receives what it missed after the object slept', async () => {
		const state = new TestState();
		const host = await connectHost(new ConnectionObject(state));
		host.receive(arrivalFor('message-1', ['member-1']));
		const woken = new ConnectionObject(state.wake());
		const member = await connectMember(woken, 'member-1', '?after=0');
		expect(member.documents().filter(isRecordOfKind('deliver')).map((document) => document.sequence)).toEqual([1]);
	});
});

describe('what the company computer says it delivers', () => {
	test('reaches every member in the presence that says the computer is connected, and survives the object sleeping', async () => {
		const state = new TestState();
		const object = new ConnectionObject(state);
		const member = await connectMember(object, 'member-1');
		await connectHost(object, '?delivers=message.changed,channel.changed');
		const woken = await connectMember(new ConnectionObject(state.wake()), 'member-2');
		const delivered = (socket: TestSocket) =>
			socket.documents().filter(isRecordOfKind('presence')).filter((presence) => presence.isServerConnected).map((presence) => presence.delivers);
		expect(delivered(member)).toEqual([['message.changed', 'channel.changed']]);
		expect(delivered(woken)).toEqual([['message.changed', 'channel.changed']]);
	});

	test('is nothing for a computer that names nothing', async () => {
		const object = new ConnectionObject(new TestState());
		await connectHost(object);
		const member = await connectMember(object, 'member-1');
		expect(member.documents().filter(isRecordOfKind('presence')).map((presence) => presence.delivers)).toEqual([[]]);
	});
});

describe('who is connected', () => {
	const membersFrames = (socket: TestSocket) => socket.documents().filter(isRecordOfKind('members'));

	test('is told whole to a member who connects, then as who came and went, settled once a second', async () => {
		jest.useFakeTimers();
		const object = new ConnectionObject(new TestState());
		const first = await connectMember(object, 'member-1');
		await connectMember(object, 'member-2');
		const secondTab = await connectMember(object, 'member-2');
		expect(membersFrames(secondTab)).toEqual([{ kind: 'members', online: ['member-1', 'member-2'], isWhole: true }]);
		jest.advanceTimersByTime(membersSettleMilliseconds);
		await secondTab.drop();
		jest.advanceTimersByTime(membersSettleMilliseconds);

		expect(membersFrames(first).slice(1)).toEqual([{ kind: 'members', online: ['member-1', 'member-2'], offline: [] }]);
	});

	test('says a member left only when their last connection closes', async () => {
		jest.useFakeTimers();
		const object = new ConnectionObject(new TestState());
		const watcher = await connectMember(object, 'member-1');
		const phone = await connectMember(object, 'member-2');
		const laptop = await connectMember(object, 'member-2');
		jest.advanceTimersByTime(membersSettleMilliseconds);
		const beforeThePhone = membersFrames(watcher).length;
		await phone.drop();
		jest.advanceTimersByTime(membersSettleMilliseconds);
		const afterThePhone = membersFrames(watcher).length;
		await laptop.drop();
		jest.advanceTimersByTime(membersSettleMilliseconds);

		expect(afterThePhone).toBe(beforeThePhone);
		expect(membersFrames(watcher).at(-1)).toEqual({ kind: 'members', online: [], offline: ['member-2'] });
	});
});

describe('what the record says changed', () => {
	const recordChanged = (object: ConnectionObject, body: unknown) =>
		object.fetch(new Request(`https://connection-gateway/company/${companyID}/record-changed`, { method: 'POST', body: JSON.stringify(body) }));

	test('reaches every member as one numbered event, kept for whoever comes back', async () => {
		const object = new ConnectionObject(new TestState());
		const member = await connectMember(object, 'member-1');
		const answered = await recordChanged(object, { subjects: ['task'] });
		const returning = await connectMember(object, 'member-2', '?after=0');
		expect(answered.status).toBe(200);
		expect(member.documents().filter(isRecordOfKind('deliver'))).toEqual([
			{ kind: 'deliver', sequence: 1, event: { kind: 'record.changed', subjects: ['task'] } }
		]);
		expect(returning.documents().filter(isRecordOfKind('deliver')).map((document) => document.sequence)).toEqual([1]);
	});

	test('names what changed, or is refused', async () => {
		const object = new ConnectionObject(new TestState());
		expect((await recordChanged(object, { subjects: [] })).status).toBe(400);
		expect((await recordChanged(object, { subjects: ['task', 7] })).status).toBe(400);
		expect((await recordChanged(object, {})).status).toBe(400);
	});
});
