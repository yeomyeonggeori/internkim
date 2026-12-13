import { json, refuse, serveRefusals } from '../_shared/http.ts';
import { letFilesGo } from '../_shared/let-files-go.ts';
import { callingScheduledJob } from '../_shared/scheduled-job-caller.ts';

Deno.serve(
	serveRefusals(async (request) => {
		if (request.method !== 'POST') refuse(405, 'POST only');
		return json({ removed: await letFilesGo(await callingScheduledJob(request)) });
	})
);
