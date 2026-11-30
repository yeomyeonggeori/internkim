import { error, json } from '@sveltejs/kit';
import { companyKeyHandingSchema, companyKeySealRequestSchema } from '$lib/company/company-key-seal';
import { environmentOfPlatform } from '$lib/server/agent-request';
import { BoxRefused, companyBoxesOf, handCompanyKeyToBox } from '$lib/server/box';
import { askForCompanyKeySeal, companyKeySealsOf } from '$lib/server/box-company-key-seal';
import { callingHostAdministrator } from '$lib/server/company-host-setup';
import type { RequestHandler } from './$types';

const privateHeaders = { 'Cache-Control': 'no-store', 'Pragma': 'no-cache' };

export const GET: RequestHandler = async ({ request, platform }) => {
	const member = await callingHostAdministrator(request, environmentOfPlatform(platform?.env));
	return json({ seals: await companyKeySealsOf(member) }, { headers: privateHeaders });
};

export const POST: RequestHandler = async ({ request, platform }) => {
	const member = await callingHostAdministrator(request, environmentOfPlatform(platform?.env));
	const asked = companyKeySealRequestSchema.safeParse(await request.json().catch(() => null));
	if (!asked.success) error(400, 'name the key your passkey derives and the passkey credential that derives it');
	return json({ seals: await askForCompanyKeySeal(member, asked.data) }, { headers: privateHeaders });
};

export const PUT: RequestHandler = async ({ request, platform }) => {
	const member = await callingHostAdministrator(request, environmentOfPlatform(platform?.env));
	const handing = companyKeyHandingSchema.safeParse(await request.json().catch(() => null));
	if (!handing.success) error(400, 'name the box by its public key with the company key sealed to it');
	try {
		await handCompanyKeyToBox(member.record, member.companyID, handing.data.publicKey, handing.data.sealed);
	} catch (refusal) {
		if (refusal instanceof BoxRefused) error(refusal.status, refusal.message);
		throw refusal;
	}
	return json(await companyBoxesOf(member.record, member.companyID), { headers: privateHeaders });
};
