import { test } from 'bun:test';
import { ownProcessTimeoutMilliseconds, runInItsOwnProcess } from '../../support/in-its-own-process';

test('a file attached to a mail reaches the workspace only with the mail that carries it', async () => {
	await runInItsOwnProcess(new URL('./mail-compose-send.fixture.ts', import.meta.url), 'tests');
}, ownProcessTimeoutMilliseconds);
