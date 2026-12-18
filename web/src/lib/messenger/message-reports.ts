import { invokeTool } from '$lib/public-api-call';
import type { MessageReport, ReportDecision, ReportReason, ReportStatus, ReportedKind } from './report-and-block-contract';

export type {
	MessageReport,
	ReportDecision,
	ReportReason,
	ReportResolution,
	ReportStatus,
	ReportedKind,
	ReportedPerson
} from './report-and-block-contract';
export { alreadyReportedCode } from './report-and-block-contract';

export type NewReport = {
	reportedKind: ReportedKind;
	conversationID: string;
	messageID?: string;
	reportedMemberID?: string;
	reason: ReportReason;
	comment?: string;
};

type ReportPage = { reports: MessageReport[]; totalCount: number; nextCursor?: string };

export async function reportToAdministrators(report: NewReport): Promise<void> {
	await invokeTool('conversation_report_add', report);
}

export async function listReports(
	status: ReportStatus,
	cursor?: string
): Promise<{ reports: MessageReport[]; totalCount: number; nextCursor: string | null }> {
	const page = await invokeTool<ReportPage>('conversation_report_list', cursor === undefined ? { status } : { status, cursor });
	return { reports: page.reports, totalCount: page.totalCount, nextCursor: page.nextCursor ?? null };
}

export async function decideReport(reportID: string, decision: ReportDecision): Promise<void> {
	await invokeTool('conversation_report_update', { reportID, resolution: decision });
}
