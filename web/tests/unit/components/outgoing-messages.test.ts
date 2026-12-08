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
): Promise<{ outbox: Outbox; delivered: OutgoingEntry[]; held: HeldDraft[]; kept: HeldMessage[]; forgotten: string[] }> {
	const { createOutgoingMessages } = await outboxModule();
	const delivered: OutgoingEntry[] = [];
	const held: HeldDraft[] = [];
	const kept: HeldMessage[] = [];
	const forgotten: string[] = [];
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
		afterDelivered: async () => undefined,
		keepFailed: (heldDraft) => {
			const message: HeldMessage = { ...heldDraft, id: `pending-held-kept-${kept.length}`, scopeKey: 'scope-a' };
			kept.push(message);
			return message;
		},
		forgetFailed: (messageID) => {
			forgotten.push(messageID);
		}
	});
	return { outbox, delivered, held, kept, forgotten };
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

const keptFailure: HeldMessage = {
	id: 'pending-held-1',
	scopeKey: 'scope-a',
	channelID: 'channel-1',
	text: 'hello',
	mentions,
	sender: { id: 'member-1', name: '이샘플' },
	sentAt: '2026-12-03T00:00:00.000Z'
};

const refusedOtherwise = async (): Promise<void> => {
	throw new Error('refused');
};

describe('a held message whose resend failed', () => {
	test('shows as failed and sends again on retry', async () => {
		const { outbox, delivered, forgotten } = await outboxAnswering([]);

		outbox.adoptFailed(keptFailure);

		expect(outbox.hasFailed('pending-held-1')).toBe(true);
		await outbox.retry('pending-held-1');
		expect(delivered).toEqual([expect.objectContaining({ channelID: 'channel-1', draft: { text: 'hello', attachments: [], mentions } })]);
		expect(forgotten).toEqual(['pending-held-1']);
	});

	test('adopted twice is shown once', async () => {
		const { outbox } = await outboxAnswering([]);

		outbox.adoptFailed(keptFailure);
		outbox.adoptFailed(keptFailure);

		expect(outbox.messagesIn('channel-1')).toHaveLength(1);
	});
});

describe('a text message whose send failed', () => {
	test('is kept on the device once, however often its retry fails', async () => {
		const { outbox, kept } = await outboxAnswering([refusedOtherwise, refusedOtherwise]);

		await outbox.send(draft, 'channel-1', 'root-1');
		const [failed] = outbox.messagesIn('channel-1');
		await outbox.retry(failed.id);

		expect(outbox.hasFailed(failed.id)).toBe(true);
		expect(kept).toEqual([expect.objectContaining({ channelID: 'channel-1', threadRootID: 'root-1', text: 'hello', mentions })]);
	});

	test('leaves the device when its retry is delivered', async () => {
		const { outbox, kept, forgotten } = await outboxAnswering([refusedOtherwise]);

		await outbox.send(draft, 'channel-1');
		const [failed] = outbox.messagesIn('channel-1');
		await outbox.retry(failed.id);

		expect(forgotten).toEqual([kept[0].id]);
	});

	test('leaves the device when its retry is handed to the held messages', async () => {
		const { outbox, kept, forgotten, held } = await outboxAnswering([refusedOtherwise, refusedWhileOffline]);

		await outbox.send(draft, 'channel-1');
		const [failed] = outbox.messagesIn('channel-1');
		await outbox.retry(failed.id);

		expect(held).toHaveLength(1);
		expect(forgotten).toEqual([kept[0].id]);
	});

	test('leaves the device when it is deleted', async () => {
		const { outbox, kept, forgotten } = await outboxAnswering([refusedOtherwise]);

		await outbox.send(draft, 'channel-1');
		const [failed] = outbox.messagesIn('channel-1');
		outbox.discard(failed.id);

		expect(outbox.messagesIn('channel-1')).toHaveLength(0);
		expect(forgotten).toEqual([kept[0].id]);
	});

	test('with an attachment is not kept on the device', async () => {
		const { outbox, kept } = await outboxAnswering([refusedOtherwise]);
		const attachment = { filename: 'notes.txt', contentType: 'text/plain', content: new Blob(['notes']) };

		await outbox.send({ ...draft, attachments: [attachment] }, 'channel-1');
		const [failed] = outbox.messagesIn('channel-1');

		expect(outbox.hasFailed(failed.id)).toBe(true);
		expect(kept).toHaveLength(0);
	});
});
