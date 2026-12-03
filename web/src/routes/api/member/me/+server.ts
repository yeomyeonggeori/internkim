import { env } from '$env/dynamic/private';
import { memberRoleOf } from '$lib/member-vocabulary';
import { claimMemberFor, controlPlane, planeCredentialsOf } from '$lib/server/control-plane';
import { memberAccessTokenOf, verifiedSignedInAccount } from '$lib/server/member-request';
import { createServerTiming } from '$lib/server/server-timing';
import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';

type MemberProfileRow = {
	id: string;
	company_id: string;
	is_admin: boolean;
	name: string | null;
	is_working: boolean;
	can_read_the_company: boolean;
	company: { slug: string; locale: string } | null;
};

const memberProfileColumns = 'id, company_id, is_admin, name, is_working, can_read_the_company, company (slug, locale)';

function memberPayload(row: MemberProfileRow, hasJustArrived: boolean) {
	return {
		memberID: row.id,
		companyID: row.company_id,
		role: memberRoleOf(row.is_admin),
		name: row.name ?? '',
		companySlug: row.company?.slug ?? '',
		companyLocale: row.company?.locale ?? '',
		hasJustArrived
	};
}

export const GET: RequestHandler = async ({ request, platform }) => {
	const timing = createServerTiming();
	const plane = planeCredentialsOf({ ...env, ...((platform?.env ?? {}) as Record<string, string | undefined>) });
	if (!plane) error(500, 'the central plane is not configured');

	const account = await timing.measure('auth', async () => {
		const { accessToken } = await memberAccessTokenOf(request, plane);
		return verifiedSignedInAccount(plane, accessToken);
	});
	const email = account.email?.trim().toLowerCase();
	if (!email) error(401, 'sign in first');

	const admin = controlPlane(plane);
	const held = await timing.measure('member', async () => {
		const { data, error: heldError } = await admin
			.from('member')
			.select(memberProfileColumns)
			.eq('user_id', account.accountID)
			.maybeSingle<MemberProfileRow>();
		if (heldError) throw new Error(heldError.message);
		return data;
	});

	if (held && held.can_read_the_company && held.is_working) {
		return timing.attach(json({ member: memberPayload(held, false) }));
	}
	if (held && !held.can_read_the_company) {
		error(401, 'sign in first');
	}

	const claimed = await timing.measure('claim', () => claimMemberFor(admin, account.accountID, email));
	if (!claimed) return timing.attach(json({ member: null }));
	if (held && held.id === claimed.memberID) {
		return timing.attach(json({ member: memberPayload(held, claimed.hasJustArrived) }));
	}

	const profile = await timing.measure('profile', async () => {
		const { data, error: profileError } = await admin
			.from('member')
			.select(memberProfileColumns)
			.eq('id', claimed.memberID)
			.maybeSingle<MemberProfileRow>();
		if (profileError) throw new Error(profileError.message);
		return data;
	});
	if (!profile) return timing.attach(json({ member: claimed }));
	return timing.attach(json({ member: memberPayload(profile, claimed.hasJustArrived) }));
};
