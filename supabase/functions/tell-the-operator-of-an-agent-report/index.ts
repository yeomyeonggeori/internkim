import { tellTheOperatorOfAnAgentReport, type ReportToTell } from '../_shared/agent-report-mail.ts';
import { askedObject, json, refuse, serveRefusals } from '../_shared/http.ts';
import { cloudflareNoticeMailSender } from '../_shared/notice-mail.ts';
import { callingScheduledJob } from '../_shared/scheduled-job-caller.ts';
import type { SupabaseClient } from '../_shared/service-client.ts';

async function reportToTell(client: SupabaseClient, reportID: string): Promise<ReportToTell> {
	const read = await client
		.from('message_report')
		.select('reported_kind, reason, comment, message_text, reported_at, company (name, timezone)')
		.eq('id', reportID)
		.maybeSingle();
	if (read.error) refuse(500, `report ${reportID} could not be read: ${read.error.message}`);
	if (!read.data) refuse(404, `no report ${reportID}`);
	const company = Array.isArray(read.data.company) ? read.data.company[0] : read.data.company;
	if (!company) refuse(500, `report ${reportID} names no company that could be read`);
	return {
		reported_kind: String(read.data.reported_kind),
		reason: String(read.data.reason),
		comment: read.data.comment ?? null,
		message_text: read.data.message_text ?? null,
		reported_at: String(read.data.reported_at),
		company_name: String(company.name),
		company_time_zone: String(company.timezone)
	};
}

Deno.serve(
	serveRefusals(async (request) => {
		if (request.method !== 'POST') refuse(405, 'POST only');
		const client = await callingScheduledJob(request);
		const { reportID } = await askedObject(request);
		if (typeof reportID !== 'string' || !reportID) refuse(400, 'a reportID is what it takes');
		const report = await reportToTell(client, reportID);
		const environment = Deno.env.toObject();
		const sendMail = cloudflareNoticeMailSender((name) => environment[name]);
		const telling = await tellTheOperatorOfAnAgentReport(report, sendMail, environment.MESSAGE_REPORT_OPERATOR_EMAIL ?? '');
		if (telling === 'not_an_agent_report') refuse(422, `report ${reportID} is not about an agent answer, so the operator is not told`);
		if (telling === 'not_configured') {
			console.error(`the operator was not told of report ${reportID}: no MESSAGE_REPORT_OPERATOR_EMAIL or mail sender is set`);
			return json({ told: false, reason: 'no MESSAGE_REPORT_OPERATOR_EMAIL or mail sender is set' });
		}
		return json({ told: true });
	})
);
