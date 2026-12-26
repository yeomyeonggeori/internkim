import { error, json } from '@sveltejs/kit';
import { environmentOfPlatform } from '$lib/server/agent-request';
import { BoxRefused, companyBoxesOf } from '$lib/server/box';
import { cloudKimBindingOf, removeCloudKim, startCloudKim } from '$lib/server/cloud-kim';
import { callingHostAdministrator } from '$lib/server/company-host-setup';
import type { RequestHandler } from './$types';

const privateHeaders = { 'Cache-Control': 'no-store', 'Pragma': 'no-cache' };

export const POST: RequestHandler = ({ request, platform }) => changeCloudKim(request, platform, startCloudKim);

export const DELETE: RequestHandler = ({ request, platform }) => changeCloudKim(request, platform, removeCloudKim);

async function changeCloudKim(
	request: Request,
	platform: App.Platform | undefined,
	change: typeof startCloudKim
): Promise<Response> {
	const member = await callingHostAdministrator(request, environmentOfPlatform(platform?.env));
	const computers = cloudKimBindingOf(platform?.env);
	if (!computers) error(503, 'this deployment runs no Cloud Kim');
	try {
		await change(member.record, computers, member.companyID);
	} catch (refusal) {
		if (refusal instanceof BoxRefused) error(refusal.status, refusal.message);
		throw refusal;
	}
	return json(await companyBoxesOf(member.record, member.companyID), { headers: privateHeaders });
}
