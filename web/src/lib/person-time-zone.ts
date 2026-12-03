export function timeZoneOfPerson(person: { timeZone?: string } | undefined, companyZone: string): string {
	return person?.timeZone || companyZone;
}
