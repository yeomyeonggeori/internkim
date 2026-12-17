import { describe, expect, test } from 'bun:test';
import { freePort } from '../support/free-port';

describe('a free port', () => {
	test('is handed out once, however often the system offers it again', () => {
		const ports = Array.from({ length: 2000 }, () => freePort());
		expect(new Set(ports).size).toBe(ports.length);
	});
});
