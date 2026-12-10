import { afterAll, describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { mailChangedDoor, mailChangedPath } from './mail-changed';

const tokenDirectory = mkdtempSync(join(tmpdir(), 'mail-changed-'));
const tokenPath = join(tokenDirectory, 'service-token');
writeFileSync(tokenPath, 'token-of-the-host-services\n');
afterAll(() => rmSync(tokenDirectory, { recursive: true, force: true }));

function doorThatRecords() {
	const delivered: { event: Record<string, unknown>; memberID: string }[] = [];
	const answer = mailChangedDoor((event, memberID) => delivered.push({ event, memberID }), tokenPath);
	return { answer, delivered };
}

function told(body: unknown, authorization = 'Bearer token-of-the-host-services'): Request {
	return new Request(`http://127.0.0.1${mailChangedPath}`, {
		method: 'POST',
		headers: { 'Content-Type': 'application/json', ...(authorization ? { Authorization: authorization } : {}) },
		body: JSON.stringify(body)
	});
}

describe('mailChangedDoor', () => {
	test('tells only the member whose mail changed, and nothing about the mail', async () => {
		const { answer, delivered } = doorThatRecords();

		const response = await answer(told({ memberID: 'member-1', mailbox: 'INBOX', subject: 'Sample', from: 'sample@example.com' }));

		expect(response.status).toBe(204);
		expect(delivered).toEqual([{ event: { kind: 'mail.changed', mailbox: 'INBOX' }, memberID: 'member-1' }]);
	});

	test('answers only the host services that hold their shared token', async () => {
		const { answer, delivered } = doorThatRecords();

		expect((await answer(told({ memberID: 'member-1', mailbox: 'INBOX' }, ''))).status).toBe(401);
		expect((await answer(told({ memberID: 'member-1', mailbox: 'INBOX' }, 'Bearer someone-else'))).status).toBe(401);
		expect(delivered).toEqual([]);
	});

	test('refuses a change that names nobody, rather than telling everyone', async () => {
		const { answer, delivered } = doorThatRecords();

		expect((await answer(told({ mailbox: 'INBOX' }))).status).toBe(400);
		expect((await answer(told({ memberID: '  ', mailbox: 'INBOX' }))).status).toBe(400);
		expect((await answer(told({ memberID: 'member-1' }))).status).toBe(400);
		expect((await answer(told(null))).status).toBe(400);
		expect(delivered).toEqual([]);
	});
});
