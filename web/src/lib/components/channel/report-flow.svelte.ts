import { toast } from 'svelte-sonner';
import { channelText } from '$lib/i18n/channel-text';
import { createPageText } from '$lib/i18n/page-text.svelte';
import { isRefusalCode } from '$lib/public-api-call';
import { alreadyReportedCode, reportToAdministrators, type NewReport, type ReportReason } from '$lib/messenger/message-reports';
import { reportedMessageNotFoundCode, reportedMessageUnreachableCode, reportReasons } from '$lib/messenger/report-and-block-contract';

export type ReportTarget =
	| { reportedKind: 'message' | 'agent'; conversationID: string; messageID: string; previewText: string; reportedName: string }
	| { reportedKind: 'member'; conversationID: string; reportedMemberID: string; reportedName: string };

const firstReason: ReportReason = reportReasons[0];

function reportOf(target: ReportTarget, reason: ReportReason, comment: string): NewReport {
	const report: NewReport =
		target.reportedKind === 'member'
			? { reportedKind: target.reportedKind, conversationID: target.conversationID, reportedMemberID: target.reportedMemberID, reason }
			: { reportedKind: target.reportedKind, conversationID: target.conversationID, messageID: target.messageID, reason };
	const writtenComment = comment.trim();
	return writtenComment === '' ? report : { ...report, comment: writtenComment };
}

export class ReportFlow {
	isOpen = $state(false);
	target = $state<ReportTarget | undefined>(undefined);
	reason = $state<ReportReason>(firstReason);
	comment = $state('');
	isSubmitting = $state(false);
	readonly #text = createPageText(channelText);
	#opening = 0;

	open = (target: ReportTarget | undefined): void => {
		if (!target) return;
		this.#opening += 1;
		this.target = target;
		this.reason = firstReason;
		this.comment = '';
		this.isOpen = true;
	};

	close = (): void => {
		if (this.isSubmitting) return;
		this.isOpen = false;
	};

	setOpen = (isOpen: boolean): void => {
		if (isOpen) return;
		this.close();
	};

	chooseReason = (value: string): void => {
		const chosen = reportReasons.find((reason) => reason === value);
		if (chosen) this.reason = chosen;
	};

	submit = async (): Promise<void> => {
		const target = this.target;
		if (!target || this.isSubmitting) return;
		const opening = this.#opening;
		this.isSubmitting = true;
		try {
			await reportToAdministrators(reportOf(target, this.reason, this.comment));
			this.#finish(opening, () => toast.success(this.#text.reported));
		} catch (failure) {
			this.#settleRefusal(opening, target, failure);
		} finally {
			this.isSubmitting = false;
		}
	};

	#finish(opening: number, announce: () => void): void {
		if (opening !== this.#opening) return;
		this.isOpen = false;
		announce();
	}

	#settleRefusal(opening: number, target: ReportTarget, failure: unknown): void {
		if (isRefusalCode(failure, alreadyReportedCode)) {
			this.#finish(opening, () => toast.info(this.#text.alreadyReported));
			return;
		}
		if (isRefusalCode(failure, reportedMessageNotFoundCode)) {
			this.#finish(opening, () => toast.error(this.#text.reportedMessageNotFound));
			return;
		}
		if (opening !== this.#opening) return;
		if (isRefusalCode(failure, reportedMessageUnreachableCode)) {
			toast.error(this.#text.reportedMessageUnreachable);
			return;
		}
		console.error('a report did not reach the administrators', {
			reportedKind: target.reportedKind,
			conversationID: target.conversationID,
			failure
		});
		toast.error(this.#text.reportFailed);
	}
}
