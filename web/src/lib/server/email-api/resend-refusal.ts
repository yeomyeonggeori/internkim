import { isHttpError, json } from '@sveltejs/kit';
import { Refusal } from '$lib/server/public-api/refusal';

export type ResendErrorName =
	| 'application_error'
	| 'concurrent_idempotent_requests'
	| 'invalid_attachment'
	| 'invalid_idempotency_key'
	| 'invalid_idempotent_request'
	| 'invalid_parameter'
	| 'invalid_permission'
	| 'missing_api_key'
	| 'missing_required_field'
	| 'not_found'
	| 'rate_limit_exceeded'
	| 'validation_error';

export class ResendRefusal extends Error {
	constructor(
		readonly statusCode: number,
		readonly errorName: ResendErrorName,
		message: string
	) {
		super(message);
		this.name = 'ResendRefusal';
	}
}

const errorNameByStatus = new Map<number, ResendErrorName>([
	[401, 'validation_error'],
	[403, 'invalid_permission'],
	[404, 'not_found'],
	[429, 'rate_limit_exceeded']
]);

export function refusalWithStatus(status: number, message: string): ResendRefusal {
	const errorName = status >= 500 ? 'application_error' : (errorNameByStatus.get(status) ?? 'validation_error');
	return new ResendRefusal(status, errorName, message);
}

export async function answeredAsResend(answering: () => Promise<Response>): Promise<Response> {
	try {
		return await answering();
	} catch (thrown) {
		const refusal = resendRefusalOf(thrown);
		return json(
			{ statusCode: refusal.statusCode, message: refusal.message, name: refusal.errorName },
			{ status: refusal.statusCode }
		);
	}
}

function resendRefusalOf(thrown: unknown): ResendRefusal {
	if (thrown instanceof ResendRefusal) return thrown;
	if (thrown instanceof Refusal) return refusalWithStatus(thrown.status, thrown.message);
	if (isHttpError(thrown)) return refusalWithStatus(thrown.status, thrown.body.message);
	throw thrown;
}
