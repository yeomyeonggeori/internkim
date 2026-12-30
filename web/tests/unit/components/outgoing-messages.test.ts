import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { HostUnreachableError, ServerOfflineError } from '../../../src/lib/host-presence';
import { TransferFailed } from '../../../src/lib/file-store/store';
import type { OutgoingEntry } from '../../../src/lib/components/channel/outgoing-messages.svelte';
import type { HeldDraft, HeldMessage } from '../../../src/lib/components/channel/held-messages.svelte';
import type { ChannelKeptAttachment, ChannelOutgoingAttachment, ChannelStagedAttachment } from '../../../src/lib/components/channel/channel-api';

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

function stagedInTheStore(attachments: ChannelOutgoingAttachment[]): ChannelStagedAttachment[] {
	return attachments.map(({ filename, contentType, content }) => ({ object: `upload/${filename}`, filename, contentType, sizeBytes: content.size }));
}

type Staging = (attachments: ChannelOutgoingAttachment[]) => Promise<ChannelStagedAttachment[] | undefined>;

function keptByTheBox({ filename, contentType, sizeBytes }: ChannelStagedAttachment): ChannelKeptAttachment {
	return { address: `https://media.example.com/${filename}`, digest: `digest-${filename}`, filename, contentType, sizeBytes };
}

async function outboxAnswering(
	answers: (() => Promise<void>)[],
	isHoldAccepted = true,
	stage: Staging = async (attachments) => stagedInTheStore(attachments),
	refusedTakes: string[] = [],
	refusal: Error = new Error('the messenger would not take this file')
): Promise<{
	outbox: Outbox;
	delivered: OutgoingEntry[];
	deliveredAttachments: (ChannelKeptAttachment[] | undefined)[];
	held: HeldDraft[];
	kept: HeldMessage[];
	forgotten: string[];
	replaced: HeldDraft[];
	staging: number[];
	taken: string[];
}> {
	const { createOutgoingMessages } = await outboxModule();
	const delivered: OutgoingEntry[] = [];
	const held: HeldDraft[] = [];
	const kept: HeldMessage[] = [];
	const forgotten: string[] = [];
	const staging: number[] = [];
	const taken: string[] = [];
	const replaced: HeldDraft[] = [];
	const deliveredAttachments: (ChannelKeptAttachment[] | undefined)[] = [];
	const outbox = createOutgoingMessages({
		sender: () => ({ id: 'member-1', name: '이샘플' }),
		stage: async (attachments) => {
			staging.push(attachments.length);
			return stage(attachments);
		},
		keep: async (file) => {
			taken.push(file.object);
			const refused = refusedTakes.indexOf(file.filename);
			if (refused >= 0) {
				refusedTakes.splice(refused, 1);
				throw refusal;
			}
			return keptByTheBox(file);
		},
		deliver: async (entry, attachments) => {
			const answer = answers.shift();
			if (answer) await answer();
			delivered.push(entry);
			deliveredAttachments.push(attachments);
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
		replaceFailed: (_messageID, draft) => {
			replaced.push(draft);
		},
		forgetFailed: (messageID) => {
			forgotten.push(messageID);
		}
	});
	return { outbox, delivered, deliveredAttachments, held, kept, forgotten, replaced, staging, taken };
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
	test('is handed to the held messages with its conversation, thread, mentions and transcribed mark, and leaves the outbox', async () => {
		const { outbox, delivered, held } = await outboxAnswering([refusedWhileOffline]);

		await outbox.send({ ...draft, isTranscribed: true }, 'channel-1', 'root-1');

		expect(held).toEqual([
			expect.objectContaining({ channelID: 'channel-1', threadRootID: 'root-1', text: 'hello', mentions, isTranscribed: true })
		]);
		expect(outbox.messagesIn('channel-1')).toHaveLength(0);
		expect(delivered).toHaveLength(0);
	});

	test('with an attachment is held with the attachment as it was staged in the company store', async () => {
		const { outbox, held } = await outboxAnswering([refusedWhileOffline]);
		const attachment = { filename: 'notes.txt', contentType: 'text/plain', content: new Blob(['notes']) };

		await outbox.send({ ...draft, attachments: [attachment] }, 'channel-1');

		const [staged] = stagedInTheStore([attachment]);
		expect(held).toEqual([expect.objectContaining({ text: 'hello', attachments: [{ ...staged, kept: keptByTheBox(staged) }] })]);
		expect(outbox.messagesIn('channel-1')).toHaveLength(0);
	});

	test('carries the send it was first tried as, so its resend is the same message', async () => {
		const { outbox, held } = await outboxAnswering([refusedWhileOffline]);

		await outbox.send(draft, 'channel-1');

		expect(held[0]?.sendID).toEqual(expect.any(String));
		expect(held[0]?.sentAt).toEqual(expect.any(String));
	});

	test('fails and is not held when its attachment could not be staged', async () => {
		const { outbox, held } = await outboxAnswering([], true, async () => {
			throw new Error('the store would not take this file');
		});
		const attachment = { filename: 'notes.txt', contentType: 'text/plain', content: new Blob(['notes']) };

		await outbox.send({ ...draft, attachments: [attachment] }, 'channel-1');
		const [failed] = outbox.messagesIn('channel-1');

		expect(held).toHaveLength(0);
		expect(outbox.hasFailed(failed.id)).toBe(true);
	});

	test('is not held by a messenger that stages nothing', async () => {
		const { outbox, held } = await outboxAnswering([refusedWhileOffline], true, async () => undefined);

		await outbox.send(draft, 'channel-1');
		const [failed] = outbox.messagesIn('channel-1');

		expect(held).toHaveLength(0);
		expect(outbox.hasFailed(failed.id)).toBe(true);
	});

	test('is not held when it starts a temporary session, which must not outlive the sheet it was asked from', async () => {
		const { outbox, held } = await outboxAnswering([refusedWhileOffline]);

		await outbox.send({ ...draft, isTemporary: true }, 'channel-1');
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

	test('is sent again as the same send, with the file the box already took, which it does not take again', async () => {
		const { outbox, delivered, deliveredAttachments, staging, taken } = await outboxAnswering([timedOut]);
		const attachment = { filename: 'notes.txt', contentType: 'text/plain', content: new Blob(['notes']) };

		await outbox.send({ ...draft, attachments: [attachment] }, 'channel-1');
		const [failed] = outbox.messagesIn('channel-1');
		await outbox.retry(failed.id);

		const [staged] = stagedInTheStore([attachment]);
		expect(staging).toEqual([1]);
		expect(taken).toEqual(['upload/notes.txt']);
		expect(deliveredAttachments).toEqual([[keptByTheBox(staged)]]);
		expect(delivered[0]?.sendID).toEqual(expect.any(String));
		expect(outbox.hasFailed(failed.id)).toBe(false);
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
	attachments: [],
	sendID: 'send-1',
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
		expect(delivered).toEqual([
			expect.objectContaining({ channelID: 'channel-1', sendID: 'send-1', draft: { text: 'hello', attachments: [], mentions } })
		]);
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

	test('with an attachment is kept on the device with the attachment it staged', async () => {
		const { outbox, kept } = await outboxAnswering([refusedOtherwise]);
		const attachment = { filename: 'notes.txt', contentType: 'text/plain', content: new Blob(['notes']) };

		await outbox.send({ ...draft, attachments: [attachment] }, 'channel-1');
		const [failed] = outbox.messagesIn('channel-1');

		expect(outbox.hasFailed(failed.id)).toBe(true);
		const [staged] = stagedInTheStore([attachment]);
		expect(kept).toEqual([expect.objectContaining({ attachments: [{ ...staged, kept: keptByTheBox(staged) }] })]);
	});
});

describe('a file the box failed to take', () => {
	const first = { filename: 'first.txt', contentType: 'text/plain', content: new Blob(['first']) };
	const second = { filename: 'second.txt', contentType: 'text/plain', content: new Blob(['second']) };

	test('is taken on retry from the upload the box still holds', async () => {
		const { outbox, staging, taken, deliveredAttachments } = await outboxAnswering([], true, undefined, ['second.txt']);

		await outbox.send({ ...draft, attachments: [first, second] }, 'channel-1');
		const [failed] = outbox.messagesIn('channel-1');
		expect(outbox.hasFailed(failed.id)).toBe(true);
		await outbox.retry(failed.id);

		const [firstStaged, secondStaged] = stagedInTheStore([first, second]);
		expect(staging).toEqual([2]);
		expect(taken).toEqual(['upload/first.txt', 'upload/second.txt', 'upload/second.txt']);
		expect(deliveredAttachments).toEqual([[keptByTheBox(firstStaged), keptByTheBox(secondStaged)]]);
	});

	test('is staged again from the device, and only it, when the store has let its upload go', async () => {
		const gone = new TransferFailed(404, 'nothing this member may read was uploaded there');
		const { outbox, staging, taken, deliveredAttachments } = await outboxAnswering([], true, undefined, ['second.txt'], gone);

		await outbox.send({ ...draft, attachments: [first, second] }, 'channel-1');

		const [firstStaged, secondStaged] = stagedInTheStore([first, second]);
		expect(staging).toEqual([2, 1]);
		expect(taken).toEqual(['upload/first.txt', 'upload/second.txt', 'upload/second.txt']);
		expect(deliveredAttachments).toEqual([[keptByTheBox(firstStaged), keptByTheBox(secondStaged)]]);
	});

	test('is recorded on the copy kept on the device when a retry takes it and then fails', async () => {
		const { outbox, kept, replaced } = await outboxAnswering([refusedOtherwise], true, undefined, ['second.txt']);

		await outbox.send({ ...draft, attachments: [first, second] }, 'channel-1');
		const [failed] = outbox.messagesIn('channel-1');
		await outbox.retry(failed.id);

		expect(kept).toHaveLength(1);
		expect(replaced.at(-1)?.attachments.map((file) => file.kept?.filename)).toEqual(['first.txt', 'second.txt']);
	});
});

describe('a file refused for what it is', () => {
	test.each([
		[413, 'size'],
		[415, 'type']
	] as const)('answered %d is said to be refused for its %s', async (status, refusal) => {
		const { outbox } = await outboxAnswering([], true, undefined, ['notes.html'], new TransferFailed(status, 'refused'));
		await outbox.send({ ...draft, attachments: [{ filename: 'notes.html', contentType: 'text/html', content: new Blob(['notes']) }] }, 'channel-1');

		const [failed] = outbox.messagesIn('channel-1');
		expect(outbox.refusalOf(failed.id)).toBe(refusal);
	});
});

describe('a message to someone who blocked the sender', () => {
	test('is said to be refused for the block, which no retry would change', async () => {
		const { MessengerRefusal } = await import('../../../src/lib/messenger/messenger-api');
		const { outbox } = await outboxAnswering([() => Promise.reject(new MessengerRefusal('blocked', 'blocked'))]);

		await outbox.send(draft, 'channel-1');
		const [failed] = outbox.messagesIn('channel-1');

		expect(outbox.hasFailed(failed.id)).toBe(true);
		expect(outbox.refusalOf(failed.id)).toBe('blocked');
	});
});
