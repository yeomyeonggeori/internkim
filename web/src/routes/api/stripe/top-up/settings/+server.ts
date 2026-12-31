import { environmentOfPlatform } from '$lib/server/agent-request';
import { creditTopUpSettingSchema } from '$lib/company/billing-contract';
import { adminCallerOf, asMember, controlPlane, planeCredentialsOf } from '$lib/server/control-plane';
import { isATopUpTheCompanyMaySet } from '$lib/server/credit-top-up';
import { signedInAccessTokenOf } from '$lib/server/member-request';
import { error, json } from '@sveltejs/kit';
import { z } from 'zod';
import type { RequestHandler } from './$types';

export const PUT: RequestHandler = async ({ request, platform }) => {
	const environment = environmentOfPlatform(platform?.env);
	const plane = planeCredentialsOf(environment);
	if (!plane) error(500, 'the central plane is not configured');
	const admin = await adminCallerOf(asMember(plane, await signedInAccessTokenOf(request, plane)));
	if (!admin) error(403, 'only an admin sets the credit top-up');

	const asked = creditTopUpSettingSchema.safeParse(await request.json().catch(() => null));
	if (!asked.success) error(400, `the top-up setting is not valid: ${z.prettifyError(asked.error)}`);

	const record = controlPlane(plane);
	if (!(await isATopUpTheCompanyMaySet(environment, record, admin.companyID, asked.data))) {
		error(400, 'a top-up charges one of the offered amounts');
	}
	const { error: writeError } = await record.rpc('company_credit_top_up_configured', {
		target_company: admin.companyID,
		is_enabled: asked.data.enabled,
		threshold: asked.data.thresholdCredits,
		charged_amount: asked.data.amount
	});
	if (writeError) error(500, `writing the top-up setting of company ${admin.companyID}: ${writeError.message}`);
	return json({ setting: asked.data });
};
