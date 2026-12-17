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

type Filter = { '#h'?: string[] };

class FakeSubscription {
	closed = false;
	constructor(readonly filters: Filter[]) {}
	close() {
		this.closed = true;
	}
}

class FakeRelay {
	static all: FakeRelay[] = [];
	closed = false;
	subscriptions: FakeSubscription[] = [];
	onauth: unknown;
	constructor(readonly url: string) {
		FakeRelay.all.push(this);
	}
	async connect() {}
	subscribe(filters: Filter[]) {
		const subscription = new FakeSubscription(filters);
		this.subscriptions.push(subscription);
		return subscription;
	}
	close() {
		this.closed = true;
	}
}

mock.module('nostr-tools/relay', () => ({ Relay: FakeRelay }));
mock.module('$lib/buzz-relay-client', () => ({ buzzPublicKeyOf: () => 'pk-reader', signBuzzEvent: () => ({}) }));
mock.module('$lib/buzz-relay-central-address', () => ({ centralBuzzRelayURL: async () => 'wss://relay.example.com' }));
const announced: string[] = [];
mock.module('$lib/host-bridge', () => ({ announceCompanyEvent: (event: { kind: string }) => announced.push(event.kind) }));

const arrivals = await import('../../../src/lib/messenger/buzz-arrivals');
const followedChannels = (relay: FakeRelay | undefined) => relay?.subscriptions.at(-1)?.filters.flatMap((filter) => filter['#h'] ?? []) ?? [];

jest.useFakeTimers();
arrivals.followBuzzArrivals('secret', ['channel-1']);
await nextTurn();
const first = FakeRelay.all[0];

sight.turn('hidden');
jest.advanceTimersByTime(30_000);
await nextTurn();
const closedAfterAGlance = first?.closed;
jest.advanceTimersByTime(30_000);
await nextTurn();
const closedWhileAway = first?.closed;

arrivals.followBuzzArrivals('secret', ['channel-1', 'channel-2']);
await nextTurn();
const relaysWhileAway = FakeRelay.all.length;
const announcedWhileAway = [...announced];

sight.turn('visible');
await nextTurn();
await nextTurn();

console.log(
	JSON.stringify({
		closedAfterAGlance,
		closedWhileAway,
		relaysWhileAway,
		relaysAfterComingBack: FakeRelay.all.length,
		announcedWhileAway,
		announcedAfterComingBack: announced,
		channelsFollowedAfterComingBack: followedChannels(FakeRelay.all[1])
	})
);
process.exit(0);
