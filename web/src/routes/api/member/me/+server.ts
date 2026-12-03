import { env } from '$env/dynamic/private';
import { memberRoleOf } from '$lib/member-vocabulary';
import { asMember, claimMemberFor, controlPlane, planeCredentialsOf } from '$lib/server/control-plane';
import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { memberAccessTokenOf } from '$lib/server/member-request';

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
	const plane = planeCredentialsOf({ ...env, ...((platform?.env ?? {}) as Record<string, string | undefined>) });
	if (!plane) error(500, 'the central plane is not configured');

	const { accessToken } = await memberAccessTokenOf(request, plane);

	const { data: account } = await asMember(plane, accessToken).auth.getUser();
	const email = account.user?.email?.trim().toLowerCase();
	if (!account.user || !email) error(401, 'sign in first');

	const admin = controlPlane(plane);
	const { data: held, error: heldError } = await admin
		.from('member')
		.select(memberProfileColumns)
		.eq('user_id', account.user.id)
		.maybeSingle<MemberProfileRow>();
	if (heldError) throw new Error(heldError.message);

	if (held && !(held.can_read_the_company && !held.is_working)) {
		return json({ member: memberPayload(held, false) });
	}

	const claimed = await claimMemberFor(admin, account.user.id, email);
	if (!claimed) return json({ member: null });
	if (held && held.id === claimed.memberID) {
		return json({ member: memberPayload(held, claimed.hasJustArrived) });
	}

	const { data: profile, error: profileError } = await admin
		.from('member')
		.select(memberProfileColumns)
		.eq('id', claimed.memberID)
		.maybeSingle<MemberProfileRow>();
	if (profileError) throw new Error(profileError.message);
	if (!profile) return json({ member: claimed });
	return json({ member: memberPayload(profile, claimed.hasJustArrived) });
};
