import type { AttendanceTeamPage } from '$lib/attendance/team-page';
import type { MemberStatusFilter } from './attendance-team-state.svelte';
import { memberStatusOf, type TeamCardStatus } from './team-card-status';

type Team = AttendanceTeamPage['teams'][number];
export type TeamMember = AttendanceTeamPage['members'][number];

export const memberPageSize = 24;
const statusesInListOrder: TeamCardStatus[] = ['working', 'done', 'away', 'notStarted'];

export function expectedTeamMembers(
	teams: Team[],
	counts: Record<TeamCardStatus, number>,
	statusFilter: MemberStatusFilter | ''
): (TeamMember | undefined)[] {
	const expected = statusesInListOrder
		.filter((status) => !statusFilter || memberStatusOf(status) === statusFilter)
		.flatMap((status) => {
			const known = membersOnCards(teams, status);
			return Array.from({ length: counts[status] }, (_, index) => known[index]);
		})
		.slice(0, memberPageSize);
	return withEachPersonOnce(expected);
}

function withEachPersonOnce(members: (TeamMember | undefined)[]): (TeamMember | undefined)[] {
	const listedIDs = new Set<string>();
	return members.map((member) => {
		if (!member || listedIDs.has(member.memberID)) return undefined;
		listedIDs.add(member.memberID);
		return member;
	});
}

function membersOnCards(teams: Team[], status: TeamCardStatus): TeamMember[] {
	const members = teams.flatMap((team) => team.preview[status].map((person) => memberOnCard(person, team.teamKey, status)));
	if (teams.length === 1) return members;
	const recencyOf = (member: TeamMember): string => (status === 'working' || status === 'done' ? member.latestAt ?? '' : '');
	return members.toSorted((first, second) =>
		recencyOf(second).localeCompare(recencyOf(first)) || first.name.localeCompare(second.name)
	);
}

function memberOnCard(person: Team['preview']['working'][number], teamKey: string, status: TeamCardStatus): TeamMember {
	return {
		memberID: person.memberID,
		name: person.name,
		email: person.email,
		teamKey,
		status: memberStatusOf(status),
		latestAt: person.occurredAt,
		location: null
	};
}
