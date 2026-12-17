import { describe, expect, test } from 'bun:test';
import { announceTasksWritten, type CompanyCallTransport } from '../../src/lib/server/public-api/company-call';

function recordingTransport(status: number) {
	const sent: { url: string; authorization: string }[] = [];
	const transport: CompanyCallTransport = async (url, options) => {
		sent.push({ url, authorization: options.headers.Authorization ?? '' });
		return { status, json: async () => ({ status: 'ok' }) };
	};
	return { sent, transport };
}

describe('tasks written in the record', () => {
	const environment = { GATEWAY_URL: 'wss://gateway.example.test/', GATEWAY_ADMIN_TOKEN: 'the-token' };

	test('are announced to the company on the gateway, under its token', async () => {
		const { sent, transport } = recordingTransport(200);
		await announceTasksWritten(environment, 'company-1', transport);
		expect(sent).toEqual([{ url: 'https://gateway.example.test/company/company-1/tasks-written', authorization: 'Bearer the-token' }]);
	});

	test('fail loudly when the gateway refuses them', async () => {
		const { transport } = recordingTransport(401);
		await expect(announceTasksWritten(environment, 'company-1', transport)).rejects.toMatchObject({ status: 502 });
	});

	test('go through the gateway binding when the app has one', async () => {
		const announced: string[] = [];
		const binding = { callCompany: async () => ({}), announceTasksWritten: async (companyID: string) => void announced.push(companyID) };
		await announceTasksWritten({ ...environment, COMPANY_CALLS: binding }, 'company-1');
		expect(announced).toEqual(['company-1']);
	});
});
