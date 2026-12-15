import { describe, expect, test } from 'bun:test';
import { TransferFailed } from '$lib/file-store/store';
import type { HostAnswer, HostCall } from '$lib/host-bridge';
import { HostUnreachableError } from '$lib/host-presence';
import { transferThroughTheHost } from '$lib/transfer/host-transfer';

const call: HostCall = { capability: 'person.files.download', body: { path: '/workspace/a' } };
const pending = (copiedBytes: number): HostAnswer => ({ status: 200, body: { transfer: { state: 'pending', copiedBytes, totalBytes: 12 } } });
const ready: HostAnswer = { status: 200, body: { transfer: { state: 'ready', address: 'https://store.test/object', sizeBytes: 12 } } };

function hostAnswering(...answers: (HostAnswer | Error)[]) {
	const asked: HostCall[] = [];
	const ask = async (asking: HostCall): Promise<HostAnswer> => {
		asked.push(asking);
		const answer = answers.shift();
		if (!answer || answer instanceof Error) throw answer ?? new Error('asked more often than there were answers');
		return answer;
	};
	return { ask, asked };
}

describe('a transfer through the company computer', () => {
	test('one made at once takes one ask and shows no progress', async () => {
		const { ask, asked } = hostAnswering(ready);
		const progress: number[] = [];

		expect(await transferThroughTheHost(ask, call, (copied) => progress.push(copied))).toMatchObject({ address: 'https://store.test/object', sizeBytes: 12 });
		expect(asked).toEqual([call]);
		expect(progress).toEqual([]);
	});

	test('one still being made is asked about again, each answer saying how far it got', async () => {
		const { ask, asked } = hostAnswering(pending(0), pending(6), ready);
		const progress: number[][] = [];

		await transferThroughTheHost(ask, call, (...moved) => progress.push(moved));

		expect(progress).toEqual([[0, 12], [6, 12]]);
		expect(asked).toEqual([call, call, call]);
	});

	test('a connection lost while one is being made joins it again', async () => {
		const { ask } = hostAnswering(pending(6), new HostUnreachableError(), ready);

		expect(await transferThroughTheHost(ask, call)).toMatchObject({ sizeBytes: 12 });
	});

	test('a company computer that stays away is a failure', async () => {
		const { ask } = hostAnswering(pending(6), new HostUnreachableError(), new HostUnreachableError());

		await expect(transferThroughTheHost(ask, call)).rejects.toBeInstanceOf(HostUnreachableError);
	});

	test.each([[[]], [[pending(6)]]])('a refusal after %j is a failure with its status and reason', async (before) => {
		const { ask } = hostAnswering(...before, { status: 403, body: { error: 'workspace path is not accessible' } });

		const failure = await transferThroughTheHost(ask, call).catch((thrown: unknown) => thrown);

		expect(failure).toBeInstanceOf(TransferFailed);
		expect(failure).toMatchObject({ status: 403, message: 'workspace path is not accessible' });
	});
});
