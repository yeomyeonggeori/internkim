import type { CachedRead } from '$lib/cached-read.svelte';
import { decideReport, listReports, type MessageReport, type ReportDecision, type ReportStatus } from '$lib/messenger/message-reports';
import { messageCannotBeRemovedCode, messageNotRemovedCode, reportNotPendingCode } from '$lib/messenger/report-and-block-contract';
import { isRefusalCode } from '$lib/public-api-call';
import { pendingReportsRead, resolvedReportsRead } from './settings-reads';

export type ReportPage = { reports: MessageReport[]; totalCount: number; nextCursor: string | null };

export type DecisionOutcome = 'decided' | 'messageNotRemoved' | 'messageCannotBeRemoved' | 'alreadyHandled' | 'failed';

export const reportReads: Record<ReportStatus, CachedRead<ReportPage>> = { pending: pendingReportsRead, resolved: resolvedReportsRead };

export function decisionsFor(report: MessageReport): ReportDecision[] {
	return report.reportedKind === 'member' ? ['acknowledged'] : ['removed', 'dismissed'];
}

export async function decide(reportID: string, decision: ReportDecision): Promise<DecisionOutcome> {
	try {
		await decideReport(reportID, decision);
	} catch (failure) {
		if (isRefusalCode(failure, messageNotRemovedCode)) return 'messageNotRemoved';
		if (isRefusalCode(failure, messageCannotBeRemovedCode)) return 'messageCannotBeRemoved';
		if (isRefusalCode(failure, reportNotPendingCode)) return 'alreadyHandled';
		console.error('a report was not decided', { reportID, decision, failure });
		return 'failed';
	}
	return 'decided';
}

export function rememberDecided(reportID: string): void {
	const pending = pendingReportsRead.value;
	if (pending) {
		pendingReportsRead.remember({
			...pending,
			reports: pending.reports.filter((report) => report.id !== reportID),
			totalCount: Math.max(0, pending.totalCount - 1)
		});
	}
	resolvedReportsRead.forget();
}

export async function reloadReports(): Promise<void> {
	resolvedReportsRead.forget();
	await pendingReportsRead.refresh();
}

export async function readNextPage(status: ReportStatus): Promise<void> {
	const shown = reportReads[status].value;
	if (!shown?.nextCursor) return;
	const next = await listReports(status, shown.nextCursor);
	reportReads[status].remember({ reports: [...shown.reports, ...next.reports], totalCount: next.totalCount, nextCursor: next.nextCursor });
}
