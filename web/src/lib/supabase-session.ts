import type { Session, SupabaseClient } from '@supabase/supabase-js';
import { isSupabaseConfigured, supabase } from '$lib/supabase';
import { memberRoleOf, type MemberRole } from '$lib/member-vocabulary';
import type { Locale } from '$lib/i18n/locale';
import { signedOutSession, type WebAuthSession } from '$lib/web-auth-session';
import { forgetSignedInAccount, signedInMember } from '$lib/signed-in-account-memo';
import { runSignOutCleanups } from '$lib/sign-out-cleanup';

export { isSupabaseConfigured };

export async function supabaseAuthSession(): Promise<Session | null> {
	const { data } = await supabase().auth.getSession();
	return data.session;
}

export function webAuthSessionFromSupabase(session: Session | null, returnPath: string): WebAuthSession {
	const email = session?.user.email;
	if (!email) return signedOutSession(returnPath, false);
	return {
		authenticated: true,
		email,
		image: '',
		canViewTasks: true,
		cloudflareLoginURL: '',
		isUnavailable: false
	};
}

export async function supabaseWebAuthSession(returnPath: string): Promise<WebAuthSession> {
	return webAuthSessionFromSupabase(await supabaseAuthSession(), returnPath);
}

export type SignedInMember = {
	memberID: string;
	companyID: string;
	role: MemberRole;
	name: string;
	companySlug: string;
	companyLocale: string;
};

export async function supabaseMember(existingSession?: Session | null): Promise<SignedInMember> {
	const session = existingSession !== undefined ? existingSession : await supabaseAuthSession();
	const accountID = session?.user.id;
	if (!accountID) {
		return { memberID: '', companyID: '', role: 'member', name: '', companySlug: '', companyLocale: '' };
	}
	return signedInMember.of(accountID, async () => {
		const member = await supabase()
			.from('member')
			.select('id, company_id, is_admin, name, company (slug, locale)')
			.eq('user_id', accountID)
			.maybeSingle<{
				id: string;
				company_id: string;
				is_admin: boolean;
				name: string | null;
				company: { slug: string; locale: string } | null;
			}>();
		return {
			memberID: member.data?.id ?? '',
			companyID: member.data?.company_id ?? '',
			role: memberRoleOf(member.data?.is_admin ?? false),
			name: member.data?.name ?? '',
			companySlug: member.data?.company?.slug ?? '',
			companyLocale: member.data?.company?.locale ?? ''
		};
	});
}

export async function supabaseMemberRole(): Promise<MemberRole> {
	return (await supabaseMember()).role;
}

export async function signOutOfSupabase(): Promise<void> {
	const [
		{ forgetCentralBuzzIdentity },
		{ stopBeingReached },
		{ forgetWidgetSupply },
		{ releaseActivityTokens },
		{ clearCachedAttendanceSummaries },
		{ clearCachedWorkStatusRows },
		{ forgetStoredAttendanceToday },
		{ forgetStoredMyCredits },
		{ forgetStoredCalendarRanges },
		{ forgetKeptPictures },
		{ forgetPictureFiles },
		{ clearChannelMessageCache },
		{ clearStoredTaskSnapshot },
		{ forgetLastSeenDirectory }
	] = await Promise.all([
		import('$lib/central-buzz-identity'),
		import('$lib/notifications/subscribe'),
		import('$lib/widget/attendance-widget-supply'),
		import('$lib/widget/attendance-activity-tokens'),
		import('../routes/attendance/attendance-summary-cache'),
		import('../routes/attendance/work-status/work-status-cache'),
		import('$lib/attendance/my-attendance-today-cache'),
		import('$lib/company/my-credits-cache'),
		import('../routes/calendar/embed/calendar-range-cache'),
		import('$lib/stores/person-picture-cache'),
		import('$lib/stores/person-picture-files'),
		import('$lib/components/channel/channel-message-cache'),
		import('../routes/task/task-snapshot-storage'),
		import('../routes/organization/organization-last-seen')
	]);
	forgetCentralBuzzIdentity();
	await runSignOutCleanups();
	await stopBeingReached().catch(() => undefined);
	await forgetWidgetSupply().catch(() => undefined);
	await releaseActivityTokens().catch(() => undefined);
	clearCachedAttendanceSummaries();
	clearCachedWorkStatusRows();
	forgetStoredAttendanceToday();
	forgetStoredMyCredits();
	forgetStoredCalendarRanges();
	forgetKeptPictures();
	await forgetPictureFiles().catch((failure) => console.warn('the pictures kept on this device could not be forgotten', failure));
	clearChannelMessageCache();
	clearStoredTaskSnapshot();
	forgetLastSeenDirectory();
	forgetSignedInAccount(true);
	await supabase().auth.signOut({ scope: 'local' });
}

export type ClaimOutcome =
	| { kind: 'sent' }
	| { kind: 'tooManyLately' }
	| { kind: 'failed' };

export function askToClaim(email: string): Promise<ClaimOutcome> {
	return askForCode('/api/auth/claim', { email: email.trim().toLowerCase() });
}

export function askToStartCompany(email: string, locale: Locale): Promise<ClaimOutcome> {
	return askForCode('/api/auth/signup', { email: email.trim().toLowerCase(), locale });
}

async function askForCode(path: string, body: Record<string, string>): Promise<ClaimOutcome> {
	const response = await fetch(path, {
		method: 'POST',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify(body)
	});
	if (response.status === 429) return { kind: 'tooManyLately' };
	if (!response.ok) return { kind: 'failed' };
	return { kind: 'sent' };
}

export async function verifyClaimCode(email: string, code: string): Promise<void> {
	const { error } = await supabase().auth.verifyOtp({
		email: email.trim().toLowerCase(),
		token: code.trim(),
		type: 'email'
	});
	if (error) throw new Error(error.message);
}

export class WrongPasswordError extends Error {
	constructor(message: string) {
		super(message);
		this.name = 'WrongPasswordError';
	}
}

export async function setSupabasePassword(
	password: string,
	client: SupabaseClient = supabase()
): Promise<void> {
	const { error } = await client.auth.updateUser({ password });
	if (error) throw new Error(error.message);
}

export async function signInWithSupabase(
	email: string,
	password: string,
	client: SupabaseClient = supabase()
): Promise<void> {
	const { error } = await client.auth.signInWithPassword({
		email: email.trim().toLowerCase(),
		password
	});
	if (!error) return;
	if (error.code === 'invalid_credentials') throw new WrongPasswordError(error.message);
	throw new Error(error.message);
}

export async function changeOwnPassword(
	currentPassword: string,
	newPassword: string,
	client: SupabaseClient = supabase()
): Promise<void> {
	const { data } = await client.auth.getSession();
	const email = data.session?.user.email;
	if (!email) throw new Error('no signed-in account to change a password for');

	await signInWithSupabase(email, currentPassword, client);
	await setSupabasePassword(newPassword, client);
}
