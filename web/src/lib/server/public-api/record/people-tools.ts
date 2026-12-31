import type { z } from 'zod';
import type { personAdministratorUpdateInputSchema, personInviteInputSchema, personListInputSchema, personUpdateInputSchema } from '../catalog/people';
import { WriteNotReadBack } from './tasks';
import {
	addMember,
	AddressBelongsToAnotherCompany,
	AlreadyAMember,
	inviteMember,
	settleSignInOfMember,
	type Invitation
} from '$lib/server/control-plane';
import { removeMemberAsAdministrator, resetPasswordAsAdministrator } from '$lib/server/member-administration';
import { personName } from '$lib/person-name';
import { reachesPermission } from '$lib/public-api-permission';
import {
	WorkspaceEmploymentStatus,
	type DirectoryPerson,
	type PersonInviteResult,
	type PersonListResult,
	type PersonPasswordResetResult,
	type PersonWithdrawResult
} from '../catalog/people';
import type { RecordContext, ToolBearer } from './company';
import {
	handleOf,
	mentionOf,
	personOfCompanyByID,
	personOfHint,
	peopleWhoLeft,
	type RecordPerson
} from './people';
import { ascendingPositions, pageOf } from './list-page';
import { descendantsOfTeam, teamOfHint, teamsOfCompany, type RecordTeam } from './teams';
import { InputRefused, AccessRefused, RecordAlreadyHolds, refusalOfPostgresError } from '../refusal';

export type PersonUpdateInput = z.infer<typeof personUpdateInputSchema>;

export type PersonAdministratorUpdateInput = z.infer<typeof personAdministratorUpdateInputSchema>;

export type PersonInviteInput = z.infer<typeof personInviteInputSchema>;

export type PersonUpdateHomes = {
	account: Record<string, string | boolean>;
	organization: Record<string, string>;
};

export function homesOfPersonUpdate(
	input: PersonUpdateInput,
	resolved: { teamID?: string; supervisorID?: string }
): PersonUpdateHomes {
	const account: Record<string, string | boolean> = {};
	if (input.name !== undefined) account.name = input.name;
	if (input.kind !== undefined) account.kind = input.kind;

	const organization: Record<string, string> = {};
	if (input.jobTitle !== undefined) organization.jobTitle = input.jobTitle;
	if (resolved.teamID !== undefined) organization.groupID = resolved.teamID;
	if (resolved.supervisorID !== undefined) organization.supervisorID = resolved.supervisorID;
	if (input.phoneNumber !== undefined) organization.phoneNumber = input.phoneNumber;
	if (input.hireDate !== undefined) organization.hireDate = input.hireDate;
	if (input.departureDate !== undefined) organization.departureDate = input.departureDate;
	if (input.employmentStatus !== undefined) organization.employmentStatus = input.employmentStatus;

	return { account, organization };
}

export function answeredPerson(
	person: RecordPerson,
	people: RecordPerson[],
	teams: RecordTeam[],
	locale: RecordContext['locale']
): DirectoryPerson {
	const displayName = personName(person.name, locale);
	const mention = mentionOf(displayName);
	const handle = handleOf(person.email);
	const team = teams.find((candidate) => candidate.teamID === person.teamID);
	const supervisor = people.find((candidate) => candidate.personID === person.supervisorID);
	return {
		personID: person.personID,
		name: displayName,
		email: person.email,
		isAdmin: person.isAdmin,
		kind: person.kind,
		employmentStatus: person.employmentStatus,
		...(mention ? { mention } : {}),
		...(handle ? { handle } : {}),
		...(person.jobTitle ? { jobTitle: person.jobTitle } : {}),
		...(person.teamID ? { teamID: person.teamID } : {}),
		...(team ? { teamName: team.name } : {}),
		...(person.supervisorID ? { supervisorID: person.supervisorID } : {}),
		...(supervisor ? { supervisorName: personName(supervisor.name, locale) } : {}),
		...(person.phoneNumber ? { phoneNumber: person.phoneNumber } : {}),
		...(person.hireDate ? { hireDate: person.hireDate } : {}),
		...(person.departureDate ? { departureDate: person.departureDate } : {}),
		...(person.timeZone ? { timeZone: person.timeZone } : {})
	};
}

export type PersonListInput = z.infer<typeof personListInputSchema>;

const peopleByName = {
	positionOf: (person: RecordPerson) => [person.name, person.personID],
	compare: ascendingPositions
};

export async function personList(context: RecordContext, input: PersonListInput = {}): Promise<PersonListResult> {
	const teams = context.teams ?? (await teamsOfCompany(context.caller));
	const matching = context.people
		.filter(personMatchesSearch(input.searchText ?? ''))
		.filter(personInTeams(teamIDsOfListHint(teams, input.teamHint)));
	const { items, totalCount, nextCursor } = pageOf('person_list', matching, peopleByName, input);
	return {
		requesterID: context.requesterID,
		isRequesterOnMessenger: context.people.some((person) => person.personID === context.requesterID && person.hasMessengerAccount),
		count: items.length,
		totalCount,
		people: items.map((person) => answeredPerson(person, context.people, teams, context.locale)),
		...(nextCursor ? { nextCursor } : {})
	};
}

function personMatchesSearch(searchText: string): (person: RecordPerson) => boolean {
	const search = searchText.trim().toLowerCase();
	if (!search) return () => true;
	return (person) => person.name.toLowerCase().includes(search) || person.email.toLowerCase().includes(search);
}

function teamIDsOfListHint(teams: RecordTeam[], teamHint: string | undefined): Set<string> | undefined {
	if (teamHint === undefined) return undefined;
	return descendantsOfTeam(teams, teamOfHint(teams, teamHint).teamID);
}

function personInTeams(teamIDs: Set<string> | undefined): (person: RecordPerson) => boolean {
	if (!teamIDs) return () => true;
	return (person) => teamIDs.has(person.teamID);
}

function bringsAnAdministratorBack(person: RecordPerson, input: PersonUpdateInput): boolean {
	const isBroughtBack =
		input.employmentStatus === WorkspaceEmploymentStatus.Active && person.employmentStatus !== WorkspaceEmploymentStatus.Active;
	return isBroughtBack && person.isAdmin;
}

function refuseUnlessTheCallerBringsAdministratorsBack(bearer: ToolBearer | undefined): void {
	if (bearer?.isAgentSession) {
		throw new AccessRefused('they administered the company and would again, so the requester invites them in the app', 'administrator_brought_back_in_the_app');
	}
	if (bearer && reachesPermission(bearer.permission, 'delete')) return;
	throw new AccessRefused('they administered the company and would again, which takes a token that may delete', 'administrator_needs_delete');
}

export async function personUpdate(
	context: RecordContext,
	input: PersonUpdateInput,
	bearer?: ToolBearer
): Promise<DirectoryPerson> {
	if (!input.personHint?.trim()) throw new InputRefused('a directory change names the person it changes');

	const person = personOfHint(context.people, input.personHint);
	if (bringsAnAdministratorBack(person, input)) {
		refuseUnlessTheRequesterAdministers(context, 'brings an administrator back');
		refuseUnlessTheCallerBringsAdministratorsBack(bearer);
	}
	const teams = context.teams ?? (await teamsOfCompany(context.caller));
	const homes = homesOfPersonUpdate(input, {
		teamID: input.teamHint === undefined ? undefined : teamIDOfHint(teams, input.teamHint),
		supervisorID:
			input.supervisorHint === undefined
				? undefined
				: supervisorIDOfHint(context.people, input.supervisorHint)
	});
	if (Object.keys(homes.account).length + Object.keys(homes.organization).length === 0) {
		throw new InputRefused('a directory change names at least one field to change');
	}

	const { error } = await context.caller.rpc('person_set', {
		target_member: person.personID,
		account_changes: homes.account,
		organization_changes: homes.organization
	});
	if (error) throw refusalOfPostgresError(error);
	if (input.employmentStatus !== undefined) await settleSignInOfMember(context.accountDirectory, person.personID);

	return answeredPerson(await personWrittenBack(context, person.personID), context.people, teams, context.locale);
}

export async function personAdministratorUpdate(
	context: RecordContext,
	{ personHint, isAdmin }: PersonAdministratorUpdateInput
): Promise<DirectoryPerson> {
	refuseUnlessTheRequesterAdministers(context, 'changes who administers the company');
	const person = personOfHint(context.people, personHint);
	const { error } = await context.caller.rpc('person_set', {
		target_member: person.personID,
		account_changes: { isAdmin },
		organization_changes: {}
	});
	if (error) throw refusalOfPostgresError(error);
	const teams = context.teams ?? (await teamsOfCompany(context.caller));
	return answeredPerson(await personWrittenBack(context, person.personID), context.people, teams, context.locale);
}

async function invitationOf(context: RecordContext, personID: string): Promise<Invitation> {
	try {
		return await inviteMember(context.accountDirectory, personID);
	} catch (refusal) {
		if (refusal instanceof AddressBelongsToAnotherCompany) {
			throw new RecordAlreadyHolds('that address signs in to an account another member holds', 'person_address_taken');
		}
		throw refusal;
	}
}

async function personAddedAt(context: RecordContext, email: string, name: string): Promise<string> {
	try {
		return await addMember(context.accountDirectory, context.companyID, email, { name });
	} catch (refusal) {
		if (refusal instanceof AddressBelongsToAnotherCompany) {
			throw new RecordAlreadyHolds('that address belongs to another company', 'person_address_taken');
		}
		if (refusal instanceof AlreadyAMember) {
			throw new RecordAlreadyHolds('that person is already a member of this company', 'person_already_member');
		}
		throw refusal;
	}
}

export async function personInvite(
	context: RecordContext,
	input: PersonInviteInput,
	bearer?: ToolBearer
): Promise<PersonInviteResult> {
	const email = (input.email ?? '').trim().toLowerCase();
	if (!email.includes('@')) throw new InputRefused('an invitation names the address they sign in with');
	const name = (input.name ?? '').trim();
	if (!name) throw new InputRefused('an invitation names the person it invites');
	refuseUnlessTheRequesterAdministers(context, 'invites people');

	const personID = await personAddedAt(context, email, name);
	if ((await personWrittenBack(context, personID)).isAdmin) refuseUnlessTheCallerBringsAdministratorsBack(bearer);
	const invitation = await invitationOf(context, personID);
	await writeTheOrganizationHomeOfANewPerson(context, personID, input);

	const written = await personWrittenBack(context, personID);
	return {
		personID,
		email: written.email || email,
		name: written.name || name,
		employmentStatus: written.employmentStatus,
		temporaryPassword: invitation.temporaryPassword
	};
}

async function writeTheOrganizationHomeOfANewPerson(
	context: RecordContext,
	personID: string,
	input: PersonInviteInput
): Promise<void> {
	const teams = input.teamHint === undefined ? [] : await teamsOfCompany(context.caller);
	const organization = homesOfPersonUpdate(
		{ personHint: personID, jobTitle: input.jobTitle },
		{ teamID: input.teamHint === undefined ? undefined : teamIDOfHint(teams, input.teamHint) }
	).organization;
	if (Object.keys(organization).length === 0) return;

	const { error } = await context.caller.rpc('person_set', {
		target_member: personID,
		account_changes: {},
		organization_changes: organization
	});
	if (error) throw refusalOfPostgresError(error);
}

export async function personToRemove(
	context: RecordContext,
	input: { personHint?: string; purge?: boolean }
): Promise<RecordPerson> {
	const candidates = input.purge === true ? [...context.people, ...(await peopleWhoLeft(context.caller))] : context.people;
	return personOfHint(candidates, input.personHint ?? '');
}

export async function personWithdraw(
	context: RecordContext,
	input: { personHint?: string; purge?: boolean }
): Promise<PersonWithdrawResult> {
	const person = await personToRemove(context, input);
	const { wasRemoved } = await removeMemberAsAdministrator(context.caller, context.accountDirectory, person.personID, {
		purge: input.purge === true
	});
	return { personID: person.personID, name: personName(person.name, context.locale), email: person.email, isDeleted: wasRemoved };
}

export async function personPasswordReset(
	context: RecordContext,
	input: { personHint?: string }
): Promise<PersonPasswordResetResult> {
	const person = personOfHint(context.people, input.personHint ?? '');
	const invitation = await resetPasswordAsAdministrator(context.caller, context.accountDirectory, person.personID);
	return {
		personID: person.personID,
		email: invitation.email,
		name: personName(person.name, context.locale),
		temporaryPassword: invitation.temporaryPassword
	};
}

export function refuseUnlessTheRequesterAdministers(context: RecordContext, doing: string): void {
	const requester = context.people.find((person) => person.personID === context.requesterID);
	if (requester?.isAdmin) return;
	throw new AccessRefused(`only an administrator ${doing}`, 'administrator_only');
}

function teamIDOfHint(teams: RecordTeam[], hint: string): string {
	const asked = hint.trim();
	if (asked === '') return '';
	return teamOfHint(teams, asked).teamID;
}

function supervisorIDOfHint(people: RecordPerson[], hint: string): string {
	const asked = hint.trim();
	if (asked === '') return '';
	return personOfHint(people, asked, 'supervisor').personID;
}

async function personWrittenBack(context: RecordContext, personID: string): Promise<RecordPerson> {
	const written = await personOfCompanyByID(context.caller, personID);
	if (!written) throw new WriteNotReadBack('person');
	return written;
}
