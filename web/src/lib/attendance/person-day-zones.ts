import { timeZoneOfPerson } from '$lib/person-time-zone';
import { companyDirectory, companySettings, type RecordPerson } from './attendance-record';

export type PersonDayZones = (memberID: string | undefined) => string;

export function personDayZonesOf(people: RecordPerson[], companyZone: string): PersonDayZones {
	const zones = new Map(people.map((person) => [person.personID, timeZoneOfPerson(person, companyZone)]));
	return (memberID) => (memberID ? zones.get(memberID) : undefined) ?? companyZone;
}

export async function personDayZones(): Promise<PersonDayZones> {
	const [settings, directory] = await Promise.all([companySettings(), companyDirectory()]);
	return personDayZonesOf(directory.people, settings.timeZone);
}
