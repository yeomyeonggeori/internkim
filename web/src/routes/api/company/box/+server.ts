import { error, json } from '@sveltejs/kit';
import { boxClaimSchema, boxPlacementChangeSchema, boxReleaseSchema } from '$lib/company/box';
import { environmentOfPlatform } from '$lib/server/agent-request';
import { BoxRefused, claimBox, companyBoxesOf, emptyBoxesAt, placeBox, releaseBox } from '$lib/server/box';
import { cloudKimOfferOf } from '$lib/server/cloud-kim-offer';
import { callingHostAdministrator } from '$lib/server/company-host-setup';
import type { RequestHandler } from './$types';

const privateHeaders = { 'Cache-Control': 'no-store', 'Pragma': 'no-cache' };

export const GET: RequestHandler = async ({ request, platform, getClientAddress }) => {
	const member = await callingHostAdministrator(request, environmentOfPlatform(platform?.env));
	return json(
		{
			...(await companyBoxesOf(member.record, member.companyID)),
			empty: await emptyBoxesAt(member.record, getClientAddress())
		},
		{ headers: privateHeaders }
	);
};

export const POST: RequestHandler = async ({ request, platform }) => {
	const member = await callingHostAdministrator(request, environmentOfPlatform(platform?.env));
	const claim = boxClaimSchema.safeParse(await request.json().catch(() => null));
	if (!claim.success) {
		error(400, 'name the box to connect by its public key, the ticket its code was verified for, and whether it adds to or replaces the company\'s boxes');
	}

	try {
		await claimBox(member.record, member.companyID, claim.data.publicKey, claim.data.ticket, claim.data.intent);
	} catch (refusal) {
		if (refusal instanceof BoxRefused) error(refusal.status, refusal.message);
		throw refusal;
	}
	return json(await companyBoxesOf(member.record, member.companyID), { headers: privateHeaders });
};

export const DELETE: RequestHandler = async ({ request, platform }) => {
	const member = await callingHostAdministrator(request, environmentOfPlatform(platform?.env));
	const release = boxReleaseSchema.safeParse(await request.json().catch(() => null));
	if (!release.success) error(400, 'name the box to disconnect by its public key');
	if ((await cloudKimOfferOf(member.record, member.companyID))?.boxKey === release.data.publicKey) {
		error(409, 'Cloud Kim is removed at /api/company/cloud-kim, which stops its computer too');
	}
	if (!(await releaseBox(member.record, member.companyID, release.data.publicKey))) {
		error(404, 'this company has no such box connected');
	}
	return json(await companyBoxesOf(member.record, member.companyID), { headers: privateHeaders });
};

export const PUT: RequestHandler = async ({ request, platform }) => {
	const member = await callingHostAdministrator(request, environmentOfPlatform(platform?.env));
	const placement = boxPlacementChangeSchema.safeParse(await request.json().catch(() => null));
	if (!placement.success) error(400, 'name the box by its public key with its site');
	const { publicKey, ...where } = placement.data;
	try {
		if (!(await placeBox(member.record, member.companyID, publicKey, where))) error(404, 'this company has no such box connected');
	} catch (refusal) {
		if (refusal instanceof BoxRefused) error(refusal.status, refusal.message);
		throw refusal;
	}
	return json(await companyBoxesOf(member.record, member.companyID), { headers: privateHeaders });
};
