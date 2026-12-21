import type {
	ConversationReportAddInput,
	ConversationReportAddResult,
	ConversationReportListInput,
	ConversationReportListResult,
	ConversationReportUpdateInput,
	ConversationReportUpdateResult
} from '../catalog/reports-and-blocks';
import {
	alreadyReportedCode,
	reportNotPendingCode,
	reportedMessageUnreachableCode,
	resolutionDoesNotFitCode,
	type MessageReport,
	type ReportDecision,
	type ReportReason,
	type ReportResolution,
	type ReportedKind,
	type ReportedPerson
} from '$lib/messenger/report-and-block-contract';
import { personName } from '$lib/person-name';
import type { ReportedSubject } from '$lib/server/read-the-reported-message';
import { refuseUnlessTheRequesterAdministers } from './people-tools';
import { fetchedPageSize, pageOfFetched, positionOfCursor, type ListPageInput } from './list-page';
import type { RecordContext } from './company';
import { InputRefused, ServiceUnanswered, refusalOfPostgresError } from '../refusal';

type ReportRow = {
	id: string;
	reporter_id: string;
	reported_kind: ReportedKind;
	reported_member_id: string | null;
	conversation_id: string;
	message_id: string | null;
	message_text: string | null;
	reason: ReportReason;
	comment: string | null;
	reported_at: string;
	resolution: ReportResolution | null;
	resolved_at: string | null;
	resolved_by: string | null;
};

const reportColumns =
	'id, reporter_id, reported_kind, reported_member_id, conversation_id, message_id, message_text, reason, comment, reported_at, resolution, resolved_at, resolved_by';

const uniqueViolation = '23505';
const invalidTextRepresentation = '22P02';
const objectNotInPrerequisiteState = '55000';
const rowIDPattern = /^[0-9a-f-]+$/i;

type ResolvedRow = { id: string; resolved_at: string };

export function newestFirstCursorOf(toolName: string, input: ListPageInput): string[] | undefined {
	return input.cursor === undefined ? undefined : positionOfCursor(toolName, input.cursor, isTimeAndRowPosition);
}

export function olderThanClause(timeColumn: string, idColumn: string, [at, rowID]: string[]): string {
	const instant = JSON.stringify(at);
	return `or(${timeColumn}.lt.${instant},and(${timeColumn}.eq.${instant},${idColumn}.lt.${rowID}))`;
}

function isTimeAndRowPosition(position: string[]): boolean {
	const [at, rowID] = position;
	return position.length === 2 && !Number.isNaN(Date.parse(at)) && rowIDPattern.test(rowID);
}

export async function conversationReportAdd(
	context: RecordContext,
	input: ConversationReportAddInput,
	subject?: ReportedSubject
): Promise<ConversationReportAddResult> {
	const reportID = crypto.randomUUID();
	const comment = (input.comment ?? '').trim();
	const { error } = await context.accountDirectory.from('message_report').insert({
		id: reportID,
		company_id: context.companyID,
		reporter_id: context.requesterID,
		conversation_id: input.conversationID,
		...whatWasReported(input, subject),
		reason: input.reason,
		comment: comment === '' ? null : comment
	});
	if (error?.code === uniqueViolation) {
		throw new InputRefused(`the requester already has a pending report of this ${input.reportedKind}`, alreadyReportedCode);
	}
	if (error) throw refusalOfPostgresError(error);
	return { reportID };
}

function whatWasReported(input: ConversationReportAddInput, subject: ReportedSubject | undefined) {
	if (!subject) {
		throw new ServiceUnanswered(
			`the ${input.reportedKind} reported in conversation ${input.conversationID} was not confirmed by the company host, which alone says what a report names`,
			reportedMessageUnreachableCode
		);
	}
	if (subject.reportedKind === 'member') {
		return { reported_kind: subject.reportedKind, reported_member_id: subject.memberID, message_id: null, message_text: null, reported_author_key: null };
	}
	return {
		reported_kind: subject.reportedKind,
		reported_member_id: subject.reportedKind === 'message' ? subject.authorMemberID : null,
		message_id: input.messageID ?? null,
		message_text: subject.text,
		reported_author_key: subject.authorKey
	};
}

export async function conversationReportList(
	context: RecordContext,
	input: ConversationReportListInput
): Promise<ConversationReportListResult> {
	refuseUnlessTheRequesterAdministers(context, 'reads the reports');
	const timeColumn = input.status === 'pending' ? 'reported_at' : 'resolved_at';
	const after = newestFirstCursorOf('conversation_report_list', input);
	const listed = reportsOfStatus(context, input, reportColumns);
	const [page, total] = await Promise.all([
		(after ? listed.or(olderThanClause(timeColumn, 'id', after)) : listed)
			.order(timeColumn, { ascending: false })
			.order('id', { ascending: false })
			.limit(fetchedPageSize(input))
			.returns<ReportRow[]>(),
		reportsOfStatus(context, input, 'id', { count: 'exact' }).limit(1)
	]);
	if (page.error) throw refusalOfPostgresError(page.error);
	if (total.error) throw refusalOfPostgresError(total.error);
	const positionOf = (row: ReportRow) => [timeColumn === 'reported_at' ? row.reported_at : (row.resolved_at ?? ''), row.id];
	const { items, totalCount, nextCursor } = pageOfFetched(page.data ?? [], total.count ?? 0, positionOf, input);
	return {
		reports: items.map((row) => answeredReport(context, row)),
		totalCount,
		...(nextCursor ? { nextCursor } : {})
	};
}

function reportsOfStatus(context: RecordContext, input: ConversationReportListInput, columns: string, options?: { count: 'exact' }) {
	const ofTheCompany = context.caller.from('message_report').select(columns, options).eq('company_id', context.companyID);
	return input.status === 'pending' ? ofTheCompany.is('resolved_at', null) : ofTheCompany.not('resolved_at', 'is', null);
}

export async function conversationReportUpdate(
	context: RecordContext,
	input: ConversationReportUpdateInput
): Promise<ConversationReportUpdateResult> {
	refuseUnlessTheRequesterAdministers(context, 'decides a report');
	const report = await pendingReport(context, input.reportID);
	refuseUnlessTheDecisionFits(report.reported_kind, input.resolution);
	const resolved = input.resolution === 'removed' ? await removalRecorded(context, report) : await decisionRecorded(context, report, input.resolution);
	if (!resolved) throw reportNotPending(input.reportID);
	return { reportID: report.id, resolution: input.resolution, resolvedAt: resolved.resolved_at };
}

async function decisionRecorded(context: RecordContext, report: ReportRow, decision: ReportDecision): Promise<ResolvedRow | undefined> {
	const { data, error } = await context.caller
		.from('message_report')
		.update({ resolution: decision === 'acknowledged' ? null : decision })
		.eq('id', report.id)
		.is('resolved_at', null)
		.select('id, resolved_at')
		.returns<ResolvedRow[]>();
	if (error?.code === objectNotInPrerequisiteState) return undefined;
	if (error) throw refusalOfPostgresError(error);
	return data?.[0];
}

async function removalRecorded(context: RecordContext, report: ReportRow): Promise<ResolvedRow | undefined> {
	const { data, error } = await context.accountDirectory
		.from('message_report')
		.update({ resolution: 'removed', resolved_by: context.requesterID })
		.eq('id', report.id)
		.is('resolved_at', null)
		.select('id, resolved_at')
		.returns<ResolvedRow[]>();
	if (error) throw refusalOfPostgresError(error);
	return data?.[0];
}

async function pendingReport(context: RecordContext, reportID: string): Promise<ReportRow> {
	const { data, error } = await context.caller
		.from('message_report')
		.select(reportColumns)
		.eq('company_id', context.companyID)
		.eq('id', reportID)
		.returns<ReportRow[]>();
	if (error?.code === invalidTextRepresentation) throw reportNotPending(reportID);
	if (error) throw refusalOfPostgresError(error);
	const [report] = data ?? [];
	if (!report || report.resolved_at !== null) throw reportNotPending(reportID);
	return report;
}

function reportNotPending(reportID: string): InputRefused {
	return new InputRefused(`no pending report ${reportID} is open to the requester`, reportNotPendingCode);
}

function refuseUnlessTheDecisionFits(kind: ReportedKind, decision: ReportDecision): void {
	const isAboutAPerson = kind === 'member';
	if (isAboutAPerson === (decision === 'acknowledged')) return;
	throw new InputRefused(
		isAboutAPerson
			? 'a report of a member is acknowledged, never removed or dismissed'
			: `a report of a ${kind} is removed or dismissed, never acknowledged`,
		resolutionDoesNotFitCode
	);
}

function answeredReport(context: RecordContext, row: ReportRow): MessageReport {
	return {
		id: row.id,
		reportedKind: row.reported_kind,
		reason: row.reason,
		comment: row.comment,
		messageText: row.message_text,
		conversationID: row.conversation_id,
		messageID: row.message_id,
		reportedAt: row.reported_at,
		reporter: namedMember(context, row.reporter_id),
		reported: row.reported_member_id === null ? null : namedMember(context, row.reported_member_id),
		resolution: row.resolution,
		resolvedAt: row.resolved_at,
		resolvedBy: row.resolved_by === null ? null : namedMember(context, row.resolved_by)
	};
}

export function namedMember(context: RecordContext, memberID: string): ReportedPerson {
	const recorded = context.people.find((person) => person.personID === memberID)?.name ?? '';
	return { memberID, name: personName(recorded, context.locale) };
}
