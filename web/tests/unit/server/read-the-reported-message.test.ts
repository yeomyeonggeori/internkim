import { describe, expect, test } from 'bun:test';
import { createClient } from '@supabase/supabase-js';
import {
	reportedMessageNotFoundCode,
	reportedMessageTextMaximumLength,
	reportedMessageUnreachableCode
} from '$lib/messenger/report-and-block-contract';
import { memberOfTheDirectConversation, reportedMessageAsTheReporterSeesIt } from '$lib/server/read-the-reported-message';
import type { CompanyToolCall } from '$lib/server/remove-the-reported-message';
import { AccessRefused, ServiceUnanswered, TargetMissing } from '$lib/server/public-api/refusal';

const companyID = '33333333-3333-4333-8333-333333333333';
const authorMemberID = '44444444-4444-4444-8444-444444444444';
const authorAccount = 'a1b2c3';
const named = { conversationID: 'channel-1', messageID: 'event-1' };

type CompanyCall = { toolName: string; input: Record<string, unknown> };
type Candidate = { messageID: string; channelID: string; userID: string; authoredBy: string; text?: string };

const membersOfTheCompany = createClient('http://record.test', 'key', {
	global: {
		fetch: Object.assign(
			async () => Response.json([{ id: authorMemberID, messenger: { buzz: authorAccount } }, { id: 'member-other', messenger: {} }]),
			{ preconnect: fetch.preconnect }
		)
	}
});

function candidate(overrides: Partial<Candidate> = {}): Candidate {
	return { messageID: 'event-1', channelID: 'channel-1', userID: authorAccount, authoredBy: 'anyone', text: '보고된 메시지', ...overrides };
}

function hostShowing(candidates: Candidate[], calls: CompanyCall[] = []): CompanyToolCall {
	return async (toolName, input) => {
		calls.push({ toolName, input });
		return { status: 200, body: { outcome: 'succeeded', result: { candidates } } };
	};
}

function reading(callCompanyTool: CompanyToolCall) {
	return reportedMessageAsTheReporterSeesIt(membersOfTheCompany, companyID, named, callCompanyTool);
}

describe('a reported message is read from the company host as the reporter sees it', () => {
	test('the host is asked for that one message in that conversation', async () => {
		const calls: CompanyCall[] = [];

		await reading(hostShowing([candidate()], calls));

		expect(calls).toEqual([
			{ toolName: 'message_search', input: { scope: 'channel', channelID: 'channel-1', messageIDs: ['event-1'] } }
		]);
	});

	test('a message a member wrote names that member by their messenger account', async () => {
		expect(await reading(hostShowing([candidate()]))).toEqual({
			reportedKind: 'message',
			text: '보고된 메시지',
			authorKey: authorAccount,
			authorMemberID
		});
	});

	test('a message the assistant wrote is an agent answer', async () => {
		expect(await reading(hostShowing([candidate({ authoredBy: 'assistant', userID: 'agent-account' })]))).toEqual({
			reportedKind: 'agent',
			text: '보고된 메시지',
			authorKey: 'agent-account'
		});
	});

	test('a long message is kept to the length a report holds, whole characters only', async () => {
		const read = await reading(hostShowing([candidate({ text: '가😀'.repeat(reportedMessageTextMaximumLength) })]));

		expect(Array.from(read.text)).toHaveLength(reportedMessageTextMaximumLength);
	});

	test('a message the host does not show the reporter, or shows in another conversation, is not found', async () => {
		for (const shown of [[], [candidate({ channelID: 'channel-elsewhere' })]]) {
			const read = reading(hostShowing(shown));
			await expect(read).rejects.toBeInstanceOf(TargetMissing);
			await expect(read).rejects.toMatchObject({ errorCode: reportedMessageNotFoundCode });
		}
	});

	test('a host that refuses the read shows nothing', async () => {
		const read = reading(async () => ({ status: 403, body: { error: 'the requester is not in the channel' } }));

		await expect(read).rejects.toBeInstanceOf(TargetMissing);
	});

	test('a message written by nobody in the company is not found', async () => {
		const read = reading(hostShowing([candidate({ userID: 'stranger-account' })]));

		await expect(read).rejects.toMatchObject({ errorCode: reportedMessageNotFoundCode, status: 404 });
	});

	test('a host that cannot be reached leaves the message unread, which is not the message being missing', async () => {
		for (const unreachable of [
			async () => {
				throw new Error('the company gateway is not configured');
			},
			async () => ({ status: 503, body: 'offline' })
		] satisfies CompanyToolCall[]) {
			const read = reading(unreachable);
			await expect(read).rejects.toBeInstanceOf(ServiceUnanswered);
			await expect(read).rejects.toMatchObject({ errorCode: reportedMessageUnreachableCode, status: 502 });
		}
	});

	test('a token that may not read is refused as it is', async () => {
		const read = reading(async () => {
			throw new AccessRefused('this token may not read');
		});

		await expect(read).rejects.toBeInstanceOf(AccessRefused);
	});
});

type Listed = { conversationID: string; kind: string; personID?: string };

function hostListing(pages: Listed[][], calls: CompanyCall[] = []): CompanyToolCall {
	return async (toolName, input) => {
		calls.push({ toolName, input });
		const index = typeof input.cursor === 'string' ? Number(input.cursor) : 0;
		const nextCursor = index + 1 < pages.length ? { nextCursor: String(index + 1) } : {};
		return { status: 200, body: { outcome: 'succeeded', result: { conversations: pages[index], totalCount: 0, ...nextCursor } } };
	};
}

const reportedConversation = { conversationID: 'direct-1', memberID: authorMemberID };

describe('a reported person is the other side of the reporter\'s direct conversation', () => {
	test('the conversation the reporter has with that member confirms them, on whichever page it is listed', async () => {
		const calls: CompanyCall[] = [];
		const listing = hostListing(
			[[{ conversationID: 'channel-1', kind: 'channel' }], [{ conversationID: 'direct-1', kind: 'person', personID: authorMemberID }]],
			calls
		);

		expect(await memberOfTheDirectConversation(reportedConversation, listing)).toEqual({ reportedKind: 'member', memberID: authorMemberID });
		expect(calls).toEqual([
			{ toolName: 'conversation_list', input: { limit: 100 } },
			{ toolName: 'conversation_list', input: { limit: 100, cursor: '1' } }
		]);
	});

	test('a conversation with someone else, a channel, or none at all confirms nobody', async () => {
		for (const listed of [
			[{ conversationID: 'direct-1', kind: 'person', personID: 'member-other' }],
			[{ conversationID: 'direct-1', kind: 'channel' }],
			[]
		]) {
			const confirming = memberOfTheDirectConversation(reportedConversation, hostListing([listed]));
			await expect(confirming).rejects.toBeInstanceOf(TargetMissing);
		}
	});

	test('a host that cannot be reached confirms nobody and says so', async () => {
		const confirming = memberOfTheDirectConversation(reportedConversation, async () => ({ status: 503, body: 'offline' }));

		await expect(confirming).rejects.toMatchObject({ errorCode: reportedMessageUnreachableCode, status: 502 });
	});
});
