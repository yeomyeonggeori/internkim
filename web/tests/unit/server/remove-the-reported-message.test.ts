import { describe, expect, test } from 'bun:test';
import { createClient } from '@supabase/supabase-js';
import { messageCannotBeRemovedCode, messageNotRemovedCode, reportNotPendingCode } from '$lib/messenger/report-and-block-contract';
import { AccessRefused, InputRefused, ServiceUnanswered } from '$lib/server/public-api/refusal';
import { removeTheReportedMessageFirst, type CompanyToolCall } from '$lib/server/remove-the-reported-message';

const reportID = '11111111-2222-4333-8444-555555555555';
const authorID = 'member-sample';
const authorEmail = 'sample@example.com';
const authorKey = 'author-key-sample';

type ReportedRow = {
	reported_kind: string;
	reported_member_id: string | null;
	reported_author_key?: string | null;
	message_id?: string | null;
	resolved_at?: string | null;
};
type CompanyCall = { toolName: string; input: Record<string, unknown> };
type ClaimAnswer = { status: number; body: unknown };
type RecordWrite = { removal_started_at: string | null };

function clientAnswering(answer: (path: string, request: Request) => Promise<Response> | Response) {
	const request: typeof fetch = Object.assign(
		async (input: Parameters<typeof fetch>[0], init?: RequestInit) => {
			const asked = new Request(input, init);
			return answer(new URL(asked.url).pathname, asked);
		},
		{ preconnect: fetch.preconnect }
	);
	return createClient('http://record.test', 'key', { global: { fetch: request } });
}

function callerHolding(report: ReportedRow | null, email: string | null = authorEmail) {
	return clientAnswering((path) => {
		if (path.endsWith('/message_report')) {
			return Response.json(
				report === null
					? []
					: [{ id: reportID, conversation_id: 'channel-1', message_id: 'event-1', reported_author_key: authorKey, resolved_at: null, ...report }]
			);
		}
		if (path.endsWith('/member')) return Response.json(email === null ? [] : [{ email }]);
		return new Response('not here', { status: 404 });
	});
}

function recordClaiming(writes: RecordWrite[] = [], claim: ClaimAnswer = { status: 200, body: [{ id: reportID }] }) {
	return clientAnswering(async (path, request) => {
		if (!path.endsWith('/message_report') || request.method !== 'PATCH') return new Response('not here', { status: 404 });
		const write: RecordWrite = await request.json();
		writes.push(write);
		if (write.removal_started_at === null) return Response.json([]);
		return Response.json(claim.body, { status: claim.status });
	});
}

function clients(report: ReportedRow | null, record = recordClaiming(), email: string | null = authorEmail) {
	return { caller: callerHolding(report, email), record };
}

function companyAnswering(status: number, calls: CompanyCall[]): CompanyToolCall {
	return async (toolName, input) => {
		calls.push({ toolName, input });
		return { status, body: status < 300 ? { result: {} } : { error: 'admin access required' } };
	};
}

function removal(resolution: string) {
	return { reportID, resolution };
}

const ofAMember: ReportedRow = { reported_kind: 'message', reported_member_id: authorID };

describe('a reported message is removed before the report records it', () => {
	test('other tools and other resolutions pass through untouched', async () => {
		const calls: CompanyCall[] = [];
		const writes: RecordWrite[] = [];

		await removeTheReportedMessageFirst(clients(ofAMember, recordClaiming(writes)), 'conversation_report_update', removal('dismissed'), companyAnswering(200, calls));
		await removeTheReportedMessageFirst(clients(ofAMember, recordClaiming(writes)), 'conversation_report_add', removal('removed'), companyAnswering(200, calls));

		expect(calls).toEqual([]);
		expect(writes).toEqual([]);
	});

	test('a message a member wrote is deleted naming the author by key and by address', async () => {
		const calls: CompanyCall[] = [];
		const writes: RecordWrite[] = [];

		await removeTheReportedMessageFirst(clients(ofAMember, recordClaiming(writes)), 'conversation_report_update', removal('removed'), companyAnswering(200, calls));

		expect(calls).toEqual([{
			toolName: 'message_reported_delete',
			input: { conversationID: 'channel-1', messageID: 'event-1', authorKey, personHint: authorEmail }
		}]);
		expect(writes).toHaveLength(1);
		expect(writes[0].removal_started_at).not.toBeNull();
	});

	test('a message whose author the company no longer holds is deleted by the key alone', async () => {
		const calls: CompanyCall[] = [];

		await removeTheReportedMessageFirst(clients(ofAMember, recordClaiming(), null), 'conversation_report_update', removal('removed'), companyAnswering(200, calls));

		expect(calls).toEqual([{
			toolName: 'message_reported_delete',
			input: { conversationID: 'channel-1', messageID: 'event-1', authorKey }
		}]);
	});

	test('an answer the agent wrote is deleted naming no member', async () => {
		const calls: CompanyCall[] = [];

		await removeTheReportedMessageFirst(
			clients({ reported_kind: 'agent', reported_member_id: null }),
			'conversation_report_update',
			removal('removed'),
			companyAnswering(200, calls)
		);

		expect(calls).toEqual([{ toolName: 'message_reported_delete', input: { conversationID: 'channel-1', messageID: 'event-1' } }]);
	});

	test('a removal the update tool would refuse deletes nothing', async () => {
		const calls: CompanyCall[] = [];

		await removeTheReportedMessageFirst(
			clients(ofAMember),
			'conversation_report_update',
			{ ...removal('removed'), resolvedBy: 'member-elsewhere' },
			companyAnswering(200, calls)
		);

		expect(calls).toEqual([]);
	});

	test('a report nobody may see, or already resolved, is left to the report tool to refuse', async () => {
		const calls: CompanyCall[] = [];

		await removeTheReportedMessageFirst(clients(null), 'conversation_report_update', removal('removed'), companyAnswering(200, calls));
		await removeTheReportedMessageFirst(
			clients({ ...ofAMember, resolved_at: '2026-12-01T00:00:00Z' }),
			'conversation_report_update',
			removal('removed'),
			companyAnswering(200, calls)
		);

		expect(calls).toEqual([]);
	});

	test('a report another administrator is already removing or resolving deletes nothing', async () => {
		for (const claim of [
			{ status: 200, body: [] },
			{ status: 400, body: { code: '55000', message: 'report is being removed', details: null, hint: null } }
		]) {
			const calls: CompanyCall[] = [];
			const removing = removeTheReportedMessageFirst(
				clients(ofAMember, recordClaiming([], claim)),
				'conversation_report_update',
				removal('removed'),
				companyAnswering(200, calls)
			);

			await expect(removing).rejects.toBeInstanceOf(InputRefused);
			await expect(removing).rejects.toMatchObject({ errorCode: reportNotPendingCode });
			expect(calls).toEqual([]);
		}
	});

	test('a company that refuses the delete refuses the whole call and releases the claim', async () => {
		const writes: RecordWrite[] = [];
		const removing = removeTheReportedMessageFirst(
			clients(ofAMember, recordClaiming(writes)),
			'conversation_report_update',
			removal('removed'),
			companyAnswering(403, [])
		);

		await expect(removing).rejects.toBeInstanceOf(ServiceUnanswered);
		await expect(removing).rejects.toMatchObject({ errorCode: messageNotRemovedCode });
		expect(writes.map((write) => write.removal_started_at === null)).toEqual([false, true]);
	});

	test('a message the company says is already gone counts as removed', async () => {
		const writes: RecordWrite[] = [];
		const alreadyGone: CompanyToolCall = async () => ({
			status: 200,
			body: { outcome: 'succeeded', result: { channelID: 'channel-1', eventID: 'event-1', alreadyGone: true } }
		});

		await removeTheReportedMessageFirst(clients(ofAMember, recordClaiming(writes)), 'conversation_report_update', removal('removed'), alreadyGone);

		expect(writes).toHaveLength(1);
	});

	test('a message not in that conversation, or a delete the relay refused, leaves the report pending', async () => {
		for (const status of [409, 422]) {
			const removing = removeTheReportedMessageFirst(clients(ofAMember), 'conversation_report_update', removal('removed'), companyAnswering(status, []));
			await expect(removing).rejects.toMatchObject({ errorCode: messageNotRemovedCode });
		}
	});

	const refusalsNoRetryGetsPast = [
		{ status: 409, message: 'nobody the company holds a key for may delete this message' },
		{ status: 409, message: 'message event-1 is not in conversation channel-1' },
		{ status: 409, message: 'message event-1 was not written by the author the call names' },
		{ status: 404, message: 'the relay holds no message event-1' },
		{ status: 400, message: 'authorKey must be 64 hexadecimal characters' },
		{ status: 422, message: 'nobody the company holds a key for may delete this message' }
	];

	for (const refusal of refusalsNoRetryGetsPast) {
		test(`a ${refusal.status} the company marks as never removable is refused as permanent and releases the claim: ${refusal.message}`, async () => {
			const writes: RecordWrite[] = [];
			const neverRemovable: CompanyToolCall = async () => ({
				status: refusal.status,
				body: { outcome: 'failed', errorCode: messageCannotBeRemovedCode, message: refusal.message }
			});
			const removing = removeTheReportedMessageFirst(
				clients(ofAMember, recordClaiming(writes)),
				'conversation_report_update',
				removal('removed'),
				neverRemovable
			);

			await expect(removing).rejects.toMatchObject({ errorCode: messageCannotBeRemovedCode, retryable: false });
			expect(writes.map((write) => write.removal_started_at === null)).toEqual([false, true]);
		});
	}

	test('a refusal the company does not mark as never removable stays worth retrying whatever its status', async () => {
		for (const status of [400, 404, 409, 422, 502]) {
			const transient: CompanyToolCall = async () => ({ status, body: { outcome: 'failed', errorCode: 'operation_failed' } });
			const removing = removeTheReportedMessageFirst(clients(ofAMember), 'conversation_report_update', removal('removed'), transient);
			await expect(removing).rejects.toMatchObject({ errorCode: messageNotRemovedCode, retryable: true });
		}
	});

	test('a report whose record lacks the message or its author key is refused as permanent without asking the company', async () => {
		for (const lacking of [{ message_id: null }, { reported_author_key: null }]) {
			const writes: RecordWrite[] = [];
			const calls: CompanyCall[] = [];
			const removing = removeTheReportedMessageFirst(
				clients({ ...ofAMember, ...lacking }, recordClaiming(writes)),
				'conversation_report_update',
				removal('removed'),
				companyAnswering(200, calls)
			);

			await expect(removing).rejects.toMatchObject({ errorCode: messageCannotBeRemovedCode });
			expect(calls).toEqual([]);
			expect(writes.map((write) => write.removal_started_at === null)).toEqual([false, true]);
		}
	});

	test('a company that cannot be reached refuses the whole call too', async () => {
		const unreachable: CompanyToolCall = async () => {
			throw new Error('the company host is offline');
		};
		const removing = removeTheReportedMessageFirst(
			clients({ reported_kind: 'agent', reported_member_id: null }),
			'conversation_report_update',
			removal('removed'),
			unreachable
		);

		await expect(removing).rejects.toMatchObject({ errorCode: messageNotRemovedCode });
	});

	test('a token that may not delete is refused as it is, nothing is removed and the claim is released', async () => {
		const writes: RecordWrite[] = [];
		const refusing: CompanyToolCall = async () => {
			throw new AccessRefused('this token may not delete');
		};
		const removing = removeTheReportedMessageFirst(clients(ofAMember, recordClaiming(writes)), 'conversation_report_update', removal('removed'), refusing);

		await expect(removing).rejects.toBeInstanceOf(AccessRefused);
		expect(writes.map((write) => write.removal_started_at)).toContain(null);
	});
});
