import { isHttpError } from '@sveltejs/kit';

export type ErrorDialect = 'openai' | 'anthropic';

const anthropicErrorTypes: Record<number, string> = {
	401: 'authentication_error',
	402: 'billing_error',
	403: 'permission_error',
	404: 'not_found_error',
	413: 'request_too_large',
	429: 'rate_limit_error'
};

export async function answeredInDialect(dialect: ErrorDialect, answer: () => Promise<Response>): Promise<Response> {
	try {
		return await answer();
	} catch (thrown) {
		if (!isHttpError(thrown)) throw thrown;
		return Response.json(refusalBodyOf(dialect, thrown.status, thrown.body.message), { status: thrown.status });
	}
}

function refusalBodyOf(dialect: ErrorDialect, status: number, message: string) {
	if (dialect === 'anthropic') return { type: 'error', error: { type: anthropicErrorTypeOf(status), message } };
	return { error: { message, type: openAIErrorTypeOf(status), param: null, code: null } };
}

function anthropicErrorTypeOf(status: number): string {
	return anthropicErrorTypes[status] ?? (status >= 500 ? 'api_error' : 'invalid_request_error');
}

function openAIErrorTypeOf(status: number): string {
	if (status === 402) return 'insufficient_quota';
	return status >= 500 ? 'server_error' : 'invalid_request_error';
}
