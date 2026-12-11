import { describe, expect, test } from 'bun:test';
import { mailComposePathOf } from '../../../src/lib/app-shell';

describe('mailComposePathOf', () => {
	test('opens the company mail page writing to the address', () => {
		expect(mailComposePathOf('/example/organization', 'sample+team@example.com')).toBe('/example/mail?to=sample%2Bteam%40example.com');
	});
});
