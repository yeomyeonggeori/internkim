import type { SupabaseClient } from '@supabase/supabase-js';
import { z } from 'zod';
import {
	messageCannotBeRemovedCode,
	messageNotRemovedCode,
	reportNotPendingCode,
	type ReportedKind
} from '$lib/messenger/report-and-block-contract';
import type { CompanyAnswer } from './public-api/company-call';
import {
	conversationReportUpdateInputSchema,
	messageReportedDeleteToolName,
	type MessageReportedDeleteInput
} from './public-api/catalog/reports-and-blocks';
import { InputRefused, Refusal, ServiceUnanswered, refusalOfPostgresError } from './public-api/refusal';

export type CompanyToolCall = (toolName: string, input: Record<string, unknown>) => Promise<CompanyAnswer>;

type ReportedMessageRow = {
	id: string;
	reported_kind: ReportedKind;
	conversation_id: string;
	message_id: string | null;
	reported_member_id: string | null;
	reported_author_key: string | null;
	resolved_at: string | null;
};

type ReportClients = { caller: SupabaseClient; record: SupabaseClient };

const reportUpdateToolName = 'conversation_report_update';
const invalidTextRepresentation = '22P02';
const objectNotInPrerequisiteState = '55000';
const hostRefusalSchema = z.object({ errorCode: z.string() });

class MessageCannotBeRemoved extends Refusal {
	readonly status = 409;
	readonly errorCode = messageCannotBeRemovedCode;
	readonly failureStage = 'execution';
	readonly retryable = false;
	readonly safeRetry = true;
}

export async function removeTheReportedMessageFirst(
	clients: ReportClients,
	toolName: string,
	input: unknown,
	callCompanyTool: CompanyToolCall
): Promise<void> {
	if (toolName !== reportUpdateToolName) return;
	const asked = conversationReportUpdateInputSchema.safeParse(input);
	if (!asked.success || asked.data.resolution !== 'removed') return;
	const report = await pendingReportOfAMessage(clients.caller, asked.data.reportID);
	if (!report) return;
	await claimTheRemoval(clients.record, report.id);
	try {
		await deletedOnTheCompanyHost(clients.caller, report, callCompanyTool);
	} catch (failure) {
		await releaseTheRemoval(clients.record, report.id);
		throw failure;
	}
}

async function pendingReportOfAMessage(caller: SupabaseClient, reportID: string): Promise<ReportedMessageRow | null> {
	const { data, error } = await caller
		.from('message_report')
		.select('id, reported_kind, conversation_id, message_id, reported_member_id, reported_author_key, resolved_at')
		.eq('id', reportID)
		.returns<ReportedMessageRow[]>();
	if (error?.code === invalidTextRepresentation) return null;
	if (error) throw refusalOfPostgresError(error);
	const [report] = data ?? [];
	if (!report || report.resolved_at !== null || report.reported_kind === 'member') return null;
	return report;
}

async function claimTheRemoval(record: SupabaseClient, reportID: string): Promise<void> {
	const { data, error } = await record
		.from('message_report')
		.update({ removal_started_at: new Date().toISOString() })
		.eq('id', reportID)
		.is('resolved_at', null)
		.select('id')
		.returns<{ id: string }[]>();
	if (error?.code === objectNotInPrerequisiteState || (!error && (data ?? []).length === 0)) {
		throw new InputRefused(`report ${reportID} is already being resolved by another administrator`, reportNotPendingCode);
	}
	if (error) throw refusalOfPostgresError(error);
}

async function releaseTheRemoval(record: SupabaseClient, reportID: string): Promise<void> {
	const { error } = await record.from('message_report').update({ removal_started_at: null }).eq('id', reportID).is('resolved_at', null);
	if (error) console.error('message_report.removal_unreleased', { reportID, code: error.code, message: error.message });
}

async function deletedOnTheCompanyHost(caller: SupabaseClient, report: ReportedMessageRow, callCompanyTool: CompanyToolCall): Promise<void> {
	const removal = await messageToRemove(caller, report);
	const answer = await callCompanyTool(messageReportedDeleteToolName, removal).catch((failure: unknown) => {
		if (failure instanceof Refusal) throw failure;
		return { status: 503, body: failure instanceof Error ? failure.message : String(failure) };
	});
	if (answer.status < 300) return;
	const reason = `the company answered ${answer.status}: ${JSON.stringify(answer.body)}`;
	if (hostRefusalSchema.safeParse(answer.body).data?.errorCode === messageCannotBeRemovedCode) {
		throw messageCannotBeRemoved(report.id, reason);
	}
	throw messageNotRemoved(report.id, reason);
}

async function messageToRemove(caller: SupabaseClient, report: ReportedMessageRow): Promise<MessageReportedDeleteInput> {
	if (report.message_id === null) throw messageCannotBeRemoved(report.id, 'the report names no message');
	const message = { conversationID: report.conversation_id, messageID: report.message_id };
	if (report.reported_kind === 'agent') return message;
	if (report.reported_author_key === null) throw messageCannotBeRemoved(report.id, 'the report keeps no author key');
	const personHint = await authorEmail(caller, report.reported_member_id);
	return { ...message, authorKey: report.reported_author_key, ...(personHint ? { personHint } : {}) };
}

async function authorEmail(caller: SupabaseClient, memberID: string | null): Promise<string | undefined> {
	if (memberID === null) return undefined;
	const { data, error } = await caller.from('member').select('email').eq('id', memberID).returns<{ email: string | null }[]>();
	if (error) throw refusalOfPostgresError(error);
	return data?.[0]?.email ?? undefined;
}

function messageNotRemoved(reportID: string, reason: string): ServiceUnanswered {
	return new ServiceUnanswered(`the message reported in ${reportID} was not removed, so the report stays pending: ${reason}`, messageNotRemovedCode);
}

function messageCannotBeRemoved(reportID: string, reason: string): MessageCannotBeRemoved {
	return new MessageCannotBeRemoved(`the message reported in ${reportID} can never be removed, so the report stays pending: ${reason}`);
}
