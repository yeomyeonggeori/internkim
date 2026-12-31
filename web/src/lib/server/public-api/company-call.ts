import { error, isHttpError } from '@sveltejs/kit';
import type { Environment } from '$lib/server/agent-request';
import type { RecordSubject } from '$lib/company-event';

export type CompanyAnswer = { status: number; body: unknown };

export type CompanyCallsBinding = {
	announceRecordChanged?: (companyID: string, subjects: RecordSubject[]) => Promise<void>;
	callCompany: (
		companyID: string,
		call: { requestID: string; capability: string; body?: Record<string, unknown>; timeoutSecond?: number }
	) => Promise<{ requestID?: unknown; status?: unknown; body?: unknown }>;
};

export type CompanyCallEnvironment = Environment | (Record<string, unknown> & { COMPANY_CALLS?: CompanyCallsBinding });

export type CompanyCallTransport = (
	url: string,
	options: { method: string; headers: Record<string, string>; body: string }
) => Promise<{ status: number; json: () => Promise<unknown> }>;

const callThroughTheRuntime: CompanyCallTransport = (url, options) => fetch(url, options);

export function gatewayHTTPAddress(gatewayURL: string): string {
	return gatewayURL
		.replace(/\/+$/, '')
		.replace(/^wss:\/\//, 'https://')
		.replace(/^ws:\/\//, 'http://');
}

export async function callCompany(
	environment: CompanyCallEnvironment,
	companyID: string,
	capability: string,
	body: Record<string, unknown>,
	{ timeoutSecond, transport }: { timeoutSecond?: number; transport?: CompanyCallTransport } = {}
): Promise<CompanyAnswer> {
	const gatewayURL = typeof environment.GATEWAY_URL === 'string' ? environment.GATEWAY_URL : '';
	const gatewayToken = typeof environment.GATEWAY_ADMIN_TOKEN === 'string' ? environment.GATEWAY_ADMIN_TOKEN : '';
	const hasHTTPFallback = Boolean(gatewayURL && gatewayToken);
	const binding = transport ? null : companyCallsBindingOf(environment);
	if (binding) {
		try {
			const answer = await binding.callCompany(companyID, {
				requestID: crypto.randomUUID(),
				capability,
				body,
				timeoutSecond
			});
			const status = httpStatusOf(answer?.status);
			if (!status) error(502, 'the gateway service binding answered no status a caller can use');
			return { status, body: answer?.body ?? null };
		} catch (thrown) {
			if (isHttpError(thrown) || !hasHTTPFallback) throw thrown;
			// Fall back to HTTP GATEWAY_URL when the optional service binding fails
			// (for example, during deploy/entrypoint transitions).
		}
	}

	if (!hasHTTPFallback) error(503, 'the company gateway is not configured');

	const send = transport ?? callThroughTheRuntime;
	const answered = await send(
		`${gatewayHTTPAddress(gatewayURL)}/company/${encodeURIComponent(companyID)}/call`,
		{
			method: 'POST',
			headers: { Authorization: `Bearer ${gatewayToken}`, 'Content-Type': 'application/json' },
			body: JSON.stringify({ requestID: crypto.randomUUID(), capability, body, timeoutSecond })
		}
	);
	const answer = (await answered.json().catch(() => null)) as { status?: unknown; body?: unknown } | null;
	const status = httpStatusOf(answer?.status);
	if (!status) error(502, `the gateway answered ${answered.status}, and no status a caller can use`);
	return { status, body: answer?.body ?? null };
}

export async function announceRecordChanged(
	environment: CompanyCallEnvironment,
	companyID: string,
	subjects: RecordSubject[],
	transport?: CompanyCallTransport
): Promise<void> {
	const gatewayURL = typeof environment.GATEWAY_URL === 'string' ? environment.GATEWAY_URL : '';
	const gatewayToken = typeof environment.GATEWAY_ADMIN_TOKEN === 'string' ? environment.GATEWAY_ADMIN_TOKEN : '';
	const announce = transport ? undefined : companyCallsBindingOf(environment)?.announceRecordChanged;
	if (announce) {
		try {
			await announce(companyID, subjects);
			return;
		} catch (thrown) {
			if (!gatewayURL || !gatewayToken) throw thrown;
		}
	}
	if (!gatewayURL || !gatewayToken) error(503, 'the company gateway is not configured');
	const send = transport ?? callThroughTheRuntime;
	const answered = await send(`${gatewayHTTPAddress(gatewayURL)}/company/${encodeURIComponent(companyID)}/record-changed`, {
		method: 'POST',
		headers: { Authorization: `Bearer ${gatewayToken}`, 'Content-Type': 'application/json' },
		body: JSON.stringify({ subjects })
	});
	if (answered.status !== 200) error(502, `the gateway answered ${answered.status} to what changed in ${companyID}`);
}

function companyCallsBindingOf(environment: CompanyCallEnvironment): CompanyCallsBinding | null {
	const offered = (environment as { COMPANY_CALLS?: unknown }).COMPANY_CALLS;
	if (typeof offered !== 'object' || offered === null) return null;
	if (typeof (offered as { callCompany?: unknown }).callCompany !== 'function') return null;
	return offered as CompanyCallsBinding;
}

function httpStatusOf(offered: unknown): number | null {
	if (typeof offered !== 'number' || !Number.isInteger(offered)) return null;
	if (offered < 100 || offered > 599) return null;
	return offered;
}
