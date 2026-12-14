import { expect, test } from 'bun:test';
import type { Answered } from './held-asks';
import { answerToTabAwaitingEvents } from './tabs-awaiting-events';

async function eventsToldFor(answers: (Answered | Error)[]): Promise<{ answered: Answered; told: unknown[] }> {
	const told: unknown[] = [];
	const ask = async (): Promise<Answered> => {
		const answer = answers.shift();
		if (!answer || answer instanceof Error) throw answer ?? new Error('asked again after it settled');
		return answer;
	};
	const answered = answerToTabAwaitingEvents('transfer-1', ask, (event) => told.push(event));
	await Bun.sleep(5);
	return { answered, told };
}

const transfer = (fields: Record<string, unknown>): Answered => ({ status: 200, body: { transfer: fields } });

test('a tab that waits for events is told how far the copy got and where it is', async () => {
	const { answered, told } = await eventsToldFor([
		transfer({ state: 'pending', copiedBytes: 6, totalBytes: 12 }),
		transfer({ state: 'ready', address: 'kept', sizeBytes: 12 })
	]);

	expect(answered).toEqual(transfer({ state: 'pending' }));
	expect(told).toEqual([
		{ kind: 'transfer.progress', transferID: 'transfer-1', copiedBytes: 6, totalBytes: 12 },
		{ kind: 'transfer.done', transferID: 'transfer-1', result: { address: 'kept', sizeBytes: 12 } }
	]);
});

test.each([
	[{ status: 403, body: { error: 'not yours' } }, 403, 'not yours'],
	[new Error('the messenger went away'), 502, 'Error: the messenger went away']
])('a tab that waits for events is told why there is no copy', async (answer, status, error) => {
	const { told } = await eventsToldFor([answer]);

	expect(told).toEqual([{ kind: 'transfer.failed', transferID: 'transfer-1', status, error }]);
});
