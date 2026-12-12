import { describe, expect, test } from 'bun:test';
import { formattedMailbox, senderOf } from '../../../../src/lib/server/email-api/email-sender';
import { ResendRefusal } from '../../../../src/lib/server/email-api/resend-refusal';

const account = { name: '이샘플', address: 'sample@example.com' };

describe('who an email is from', () => {
	test('is the connected account when from is left out', () => {
		expect(senderOf(account, undefined)).toEqual({ ...account, givenName: '' });
	});

	test('takes a display name given with the account address, in any case', () => {
		const sender = senderOf(account, '박예시 <Sample@Example.com>');
		expect(sender).toEqual({ name: '박예시', address: 'sample@example.com', givenName: '박예시' });
		expect(formattedMailbox(sender)).toBe('박예시 <sample@example.com>');
	});

	test('is refused as Resend refuses an unverified domain when it names another address', () => {
		try {
			senderOf(account, 'someone@example.org');
			throw new Error('another address was taken');
		} catch (thrown) {
			expect(thrown).toBeInstanceOf(ResendRefusal);
			expect(thrown).toMatchObject({ statusCode: 403, errorName: 'validation_error' });
		}
	});
});
