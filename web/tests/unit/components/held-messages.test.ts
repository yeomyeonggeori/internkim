import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { HostUnreachableError, ServerOfflineError } from '../../../src/lib/host-presence';
import type {
	HeldDraft,
	HeldMessage,
	HeldMessageClaim,
	HeldMessageStorage,
	SettledHeldMessage,
	StoredHeldMessage
} from '../../../src/lib/components/channel/held-messages.svelte';
import type { ChannelKeptAttachment } from '../../../src/lib/components/channel/channel-api';

const originalState: unknown = Reflect.get(globalThis, '$state');

function heldMessagesModule() {
	return import('../../../src/lib/components/channel/held-messages.svelte');
}

type HeldMessages = ReturnType<Awaited<ReturnType<typeof heldMessagesModule>>['createHeldMessages']>;

beforeAll(() => {
	Reflect.set(globalThis, '$state', <Value>(value: Value): Value => value);
});

afterAll(() => {
	if (originalState === undefined) Reflect.deleteProperty(globalThis, '$state');
	else Reflect.set(globalThis, '$state', originalState);
});

function memoryStorage(): HeldMessageStorage & { kept: (scopeKey: string) => StoredHeldMessage[] } {
	const kept = new Map<string, StoredHeldMessage[]>();
	const read = (scopeKey: string): StoredHeldMessage[] => kept.get(scopeKey) ?? [];
	const change = (scopeKey: string, next: StoredHeldMessage[]): void => {
		if (next.length === 0) kept.delete(scopeKey);
		else kept.set(scopeKey, next);
	};
	return {
		kept: read,
		read,
		add: (message) => change(message.scopeKey, [...read(message.scopeKey), { ...message, hasFailed: false }]),
		replace: (message) =>
			change(message.scopeKey, read(message.scopeKey).map((stored) => (stored.id === message.id ? { ...message, hasFailed: stored.hasFailed } : stored))),
		remove: (scopeKey, messageID) => change(scopeKey, read(scopeKey).filter((stored) => stored.id !== messageID)),
		markFailed: (scopeKey, messageID) =>
			change(scopeKey, read(scopeKey).map((stored) => (stored.id === messageID ? { ...stored, hasFailed: true } : stored))),
		forgetScope: (scopeKey) => change(scopeKey, [])
	};
}

function exclusiveClaim(): HeldMessageClaim {
	let held = Promise.resolve();
	return (_scopeKey, work) => {
		const claimed = held.then(work);
		held = claimed.catch(() => undefined);
		return claimed;
	};
}

function companyAppComings(): { wait: () => Promise<void>; comeBack: () => void } {
	const arrivals: (() => void)[] = [];
	return {
		wait: () => new Promise<void>((resolve) => arrivals.push(resolve)),
		comeBack: () => {
			for (const arrive of arrivals.splice(0)) arrive();
		}
	};
}

async function settled(): Promise<void> {
	await new Promise<void>((resolve) => setTimeout(resolve, 0));
}

let nextID = 0;

type Instance = {
	held: HeldMessages;
	delivered: HeldMessage[];
	deliveredAttachments: ChannelKeptAttachment[][];
	settledMessages: SettledHeldMessage[];
	taken: string[];
};

async function heldMessagesOver(
	shared: { storage: HeldMessageStorage; claim: HeldMessageClaim | undefined; wait: () => Promise<void> },
	answers: (() => Promise<void>)[] = [],
	scopeKey = 'scope-a'
): Promise<Instance> {
	const { createHeldMessages } = await heldMessagesModule();
	const delivered: HeldMessage[] = [];
	const deliveredAttachments: ChannelKeptAttachment[][] = [];
	const settledMessages: SettledHeldMessage[] = [];
	const taken: string[] = [];
	const held = createHeldMessages({
		keep: async ({ object, filename, contentType, sizeBytes }) => {
			taken.push(object);
			return { address: `https://media.example.com/${filename}`, digest: `digest-${filename}`, filename, contentType, sizeBytes };
		},
		deliver: async (message, attachments) => {
			const answer = answers.shift();
			if (answer) await answer();
			delivered.push(message);
			deliveredAttachments.push(attachments);
		},
		waitForCompanyApp: shared.wait,
		storage: shared.storage,
		claim: shared.claim,
		currentScopeKey: () => scopeKey,
		newID: () => `pending-held-${nextID++}`
	});
	held.onSettled((message) => settledMessages.push(message));
	return { held, delivered, deliveredAttachments, settledMessages, taken };
}

function sharedDevice() {
	const companyApp = companyAppComings();
	return { storage: memoryStorage(), claim: exclusiveClaim(), wait: companyApp.wait, comeBack: companyApp.comeBack };
}

function draftSaying(text: string): HeldDraft {
	return {
		channelID: 'channel-1',
		threadRootID: 'root-1',
		text,
		mentions: { externalIDs: ['person-2'], isEveryone: false },
		attachments: [],
		sender: { id: 'member-1', name: '이샘플' },
		sentAt: '2026-12-03T00:00:00.000Z',
		sendID: `send-${text}`
	};
}

const refused = async (): Promise<void> => {
	throw new ServerOfflineError();
};

const timedOut = async (): Promise<void> => {
	throw new HostUnreachableError();
};

describe('a held message', () => {
	test('is kept on the device under the scope it was written in', async () => {
		const device = sharedDevice();
		const { held } = await heldMessagesOver(device);

		expect(held.hold(draftSaying('hello'))).toBe(true);

		expect(device.storage.kept('scope-a')).toEqual([expect.objectContaining({ text: 'hello', scopeKey: 'scope-a', hasFailed: false })]);
		const [shown] = held.messagesIn('channel-1');
		expect(held.isHeld(shown.id)).toBe(true);
	});

	test('is restored after a restart and sent once when the company computer is back', async () => {
		const device = sharedDevice();
		const before = await heldMessagesOver(device);
		before.held.hold(draftSaying('hello'));

		const restartedDevice = { ...device, ...companyAppComings() };
		const after = await heldMessagesOver({ ...restartedDevice });
		after.held.restore('scope-a');
		after.held.restore('scope-a');
		await settled();
		restartedDevice.comeBack();
		await settled();

		expect(after.delivered).toEqual([expect.objectContaining({ text: 'hello', threadRootID: 'root-1' })]);
		expect(after.settledMessages).toEqual([expect.objectContaining({ isDeliveredHere: true })]);
		expect(device.storage.kept('scope-a')).toHaveLength(0);
	});

	test('is never seen under another scope', async () => {
		const device = sharedDevice();
		const before = await heldMessagesOver(device);
		before.held.hold(draftSaying('hello'));

		const other = await heldMessagesOver(device, [], 'scope-b');
		other.held.restore('scope-a');
		other.held.restore('scope-b');

		expect(other.held.messagesIn('channel-1')).toHaveLength(0);
		expect(device.storage.kept('scope-a')).toHaveLength(1);
	});

	test('restored in two tabs is sent by exactly one, and the other drops it and reads again', async () => {
		const device = sharedDevice();
		const writer = await heldMessagesOver({ ...device, wait: companyAppComings().wait });
		writer.held.hold(draftSaying('hello'));

		const firstTab = await heldMessagesOver(device);
		const secondTab = await heldMessagesOver(device);
		firstTab.held.restore('scope-a');
		secondTab.held.restore('scope-a');
		await settled();
		device.comeBack();
		await settled();

		expect([...firstTab.delivered, ...secondTab.delivered]).toHaveLength(1);
		expect(firstTab.settledMessages).toEqual([expect.objectContaining({ isDeliveredHere: true })]);
		expect(secondTab.settledMessages).toEqual([expect.objectContaining({ isDeliveredHere: false })]);
		expect(secondTab.held.messagesIn('channel-1')).toHaveLength(0);
	});

	test('held in one tab leaves the message another tab holds on the device', async () => {
		const device = sharedDevice();
		const firstTab = await heldMessagesOver(device);
		const secondTab = await heldMessagesOver(device);

		firstTab.held.hold(draftSaying('first'));
		secondTab.held.hold(draftSaying('second'));

		expect(device.storage.kept('scope-a').map((stored) => stored.text)).toEqual(['first', 'second']);
	});

	test('several are sent in the order they were written', async () => {
		const device = sharedDevice();
		const { held, delivered } = await heldMessagesOver(device, [refused]);
		held.hold(draftSaying('first'));
		held.hold(draftSaying('second'));
		held.hold(draftSaying('third'));

		for (let comeback = 0; comeback < 4; comeback += 1) {
			await settled();
			device.comeBack();
		}
		await settled();

		expect(delivered.map((message) => message.text)).toEqual(['first', 'second', 'third']);
	});

	test('discarded before it is sent is never sent and leaves the device', async () => {
		const device = sharedDevice();
		const { held, delivered } = await heldMessagesOver(device);
		held.hold(draftSaying('hello'));
		const [shown] = held.messagesIn('channel-1');

		held.discard(shown.id);
		await settled();
		device.comeBack();
		await settled();

		expect(device.storage.kept('scope-a')).toHaveLength(0);
		expect(delivered).toHaveLength(0);
	});

	test('discarded while it is being sent stays, and the send completes', async () => {
		const device = sharedDevice();
		let answer = (): void => undefined;
		const answered = (): Promise<void> => new Promise<void>((resolve) => (answer = resolve));
		const { held, delivered } = await heldMessagesOver(device, [answered]);
		held.hold(draftSaying('hello'));
		const [shown] = held.messagesIn('channel-1');
		await settled();
		device.comeBack();
		await settled();

		expect(held.isSending(shown.id)).toBe(true);
		held.discard(shown.id);
		expect(held.messagesIn('channel-1')).toHaveLength(1);
		answer();
		await settled();

		expect(delivered).toHaveLength(1);
		expect(device.storage.kept('scope-a')).toHaveLength(0);
	});

	test('whose resend fails otherwise is kept as a failure, restored as one, never resent, and leaves the device once forgotten', async () => {
		const device = sharedDevice();
		const first = await heldMessagesOver(device, [timedOut]);
		first.held.hold(draftSaying('hello'));
		await settled();
		device.comeBack();
		await settled();

		expect(first.held.messagesIn('channel-1')).toHaveLength(0);
		expect(device.storage.kept('scope-a')).toEqual([expect.objectContaining({ text: 'hello', hasFailed: true })]);

		const restartedDevice = { ...device, ...companyAppComings() };
		const restarted = await heldMessagesOver(restartedDevice);
		restarted.held.restore('scope-a');
		await settled();
		restartedDevice.comeBack();
		await settled();

		expect(restarted.delivered).toHaveLength(0);
		expect(restarted.held.messagesIn('channel-1')).toHaveLength(0);
		const [failure] = restarted.held.failuresIn('channel-1');
		expect(failure).toEqual(expect.objectContaining({ text: 'hello' }));
		expect(device.storage.kept('scope-a')).toHaveLength(1);
		restarted.held.forgetFailed(failure.id);
		expect(device.storage.kept('scope-a')).toHaveLength(0);
	});

	test('is not held, and nothing is restored, where no tab can claim it', async () => {
		const device = sharedDevice();
		const writer = await heldMessagesOver(device);
		writer.held.hold(draftSaying('hello'));

		const unclaimed = await heldMessagesOver({ ...device, claim: undefined });

		expect(unclaimed.held.hold(draftSaying('second'))).toBe(false);
		unclaimed.held.restore('scope-a');
		expect(unclaimed.held.messagesIn('channel-1')).toHaveLength(0);
		expect(device.storage.kept('scope-a')).toHaveLength(1);
	});

	test('sent stays shown until the conversation has been read after it', async () => {
		const device = sharedDevice();
		const { held } = await heldMessagesOver(device);
		held.hold(draftSaying('hello'));
		const readBefore = held.deliveredSoFar();
		await settled();
		device.comeBack();
		await settled();

		held.forgetDeliveredThrough(readBefore);
		expect(held.messagesIn('channel-1')).toHaveLength(1);
		held.forgetDeliveredThrough(held.deliveredSoFar());
		expect(held.messagesIn('channel-1')).toHaveLength(0);
	});

	test('is dropped with its kept copy when the account or company changes', async () => {
		const device = sharedDevice();
		const { held, delivered } = await heldMessagesOver(device);
		held.hold(draftSaying('hello'));

		held.forgetAll();
		await settled();
		device.comeBack();
		await settled();

		expect(device.storage.kept('scope-a')).toHaveLength(0);
		expect(held.messagesIn('channel-1')).toHaveLength(0);
		expect(delivered).toHaveLength(0);
	});
});

describe('a held message with an attachment', () => {
	const staged = { object: 'upload/notes.txt', filename: 'notes.txt', contentType: 'text/plain', sizeBytes: 5 };

	test('shows the file it waits to send', async () => {
		const { held } = await heldMessagesOver(sharedDevice());

		held.hold({ ...draftSaying('hello'), attachments: [staged] });

		expect(held.messagesIn('channel-1')[0]?.attachments).toEqual([
			expect.objectContaining({ filename: 'notes.txt', mimeType: 'text/plain', sizeBytes: 5 })
		]);
	});

	const keptCopy = { address: 'https://media.example.com/notes.txt', digest: 'digest-notes.txt', filename: 'notes.txt', contentType: 'text/plain', sizeBytes: 5 };

	test('is sent with its attachment, as the send it was first tried as', async () => {
		const device = sharedDevice();
		const { held, delivered, deliveredAttachments } = await heldMessagesOver(device);

		held.hold({ ...draftSaying('hello'), attachments: [staged] });
		await settled();
		device.comeBack();
		await settled();

		expect(delivered).toEqual([expect.objectContaining({ sendID: 'send-hello', sentAt: '2026-12-03T00:00:00.000Z' })]);
		expect(deliveredAttachments).toEqual([[keptCopy]]);
	});

	test('keeps on the device what the box took, so a resend after the box went away again does not take it twice', async () => {
		const device = sharedDevice();
		const { held, taken, deliveredAttachments } = await heldMessagesOver(device, [refused]);

		held.hold({ ...draftSaying('hello'), attachments: [staged] });
		await settled();
		device.comeBack();
		await settled();

		expect(device.storage.kept('scope-a')).toEqual([expect.objectContaining({ attachments: [{ ...staged, kept: keptCopy }] })]);

		device.comeBack();
		await settled();

		expect(taken).toEqual(['upload/notes.txt']);
		expect(deliveredAttachments).toEqual([[keptCopy]]);
	});

	test('sent by a second tab, uses what the first tab recorded the box took', async () => {
		const device = sharedDevice();
		const firstTabApp = companyAppComings();
		const firstTab = await heldMessagesOver({ ...device, wait: firstTabApp.wait }, [refused]);
		firstTab.held.hold({ ...draftSaying('hello'), attachments: [staged] });
		const secondTab = await heldMessagesOver(device);
		secondTab.held.restore('scope-a');
		await settled();

		firstTabApp.comeBack();
		await settled();
		device.comeBack();
		await settled();

		expect(firstTab.taken).toEqual(['upload/notes.txt']);
		expect(secondTab.taken).toEqual([]);
		expect(secondTab.deliveredAttachments).toEqual([[keptCopy]]);
	});

	test('already taken by the box is sent as it was taken', async () => {
		const device = sharedDevice();
		const { held, taken, deliveredAttachments } = await heldMessagesOver(device);

		held.hold({ ...draftSaying('hello'), attachments: [{ ...staged, kept: keptCopy }] });
		await settled();
		device.comeBack();
		await settled();

		expect(taken).toEqual([]);
		expect(deliveredAttachments).toEqual([[keptCopy]]);
	});
});

describe('a message whose send failed', () => {
	test('is kept on the device as failed and read back for its conversation', async () => {
		const device = sharedDevice();
		const { held } = await heldMessagesOver(device);

		const kept = held.keepFailed(draftSaying('hello'));

		expect(device.storage.kept('scope-a')).toEqual([expect.objectContaining({ id: kept?.id, text: 'hello', hasFailed: true })]);
		expect(held.failuresIn('channel-1')).toEqual([expect.objectContaining({ id: kept?.id, text: 'hello' })]);
		expect(held.failuresIn('channel-2')).toHaveLength(0);
	});

	test('is read back after a reload, and reading it leaves it on the device', async () => {
		const device = sharedDevice();
		const before = await heldMessagesOver(device);
		const kept = before.held.keepFailed(draftSaying('hello'));

		const after = await heldMessagesOver(device);
		after.held.restore('scope-a');
		after.held.failuresIn('channel-1');

		expect(after.held.failuresIn('channel-1')).toEqual([expect.objectContaining({ id: kept?.id, text: 'hello' })]);
		expect(after.held.messagesIn('channel-1')).toHaveLength(0);
		expect(device.storage.kept('scope-a')).toHaveLength(1);
	});

	test('leaves the device once forgotten', async () => {
		const device = sharedDevice();
		const { held } = await heldMessagesOver(device);
		const kept = held.keepFailed(draftSaying('hello'));

		held.forgetFailed(kept?.id ?? '');
		held.forgetFailed('pending-held-unknown');

		expect(held.failuresIn('channel-1')).toHaveLength(0);
		expect(device.storage.kept('scope-a')).toHaveLength(0);
	});

	test('is not kept without a scope', async () => {
		const device = sharedDevice();
		const { held } = await heldMessagesOver(device, [], '');

		expect(held.keepFailed(draftSaying('hello'))).toBeUndefined();
		expect(held.failuresIn('channel-1')).toHaveLength(0);
	});
});
