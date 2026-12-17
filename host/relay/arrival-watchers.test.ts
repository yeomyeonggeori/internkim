import { describe, expect, test } from 'bun:test';
import {
	ArrivalWatchers,
	arrivalsRenewalMilliseconds,
	arrivalsWatchCapability,
	keepWatchingArrivals,
	type ArrivalWatchersDependencies
} from './arrival-watchers';

const arrivalsURL = 'http://127.0.0.1:18091/arrived';
const typingURL = 'http://127.0.0.1:18091/typing';
const withdrawalsURL = 'http://127.0.0.1:18091/withdrawn';
const attachmentsURL = 'http://127.0.0.1:18091/attachments';
const changesURL = 'http://127.0.0.1:18091/changed';

type Asked = { capability: string; body: Record<string, unknown> };

function credentialOf(memberID: string) {
	return { kind: 'buzz-secret', secret: `secret-of-${memberID}` };
}

function dependencies(overrides: Partial<ArrivalWatchersDependencies> = {}): ArrivalWatchersDependencies {
	return {
		activeMemberIDs: async () => ['member-1'],
		credentialOf: async (memberID) => credentialOf(memberID),
		forgetRefusedCredential: () => {},
		askChatd: async () => ({ status: 200, body: {} }),
		arrivalsURL,
		typingURL,
		withdrawalsURL,
		attachmentsURL,
		changesURL,
		report: () => {},
		now: () => 0,
		...overrides
	};
}

function watchedSecrets(asked: Asked[]): string[] {
	return asked
		.filter((one) => one.capability === arrivalsWatchCapability)
		.map((one) => (one.body.actor as { secret: string }).secret);
}

function chatdThatIsUpWhen(isUp: () => boolean, asked: Asked[] = []): ArrivalWatchersDependencies['askChatd'] {
	return async (capability, body) => {
		if (!isUp()) throw new Error('Unable to connect. Is the computer able to access the url?');
		asked.push({ capability, body });
		return { status: 200, body: {} };
	};
}

describe('renewing arrival watches', () => {
	test('forgets a credential chatd says the messenger refused, so the next renewal reads the record again', async () => {
		const forgotten: string[] = [];
		const watchers = new ArrivalWatchers(
			dependencies({
				forgetRefusedCredential: (memberID) => void forgotten.push(memberID),
				askChatd: async () => ({ status: 401, body: { error: 'refused the login', reason: 'login-refused' } })
			})
		);

		const renewal = await watchers.renewEveryone();

		expect(forgotten).toEqual(['member-1']);
		expect(renewal.refusals).toHaveLength(1);
	});

	test('asks chatd to watch every active member who holds a credential, telling it where to post', async () => {
		const asked: Asked[] = [];
		const watchers = new ArrivalWatchers(
			dependencies({
				activeMemberIDs: async () => ['member-1', 'member-2', 'member-3'],
				credentialOf: async (memberID) => (memberID === 'member-2' ? null : credentialOf(memberID)),
				askChatd: async (capability, body) => {
					asked.push({ capability, body });
					const actor = body.actor as { secret: string };
					return actor.secret === 'secret-of-member-3'
						? { status: 502, body: { error: 'the relay refused' } }
						: { status: 200, body: {} };
				}
			})
		);

		const renewal = await watchers.renewEveryone();

		expect(asked).toEqual([
			{ capability: arrivalsWatchCapability, body: { actor: credentialOf('member-1'), arrivalsURL, typingURL, withdrawalsURL, attachmentsURL, changesURL } },
			{ capability: arrivalsWatchCapability, body: { actor: credentialOf('member-3'), arrivalsURL, typingURL, withdrawalsURL, attachmentsURL, changesURL } }
		]);
		expect(renewal).toEqual({
			watched: 1,
			withoutCredential: 1,
			refusals: ['member member-3: chatd answered 502: {"error":"the relay refused"}']
		});
	});
});

describe('one member chatd cannot watch', () => {
	test('does not keep the members after them from being watched', async () => {
		const asked: Asked[] = [];
		const watchers = new ArrivalWatchers(
			dependencies({
				activeMemberIDs: async () => ['member-1', 'member-2', 'member-3'],
				askChatd: async (capability, body) => {
					const actor = body.actor as { secret: string };
					if (actor.secret === 'secret-of-member-1') throw new Error('The operation timed out.');
					asked.push({ capability, body });
					return { status: 200, body: {} };
				}
			})
		);

		const renewal = await watchers.renewEveryone();

		expect(watchedSecrets(asked).sort()).toEqual(['secret-of-member-2', 'secret-of-member-3']);
		expect(renewal).toEqual({
			watched: 2,
			withoutCredential: 0,
			refusals: ['member member-1 not watched: The operation timed out.']
		});
	});

	test('does not hold the others back while chatd takes its time over them', async () => {
		const asked: string[] = [];
		let answerMemberOne = () => {};
		const watchers = new ArrivalWatchers(
			dependencies({
				activeMemberIDs: async () => ['member-1', 'member-2'],
				askChatd: (_capability, body) => {
					const secret = (body.actor as { secret: string }).secret;
					asked.push(secret);
					if (secret !== 'secret-of-member-1') return Promise.resolve({ status: 200, body: {} });
					return new Promise((resolve) => {
						answerMemberOne = () => resolve({ status: 200, body: {} });
					});
				}
			})
		);

		const renewing = watchers.renewEveryone();
		await Promise.resolve();
		await Promise.resolve();
		await Promise.resolve();
		expect(asked).toEqual(['secret-of-member-1', 'secret-of-member-2']);
		answerMemberOne();
		expect((await renewing).watched).toBe(2);
	});
});

describe('a member is watched from the moment the relay acts for them', () => {
	test('a member a renewal could not watch is watched at once, not at the next renewal', async () => {
		const asked: Asked[] = [];
		let isChatdUp = false;
		const watchers = new ArrivalWatchers(dependencies({ askChatd: chatdThatIsUpWhen(() => isChatdUp, asked) }));
		expect((await watchers.renewEveryone()).watched).toBe(0);

		isChatdUp = true;
		await watchers.watchOnceTheyAct('member-1', credentialOf('member-1'));

		expect(watchedSecrets(asked)).toEqual(['secret-of-member-1']);
	});

	test('a member watched within this renewal period is not asked for again', async () => {
		const asked: Asked[] = [];
		let now = 0;
		const watchers = new ArrivalWatchers(dependencies({ askChatd: chatdThatIsUpWhen(() => true, asked), now: () => now }));
		await watchers.renewEveryone();

		now += arrivalsRenewalMilliseconds - 1;
		await watchers.watchOnceTheyAct('member-1', credentialOf('member-1'));
		expect(watchedSecrets(asked)).toEqual(['secret-of-member-1']);

		now += 1;
		await watchers.watchOnceTheyAct('member-1', credentialOf('member-1'));
		expect(watchedSecrets(asked)).toEqual(['secret-of-member-1', 'secret-of-member-1']);
	});
});

describe('keeping arrival watches', () => {
	test('a renewal that could not reach chatd is tried again within a second, backing off to the renewal period', async () => {
		let isChatdUp = false;
		const watchers = new ArrivalWatchers(dependencies({ askChatd: chatdThatIsUpWhen(() => isChatdUp) }));
		const scheduled: { milliseconds: number; renew: () => Promise<void> }[] = [];

		await keepWatchingArrivals(watchers, (milliseconds, renew) => scheduled.push({ milliseconds, renew }));
		await scheduled[0].renew();
		isChatdUp = true;
		await scheduled[1].renew();

		expect(scheduled.map((next) => next.milliseconds)).toEqual([1_000, 2_000, arrivalsRenewalMilliseconds]);
	});
});
