import type { CompanyEvent } from '$lib/company-event';
import { onCompanyEvent } from '$lib/host-bridge';
import { isSupabaseConfigured } from '$lib/supabase';
import { mailChangedEventKind } from './mail-changed-signal';
import { mailSafetyRefreshMilliseconds } from './mail-refresh-timing';

export type MailChangeFollower = {
	onChange: () => void;
	onReturn: () => void;
};

export type CompanyEventSource = (listener: (event: CompanyEvent) => void) => () => void;

export function followMailChanges(follower: MailChangeFollower, hearCompanyEvents: CompanyEventSource = hearTheCompanyApp): () => void {
	const stopHearing = hearCompanyEvents((event) => {
		if (event.kind === mailChangedEventKind) follower.onChange();
	});
	const safetyTimer = setInterval(() => {
		if (!isDocumentHidden()) follower.onChange();
	}, mailSafetyRefreshMilliseconds);
	const onVisibilityChange = () => {
		if (!isDocumentHidden()) follower.onReturn();
	};
	if (typeof window !== 'undefined') window.addEventListener('focus', follower.onReturn);
	if (typeof document !== 'undefined') document.addEventListener('visibilitychange', onVisibilityChange);
	return () => {
		stopHearing();
		clearInterval(safetyTimer);
		if (typeof window !== 'undefined') window.removeEventListener('focus', follower.onReturn);
		if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', onVisibilityChange);
	};
}

function hearTheCompanyApp(listener: (event: CompanyEvent) => void): () => void {
	if (!isSupabaseConfigured()) return () => {};
	return onCompanyEvent(listener);
}

function isDocumentHidden() {
	return typeof document !== 'undefined' && document.visibilityState === 'hidden';
}
