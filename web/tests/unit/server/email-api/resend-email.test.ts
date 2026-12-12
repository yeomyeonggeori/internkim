import { describe, expect, test } from 'bun:test';
import { emailRequestedBy } from '../../../../src/lib/server/email-api/resend-email';
import { ResendRefusal } from '../../../../src/lib/server/email-api/resend-refusal';

function refusalOf(body: unknown): { statusCode: number; errorName: string; message: string } {
	try {
		emailRequestedBy(body);
	} catch (thrown) {
		if (thrown instanceof ResendRefusal) return { statusCode: thrown.statusCode, errorName: thrown.errorName, message: thrown.message };
		throw thrown;
	}
	throw new Error('the email was accepted');
}

const written = { to: 'to@example.com', subject: 'Hello', text: 'Hi' };

describe('an email written the way Resend takes it', () => {
	test('takes to and reply_to as one address or a list', () => {
		expect(emailRequestedBy({ ...written, reply_to: 'replies@example.com' }).reply_to).toBe('replies@example.com');
		expect(emailRequestedBy({ ...written, to: ['a@example.com', 'b@example.com'], cc: null }).to).toEqual(['a@example.com', 'b@example.com']);
	});

	test('names the field that is missing', () => {
		expect(refusalOf({ subject: 'Hello', text: 'Hi' })).toEqual({ statusCode: 422, errorName: 'missing_required_field', message: 'Missing `to` field.' });
		expect(refusalOf({ to: 'to@example.com', text: 'Hi' }).message).toBe('Missing `subject` field.');
	});

	test('needs html or text', () => {
		expect(refusalOf({ to: 'to@example.com', subject: 'Hello' })).toMatchObject({ statusCode: 422, errorName: 'validation_error' });
	});

	test('refuses a field of the wrong type and names it', () => {
		expect(refusalOf({ ...written, cc: 42 }).message).toContain('`cc`');
		expect(refusalOf({ ...written, tags: [{ name: 'has space', value: 'x' }] }).message).toContain('`tags.0.name`');
	});

	test('refuses what this API does not do rather than ignoring it', () => {
		expect(refusalOf({ ...written, scheduled_at: 'in 1 min' }).message).toContain('scheduled_at');
		expect(refusalOf({ ...written, template: { id: 'welcome' } }).message).toContain('template');
	});

	test('refuses an attachment with neither content nor path', () => {
		expect(refusalOf({ ...written, attachments: [{ filename: 'a.pdf' }] })).toMatchObject({ statusCode: 422, errorName: 'invalid_attachment' });
	});

	test('refuses more than fifty recipients in to', () => {
		const to = Array.from({ length: 51 }, (_, index) => `person${index}@example.com`);
		expect(refusalOf({ ...written, to }).errorName).toBe('validation_error');
	});
});
