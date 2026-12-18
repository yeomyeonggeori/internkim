import type { NoticeMail, SendNoticeMail } from './notice-mail.ts';

export type ReportToTell = {
	reported_kind: string;
	reason: string;
	comment: string | null;
	message_text: string | null;
	reported_at: string;
	company_name: string;
	company_time_zone: string;
};

export type OperatorTelling = 'told' | 'not_an_agent_report' | 'not_configured';

const subject = '[김인턴] AI 답변 신고';

export const reasonLabels: Record<string, string> = {
	abuse: '욕설이나 괴롭힘',
	sexual: '음란한 내용',
	dangerous: '위험하거나 불법인 내용',
	other: '기타'
};

function reportedTimeOf(report: ReportToTell): string {
	return new Intl.DateTimeFormat('ko-KR', {
		dateStyle: 'long',
		timeStyle: 'short',
		timeZone: report.company_time_zone
	}).format(new Date(report.reported_at));
}

function escapedHTML(text: string): string {
	return text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
}

export function operatorMailOfAgentReport(report: ReportToTell, operatorAddress: string): NoticeMail {
	const explanation = report.comment ? [`신고한 구성원의 설명: ${report.comment}`] : [];
	const text = [
		`회사: ${report.company_name}`,
		`사유: ${reasonLabels[report.reason] ?? report.reason}`,
		`신고된 답변:\n${report.message_text ?? ''}`,
		...explanation,
		`신고 시각: ${reportedTimeOf(report)}`
	].join('\n\n');
	const html = `<pre style="font-family:ui-monospace,monospace;white-space:pre-wrap">${escapedHTML(text)}</pre>`;
	return { to: operatorAddress, subject, text, html };
}

export async function tellTheOperatorOfAnAgentReport(
	report: ReportToTell,
	sendMail: SendNoticeMail | null,
	operatorAddress: string
): Promise<OperatorTelling> {
	if (report.reported_kind !== 'agent') return 'not_an_agent_report';
	if (!sendMail || !operatorAddress) return 'not_configured';
	await sendMail(operatorMailOfAgentReport(report, operatorAddress));
	return 'told';
}
