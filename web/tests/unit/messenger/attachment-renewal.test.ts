import { describe, expect, test } from 'bun:test';
import { ownProcessTimeoutMilliseconds, runInItsOwnProcess } from '../../support/in-its-own-process';

async function outcome() {
	return JSON.parse(await runInItsOwnProcess(new URL('./attachment-renewal.fixture.ts', import.meta.url), 'browser'));
}

describe('a messenger attachment whose signed address runs out', () => {
	test('is signed again once the address is about to expire, and not before', async () => {
		expect(await outcome()).toEqual({
			first: 'opened-1',
			whileFresh: 'opened-1',
			afterBrokenImage: 'opened-2',
			afterReopen: 'opened-3',
			openings: 3
		});
	}, ownProcessTimeoutMilliseconds);

	test('is signed again when it is about to be read, once for readers asking together', async () => {
		const read = JSON.parse(await runInItsOwnProcess(new URL('./attachment-readable.fixture.ts', import.meta.url), 'browser'));
		expect(read).toEqual({
			unknown: 'blob:sent',
			whileFresh: 'opened-1',
			openingsWhileFresh: 1,
			afterAnHour: 'opened-2',
			together: 'opened-2',
			openingsAfterAnHour: 2,
			refused: 'the company computer would not open this file'
		});
	}, ownProcessTimeoutMilliseconds);

	test('asks the company computer again before it is signed again, since the conversation may have let the reader go', async () => {
		const read = JSON.parse(await runInItsOwnProcess(new URL('./attachment-asked-again.fixture.ts', import.meta.url), 'browser'));
		expect(read).toEqual({ first: 'opened-1', afterAnHour: 'opened-2' });
	}, ownProcessTimeoutMilliseconds);
});
