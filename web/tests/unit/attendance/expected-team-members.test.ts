import { describe, expect, test } from 'bun:test';
import { expectedTeamMembers } from '../../../src/routes/attendance/team/expected-team-members';

type Team = Parameters<typeof expectedTeamMembers>[0][number];

const person = (memberID: string) => ({ memberID, name: memberID, email: `${memberID}@example.com`, occurredAt: '2026-10-06T01:00:00.000Z' });

const team = (teamKey: string, working: string[]): Team => ({
	teamKey, name: teamKey, isCallerTeam: false, memberCount: working.length, working: working.length, done: 0, away: 0, needsCheckout: 0, notStarted: 0,
	preview: { working: working.map(person), done: [], away: [], notStarted: [] },
	recordedLocations: [], unknownLocationCount: 0
});

describe('expectedTeamMembers', () => {
	test('leaves a place open for each person the cards do not name', () => {
		const members = expectedTeamMembers([team('product', ['sample-1'])], { working: 2, done: 0, away: 0, notStarted: 0 }, '');
		expect(members.map((member) => member?.memberID)).toEqual(['sample-1', undefined]);
	});

	test('names a person on two team cards once', () => {
		const teams = [team('product', ['sample-1']), team('design', ['sample-1', 'sample-2'])];
		const members = expectedTeamMembers(teams, { working: 3, done: 0, away: 0, notStarted: 0 }, '');
		const named = members.flatMap((member) => (member ? [member.memberID] : []));
		expect(members).toHaveLength(3);
		expect(named.toSorted()).toEqual(['sample-1', 'sample-2']);
	});
});
