import { json, refuse, serveRefusals } from '../_shared/http.ts';
import { sendKeptFileNotices } from '../_shared/kept-file-notice.ts';
import { letFilesGo, releaseHolds, releaseKeptFiles } from '../_shared/let-files-go.ts';
import { cloudflareNoticeMailSender } from '../_shared/notice-mail.ts';
import { callingScheduledJob } from '../_shared/scheduled-job-caller.ts';

Deno.serve(
	serveRefusals(async (request) => {
		if (request.method !== 'POST') refuse(405, 'POST only');
		const client = await callingScheduledJob(request);
		const removed = await letFilesGo(client);
		const noticesSent = await sendKeptFileNotices(client, cloudflareNoticeMailSender((name) => Deno.env.get(name)));
		const released = await releaseKeptFiles(client);
		const held = await releaseHolds(client);
		for (const hold of held) console.error(`kept attachments of company ${hold.company_id} are held back since ${hold.first_held_at}: ${hold.reason}: ${hold.detail}`);
		return json({ removed, noticesSent, released, held }, held.length > 0 ? 500 : 200);
	})
);
