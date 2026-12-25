import { memberRoleOf, type MemberRole } from '$lib/member-vocabulary';
import { displayPersonName } from '$lib/person-name.svelte';
import type { RecordPerson } from '$lib/record/person-directory';

export type CompanyMember = {
	id: string;
	name: string;
	email: string;
	hireDate: string;
	role: MemberRole;
};

export type MemberDialog = 'circles' | 'messages' | 'password' | 'removal';

export function companyMemberOf(person: RecordPerson): CompanyMember {
	return {
		id: person.personID,
		name: person.name,
		email: person.email,
		hireDate: person.hireDate ?? '',
		role: memberRoleOf(person.isAdmin === true)
	};
}

export function memberLabel(member: { name: string; email: string }): string {
	return displayPersonName(member.name) || member.email;
}

export function hireDayOf(member: CompanyMember, locale: string): string {
	if (member.hireDate === '') return '-';
	const hiredAt = new Date(`${member.hireDate}T00:00:00`);
	if (Number.isNaN(hiredAt.getTime())) return member.hireDate;
	return new Intl.DateTimeFormat(locale, { dateStyle: 'medium' }).format(hiredAt);
}
