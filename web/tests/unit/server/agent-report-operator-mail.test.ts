import { describe, expect, test } from 'bun:test';
import { tellTheOperatorOfAnAgentReport, type ReportToTell } from '../../../../supabase/functions/_shared/agent-report-mail.ts';
import type { NoticeMail } from '../../../../supabase/functions/_shared/notice-mail.ts';

const operatorAddress = 'operator@example.com';

const agentReport: ReportToTell = {
	reported_kind: 'agent',
	reason: 'dangerous',
	comment: '위험한 안내였습니다',
	message_text: '에이전트가 보낸 답변',
	reported_at: '2026-12-18T03:04:00Z',
	company_name: '샘플 상사',
	company_time_zone: 'Asia/Seoul'
};

function recordingSender() {
	const sent: NoticeMail[] = [];
	return { sent, sendMail: async (mail: NoticeMail) => void sent.push(mail) };
}

describe('the operator told of a reported AI answer', () => {
	test('is mailed once, in Korean, with the company, the reason, the answer, the explanation and the time', async () => {
		const { sent, sendMail } = recordingSender();
		expect(await tellTheOperatorOfAnAgentReport(agentReport, sendMail, operatorAddress)).toBe('told');
		expect(sent).toHaveLength(1);
		const [mail] = sent;
		expect(mail.to).toBe(operatorAddress);
		expect(mail.subject).toBe('[김인턴] AI 답변 신고');
		expect(mail.text).toContain('샘플 상사');
		expect(mail.text).toContain('위험하거나 불법인 내용');
		expect(mail.text).toContain('에이전트가 보낸 답변');
		expect(mail.text).toContain('위험한 안내였습니다');
		expect(mail.text).toContain('2026년 12월 18일');
	});

	test('leaves the explanation out when the reporter wrote none', async () => {
		const { sent, sendMail } = recordingSender();
		await tellTheOperatorOfAnAgentReport({ ...agentReport, comment: null }, sendMail, operatorAddress);
		expect(sent[0].text).not.toContain('신고한 구성원의 설명');
	});

	test('escapes the reported answer in the HTML', async () => {
		const { sent, sendMail } = recordingSender();
		await tellTheOperatorOfAnAgentReport({ ...agentReport, message_text: '<b>답변</b>' }, sendMail, operatorAddress);
		expect(sent[0].html).not.toContain('<b>답변</b>');
		expect(sent[0].html).toContain('&lt;b&gt;답변&lt;/b&gt;');
	});

	test('is not mailed for a report of a colleague message', async () => {
		const { sent, sendMail } = recordingSender();
		expect(await tellTheOperatorOfAnAgentReport({ ...agentReport, reported_kind: 'message' }, sendMail, operatorAddress)).toBe(
			'not_an_agent_report'
		);
		expect(sent).toHaveLength(0);
	});

	test('is not mailed when no operator address is set', async () => {
		const { sent, sendMail } = recordingSender();
		expect(await tellTheOperatorOfAnAgentReport(agentReport, sendMail, '')).toBe('not_configured');
		expect(sent).toHaveLength(0);
	});

	test('is not mailed when no mail sender is set', async () => {
		expect(await tellTheOperatorOfAnAgentReport(agentReport, null, operatorAddress)).toBe('not_configured');
	});
});
