import { afterAll, beforeAll, describe, expect, mock, test } from 'bun:test';
import { addMember, asMember, controlPlane, provisionCompany, sessionForMember } from '../../src/lib/server/control-plane';
import { projectURL, publishableKey, serviceRoleKey, signingKey } from '../support/supabase-environment';
import { heldToTheContract } from './tool-answers';
import { leavesTaskLabelsUndecided } from '../../src/lib/server/public-api/record/task-labels';
import { fullPublicAPIPermission } from '../../src/lib/public-api-permission';
import type { CompanyToolCall } from '../../src/lib/server/remove-the-reported-message';

mock.module('$env/dynamic/private', () => ({
	env: { SUPABASE_URL: projectURL, SUPABASE_SECRET_KEY: serviceRoleKey, SUPABASE_PUBLISHABLE_KEY: publishableKey, SUPABASE_JWT_SIGNING_KEY: signingKey }
}));

const { runToolOverTheRecord } = await import('../../src/lib/server/public-api/record');
const { toolCalledByMember } = await import('../../src/lib/server/public-api/tool-call');
const { reportAddedWithTheMessageRead } = await import('../../src/lib/server/read-the-reported-message');

const networkHookTimeout = 60_000;
const client = controlPlane({ projectURL, serviceRoleKey });
const slug = `reports-${Date.now()}`;
const now = new Date('2026-12-25T00:00:00.000Z');
const colleagueMessengerKey = `${slug}-colleague-key`;
const directConversationID = `${slug}-direct`;

type ToolAnswer = { status: number; body: unknown };
type Caller = { client: ReturnType<typeof asMember>; memberID: string; email: string; accessToken: string };
type Report = {
	id: string;
	reportedKind: string;
	messageID: string | null;
	reporter: { memberID: string; name: string };
	reported: { memberID: string; name: string } | null;
	resolution: string | null;
	resolvedBy: { memberID: string; name: string } | null;
};

const companyIDs: string[] = [];
let homeCompanyID: string;
let administrator: Caller;
let reporter: Caller;
let reportedColleague: Caller;
let elsewhere: Caller;
let elsewhereMember: Caller;
let elsewhereCompanyID: string;

async function signedInMember(memberID: string, email: string, name: string): Promise<Caller> {
	const { data: account } = await client.auth.admin.createUser({ email, email_confirm: true });
	await client.from('member').update({ user_id: account.user?.id, status: 'active', name }).eq('id', memberID);
	const session = await sessionForMember({ projectURL, serviceRoleKey, signingKey }, memberID);
	return { client: asMember({ projectURL, publishableKey }, session.accessToken), memberID, email, accessToken: session.accessToken };
}

async function companyAdministeredBy(companySlug: string, name: string): Promise<{ companyID: string; administrator: Caller }> {
	const email = `${companySlug}-admin@example.com`;
	const provisioned = await provisionCompany(
		client,
		{ name: 'Report Test', slug: companySlug, country: 'KR', locale: 'ko', timezone: 'Asia/Seoul' },
		email
	);
	companyIDs.push(provisioned.companyID);
	return { companyID: provisioned.companyID, administrator: await signedInMember(provisioned.adminMemberID, email, name) };
}

async function memberOf(companyID: string, label: string, name: string, isAdmin = false): Promise<Caller> {
	const email = `${slug}-${label}@example.com`;
	return signedInMember(await addMember(client, companyID, email, { isAdmin, name }), email, name);
}

beforeAll(async () => {
	const home = await companyAdministeredBy(slug, '이샘플');
	homeCompanyID = home.companyID;
	administrator = home.administrator;
	reporter = await memberOf(homeCompanyID, 'reporter', '박예시');
	reportedColleague = await memberOf(homeCompanyID, 'reported', '최견본');
	await client.from('member').update({ messenger: { buzz: colleagueMessengerKey } }).eq('id', reportedColleague.memberID);
	const other = await companyAdministeredBy(`${slug}-elsewhere`, '이샘플');
	elsewhere = other.administrator;
	elsewhereCompanyID = other.companyID;
	elsewhereMember = await memberOf(other.companyID, 'elsewhere-member', '박예시');
}, networkHookTimeout);

afterAll(async () => {
	for (const companyID of companyIDs) {
		const { data: members } = await client.from('member').select('user_id').eq('company_id', companyID);
		await client.from('company').delete().eq('id', companyID);
		for (const member of members ?? []) {
			if (member.user_id) await client.auth.admin.deleteUser(member.user_id);
		}
	}
}, networkHookTimeout);

async function run(name: string, caller: Caller, input: Record<string, unknown> = {}): Promise<ToolAnswer> {
	return heldToTheContract(
		name,
		await runToolOverTheRecord(caller.client, client, caller.memberID, name, input, now, leavesTaskLabelsUndecided, [])
	);
}

async function calledThroughTheAPI(name: string, caller: Caller, input: Record<string, unknown>): Promise<ToolAnswer> {
	const member = {
		accessToken: caller.accessToken,
		caller: caller.client,
		record: client,
		memberID: caller.memberID,
		companyID: homeCompanyID,
		email: caller.email,
		permission: fullPublicAPIPermission,
		tokenName: '',
		isConnectedClient: false,
		connectionID: null,
		isAgentSession: false,
		recordChanged: new Set<never>()
	};
	return toolCalledByMember({ environment: {}, appAddress: 'https://example.test' }, member, name, { input });
}

function resultOf(answer: ToolAnswer): Record<string, unknown> {
	return (answer.body as { result: Record<string, unknown> }).result;
}

function errorCodeOf(answer: ToolAnswer): unknown {
	return (answer.body as { errorCode?: unknown }).errorCode;
}

async function reportsListedBy(caller: Caller, status: 'pending' | 'resolved'): Promise<Report[]> {
	const answer = await run('conversation_report_list', caller, { status });
	expect(answer.status).toBe(200);
	return resultOf(answer).reports as Report[];
}

function messageReport(messageID: string): Record<string, unknown> {
	return { reportedKind: 'message', conversationID: `${slug}-conversation`, messageID, reason: 'abuse' };
}

async function seededReportID(
	companyID: string,
	reporterID: string,
	messageID: string,
	reportedMemberID: string | null
): Promise<string> {
	const { data, error } = await client
		.from('message_report')
		.insert({
			company_id: companyID,
			reporter_id: reporterID,
			reported_kind: reportedMemberID === null ? 'agent' : 'message',
			reported_member_id: reportedMemberID,
			conversation_id: `${slug}-conversation`,
			message_id: messageID,
			message_text: 'a sample message the company host held',
			reported_author_key: reportedMemberID === null ? 'assistant-key-sample' : colleagueMessengerKey,
			reason: 'abuse'
		})
		.select('id')
		.single<{ id: string }>();
	if (error) throw new Error(`the sample report was not seeded: ${error.message}`);
	return data.id;
}

const hostShowingTheColleague: CompanyToolCall = async (toolName, input) => {
	if (toolName === 'conversation_list') {
		const conversations = [{ conversationID: directConversationID, kind: 'person', name: '최견본', personID: reportedColleague.memberID }];
		return { status: 200, body: { outcome: 'succeeded', result: { conversations, totalCount: 1 } } };
	}
	const messageID = Array.isArray(input.messageIDs) ? String(input.messageIDs[0]) : '';
	const candidates = [{ messageID, channelID: `${slug}-conversation`, userID: colleagueMessengerKey, authoredBy: 'anyone', text: 'a sample message' }];
	return { status: 200, body: { outcome: 'succeeded', result: { candidates } } };
};

function reportedAsTheHostShows(caller: Caller, input: Record<string, unknown>) {
	return reportAddedWithTheMessageRead(
		{ caller: caller.client, record: client, memberID: caller.memberID, companyID: homeCompanyID },
		input,
		hostShowingTheColleague
	);
}

function memberReport(conversationID: string): Record<string, unknown> {
	return { reportedKind: 'member', conversationID, reportedMemberID: reportedColleague.memberID, reason: 'other', comment: 'a sample comment' };
}

describe('reports from a conversation', () => {
	test('a member reports a person, and a message only once', async () => {
		await seededReportID(homeCompanyID, reporter.memberID, `${slug}-agent-answer-1`, null);
		expect((await reportedAsTheHostShows(reporter, messageReport(`${slug}-message-1`))).status).toBe(200);
		expect((await reportedAsTheHostShows(reporter, memberReport(directConversationID))).status).toBe(200);

		await expect(reportedAsTheHostShows(reporter, messageReport(`${slug}-message-1`))).rejects.toMatchObject({ errorCode: 'already_reported' });
		await expect(reportedAsTheHostShows(reporter, memberReport(directConversationID))).rejects.toMatchObject({ errorCode: 'already_reported' });

		const { data } = await client
			.from('message_report')
			.select('reported_kind, reported_member_id, reported_author_key')
			.eq('message_id', `${slug}-message-1`)
			.single<{ reported_kind: string; reported_member_id: string; reported_author_key: string }>();
		expect(data).toEqual({ reported_kind: 'message', reported_member_id: reportedColleague.memberID, reported_author_key: colleagueMessengerKey });
	}, networkHookTimeout);

	test('a person is reported only from the reporter\'s direct conversation with them', async () => {
		await expect(reportedAsTheHostShows(reporter, memberReport(`${slug}-conversation`))).rejects.toMatchObject({ status: 404 });
	}, networkHookTimeout);

	test('a member does not file a report around the server', async () => {
		const { error } = await reporter.client.from('message_report').insert({
			company_id: homeCompanyID,
			reporter_id: reporter.memberID,
			reported_kind: 'agent',
			conversation_id: `${slug}-conversation`,
			message_id: `${slug}-filed-directly`,
			message_text: 'a sample message',
			reported_author_key: 'assistant-key-sample',
			reason: 'abuse'
		});
		expect(error?.code).toBe('42501');
	}, networkHookTimeout);

	test('a message is reported only with what the company host says it holds', async () => {
		const unread = await run('conversation_report_add', reporter, messageReport(`${slug}-message-unread`));
		expect(unread.status).toBe(502);
		expect(errorCodeOf(unread)).toBe('reported_message_unreachable');

		const hostless = await calledThroughTheAPI('conversation_report_add', reporter, messageReport(`${slug}-message-hostless`));
		expect(hostless.status).toBe(502);
		expect(errorCodeOf(hostless)).toBe('reported_message_unreachable');

		const { count } = await client
			.from('message_report')
			.select('id', { count: 'exact', head: true })
			.in('message_id', [`${slug}-message-unread`, `${slug}-message-hostless`]);
		expect(count).toBe(0);
	}, networkHookTimeout);

	test('a report naming the wrong fields for its kind is refused as input', async () => {
		const agentWithAMember = await run('conversation_report_add', reporter, {
			reportedKind: 'agent',
			conversationID: `${slug}-conversation`,
			messageID: `${slug}-agent-answer-2`,
			reportedMemberID: reportedColleague.memberID,
			reason: 'abuse'
		});
		expect(agentWithAMember.status).toBe(400);

		const messageWithItsText = await run('conversation_report_add', reporter, {
			...messageReport(`${slug}-message-with-text`),
			messageText: 'what the reporter says the message held'
		});
		expect(messageWithItsText.status).toBe(400);
	}, networkHookTimeout);

	test('only an administrator lists and decides reports', async () => {
		const listed = await run('conversation_report_list', reporter, { status: 'pending' });
		expect(listed.status).toBe(403);
		expect(errorCodeOf(listed)).toBe('administrator_only');

		const [pending] = await reportsListedBy(administrator, 'pending');
		const decided = await run('conversation_report_update', reporter, { reportID: pending.id, resolution: 'dismissed' });
		expect(decided.status).toBe(403);
		expect(errorCodeOf(decided)).toBe('administrator_only');
	}, networkHookTimeout);

	test('an administrator lists the pending reports with names, and none of another company', async () => {
		await seededReportID(elsewhereCompanyID, elsewhereMember.memberID, `${slug}-elsewhere-message`, elsewhere.memberID);

		const pending = await reportsListedBy(administrator, 'pending');
		expect(pending.map((report) => report.reportedKind).sort()).toEqual(['agent', 'member', 'message']);
		const aboutAMessage = pending.find((report) => report.reportedKind === 'message');
		expect(aboutAMessage?.reporter).toEqual({ memberID: reporter.memberID, name: '박예시' });
		expect(aboutAMessage?.reported).toEqual({ memberID: reportedColleague.memberID, name: '최견본' });
		expect(pending.some((report) => report.messageID === `${slug}-elsewhere-message`)).toBe(false);
		expect(pending.find((report) => report.reportedKind === 'agent')?.reported).toBeNull();
	}, networkHookTimeout);

	test('the pending reports are paged newest first, the whole count on every page', async () => {
		const first = await run('conversation_report_list', administrator, { status: 'pending', limit: 2 });
		expect(first.status).toBe(200);
		const firstPage = resultOf(first);
		expect(firstPage.totalCount).toBe(3);
		expect(firstPage.reports).toHaveLength(2);
		expect(typeof firstPage.nextCursor).toBe('string');

		const second = await run('conversation_report_list', administrator, { status: 'pending', limit: 2, cursor: firstPage.nextCursor });
		const secondPage = resultOf(second);
		expect(secondPage.totalCount).toBe(3);
		expect(secondPage.reports).toHaveLength(1);
		expect(secondPage.nextCursor).toBeUndefined();
		const listedIDs = [...(firstPage.reports as Report[]), ...(secondPage.reports as Report[])].map((report) => report.id);
		expect(new Set(listedIDs).size).toBe(3);
	}, networkHookTimeout);

	test('an administrator does not list a report about themself while a second administrator does', async () => {
		const second = await memberOf(homeCompanyID, 'second-admin', '최견본', true);
		const messageID = `${slug}-about-the-administrator`;
		await seededReportID(homeCompanyID, reporter.memberID, messageID, administrator.memberID);

		expect((await reportsListedBy(administrator, 'pending')).some((report) => report.messageID === messageID)).toBe(false);
		expect((await reportsListedBy(second, 'pending')).some((report) => report.messageID === messageID)).toBe(true);
	}, networkHookTimeout);

	test('a removal the company host did not carry out leaves the report pending', async () => {
		const reportID = await seededReportID(homeCompanyID, reporter.memberID, `${slug}-message-not-removed`, reportedColleague.memberID);

		const removed = await calledThroughTheAPI('conversation_report_update', administrator, { reportID, resolution: 'removed' });
		expect(removed.status).toBe(502);
		expect(errorCodeOf(removed)).toBe('message_not_removed');
		expect((await reportsListedBy(administrator, 'pending')).some((report) => report.id === reportID)).toBe(true);
	}, networkHookTimeout);

	test('the delete of a reported message is never called directly', async () => {
		const deleted = await calledThroughTheAPI('message_reported_delete', administrator, {
			conversationID: `${slug}-conversation`,
			messageID: `${slug}-message-1`
		});
		expect(deleted.status).toBe(400);
		expect(errorCodeOf(deleted)).toBe('tool_out_of_reach');
	}, networkHookTimeout);

	test('removing a reported message resolves it once, by the administrator who decided', async () => {
		const reportID = await seededReportID(homeCompanyID, reporter.memberID, `${slug}-message-to-remove`, reportedColleague.memberID);

		const removed = await run('conversation_report_update', administrator, { reportID, resolution: 'removed' });
		expect(removed.status).toBe(200);
		expect(resultOf(removed)).toMatchObject({ reportID, resolution: 'removed' });

		const resolved = (await reportsListedBy(administrator, 'resolved')).find((report) => report.id === reportID);
		expect(resolved?.resolution).toBe('removed');
		expect(resolved?.resolvedBy).toEqual({ memberID: administrator.memberID, name: '이샘플' });
		expect((await reportsListedBy(administrator, 'pending')).some((report) => report.id === reportID)).toBe(false);

		const again = await run('conversation_report_update', administrator, { reportID, resolution: 'dismissed' });
		expect(again.status).toBe(400);
		expect(errorCodeOf(again)).toBe('report_not_pending');
	}, networkHookTimeout);

	test('acknowledged fits only a report of a person', async () => {
		const pending = await reportsListedBy(administrator, 'pending');
		const aboutAPerson = pending.find((report) => report.reportedKind === 'member');
		const aboutAnAnswer = pending.find((report) => report.reportedKind === 'agent');
		if (!aboutAPerson || !aboutAnAnswer) throw new Error('the reports filed above are not pending');

		const misfit = await run('conversation_report_update', administrator, { reportID: aboutAnAnswer.id, resolution: 'acknowledged' });
		expect(misfit.status).toBe(400);
		expect(errorCodeOf(misfit)).toBe('resolution_does_not_fit');
		const removedPerson = await run('conversation_report_update', administrator, { reportID: aboutAPerson.id, resolution: 'removed' });
		expect(errorCodeOf(removedPerson)).toBe('resolution_does_not_fit');

		const acknowledged = await run('conversation_report_update', administrator, { reportID: aboutAPerson.id, resolution: 'acknowledged' });
		expect(acknowledged.status).toBe(200);
		const resolved = (await reportsListedBy(administrator, 'resolved')).find((report) => report.id === aboutAPerson.id);
		expect(resolved?.resolution).toBeNull();
		expect(resolved?.resolvedBy?.memberID).toBe(administrator.memberID);
	}, networkHookTimeout);
});
