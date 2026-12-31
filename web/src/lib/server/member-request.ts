import { error } from '@sveltejs/kit';
import { decodeJwt, errors } from 'jose';
import type { SupabaseClient } from '@supabase/supabase-js';
import { fullPublicAPIPermission, reachesPermission, type PublicAPIPermission } from '$lib/public-api-permission';
import type { RecordSubject } from '$lib/company-event';
import {
	asMember,
	connectedAppPermissionFor,
	controlPlane,
	isPersonalAccessToken,
	planeCredentialsOf,
	sessionForPersonalAccessToken,
	TokenHasExpired,
	TokenOwnerHasLeft,
	type MemberCredentials,
	type PersonalAccessTokenSession,
	type SigningCredentials,
} from './control-plane';
import { theAppAddressOf } from './company-host-redirect';
import type { Environment } from './agent-request';
import { recordCompanyColumns, type RecordCompany } from './public-api/record/company';
import { verifiedAccountToken } from './record-token';

export type CallingMember = {
	accessToken: string;
	caller: SupabaseClient;
	record: SupabaseClient;
	memberID: string;
	companyID: string;
	email: string;
	permission: PublicAPIPermission;
	tokenName: string;
	isConnectedClient: boolean;
	company?: RecordCompany;
	recordChanged: Set<RecordSubject>;
};

export type MemberCall = {
	accessToken: string;
	permission: PublicAPIPermission;
	tokenName: string;
	isConnectedClient: boolean;
	memberID: string | null;
};

type ResolvedMemberCall = MemberCall & {
	resolvedMember: MemberRow | null;
};

async function resolveMemberCall(
	request: Request,
	credentials: SigningCredentials,
): Promise<ResolvedMemberCall> {
	const presented = presentedTokenOf(request);
	if (!isPersonalAccessToken(presented)) {
		return {
			accessToken: presented,
			permission: await permissionOfSession(credentials, presented),
			tokenName: '',
			isConnectedClient: isConnectedAppToken(presented),
			memberID: null,
			resolvedMember: null,
		};
	}

	const session = await sessionOfTokenOrRefusal(credentials, presented);
	if (!session) error(401, 'that key belongs to nobody');
	return {
		accessToken: session.accessToken,
		permission: session.permission,
		tokenName: session.tokenName,
		isConnectedClient: true,
		memberID: session.memberID,
		resolvedMember: session.hasAccount
			? { id: session.memberID, company_id: session.companyID, email: session.email }
			: null,
	};
}

export async function memberAccessTokenOf(
	request: Request,
	credentials: SigningCredentials,
): Promise<MemberCall> {
	const { accessToken, permission, tokenName, isConnectedClient, memberID } = await resolveMemberCall(request, credentials);
	return { accessToken, permission, tokenName, isConnectedClient, memberID };
}

function presentedTokenOf(request: Request): string {
	const authorization = request.headers.get('authorization') ?? '';
	const presented = authorization.startsWith('Bearer ') ? authorization.slice('Bearer '.length) : '';
	if (!presented) error(401, 'sign in first');
	return presented;
}

export async function signedInAccessTokenOf(request: Request, credentials: SigningCredentials): Promise<string> {
	if (isConnectedAppToken(presentedTokenOf(request))) {
		error(403, 'sign in to administer the company; a token granted to another application does not');
	}
	const { accessToken, tokenName } = await memberAccessTokenOf(request, credentials);
	if (tokenName) error(403, 'sign in to administer the company; a personal access token does not');
	return accessToken;
}

type ConnectedApp = { accountID: string; clientID: string };

export function isConnectedAppToken(accessToken: string): boolean {
	return connectedAppOf(accessToken) !== null;
}

function connectedAppOf(accessToken: string): ConnectedApp | null {
	try {
		const { sub, client_id } = decodeJwt(accessToken);
		if (typeof client_id !== 'string' || typeof sub !== 'string') return null;
		return { accountID: sub, clientID: client_id };
	} catch (failure) {
		if (failure instanceof errors.JWTInvalid) return null;
		throw failure;
	}
}

async function permissionOfSession(credentials: SigningCredentials, accessToken: string): Promise<PublicAPIPermission> {
	const app = connectedAppOf(accessToken);
	if (!app) return fullPublicAPIPermission;
	return connectedAppPermissionFor(controlPlane(credentials), app.accountID, app.clientID);
}

export function refuseUnlessTheCallerWrites(member: Pick<CallingMember, 'permission'>): void {
	if (!reachesPermission(member.permission, 'write')) error(403, 'this token may not write');
}

async function sessionOfTokenOrRefusal(
	credentials: SigningCredentials,
	presented: string,
): Promise<PersonalAccessTokenSession | null> {
	try {
		return await sessionForPersonalAccessToken(credentials, presented);
	} catch (refusal) {
		if (refusal instanceof TokenOwnerHasLeft) error(403, refusal.message);
		if (refusal instanceof TokenHasExpired) error(401, refusal.message);
		throw refusal;
	}
}

type MemberRow = {
	id: string;
	company_id: string;
	email: string | null;
	company?: RecordCompany | RecordCompany[] | null;
};

const memberWithCompanyColumns = `id, company_id, email, company (${recordCompanyColumns})`;

function joinedCompanyOf(value: MemberRow['company']): RecordCompany | undefined {
	const row = Array.isArray(value) ? value[0] : value;
	return row && typeof row === 'object' && typeof row.id === 'string' ? row : undefined;
}

async function memberByID(caller: SupabaseClient, memberID: string): Promise<MemberRow | null> {
	const member = await caller
		.from('member')
		.select(memberWithCompanyColumns)
		.eq('id', memberID)
		.maybeSingle<MemberRow>();
	if (member.error) error(500, member.error.message);
	return member.data;
}

export type VerifiedAccount = {
	accountID: string;
	email: string | null;
};

export async function verifiedSignedInAccount(
	credentials: SigningCredentials & MemberCredentials,
	accessToken: string,
	caller: SupabaseClient = asMember(credentials, accessToken),
): Promise<VerifiedAccount> {
	const claims = await verifiedAccountToken(credentials.signingKey, credentials.projectURL, accessToken);
	const accountID = typeof claims?.sub === 'string' && claims.sub ? claims.sub : null;
	if (!accountID) error(401, 'sign in first');
	let email = typeof claims?.email === 'string' && claims.email ? claims.email : null;
	if (typeof claims?.client_id === 'string' && claims.client_id) {
		const { data, error: accountError } = await caller.auth.getUser();
		if (accountError || !data.user || data.user.id !== accountID) error(401, 'sign in first');
		email = data.user.email ?? email;
	}
	return { accountID, email };
}

async function memberOfSignedInAccount(
	caller: SupabaseClient,
	credentials: SigningCredentials & MemberCredentials,
	accessToken: string,
): Promise<MemberRow | null> {
	const { accountID, email: claimEmail } = await verifiedSignedInAccount(credentials, accessToken, caller);
	const member = await caller
		.from('member')
		.select(memberWithCompanyColumns)
		.eq('user_id', accountID)
		.maybeSingle<MemberRow>();
	if (member.error) error(500, member.error.message);
	if (!member.data) return null;
	return { ...member.data, email: member.data.email ?? claimEmail };
}

export async function callingMember(request: Request, environment: Environment): Promise<CallingMember> {
	const plane = planeCredentialsOf(environment);
	if (!plane) error(500, 'the control plane is not configured');

	const { accessToken, permission, tokenName, isConnectedClient, memberID, resolvedMember } = await resolveMemberCall(request, plane);
	const recordChanged = new Set<RecordSubject>();
	const caller = asMember(plane, accessToken, recordChanged);
	const member =
		resolvedMember ??
		(memberID ? await memberByID(caller, memberID) : await memberOfSignedInAccount(caller, plane, accessToken));
	if (!member && memberID) error(403, 'the member this key was issued to is gone');
	if (!member) error(403, `this account belongs to no company yet; start one at ${theAppAddressOf(environment)}/start`);

	const company = joinedCompanyOf(member.company);
	return {
		accessToken,
		caller,
		record: controlPlane(plane),
		memberID: member.id,
		companyID: member.company_id,
		email: member.email ?? '',
		permission,
		tokenName,
		isConnectedClient,
		...(company ? { company } : {}),
		recordChanged
	};
}
