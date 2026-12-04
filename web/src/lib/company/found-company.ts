import type { Session } from '@supabase/supabase-js';
import { isMemberRole } from '$lib/member-vocabulary';
import { supabase } from '$lib/supabase';
import { tellTheCompanyServerTheDirectoryChanged } from '$lib/organization/invite-member';
import { registerSignOutCleanup } from '$lib/sign-out-cleanup';
import {
	companyMembership,
	forgetPersistedMember,
	forgetSignedInAccount,
	rememberedPersistedMember,
	rememberPersistedMember,
	signedInMember
} from '$lib/signed-in-account-memo';
import type { SignedInMember } from '$lib/supabase-session';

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

const revalidatedAccounts = new Set<string>();
registerSignOutCleanup(() => revalidatedAccounts.clear());

export async function belongsToACompany(existingSession?: Session | null): Promise<boolean> {
	const session = existingSession !== undefined ? existingSession : (await supabase().auth.getSession()).data.session;
	if (!session?.access_token) return false;
	return companyMembership.of(session.user.id, () => claimCompanyMembership(session.user.id, session.access_token));
}

export async function belongsToACompanyFast(
	existingSession: Session,
	onMembershipChanged?: () => void
): Promise<boolean> {
	const accountID = existingSession.user.id;
	const accessToken = existingSession.access_token;
	if (!accountID || !accessToken) return false;
	const persisted = rememberedPersistedMember(accountID);
	if (!persisted) return belongsToACompany(existingSession);

	signedInMember.remember(accountID, persisted);
	companyMembership.remember(accountID, true);
	if (!revalidatedAccounts.has(accountID)) {
		revalidatedAccounts.add(accountID);
		void claimCompanyMembership(accountID, accessToken).then(
			(stillBelongs) => {
				if (!stillBelongs) {
					revalidatedAccounts.delete(accountID);
					forgetSignedInAccount(true);
					onMembershipChanged?.();
					return;
				}
				const latest = rememberedPersistedMember(accountID);
				if (
					latest &&
					(latest.memberID !== persisted.memberID ||
						latest.companyID !== persisted.companyID ||
						latest.role !== persisted.role ||
						latest.companySlug !== persisted.companySlug ||
						latest.companyLocale !== persisted.companyLocale)
				) {
					onMembershipChanged?.();
				}
			},
			() => {
				revalidatedAccounts.delete(accountID);
			}
		);
	}
	return true;
}

async function claimCompanyMembership(accountID: string, accessToken: string): Promise<boolean> {
	const response = await fetch('/api/member/me', { headers: { Authorization: `Bearer ${accessToken}` } });
	if (!response.ok) {
		if (response.status === 401 || response.status === 403) forgetPersistedMember(accountID);
		return false;
	}
	const claimed = (await response.json()) as ClaimedMemberResponse;
	if (
		claimed.member &&
		typeof claimed.member.companyID === 'string' &&
		claimed.member.companyID !== '' &&
		isMemberRole(claimed.member.role)
	) {
		const member: SignedInMember = {
			memberID: claimed.member.memberID,
			companyID: claimed.member.companyID,
			role: claimed.member.role,
			name: claimed.member.name ?? '',
			companySlug: claimed.member.companySlug ?? '',
			companyLocale: claimed.member.companyLocale ?? ''
		};
		signedInMember.remember(accountID, member);
		rememberPersistedMember(accountID, member);
	} else if (claimed.member === null) {
		forgetPersistedMember(accountID);
	}
	// Arriving is the moment an invited person becomes somebody the company
	// counts, and the key their messenger knows them by is derived from the
	// directory. The company server hears it here rather than on its next sweep.
	if (claimed.member?.hasJustArrived) await tellTheCompanyServerTheDirectoryChanged();
	return claimed.member !== null;
}
