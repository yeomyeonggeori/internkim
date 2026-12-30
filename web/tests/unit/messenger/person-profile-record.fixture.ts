import { mock } from 'bun:test';

let currentScope = { key: 'company-1', generation: 1 };
let organizationReads = 0;
let messengerDirectoryReads = 0;
let invalidations = 0;
let currentJobTitle = '팀원';
const resetListeners = new Set<() => void>();

mock.module('$lib/supabase', () => ({
	isSupabaseConfigured: () => true
}));

mock.module('$lib/messenger/cache-scope', () => ({
	messengerCacheScope: async () => currentScope,
	requireCurrentMessengerScope: async (scope: { key: string; generation: number }) => {
		if (scope.key !== currentScope.key || scope.generation !== currentScope.generation) {
			throw new Error('the messenger account changed');
		}
	},
	onMessengerCacheReset: (listener: () => void) => {
		resetListeners.add(listener);
		return () => {
			resetListeners.delete(listener);
		};
	}
}));

mock.module('$lib/record/person-directory', () => ({
	invalidateCompanyDirectoryCache: () => {
		invalidations += 1;
	}
}));

let cachedMessenger: { memberOfExternal: Map<string, string> } | undefined;

mock.module('$lib/messenger/messenger-directory', () => ({
	cachedMessengerDirectory: () => cachedMessenger,
	fetchMessengerDirectory: async () => {
		if (!cachedMessenger) {
			messengerDirectoryReads += 1;
			cachedMessenger = { memberOfExternal: new Map([['ext-1', 'member-1']]) };
		}
		return cachedMessenger;
	},
	refreshMessengerDirectory: async () => {
		messengerDirectoryReads += 1;
		cachedMessenger = { memberOfExternal: new Map([['ext-1', 'member-1']]) };
		return cachedMessenger;
	}
}));

mock.module('$lib/organization/supabase-directory', () => ({
	supabaseOrganizationDirectory: async () => {
		organizationReads += 1;
		return {
			records: [
				{
					memberID: 'member-1',
					email: 'sample@example.com',
					handle: 'sample',
					name: '이샘플',
					role: 'member',
					jobTitle: currentJobTitle,
					groupID: 'team-1'
				}
			],
			availableGroups: [{ id: 'team-1', name: '샘플팀' }]
		};
	}
}));

const {
	onPersonProfilesUpdated,
	prefetchPersonProfiles,
	refreshPersonProfiles,
	rememberedPersonProfile
} = await import('../../../src/lib/messenger/person-profile-record');

let updateNotifications = 0;
const stopNotifications = onPersonProfilesUpdated(() => {
	updateNotifications += 1;
});

const beforePrefetch = rememberedPersonProfile({ externalID: 'ext-1', name: '이샘플' });

await prefetchPersonProfiles();
const byExternalAfterPrefetch = rememberedPersonProfile({ externalID: 'ext-1', name: '이샘플' })?.record.jobTitle;
const byMemberAfterPrefetch = rememberedPersonProfile({ externalID: 'ext-other', memberID: 'member-1', name: '이샘플' })?.record.jobTitle;

currentJobTitle = '리드';
await refreshPersonProfiles();
const afterRefresh = rememberedPersonProfile({ externalID: 'ext-1', name: '이샘플' })?.record.jobTitle;

stopNotifications();
currentScope = { key: 'company-2', generation: 2 };
cachedMessenger = undefined;
for (const reset of resetListeners) reset();
const afterReset = rememberedPersonProfile({ externalID: 'ext-1', name: '이샘플' });

console.log(
	JSON.stringify({
		beforePrefetch: beforePrefetch ?? null,
		byExternalAfterPrefetch,
		byMemberAfterPrefetch,
		afterRefresh,
		afterReset: afterReset ?? null,
		organizationReads,
		messengerDirectoryReads,
		invalidations,
		updateNotifications
	})
);
