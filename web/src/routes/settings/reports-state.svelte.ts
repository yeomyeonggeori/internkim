import type { MessageReport, ReportDecision, ReportStatus } from '$lib/messenger/message-reports';
import { reportStatuses } from '$lib/messenger/report-and-block-contract';
import { SvelteSet } from 'svelte/reactivity';
import { toast } from 'svelte-sonner';
import { decide, readNextPage, rememberDecided, reloadReports, reportReads, type DecisionOutcome } from './report-decisions';
import type { companySettingsText } from './text';

type ReportsText = Pick<
	(typeof companySettingsText)['ko'],
	| 'dismissReport'
	| 'reportAlreadyHandled'
	| 'reportDecided'
	| 'reportDecisionFailed'
	| 'reportedMessageCannotBeRemoved'
	| 'reportedMessageNotRemoved'
	| 'reportsLoadFailed'
>;

export class ReportsState {
	chosenStatus = $state<ReportStatus>('pending');
	isReadingMore = $state(false);

	private failedStatus = $state<ReportStatus | null>(null);
	private readonly workingReportIDs = new SvelteSet<string>();
	private readonly text: ReportsText;

	readonly shown = $derived(reportReads[this.chosenStatus].value);
	readonly hasLoadFailed = $derived(this.failedStatus === this.chosenStatus);

	constructor(text: ReportsText) {
		this.text = text;
	}

	isWorkingOn(report: MessageReport): boolean {
		return this.workingReportIDs.has(report.id);
	}

	show(wanted: string): void {
		const chosen = reportStatuses.find((candidate) => candidate === wanted);
		if (!chosen) return;
		this.chosenStatus = chosen;
		if (reportReads[chosen].value === undefined) void this.load(chosen);
	}

	async load(which: ReportStatus): Promise<void> {
		try {
			await reportReads[which].refresh();
			if (this.failedStatus === which) this.failedStatus = null;
		} catch (failure) {
			console.error('the reports were not read', { status: which, failure });
			this.failedStatus = which;
		}
	}

	async readMore(): Promise<void> {
		const status = this.chosenStatus;
		this.isReadingMore = true;
		try {
			await readNextPage(status);
		} catch (failure) {
			console.error('the next page of reports was not read', { status, failure });
			toast.error(this.text.reportsLoadFailed);
		} finally {
			this.isReadingMore = false;
		}
	}

	async settle(report: MessageReport, decision: ReportDecision): Promise<void> {
		this.workingReportIDs.add(report.id);
		const outcome = await decide(report.id, decision);
		this.workingReportIDs.delete(report.id);
		this.announce(outcome, report.id);
	}

	private announce(outcome: DecisionOutcome, reportID: string): void {
		if (outcome === 'decided') {
			rememberDecided(reportID);
			toast.success(this.text.reportDecided);
			return;
		}
		if (outcome === 'messageNotRemoved') {
			toast.error(this.text.reportedMessageNotRemoved);
			return;
		}
		if (outcome === 'messageCannotBeRemoved') {
			toast.error(this.text.reportedMessageCannotBeRemoved.replace('{dismiss}', this.text.dismissReport));
			return;
		}
		if (outcome === 'alreadyHandled') {
			toast.info(this.text.reportAlreadyHandled);
			void reloadReports().catch((failure: unknown) => console.error('the reports were not reloaded', { failure }));
			return;
		}
		toast.error(this.text.reportDecisionFailed);
	}
}
