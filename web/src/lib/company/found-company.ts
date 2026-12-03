import type { Session } from '@supabase/supabase-js';
import { isMemberRole } from '$lib/member-vocabulary';
import { supabase } from '$lib/supabase';
import { tellTheCompanyServerTheDirectoryChanged } from '$lib/organization/invite-member';
import { companyMembership, signedInMember } from '$lib/signed-in-account-memo';

export type FoundedCompany = {
	companyID: string;
	slug: string;
};

export type AddressCheck = {
	slug: string;
	taken: boolean;
	usable: boolean;
};

export async function checkCompanyAddress(slug: string): Promise<AddressCheck> {
	const response = await fetch(`/api/company?slug=${encodeURIComponent(slug)}`);
	if (!response.ok) throw new Error((await response.text()).trim() || `the check returned ${response.status}`);
	return (await response.json()) as AddressCheck;
}

export type FoundingCompany = {
	name: string;
	slug: string;
	founderName: string;
	locale: string;
	timezone: string;
};

export async function foundCompany(company: FoundingCompany): Promise<FoundedCompany> {
	const { data } = await supabase().auth.getSession();
	const accessToken = data.session?.access_token;
	if (!accessToken) throw new Error('sign in first');

	const response = await fetch('/api/company', {
		method: 'POST',
		headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
		body: JSON.stringify(company)
	});
	if (!response.ok) throw new Error((await response.text()).trim() || `founding returned ${response.status}`);
	return (await response.json()) as FoundedCompany;
}

type ClaimedMemberResponse = {
	member: {
		memberID: string;
		companyID?: string;
		role?: unknown;
		name?: string;
		companySlug?: string;
		companyLocale?: string;
		hasJustArrived?: boolean;
	} | null;
};

export async function belongsToACompany(existingSession?: Session | null): Promise<boolean> {
	const session = existingSession !== undefined ? existingSession : (await supabase().auth.getSession()).data.session;
	if (!session?.access_token) return false;
	return companyMembership.of(session.user.id, () => claimCompanyMembership(session.user.id, session.access_token));
}

async function claimCompanyMembership(accountID: string, accessToken: string): Promise<boolean> {
	const response = await fetch('/api/member/me', { headers: { Authorization: `Bearer ${accessToken}` } });
	if (!response.ok) return false;
	const claimed = (await response.json()) as ClaimedMemberResponse;
	if (
		claimed.member &&
		typeof claimed.member.companyID === 'string' &&
		claimed.member.companyID !== '' &&
		isMemberRole(claimed.member.role)
	) {
		signedInMember.remember(accountID, {
			memberID: claimed.member.memberID,
			companyID: claimed.member.companyID,
			role: claimed.member.role,
			name: claimed.member.name ?? '',
			companySlug: claimed.member.companySlug ?? '',
			companyLocale: claimed.member.companyLocale ?? ''
		});
	}
	// Arriving is the moment an invited person becomes somebody the company
	// counts, and the key their messenger knows them by is derived from the
	// directory. The company server hears it here rather than on its next sweep.
	if (claimed.member?.hasJustArrived) await tellTheCompanyServerTheDirectoryChanged();
	return claimed.member !== null;
}
