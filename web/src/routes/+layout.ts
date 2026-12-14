import { attendancePreviewEnabled } from '$lib/attendance/attendance-preview';
import { usesWebAuthGate } from '$lib/app-shell';
import { forgetCachedReadsOfAnotherCompany } from '$lib/cached-read.svelte';
import { hasMemberConsented } from '$lib/consent/member-consent';
import { redirect } from '@sveltejs/kit';
import { belongsToACompanyFast } from '$lib/company/found-company';
import { isEmbeddedFrame } from '$lib/embedded';
import { isSupabaseConfigured, supabaseAuthSession, supabaseMember, webAuthSessionFromSupabase } from '$lib/supabase-session';
import { projectURL } from '$lib/supabase';
import { workspaceIdentityKey } from '$lib/workspace-identity';
import { companyPathOf, companySlugOf, isOpenToAnyone, routePathOf, wantsCompanyPrefix } from '$lib/company-path';
import { withReturnPath } from '$lib/return-path';
import { signedOutSession, webAuthSessionFrom, type WebAuthSession } from '$lib/web-auth-session';
import type { LayoutLoad } from './$types';

const isBoard = import.meta.env.VITE_BUILD_TARGET === 'board';

export const prerender = isBoard;
export const ssr = !isBoard;

export function _companyRedirectTarget(pathname: string, search: string, memberCompanySlug: string): string | null {
	if (!memberCompanySlug || isOpenToAnyone(pathname)) return null;
	const pathCompanySlug = companySlugOf(pathname);
	if (wantsCompanyPrefix(pathname) || (pathCompanySlug !== '' && pathCompanySlug !== memberCompanySlug)) {
		return companyPathOf(memberCompanySlug, routePathOf(pathname)) + search;
	}
	return null;
}

export const load: LayoutLoad<{ session: WebAuthSession | null; companyLocale?: string; workspaceScope?: string; hasConsented?: boolean }> = async ({ fetch, url }) => {
	if (attendancePreviewEnabled()) return { session: { authenticated: true, email: 'sample001@example.com', canViewTasks: true, cloudflareLoginURL: '', isUnavailable: false }, companyLocale: 'ko', hasConsented: true };
	if (typeof window === 'undefined' || isEmbeddedFrame()) return { session: null };
	if (isSupabaseConfigured()) {
		const authSession = await supabaseAuthSession();
		const pathname = url.pathname;
		if (!authSession?.user.email) {
			return { session: webAuthSessionFromSupabase(authSession, pathname + url.search) };
		}
		const session = webAuthSessionFromSupabase(authSession, pathname);
		const settlingIn = pathname.startsWith('/start') || pathname.startsWith('/auth/');
		if (
			!settlingIn &&
			!isOpenToAnyone(pathname) &&
			!(await belongsToACompanyFast(authSession, () => {
				void import('$app/navigation').then(({ refreshAll }) => refreshAll());
			}))
		) {
			redirect(307, withReturnPath('/start', pathname + url.search));
		}
		const member = await supabaseMember(authSession);
		forgetCachedReadsOfAnotherCompany(member.companyID);
		const target = _companyRedirectTarget(pathname, url.search, member.companySlug);
		if (target) redirect(307, target);
		const hasConsented = usesWebAuthGate(pathname) ? await hasMemberConsented(authSession.user.id) : undefined;
		return { session, companyLocale: member.companyLocale, workspaceScope: workspaceIdentityKey(session, member, projectURL()), hasConsented };
	}
	const returnPath = url.pathname + url.search;
	try {
		const response = await fetch(withReturnPath('/auth/session', returnPath), { credentials: 'include' });
		if (!response.ok) throw new Error(`session returned ${response.status}`);
		return { session: webAuthSessionFrom(await response.json(), returnPath) };
	} catch {
		return { session: signedOutSession(returnPath, true) };
	}
};
