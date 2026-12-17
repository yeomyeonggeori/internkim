import { jest, mock } from 'bun:test';

class Sight {
	visibilityState = 'visible';
	private listeners: (() => void)[] = [];
	addEventListener(_name: string, listener: () => void) {
		this.listeners.push(listener);
	}
	turn(visibility: string) {
		this.visibilityState = visibility;
		for (const listener of this.listeners) listener();
	}
}

const sight = new Sight();
Reflect.set(globalThis, 'document', sight);

const nextTurn = async () => {
	for (let step = 0; step < 6; step += 1) await Promise.resolve();
};

class FakeChannel {
	static all: FakeChannel[] = [];
	removed = false;
	tracked: unknown[] = [];
	private subscribed: (status: string) => void = () => {};
	constructor(readonly topic: string) {
		FakeChannel.all.push(this);
	}
	on() {
		return this;
	}
	subscribe(subscribed: (status: string) => void) {
		this.subscribed = subscribed;
		return this;
	}
	join() {
		this.subscribed('SUBSCRIBED');
	}
	presenceState() {
		return {};
	}
	async track(payload: unknown) {
		this.tracked.push(payload);
	}
	async untrack() {}
}

const client = {
	rpc: async () => ({ data: 'company:topic' }),
	channel: (topic: string) => new FakeChannel(topic),
	removeChannel: async (channel: FakeChannel) => {
		channel.removed = true;
	}
};

mock.module('$lib/supabase', () => ({ isSupabaseConfigured: () => true, supabase: () => client }));

const companyChannel = await import('../../src/lib/company-channel');

jest.useFakeTimers();
let heard = 0;
companyChannel.onCompanyBroadcast('task_written', () => {
	heard += 1;
});
await nextTurn();
FakeChannel.all[0]?.join();
const heardOnJoining = heard;

sight.turn('hidden');
jest.advanceTimersByTime(60_000);
await nextTurn();
const removedWhileAway = FakeChannel.all[0]?.removed;
const channelsWhileAway = FakeChannel.all.length;

sight.turn('visible');
await nextTurn();
FakeChannel.all[1]?.join();

console.log(JSON.stringify({ heardOnJoining, removedWhileAway, channelsWhileAway, channelsAfterComingBack: FakeChannel.all.length, heardAfterComingBack: heard }));
process.exit(0);
