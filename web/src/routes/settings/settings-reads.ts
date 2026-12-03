import { CachedRead } from '$lib/cached-read.svelte';
import { companyTimeZone } from '$lib/company/company-settings';
import { connectedApps } from '$lib/connected-apps';
import { personalAccessTokens } from '$lib/member/personal-access-tokens';
import { whatTheMessengerNeeds } from '$lib/messenger/messenger-account';
import { haveIConnectedMyMessenger } from '$lib/messenger/messenger-directory';
import { myNotificationSettings } from '$lib/notifications/settings';
import { reachability } from '$lib/notifications/subscribe';
import { isPasskeySupported, listPasskeys } from '$lib/supabase-passkey';
import { isSupabaseConfigured } from '$lib/supabase-session';
import { fetchMyAgentDocument } from './persona-api';
import { visibleSettingsGroups, type SettingsAccess, type SettingsSectionID } from './settings-sections';

export const passkeysRead = new CachedRead(listPasskeys);
export const notificationReachabilityRead = new CachedRead(reachability);
export const notificationSettingsRead = new CachedRead(myNotificationSettings);
export const myAgentDocumentRead = new CachedRead(fetchMyAgentDocument);
export const companyTimeZoneRead = new CachedRead(companyTimeZone);
export const messengerConnectionRead = new CachedRead(haveIConnectedMyMessenger);
export const messengerRequirementRead = new CachedRead(whatTheMessengerNeeds);
export const personalAccessTokensRead = new CachedRead(personalAccessTokens);
export const connectedAppsRead = new CachedRead(connectedApps);

function readsOf(sectionID: SettingsSectionID): CachedRead<unknown>[] {
	switch (sectionID) {
		case 'security':
			return isPasskeySupported() ? [passkeysRead] : [];
		case 'notifications':
			return [notificationReachabilityRead, notificationSettingsRead];
		case 'my-agent':
			return [myAgentDocumentRead, companyTimeZoneRead, messengerConnectionRead, messengerRequirementRead];
		case 'developer':
			return isSupabaseConfigured() ? [personalAccessTokensRead, connectedAppsRead] : [personalAccessTokensRead];
		default:
			return [];
	}
}

type QueuedRead = {
	sectionID: SettingsSectionID;
	cachedRead: CachedRead<unknown>;
};

export type SettingsReadAhead = ((access: SettingsAccess, activeSectionID?: SettingsSectionID | null) => void) & {
	cancel: () => void;
};

const DEFAULT_READ_AHEAD_CONCURRENCY = 2;

export function createSettingsReadAhead(options: { concurrency?: number } = {}): SettingsReadAhead {
	const concurrency = Math.max(1, options.concurrency ?? DEFAULT_READ_AHEAD_CONCURRENCY);
	const queuedSectionIDs = new Set<SettingsSectionID>();
	const queue: QueuedRead[] = [];
	let inFlight = 0;
	let disposed = false;
	let idleHandle: number | null = null;
	let fallbackTimer: ReturnType<typeof setTimeout> | null = null;

	function cancelScheduled(): void {
		if (idleHandle !== null && typeof window !== 'undefined' && 'cancelIdleCallback' in window) {
			window.cancelIdleCallback(idleHandle);
		}
		idleHandle = null;
		if (fallbackTimer !== null) {
			clearTimeout(fallbackTimer);
			fallbackTimer = null;
		}
	}

	function pump(): void {
		if (disposed) return;
		while (inFlight < concurrency && queue.length > 0) {
			const next = queue.shift();
			if (!next) break;
			if (next.cachedRead.value !== undefined) continue;
			inFlight += 1;
			next.cachedRead
				.read()
				.catch((failure: unknown) => {
					console.warn('a settings section could not be read ahead', { sectionID: next.sectionID, failure });
				})
				.finally(() => {
					inFlight -= 1;
					if (!disposed && queue.length > 0) schedulePump();
				});
		}
	}

	function schedulePump(): void {
		if (disposed || queue.length === 0 || inFlight >= concurrency || idleHandle !== null || fallbackTimer !== null) return;
		const run = () => {
			idleHandle = null;
			fallbackTimer = null;
			pump();
		};
		if (typeof window !== 'undefined' && 'requestIdleCallback' in window) {
			idleHandle = window.requestIdleCallback(run, { timeout: 1000 });
		} else {
			fallbackTimer = setTimeout(run, 150);
		}
	}

	const schedule: SettingsReadAhead = Object.assign(
		(access: SettingsAccess, activeSectionID?: SettingsSectionID | null) => {
			if (disposed) return;
			for (const { sections } of visibleSettingsGroups(access)) {
				for (const { id } of sections) {
					if (id === activeSectionID || queuedSectionIDs.has(id)) continue;
					queuedSectionIDs.add(id);
					for (const cachedRead of readsOf(id)) {
						queue.push({ sectionID: id, cachedRead });
					}
				}
			}
			schedulePump();
		},
		{
			cancel: () => {
				disposed = true;
				queue.length = 0;
				cancelScheduled();
			}
		}
	);

	return schedule;
}
