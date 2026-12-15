import { test } from 'bun:test';
import { ownProcessTimeoutMilliseconds, runInItsOwnProcess } from '../../support/in-its-own-process';

test('a file attached to a mail is sent from where it was uploaded, and never without it', async () => {
	await runInItsOwnProcess(new URL('./mail-compose-send.fixture.ts', import.meta.url), 'tests');
}, ownProcessTimeoutMilliseconds);
