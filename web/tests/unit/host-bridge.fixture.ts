import { jest, mock } from 'bun:test';

const scenario = process.argv[2] ?? '';

const nextTurn = async () => {
	for (let step = 0; step < 6; step += 1) await Promise.resolve();
};

class EventBus {
	private listeners = new Map<string, (() => void)[]>();
	addEventListener(name: string, listener: () => void) {
		this.listeners.set(name, [...(this.listeners.get(name) ?? []), listener]);
	}
	emit(name: string) {
		for (const listener of this.listeners.get(name) ?? []) listener();
	}
}

class ControlledSocket {
	static all: ControlledSocket[] = [];
	listeners = new Map<string, ((event: { data?: string }) => void)[]>();
	sent: string[] = [];
	readyState = 0;
	closed = false;
	constructor(readonly url: string) {
		ControlledSocket.all.push(this);
	}
	addEventListener(name: string, listener: (event: { data?: string }) => void) {
		this.listeners.set(name, [...(this.listeners.get(name) ?? []), listener]);
	}
	emit(name: string, event = {}) {
		for (const listener of this.listeners.get(name) ?? []) listener(event);
	}
	send(value: string) {
		this.sent.push(value);
	}
	close() {
		if (this.closed) return;
		this.closed = true;
		this.readyState = 3;
		this.emit('close');
	}
	ready(framesBeforePresence: unknown[] = []) {
		this.readyState = 1;
		this.emit('open');
		for (const frame of framesBeforePresence) this.emit('message', { data: JSON.stringify(frame) });
		this.emit('message', { data: JSON.stringify({ kind: 'presence', isServerConnected: true }) });
	}
	answer(requestID: string, status: number) {
		this.emit('message', { data: JSON.stringify({ kind: 'result', requestID, status, body: { ok: true } }) });
	}
}

const documentBus = new EventBus();
let visibilityState = 'visible';
const windowBus = new EventBus();

Reflect.set(globalThis, 'WebSocket', ControlledSocket);
Reflect.set(globalThis, 'document', {
	get visibilityState() {
		return visibilityState;
	},
	addEventListener: (name: string, listener: () => void) => documentBus.addEventListener(name, listener)
});
Reflect.set(globalThis, 'window', {
	addEventListener: (name: string, listener: () => void) => windowBus.addEventListener(name, listener)
});

let getSessionCalls = 0;
let memberCalls = 0;
const session = { access_token: 'tok-1', user: { id: 'acc-1' } };

mock.module('$lib/supabase', () => ({
	gatewayURL: () => 'wss://gateway.example.com',
	supabase: () => ({
		auth: {
			getSession: async () => {
				getSessionCalls += 1;
				return { data: { session } };
			},
			onAuthStateChange: () => ({})
		}
	})
}));

mock.module('$lib/supabase-session', () => ({
	supabaseMember: async () => {
		memberCalls += 1;
		return { companyID: 'company-1' };
	}
}));

const bridge = await import('../../src/lib/host-bridge');

if (scenario === 'session-dedup') {
	const first = bridge.callCompanyApp({ capability: 'a' });
	await nextTurn();
	const socket = ControlledSocket.all[0];
	if (!socket) throw new Error('socket missing');
	socket.ready();
	await nextTurn();
	const firstReq = JSON.parse(socket.sent[0] ?? '{}');
	socket.answer(firstReq.requestID, 200);
	await first;

	const sessionsAfterOpen = getSessionCalls;
	const membersAfterOpen = memberCalls;

	const second = bridge.callCompanyApp({ capability: 'b' });
	await nextTurn();
	const secondReq = JSON.parse(socket.sent[1] ?? '{}');
	socket.answer(secondReq.requestID, 200);
	await second;

	console.log(
		JSON.stringify({
			sessionsDeltaOnHotCall: getSessionCalls - sessionsAfterOpen,
			membersDeltaOnHotCall: memberCalls - membersAfterOpen
		})
	);
	socket.close();
	process.exit(0);
} else if (scenario === 'resume-redial') {
	jest.useFakeTimers();
	const unsubscribe = bridge.onCompanyEvent(() => {});
	await nextTurn();
	const first = ControlledSocket.all[0];
	if (!first) throw new Error('first socket missing');
	first.ready();
	await nextTurn();

	// Drop connection so backoff timer is pending.
	first.close();
	await nextTurn();
	const countAfterDrop = ControlledSocket.all.length;

	// Coming back online should immediately redial without waiting for backoff.
	windowBus.emit('online');
	await nextTurn();
	const countAfterOnline = ControlledSocket.all.length;
	const second = ControlledSocket.all[1];
	second?.ready();
	await nextTurn();

	// Drop again, then become visible -> immediate redial.
	second?.close();
	await nextTurn();
	visibilityState = 'hidden';
	documentBus.emit('visibilitychange');
	await nextTurn();
	const countWhileHidden = ControlledSocket.all.length;

	visibilityState = 'visible';
	documentBus.emit('visibilitychange');
	await nextTurn();
	const countAfterVisible = ControlledSocket.all.length;

	unsubscribe();
	console.log(JSON.stringify({ countAfterDrop, countAfterOnline, countWhileHidden, countAfterVisible }));
	process.exit(0);
} else if (scenario === 'keepalive') {
	jest.useFakeTimers();
	const unsubscribe = bridge.onCompanyEvent(() => {});
	await nextTurn();
	const first = ControlledSocket.all[0];
	if (!first) throw new Error('first socket missing');
	first.ready();
	await nextTurn();

	// First keepalive interval sends ping; pong keeps the socket alive.
	jest.advanceTimersByTime(25_000);
	await nextTurn();
	const pingsAfterFirstInterval = first.sent.filter((frame) => frame === '{"kind":"ping"}').length;
	first.emit('message', { data: '{"kind":"pong"}' });
	jest.advanceTimersByTime(15_000);
	const closedAfterPong = first.closed;

	// Next interval sends ping; no pong within 10s drops the socket.
	jest.advanceTimersByTime(10_000);
	await nextTurn();
	const pingsAfterSecondInterval = first.sent.filter((frame) => frame === '{"kind":"ping"}').length;
	jest.advanceTimersByTime(10_000);
	await nextTurn();
	const closedAfterSilence = first.closed;

	unsubscribe();
	console.log(JSON.stringify({ pingsAfterFirstInterval, closedAfterPong, pingsAfterSecondInterval, closedAfterSilence }));
	process.exit(0);
} else if (scenario === 'rest-while-looking-away') {
	jest.useFakeTimers();
	const heard: string[] = [];
	const unsubscribe = bridge.onCompanyEvent((event) => heard.push(event.kind));
	await nextTurn();
	const first = ControlledSocket.all[0];
	if (!first) throw new Error('first socket missing');
	first.ready();
	await nextTurn();

	visibilityState = 'hidden';
	documentBus.emit('visibilitychange');
	jest.advanceTimersByTime(30_000);
	await nextTurn();
	const closedAfterAGlance = first.closed;
	jest.advanceTimersByTime(30_000);
	await nextTurn();
	const closedWhileAway = first.closed;
	jest.advanceTimersByTime(120_000);
	await nextTurn();
	const socketsWhileAway = ControlledSocket.all.length;

	const call = bridge.callCompanyApp({ capability: 'while-away' });
	await nextTurn();
	const calling = ControlledSocket.all[1];
	calling?.ready();
	await nextTurn();
	calling?.answer(JSON.parse(calling.sent[0] ?? '{}').requestID, 200);
	await call;
	await nextTurn();
	const closedAfterTheCall = calling?.closed;
	const heardWhileAway = [...heard];

	visibilityState = 'visible';
	documentBus.emit('visibilitychange');
	await nextTurn();
	const socketsAfterComingBack = ControlledSocket.all.length;
	ControlledSocket.all[2]?.ready();
	await nextTurn();
	await nextTurn();

	unsubscribe();
	console.log(
		JSON.stringify({
			closedAfterAGlance,
			closedWhileAway,
			socketsWhileAway,
			closedAfterTheCall,
			heardWhileAway,
			socketsAfterComingBack,
			heardAfterComingBack: heard
		})
	);
	process.exit(0);
} else if (scenario === 'resume-by-sequence') {
	jest.useFakeTimers();
	const heard: string[] = [];
	const unsubscribe = bridge.onCompanyEvent((event) => heard.push(event.messageID ? `${event.kind}:${event.messageID}` : event.kind));
	const arrival = (sequence: number) => ({
		kind: 'deliver',
		sequence,
		event: { kind: 'message.arrived', conversationID: 'conversation-1', messageID: `message-${sequence}` }
	});
	const redial = async () => {
		jest.advanceTimersByTime(30_000);
		await nextTurn();
		const socket = ControlledSocket.all.at(-1);
		if (!socket) throw new Error('no socket was dialled');
		return socket;
	};
	await nextTurn();
	const first = ControlledSocket.all[0];
	if (!first) throw new Error('first socket missing');
	first.ready([{ kind: 'resumed', sequence: 5, isGap: false }]);
	await nextTurn();
	first.emit('message', { data: JSON.stringify(arrival(6)) });
	first.close();
	await nextTurn();

	const second = await redial();
	second.ready([arrival(7), { kind: 'resumed', sequence: 9, isGap: false }]);
	await nextTurn();
	await nextTurn();
	const heardAfterReplay = [...heard];
	second.close();
	await nextTurn();

	const third = await redial();
	third.ready([{ kind: 'resumed', sequence: 40, isGap: true }]);
	await nextTurn();
	await nextTurn();

	unsubscribe();
	console.log(
		JSON.stringify({
			dialled: ControlledSocket.all.map((socket) => socket.url),
			heardAfterReplay,
			heardAfterGap: heard.slice(heardAfterReplay.length)
		})
	);
	process.exit(0);
} else if (scenario === 'deliveries') {
	let heardChanges = 0;
	bridge.onCompanyAppDeliveries(() => (heardChanges += 1));
	const unsubscribe = bridge.onCompanyEvent(() => {});
	await nextTurn();
	const socket = ControlledSocket.all[0];
	if (!socket) throw new Error('socket missing');
	socket.ready();
	await nextTurn();
	const presence = (isServerConnected: boolean, delivers?: string[]) =>
		socket.emit('message', { data: JSON.stringify({ kind: 'presence', isServerConnected, ...(delivers ? { delivers } : {}) }) });
	const before = bridge.doesCompanyAppDeliver('message.changed');
	presence(true, ['message.changed', 'channel.changed']);
	presence(true, ['channel.changed', 'message.changed']);
	const whileConnected = bridge.doesCompanyAppDeliver('message.changed');
	presence(false);
	const afterTheComputerLeft = bridge.doesCompanyAppDeliver('message.changed');
	presence(true, []);
	const afterAnOlderComputerCame = bridge.doesCompanyAppDeliver('message.changed');
	unsubscribe();
	console.log(JSON.stringify({ before, whileConnected, afterTheComputerLeft, afterAnOlderComputerCame, heardChanges }));
	process.exit(0);
} else if (scenario === 'members') {
	const heard: string[][] = [];
	const stop = bridge.onMembersOnline((online) => heard.push([...online].sort()));
	await nextTurn();
	const socket = ControlledSocket.all[0];
	if (!socket) throw new Error('socket missing');
	socket.ready([{ kind: 'members', online: ['member-1', 'member-2'], isWhole: true }]);
	await nextTurn();
	socket.emit('message', { data: JSON.stringify({ kind: 'members', online: ['member-3'], offline: ['member-1'] }) });
	socket.emit('message', { data: JSON.stringify({ kind: 'members', online: ['member-1'], isWhole: true }) });
	stop();
	console.log(JSON.stringify({ dialled: ControlledSocket.all.length, heard }));
	process.exit(0);
} else if (scenario === 'handoff-keeps-the-wire') {
	jest.useFakeTimers();
	const stopEvents = bridge.onCompanyEvent(() => {});
	const stopHandoff = bridge.onHandoffEvent(() => {});
	await nextTurn();
	const first = ControlledSocket.all[0];
	if (!first) throw new Error('first socket missing');
	first.ready();
	await nextTurn();

	visibilityState = 'hidden';
	documentBus.emit('visibilitychange');
	jest.advanceTimersByTime(120_000);
	await nextTurn();

	stopHandoff();
	stopEvents();
	console.log(JSON.stringify({ closedWhileAway: first.closed }));
	process.exit(0);
} else {
	throw new Error(`unknown scenario ${scenario}`);
}
