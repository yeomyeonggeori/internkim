import type { SupabaseClient } from '@supabase/supabase-js';
import { z } from 'zod';
import type { Locale } from '$lib/i18n/locale';
import type { Environment } from './agent-request';
import { tell, type Told } from './tell';

export type ReportTold = { told: number; messaged: number; failures: string[] };

type ReportFiled = {
	environment: Environment;
	record: SupabaseClient;
	companyID: string;
	locale: Locale;
};

const reportsPath = '/settings/reports';

const noticeOfANewReport: Record<Locale, { title: string; body: string }> = {
	ko: { title: '새 신고가 들어왔습니다', body: '설정의 신고 메뉴에서 확인해 주세요.' },
	en: { title: 'A new report came in', body: 'Review it under Reports in Settings.' }
};

const filedReportSchema = z.looseObject({ result: z.object({ reportID: z.string() }) });

export async function withTheAdministratorsToldOfAReport(
	filed: ReportFiled,
	toolName: string,
	status: number,
	body: unknown
): Promise<unknown> {
	if (toolName !== 'conversation_report_add' || status >= 300) return body;
	const answered = filedReportSchema.safeParse(body);
	if (!answered.success) return body;
	return { ...answered.data, notified: await administratorsTold(filed, answered.data.result.reportID) };
}

async function administratorsTold(filed: ReportFiled, reportID: string): Promise<ReportTold> {
	try {
		const notice = noticeOfANewReport[filed.locale];
		const reportedMemberID = await memberTheReportNames(filed, reportID);
		const deliveries = await Promise.all(
			(await administratorsWhoSeeTheReport(filed, reportedMemberID)).map((memberID) =>
				tell(
					filed.environment,
					{ memberID, category: 'approval', title: notice.title, body: notice.body, openPath: reportsPath },
					filed.record
				)
			)
		);
		return toldOf(deliveries);
	} catch (refusal) {
		return { told: 0, messaged: 0, failures: [refusal instanceof Error ? refusal.message : String(refusal)] };
	}
}

async function memberTheReportNames(filed: ReportFiled, reportID: string): Promise<string | null> {
	const { data, error } = await filed.record
		.from('message_report')
		.select('reported_member_id')
		.eq('id', reportID)
		.returns<{ reported_member_id: string | null }[]>();
	if (error) throw new Error(`report ${reportID} could not be read to tell its administrators: ${error.message}`);
	return data?.[0]?.reported_member_id ?? null;
}

async function administratorsWhoSeeTheReport(filed: ReportFiled, reportedMemberID: string | null): Promise<string[]> {
	const { data, error } = await filed.record
		.from('member')
		.select('id')
		.eq('company_id', filed.companyID)
		.eq('is_admin', true)
		.eq('is_working', true)
		.returns<{ id: string }[]>();
	if (error) throw new Error(`the administrators of company ${filed.companyID} could not be read: ${error.message}`);
	const administrators = (data ?? []).map((member) => member.id);
	const others = administrators.filter((memberID) => memberID !== reportedMemberID);
	return others.length === 0 ? administrators : others;
}

function toldOf(deliveries: Told[]): ReportTold {
	return {
		told: deliveries.filter((delivery) => delivery.pushed).length,
		messaged: deliveries.filter((delivery) => delivery.messaged).length,
		failures: deliveries.flatMap((delivery) => (delivery.failure ? [delivery.failure] : []))
	};
}
