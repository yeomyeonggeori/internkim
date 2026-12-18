import type { SupabaseClient } from '@supabase/supabase-js';
import { z } from 'zod';
import {
	reportedMessageNotFoundCode,
	reportedMessageTextMaximumLength,
	reportedMessageUnreachableCode
} from '$lib/messenger/report-and-block-contract';
import type { CallingMember } from './member-request';
import type { CompanyAnswer } from './public-api/company-call';
import type { CompanyToolCall } from './remove-the-reported-message';
import { conversationReportAddInputSchema, type ConversationReportAddInput } from './public-api/catalog/reports-and-blocks';
import { recordContextOf } from './public-api/record/company';
import { conversationReportAdd } from './public-api/record/report-tools';
import { leavesTaskLabelsUndecided } from './public-api/record/task-labels';
import { parsedToolInput } from './public-api/tool-input';
import { InputRefused, Refusal, ServiceUnanswered, TargetMissing, refusalOfPostgresError } from './public-api/refusal';

export type ReportedMessage =
	| { reportedKind: 'agent'; text: string; authorKey: string }
	| { reportedKind: 'message'; text: string; authorKey: string; authorMemberID: string };

export type ReportedSubject = ReportedMessage | { reportedKind: 'member'; memberID: string };

type MessageNamed = { conversationID: string; messageID: string };

type ConversationNamed = { conversationID: string; memberID: string };

type Reporter = Pick<CallingMember, 'caller' | 'record' | 'memberID' | 'companyID' | 'company'>;

const reportAddToolName = 'conversation_report_add';
const messageSearchToolName = 'message_search';
const conversationListToolName = 'conversation_list';
const conversationListPageSize = 100;
const assistantAuthor = 'assistant';
const firstUnansweredStatus = 500;
const firstRefusingStatus = 300;

const searchedMessagesSchema = z.object({
	result: z.object({
		candidates: z.array(
			z.object({
				messageID: z.string(),
				channelID: z.string(),
				userID: z.string(),
				authoredBy: z.string(),
				text: z.string().optional()
			})
		)
	})
});

const listedConversationsSchema = z.object({
	result: z.object({
		conversations: z.array(
			z.object({
				conversationID: z.string(),
				kind: z.string(),
				personID: z.string().optional()
			})
		),
		nextCursor: z.string().optional()
	})
});

type SearchedMessage = z.infer<typeof searchedMessagesSchema>['result']['candidates'][number];
type ListedConversations = z.infer<typeof listedConversationsSchema>['result'];

export function isTheReportAdd(toolName: string): boolean {
	return toolName === reportAddToolName;
}

export async function reportAddedWithTheMessageRead(
	reporter: Reporter,
	input: Record<string, unknown>,
	callCompanyTool: CompanyToolCall
): Promise<{ status: number; body: unknown }> {
	const asked = parsedToolInput(conversationReportAddInputSchema, input);
	const subject = await subjectTheHostConfirms(reporter, asked, callCompanyTool);
	const context = await recordContextOf(
		reporter.caller,
		reporter.record,
		reporter.memberID,
		new Date(),
		leavesTaskLabelsUndecided,
		'nobody',
		false,
		reporter.company
	);
	return { status: 200, body: { tool: reportAddToolName, result: await conversationReportAdd(context, asked, subject) } };
}

function subjectTheHostConfirms(
	reporter: Reporter,
	asked: ConversationReportAddInput,
	callCompanyTool: CompanyToolCall
): Promise<ReportedSubject> {
	if (asked.reportedMemberID !== undefined) {
		return memberOfTheDirectConversation({ conversationID: asked.conversationID, memberID: asked.reportedMemberID }, callCompanyTool);
	}
	if (asked.messageID !== undefined) {
		return reportedMessageAsTheReporterSeesIt(
			reporter.caller,
			reporter.companyID,
			{ conversationID: asked.conversationID, messageID: asked.messageID },
			callCompanyTool
		);
	}
	throw new InputRefused('a report names a message by messageID or a member by reportedMemberID');
}

export async function reportedMessageAsTheReporterSeesIt(
	caller: SupabaseClient,
	companyID: string,
	named: MessageNamed,
	callCompanyTool: CompanyToolCall
): Promise<ReportedMessage> {
	const answer = await hostAnswer(callCompanyTool, messageSearchToolName, {
		scope: 'channel',
		channelID: named.conversationID,
		messageIDs: [named.messageID]
	});
	const message = answer.status < firstRefusingStatus ? messageAmongTheSearched(named, answer.body) : undefined;
	if (!message) throw messageNotShown(named);
	const text = Array.from(message.text ?? '').slice(0, reportedMessageTextMaximumLength).join('');
	if (message.authoredBy === assistantAuthor) return { reportedKind: 'agent', text, authorKey: message.userID };
	return {
		reportedKind: 'message',
		text,
		authorKey: message.userID,
		authorMemberID: await memberWhoWrote(caller, companyID, named, message.userID)
	};
}

export async function memberOfTheDirectConversation(
	named: ConversationNamed,
	callCompanyTool: CompanyToolCall,
	cursor?: string
): Promise<ReportedSubject> {
	const page = await conversationsOfTheReporter(callCompanyTool, cursor);
	const conversation = page.conversations.find((listed) => listed.conversationID === named.conversationID);
	if (conversation?.kind === 'person' && conversation.personID === named.memberID) {
		return { reportedKind: 'member', memberID: named.memberID };
	}
	if (conversation || page.nextCursor === undefined) throw conversationNotShown(named);
	return memberOfTheDirectConversation(named, callCompanyTool, page.nextCursor);
}

async function conversationsOfTheReporter(callCompanyTool: CompanyToolCall, cursor: string | undefined): Promise<ListedConversations> {
	const answer = await hostAnswer(
		callCompanyTool,
		conversationListToolName,
		cursor === undefined ? { limit: conversationListPageSize } : { limit: conversationListPageSize, cursor }
	);
	const listed = answer.status < firstRefusingStatus ? listedConversationsSchema.safeParse(answer.body) : undefined;
	if (!listed?.success) {
		throw new TargetMissing(
			`the company host listed no conversations of the reporter: it answered ${answer.status}: ${JSON.stringify(answer.body)}`
		);
	}
	return listed.data.result;
}

async function hostAnswer(callCompanyTool: CompanyToolCall, toolName: string, input: Record<string, unknown>): Promise<CompanyAnswer> {
	const answer = await callCompanyTool(toolName, input).catch((failure: unknown) => {
		if (failure instanceof Refusal) throw failure;
		return { status: 503, body: failure instanceof Error ? failure.message : String(failure) };
	});
	if (answer.status >= firstUnansweredStatus) {
		throw new ServiceUnanswered(
			`the company host did not answer ${toolName}, so nothing is reported: it answered ${answer.status}: ${JSON.stringify(answer.body)}`,
			reportedMessageUnreachableCode
		);
	}
	return answer;
}

function messageAmongTheSearched(named: MessageNamed, body: unknown): SearchedMessage | undefined {
	const searched = searchedMessagesSchema.safeParse(body);
	if (!searched.success) return undefined;
	return searched.data.result.candidates.find(
		(candidate) => candidate.messageID === named.messageID && candidate.channelID === named.conversationID
	);
}

async function memberWhoWrote(caller: SupabaseClient, companyID: string, named: MessageNamed, messengerAccount: string): Promise<string> {
	const { data, error } = await caller
		.from('member')
		.select('id, messenger')
		.eq('company_id', companyID)
		.returns<{ id: string; messenger: Record<string, string> | null }[]>();
	if (error) throw refusalOfPostgresError(error);
	const author = (data ?? []).find((member) => Object.values(member.messenger ?? {}).includes(messengerAccount));
	if (!author) {
		throw new TargetMissing(
			`message ${named.messageID} was written by messenger account ${messengerAccount}, which belongs to no member of the company`,
			reportedMessageNotFoundCode
		);
	}
	return author.id;
}

function messageNotShown(named: MessageNamed): TargetMissing {
	return new TargetMissing(
		`the company host shows the reporter no message ${named.messageID} in conversation ${named.conversationID}`,
		reportedMessageNotFoundCode
	);
}

function conversationNotShown(named: ConversationNamed): TargetMissing {
	return new TargetMissing(
		`conversation ${named.conversationID} is not the reporter's direct conversation with member ${named.memberID}`
	);
}
