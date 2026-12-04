import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { HostUnreachableError, ServerOfflineError } from '../../../src/lib/host-presence';
import type { OutgoingEntry } from '../../../src/lib/components/channel/outgoing-messages.svelte';
import type { HeldDraft, HeldMessage } from '../../../src/lib/components/channel/held-messages.svelte';

const originalState: unknown = Reflect.get(globalThis, '$state');

function outboxModule() {
	return import('../../../src/lib/components/channel/outgoing-messages.svelte');
}

type Outbox = ReturnType<Awaited<ReturnType<typeof outboxModule>>['createOutgoingMessages']>;

beforeAll(() => {
	Reflect.set(globalThis, '$state', <Value>(value: Value): Value => value);
});

afterAll(() => {
	if (originalState === undefined) Reflect.deleteProperty(globalThis, '$state');
	else Reflect.set(globalThis, '$state', originalState);
});

async function outboxAnswering(
	answers: (() => Promise<void>)[],
	isHoldAccepted = true
): Promise<{ outbox: Outbox; delivered: OutgoingEntry[]; held: HeldDraft[] }> {
	const { createOutgoingMessages } = await outboxModule();
	const delivered: OutgoingEntry[] = [];
	const held: HeldDraft[] = [];
	const outbox = createOutgoingMessages({
		sender: () => ({ id: 'member-1', name: '이샘플' }),
		deliver: async (entry) => {
			const answer = answers.shift();
			if (answer) await answer();
			delivered.push(entry);
		},
		hold: (draft) => {
			held.push(draft);
			return isHoldAccepted;
		},
		afterDelivered: async () => undefined
	});
	return { outbox, delivered, held };
}

const refusedWhileOffline = async (): Promise<void> => {
	throw new ServerOfflineError();
};

const timedOut = async (): Promise<void> => {
	throw new HostUnreachableError();
};

const mentions = { externalIDs: ['person-2'], isEveryone: false };
const draft = { text: 'hello', attachments: [], mentions };

describe('a message refused while no company computer serves', () => {
	test('is handed to the held messages with its conversation, thread and mentions, and leaves the outbox', async () => {
		const { outbox, delivered, held } = await outboxAnswering([refusedWhileOffline]);

		await outbox.send(draft, 'channel-1', 'root-1');

		expect(held).toEqual([
			expect.objectContaining({ channelID: 'channel-1', threadRootID: 'root-1', text: 'hello', mentions })
		]);
		expect(outbox.messagesIn('channel-1')).toHaveLength(0);
		expect(delivered).toHaveLength(0);
	});

	test('with an attachment is not held and fails as before', async () => {
		const { outbox, held } = await outboxAnswering([refusedWhileOffline]);
		const attachment = { filename: 'notes.txt', contentType: 'text/plain', content: new Blob(['notes']) };

		await outbox.send({ ...draft, attachments: [attachment] }, 'channel-1');
		const [failed] = outbox.messagesIn('channel-1');

		expect(held).toHaveLength(0);
		expect(outbox.hasFailed(failed.id)).toBe(true);
	});

	test('fails as before when the held messages cannot take it', async () => {
		const { outbox } = await outboxAnswering([refusedWhileOffline], false);

		await outbox.send(draft, 'channel-1');
		const [failed] = outbox.messagesIn('channel-1');

		expect(outbox.hasFailed(failed.id)).toBe(true);
	});
});

describe('a message whose answer never came', () => {
	test('fails and is never held, since it may have arrived', async () => {
		const { outbox, delivered, held } = await outboxAnswering([timedOut]);

		await outbox.send(draft, 'channel-1');
		const [failed] = outbox.messagesIn('channel-1');

		expect(outbox.hasFailed(failed.id)).toBe(true);
		expect(held).toHaveLength(0);
		expect(delivered).toHaveLength(0);
	});

	test('says the company computer did not answer', async () => {
		const { outbox } = await outboxAnswering([timedOut]);

		await outbox.send(draft, 'channel-1');
		const [failed] = outbox.messagesIn('channel-1');

		expect(outbox.hasFailed(failed.id)).toBe(true);
		expect(outbox.isUnanswered(failed.id)).toBe(true);
	});

	test('stops saying so while it is sent again', async () => {
		let releaseRetry = (): void => undefined;
		const retryAnswered = new Promise<void>((resolve) => {
			releaseRetry = resolve;
		});
		const { outbox } = await outboxAnswering([timedOut, () => retryAnswered]);

		await outbox.send(draft, 'channel-1');
		const [failed] = outbox.messagesIn('channel-1');
		const retrying = outbox.retry(failed.id);

		expect(outbox.hasFailed(failed.id)).toBe(false);
		expect(outbox.isUnanswered(failed.id)).toBe(false);
		releaseRetry();
		await retrying;
	});
});

describe('a message refused for another reason', () => {
	test('fails without saying the company computer did not answer', async () => {
		const { outbox } = await outboxAnswering([
			async () => {
				throw new Error('refused');
			}
		]);

		await outbox.send(draft, 'channel-1');
		const [failed] = outbox.messagesIn('channel-1');

		expect(outbox.hasFailed(failed.id)).toBe(true);
		expect(outbox.isUnanswered(failed.id)).toBe(false);
	});
});

describe('a held message whose resend failed', () => {
	test('shows as failed and sends again on retry', async () => {
		const { outbox, delivered } = await outboxAnswering([]);
		const failure: HeldMessage = {
			id: 'pending-held-1',
			scopeKey: 'scope-a',
			channelID: 'channel-1',
			text: 'hello',
			mentions,
			sender: { id: 'member-1', name: '이샘플' },
			sentAt: '2026-12-03T00:00:00.000Z'
		};

		outbox.adoptFailed(failure);

		expect(outbox.hasFailed('pending-held-1')).toBe(true);
		await outbox.retry('pending-held-1');
		expect(delivered).toEqual([expect.objectContaining({ channelID: 'channel-1', draft: { text: 'hello', attachments: [], mentions } })]);
	});
});
