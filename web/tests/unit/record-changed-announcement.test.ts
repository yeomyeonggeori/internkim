import { afterAll, describe, expect, test } from 'bun:test';
import { asMember } from '../../src/lib/server/control-plane';
import { announceRecordChanged, type CompanyCallTransport } from '../../src/lib/server/public-api/company-call';
import type { RecordSubject } from '../../src/lib/company-event';

function recordingTransport(status: number) {
	const sent: { url: string; body: string }[] = [];
	const transport: CompanyCallTransport = async (url, options) => {
		sent.push({ url, body: options.body });
		return { status, json: async () => ({ status: 'ok' }) };
	};
	return { sent, transport };
}

describe('what the record changed', () => {
	const environment = { GATEWAY_URL: 'wss://gateway.example.test/', GATEWAY_ADMIN_TOKEN: 'the-token' };

	test('is announced to the company on the gateway, naming what changed', async () => {
		const { sent, transport } = recordingTransport(200);
		await announceRecordChanged(environment, 'company-1', ['task'], transport);
		expect(sent).toEqual([{ url: 'https://gateway.example.test/company/company-1/record-changed', body: '{"subjects":["task"]}' }]);
	});

	test('fails loudly when the gateway refuses it', async () => {
		const { transport } = recordingTransport(401);
		await expect(announceRecordChanged(environment, 'company-1', ['task'], transport)).rejects.toMatchObject({ status: 502 });
	});

	test('goes through the gateway binding when the app has one', async () => {
		const announced: [string, RecordSubject[]][] = [];
		const binding = {
			callCompany: async () => ({}),
			announceRecordChanged: async (companyID: string, subjects: RecordSubject[]) => void announced.push([companyID, subjects])
		};
		await announceRecordChanged({ ...environment, COMPANY_CALLS: binding }, 'company-1', ['task']);
		expect(announced).toEqual([['company-1', ['task']]]);
	});
});

describe('a member writing to the record', () => {
	const record = Bun.serve({
		port: 0,
		fetch: (request) => {
			const isAWrite = new URL(request.url).pathname.startsWith('/rest/v1/rpc/');
			return Response.json(null, { headers: isAWrite ? { 'Record-Changed': 'task,unknown-subject' } : {} });
		}
	});
	afterAll(() => record.stop(true));
	const credentials = { projectURL: `http://localhost:${record.port}`, publishableKey: 'publishable-key' };

	test('hears what the record says it changed, and only subjects it knows', async () => {
		const changed = new Set<RecordSubject>();
		await asMember(credentials, 'token', changed).rpc('task_delete', { target_task_id: 'task-1' });
		expect([...changed]).toEqual(['task']);
	});

	test('hears nothing from a read', async () => {
		const changed = new Set<RecordSubject>();
		await asMember(credentials, 'token', changed).from('task').select('id');
		expect([...changed]).toEqual([]);
	});
});
