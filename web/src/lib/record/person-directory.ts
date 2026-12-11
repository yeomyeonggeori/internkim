import { createTTLFetchMemo } from '$lib/cache/scoped-cache';
import { activeCompanyScope } from '$lib/company/company-settings';
import { everyPageOf } from './every-page';

export type RecordPerson = {
	personID: string;
	name: string;
	email: string;
	isAdmin?: boolean;
	hireDate?: string;
	timeZone?: string;
	employmentStatus?: string;
};

export type RecordDirectory<Person = RecordPerson> = {
	requesterID: string;
	count: number;
	people: Person[];
};

type DirectoryPage<Person> = RecordDirectory<Person> & { nextCursor?: string };

const directoryCacheTTLMs = 60 * 1000;

function cloneDirectory<Person>(directory: RecordDirectory<unknown>): RecordDirectory<Person> {
	return {
		requesterID: directory.requesterID,
		count: directory.count,
		people: [...directory.people] as Person[]
	};
}

async function fetchCompanyDirectory<Person>(): Promise<RecordDirectory<Person>> {
	const pages = await everyPageOf<DirectoryPage<Person>>('person_list', {});
	const people = pages.flatMap((page) => page.people);
	return { requesterID: pages[0].requesterID, count: people.length, people };
}

const directoryMemo = createTTLFetchMemo<RecordDirectory<unknown>>({
	ttlMs: directoryCacheTTLMs,
	maxScopes: 4,
	clone: (directory) => cloneDirectory<unknown>(directory)
});

export function isStillWithTheCompany(person: { employmentStatus?: string }): boolean {
	return person.employmentStatus !== 'departed';
}

export function invalidateCompanyDirectoryCache(): void {
	directoryMemo.invalidate();
}

export async function companyDirectory<Person = RecordPerson>(): Promise<RecordDirectory<Person>> {
	const scope = activeCompanyScope();
	return (await directoryMemo.getOrLoad(scope, () => fetchCompanyDirectory<unknown>())) as RecordDirectory<Person>;
}
