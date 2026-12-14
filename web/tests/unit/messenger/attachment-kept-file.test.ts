import { describe, expect, test } from 'bun:test';
import { ownProcessTimeoutMilliseconds, runInItsOwnProcess } from '../../support/in-its-own-process';

async function outcome() {
	return JSON.parse(await runInItsOwnProcess(new URL('./attachment-kept-file.fixture.ts', import.meta.url), 'browser'));
}

describe('a messenger picture kept on the device', () => {
	test('opens from the device without copying or signing, a new picture is kept after it is signed, and a copy the device could not show is read from the store again', async () => {
		expect(await outcome()).toEqual({
			keptOpenable: 'blob:https://workspace.example.test/12',
			keptWork: { openings: 0 },
			newOpenable: 'opened-2',
			documentOpenable: 'opened-1',
			fetched: ['opened-2'],
			newKept: true,
			documentKept: false,
			notShownOpenable: 'opened-3',
			notShownKeptAgain: 'new picture'
		});
	}, ownProcessTimeoutMilliseconds);
});
