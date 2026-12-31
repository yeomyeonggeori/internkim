import { describe, expect, test } from 'bun:test';
import { TransferFailed, type TransferProgress } from '../../web/src/lib/file-store/store';
import { HeldAsks, type Answered } from './held-asks';

const holdMilliseconds = 20;

function workInHand() {
	const settled = Promise.withResolvers<Record<string, unknown>>();
	let progress: TransferProgress = () => undefined;
	let started = 0;
	return {
		settle: settled.resolve,
		fail: settled.reject,
		move: (copiedBytes: number, totalBytes: number) => progress(copiedBytes, totalBytes),
		startedTimes: () => started,
		work: (tellProgress: TransferProgress) => {
			started += 1;
			progress = tellProgress;
			return settled.promise;
		}
	};
}

describe('asking for a copy', () => {
	test('one made within the hold is answered by the first ask, as soon as it is made', async () => {
		const answer = await new HeldAsks(60_000).ask('film', async () => ({ address: 'kept' }));

		expect(answer).toEqual({ status: 200, body: { transfer: { state: 'ready', address: 'kept' } } });
	});

	test('a longer one says how far it got, and whoever asks again joins the one being made', async () => {
		const asks = new HeldAsks(holdMilliseconds);
		const copy = workInHand();

		expect(await asks.ask('film', copy.work)).toEqual({ status: 200, body: { transfer: { state: 'pending', copiedBytes: 0, totalBytes: 0 } } });
		copy.move(6, 12);
		expect(await asks.ask('film', copy.work)).toEqual({ status: 200, body: { transfer: { state: 'pending', copiedBytes: 6, totalBytes: 12 } } });
		const held = [asks.ask('film', copy.work), asks.ask('film', copy.work)];
		copy.settle({ sizeBytes: 12 });

		const ready: Answered = { status: 200, body: { transfer: { state: 'ready', sizeBytes: 12 } } };
		expect(await Promise.all(held)).toEqual([ready, ready]);
		expect(copy.startedTimes()).toBe(1);
	});

	test('another asker never joins it', async () => {
		const asks = new HeldAsks(holdMilliseconds);
		const copy = workInHand();
		await asks.ask('member-1 film', copy.work);

		const refused = await asks.ask('member-2 film', async () => {
			throw new TransferFailed(403, 'not yours');
		});

		expect(refused).toEqual({ status: 403, body: { error: 'not yours' } });
	});

	test('one that fails answers why, and the next ask starts over', async () => {
		const asks = new HeldAsks();

		expect(await asks.ask('film', async () => Promise.reject(new Error('the disk is full')))).toEqual({ status: 502, body: { error: 'the disk is full' } });
		expect(await asks.ask('film', async () => ({}))).toMatchObject({ status: 200 });
	});

	test('one that fails between two asks tells the second why, and the third starts over', async () => {
		const asks = new HeldAsks(holdMilliseconds);
		const upload = workInHand();
		await asks.ask('upload', upload.work, 60_000);
		upload.fail(new Error('the disk is full'));
		await Bun.sleep(1);

		expect(await asks.ask('upload', upload.work, 60_000)).toEqual({ status: 502, body: { error: 'the disk is full' } });
		expect(await asks.ask('upload', async () => ({ file: 'report.pdf' }), 60_000)).toMatchObject({ status: 200 });
	});

	test('one remembered answers the same to an ask that comes after it settled', async () => {
		const asks = new HeldAsks(holdMilliseconds);
		const upload = workInHand();
		await asks.ask('upload', upload.work, 60_000);
		upload.settle({ file: 'report.pdf' });
		await Bun.sleep(1);

		expect(await asks.ask('upload', upload.work, 60_000)).toEqual({ status: 200, body: { transfer: { state: 'ready', file: 'report.pdf' } } });
		expect(upload.startedTimes()).toBe(1);
	});
});
