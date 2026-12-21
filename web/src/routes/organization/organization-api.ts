import { userFacingFailure } from '$lib/user-facing-failure';
import type { OrgGroup, OrgProfileUpdate, UserRecord, UsersResponse } from '../../lib/organization/types';
import { companyDirectory, type RecordPerson } from '$lib/record/person-directory';
import {
	deleteSupabaseTeam,
	saveOwnSupabaseProfile,
	saveSupabaseMemberProfiles,
	saveSupabaseTeams,
	supabaseOrganizationDirectory
} from '$lib/organization/supabase-directory';

type DirectoryPerson = RecordPerson & { kind?: string; jobTitle?: string; phoneNumber?: string };

export async function fetchOrganizationDirectory(): Promise<UsersResponse> {
	return supabaseOrganizationDirectory();
}

export async function fetchOrganizationPeople(): Promise<UserRecord[]> {
	const directory = await companyDirectory<DirectoryPerson>();
	return directory.people
		.filter((person) => person.kind === 'human')
		.map(({ personID, name, email, jobTitle, phoneNumber, hireDate }) => ({ memberID: personID, handle: '', name, email, jobTitle, phoneNumber, hireDate }));
}

export async function saveOrganizationProfiles(profiles: OrgProfileUpdate[]): Promise<UsersResponse> {
	return saveSupabaseMemberProfiles(
		profiles.map((profile) => ({
			memberID: profile.memberID,
			jobTitle: profile.jobTitle,
			groupID: profile.groupID ?? '',
			hireDate: profile.hireDate ?? '',
			phoneNumber: profile.phoneNumber ?? '',
			supervisorID: profile.supervisorID ?? ''
		}))
	);
}

export async function saveOrganizationGroups(groups: OrgGroup[]): Promise<UsersResponse> {
	return saveSupabaseTeams(groups);
}

export async function deleteOrganizationGroup(groupID: string): Promise<UsersResponse> {
	return deleteSupabaseTeam(groupID);
}

export function organizationApiErrorMessage(error: unknown, fallbackMessage: string): string {
	return userFacingFailure('organization request failed', error, { failed: fallbackMessage });
}

export type OwnOrganizationProfile = {
	phoneNumber: string;
	hireDate: string;
};

export async function saveOwnOrganizationProfile(
	memberID: string,
	profile: OwnOrganizationProfile
): Promise<OwnOrganizationProfile> {
	return saveOwnSupabaseProfile(memberID, profile.phoneNumber, profile.hireDate);
}
