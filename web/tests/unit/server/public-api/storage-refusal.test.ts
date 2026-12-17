import { describe, expect, test } from 'bun:test';
import { AccessRefused, InputRefused, ServiceUnanswered, TargetMissing, refusalOfServiceError } from '../../../../src/lib/server/public-api/refusal';

describe('a refusal Storage answers', () => {
	test('is read by the status its body names, since Storage sends every refusal as HTTP 400', () => {
		expect(refusalOfServiceError({ message: 'new row violates row-level security policy', status: 400, statusCode: '403' })).toBeInstanceOf(AccessRefused);
		expect(refusalOfServiceError({ message: 'Object not found', status: 400, statusCode: '404' })).toBeInstanceOf(TargetMissing);
		expect(refusalOfServiceError({ message: 'Invalid key', status: 400, statusCode: '400' })).toBeInstanceOf(InputRefused);
	});

	test('falls back to the HTTP status when the body names none', () => {
		expect(refusalOfServiceError({ message: 'refused', status: 403 })).toBeInstanceOf(AccessRefused);
		expect(refusalOfServiceError({ message: 'bad input', status: 400, statusCode: 'InvalidKey' })).toBeInstanceOf(InputRefused);
		expect(refusalOfServiceError({ message: 'down', status: 503 })).toBeInstanceOf(ServiceUnanswered);
	});
});
