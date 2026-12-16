import { json, refuse, serveRefusals } from '../_shared/http.ts';
import { sendKeptFileNotices } from '../_shared/kept-file-notice.ts';
import { letFilesGo, releaseHolds, releaseKeptFiles } from '../_shared/let-files-go.ts';
import { cloudflareNoticeMailSender } from '../_shared/notice-mail.ts';
import { tellTheOperator } from '../_shared/release-hold-alert.ts';
import { callingScheduledJob } from '../_shared/scheduled-job-caller.ts';

Deno.serve(
	serveRefusals(async (request) => {
		if (request.method !== 'POST') refuse(405, 'POST only');
		const client = await callingScheduledJob(request);
		const environment = Deno.env.toObject();
		const sendMail = cloudflareNoticeMailSender((name) => environment[name]);
		const removed = await letFilesGo(client);
		const noticesSent = await sendKeptFileNotices(client, sendMail);
		const released = await releaseKeptFiles(client);
		const held = await releaseHolds(client);
		const untold = await tellTheOperator(client, sendMail, environment.FILE_RELEASE_OPERATOR_EMAIL ?? '');
		for (const hold of held) console.error(`kept attachments of company ${hold.company_id} are held back since ${hold.first_held_at}: ${hold.reason}: ${hold.detail}`);
		for (const line of untold) console.error(`the operator was not told: ${line}`);
		return json({ removed, noticesSent, released, held, untold }, held.length > 0 ? 500 : 200);
	})
);
