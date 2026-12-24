import { chosenVoice } from '$lib/voice/speech';
import { CachedRead } from '$lib/cached-read.svelte';
import { loadCompanyBaseCurrency } from '$lib/company/base-currency';
import { companyTimeZone } from '$lib/company/company-settings';
import { companyCredits, companyInvoices, creditTopUp } from '$lib/company/credits';
import { companyFileStorage } from '$lib/company/file-storage';
import { loadCompanyProfileImage } from '$lib/company/profile-image';
import { connectedApps } from '$lib/connected-apps';
import { loadCurrencyCatalogue } from '$lib/currency/currency-catalogue';
import { dataRoomCompanySchema } from '$lib/data-room/company';
import { dataRoomRequest } from '$lib/data-room/guest';
import { circleListResultSchema, dataRoomGetResultSchema } from '$lib/data-room/schemas';
import { personalAccessTokens } from '$lib/member/personal-access-tokens';
import { listReports } from '$lib/messenger/message-reports';
import { whatTheMessengerNeeds } from '$lib/messenger/messenger-account';
import { fetchArchivedChannels } from '$lib/messenger/messenger-api';
import { haveIConnectedMyMessenger } from '$lib/messenger/messenger-directory';
import { myNotificationSettings } from '$lib/notifications/settings';
import { reachability } from '$lib/notifications/subscribe';
import { invokeTool } from '$lib/public-api-call';
import { companyDirectory, isStillWithTheCompany, type RecordPerson } from '$lib/record/person-directory';
import { loadOwnProfile } from '$lib/profile/own-profile';
import { isPasskeySupported, listPasskeys } from '$lib/supabase-passkey';
import { isSupabaseConfigured, supabaseMember } from '$lib/supabase-session';
import { fetchAttendanceLeavePolicy, fetchAttendanceWorkPolicy } from '../admin/attendance-settings-api';
import { fetchCompanyHolidays } from '../admin/company-holidays-api';
import { fetchLearnedSkills, fetchLearningSettings } from '../admin/learned-skills-api';
import { fetchLearningSoul, fetchLearningSoulHistory } from '../admin/learning-soul-api';
import { fetchModelRules } from '../admin/model-rules-api';
import { fetchSkillInventory } from '../admin/skills-api';
import { fetchAgentIdentity, fetchMyAgentDocument } from './persona-api';
import { visibleSettingsGroups, type SettingsAccess, type SettingsSectionID } from './settings-sections';

type DirectoryPerson = RecordPerson & { kind?: string };

async function companyPeople(): Promise<DirectoryPerson[]> {
	const directory = await companyDirectory<DirectoryPerson>();
	return directory.people.filter((person) => person.kind === 'human' && isStillWithTheCompany(person));
}

export const ownProfileRead = new CachedRead(loadOwnProfile);
export const passkeysRead = new CachedRead(listPasskeys);
export const notificationReachabilityRead = new CachedRead(reachability);
export const notificationSettingsRead = new CachedRead(myNotificationSettings);
export const speechVoiceRead = new CachedRead(chosenVoice);
export const myAgentDocumentRead = new CachedRead(fetchMyAgentDocument);
export const signedInMemberRead = new CachedRead(() => supabaseMember());
export const companyTimeZoneRead = new CachedRead(companyTimeZone);
export const messengerConnectionRead = new CachedRead(haveIConnectedMyMessenger);
export const messengerRequirementRead = new CachedRead(whatTheMessengerNeeds);
export const personalAccessTokensRead = new CachedRead(personalAccessTokens);
export const connectedAppsRead = new CachedRead(connectedApps);
export const archivedChannelsRead = new CachedRead(fetchArchivedChannels);
export const pendingReportsRead = new CachedRead(() => listReports('pending'));
export const resolvedReportsRead = new CachedRead(() => listReports('resolved'));

export const companyProfileImageRead = new CachedRead(async () => ({ ...(await loadCompanyProfileImage()), readAt: Date.now() }));
export const companyBaseCurrencyRead = new CachedRead(loadCompanyBaseCurrency);
export const currencyCatalogueRead = new CachedRead(loadCurrencyCatalogue);

export const companyPeopleRead = new CachedRead(companyPeople);
export const dataRoomRead = new CachedRead(async () => dataRoomGetResultSchema.parse(await invokeTool('dataroom_get', {})));
export const circlesRead = new CachedRead(async () => circleListResultSchema.parse(await invokeTool('circle_list', {})).circles);
export const dataRoomCompanyRead = new CachedRead(async () =>
	dataRoomCompanySchema.parse(await dataRoomRequest('/api/v1/data-room/company'))
);

export const attendanceWorkPolicyRead = new CachedRead(fetchAttendanceWorkPolicy);
export const attendanceLeavePolicyRead = new CachedRead(fetchAttendanceLeavePolicy);
export const companyHolidaysRead = new CachedRead(fetchCompanyHolidays);

export const agentIdentityRead = new CachedRead(fetchAgentIdentity);
export const learningSoulRead = new CachedRead(fetchLearningSoul);
export const learningSoulHistoryRead = new CachedRead(fetchLearningSoulHistory);
export const learnedSkillsRead = new CachedRead(fetchLearnedSkills);
export const learningSettingsRead = new CachedRead(fetchLearningSettings);
export const modelRulesRead = new CachedRead(fetchModelRules);

export const companyCreditsRead = new CachedRead(companyCredits);
export const companyInvoicesRead = new CachedRead(companyInvoices);
export const companyFileStorageRead = new CachedRead(companyFileStorage);
export const creditTopUpRead = new CachedRead(creditTopUp);

export const hostSetupStatusRead = new CachedRead(async () => (await import('./setup/host-setup-client')).fetchHostSetupStatus());
export const boxesRead = new CachedRead(async () => (await import('./setup/host-setup-client')).fetchBoxes());
export const skillInventoryRead = new CachedRead(fetchSkillInventory);

function readsOf(sectionID: SettingsSectionID, access: SettingsAccess): CachedRead<unknown>[] {
	switch (sectionID) {
		case 'profile':
			return [ownProfileRead];
		case 'security':
			return [
				...(isPasskeySupported() ? [passkeysRead] : []),
				personalAccessTokensRead,
				...(isSupabaseConfigured() ? [connectedAppsRead] : [])
			];
		case 'notifications':
			return [notificationReachabilityRead, notificationSettingsRead];
		case 'messenger':
			return [messengerConnectionRead, messengerRequirementRead, archivedChannelsRead];
		case 'my-agent':
			return [myAgentDocumentRead, signedInMemberRead, companyTimeZoneRead];
		case 'company':
			return [
				companyProfileImageRead,
				companyBaseCurrencyRead,
				currencyCatalogueRead,
				...(isSupabaseConfigured() ? [dataRoomRead, circlesRead, dataRoomCompanyRead] : [])
			];
		case 'members':
			return isSupabaseConfigured() ? [companyPeopleRead, dataRoomRead, circlesRead] : [];
		case 'reports':
			return [pendingReportsRead, resolvedReportsRead];
		case 'attendance':
			return isSupabaseConfigured() ? [attendanceWorkPolicyRead, attendanceLeavePolicyRead, companyHolidaysRead] : [];
		case 'billing':
			return [companyCreditsRead, companyInvoicesRead, companyFileStorageRead];
		case 'agent':
			return [agentIdentityRead, learningSoulRead, learningSoulHistoryRead];
		case 'skills':
			return [learnedSkillsRead, learningSettingsRead, ...(isSupabaseConfigured() ? [skillInventoryRead] : [])];
		case 'data-protection':
			return [modelRulesRead];
		case 'host':
			return access.role === 'admin' ? [hostSetupStatusRead, boxesRead] : [];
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
					for (const cachedRead of readsOf(id, access)) {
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
