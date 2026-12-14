import type { MessengerDirectory } from '$lib/messenger/messenger-directory';

const storagePrefix = 'personPicture.';
const peopleStorageKey = `${storagePrefix}people`;
const agentStorageKey = `${storagePrefix}agent`;

export type KnownPeople = Pick<MessengerDirectory, 'memberOfEmail' | 'memberOfExternal' | 'pictureOfMember'>;

export function readKeptPeople(scope: string): KnownPeople | null {
	const stored = readStored(peopleStorageKey, scope);
	if (typeof stored !== 'object' || stored === null) return null;
	if (!('memberOfEmail' in stored) || !Array.isArray(stored.memberOfEmail)) return null;
	if (!('memberOfExternal' in stored) || !Array.isArray(stored.memberOfExternal)) return null;
	if (!('pictureOfMember' in stored) || !Array.isArray(stored.pictureOfMember)) return null;
	return {
		memberOfEmail: new Map<string, string>(stored.memberOfEmail),
		memberOfExternal: new Map<string, string>(stored.memberOfExternal),
		pictureOfMember: new Map<string, string>(stored.pictureOfMember)
	};
}

export function writeKeptPeople(people: KnownPeople, scope: string): void {
	writeStored(peopleStorageKey, scope, {
		memberOfEmail: [...people.memberOfEmail],
		memberOfExternal: [...people.memberOfExternal],
		pictureOfMember: [...people.pictureOfMember]
	});
}

export function readKeptAgent(scope: string): string {
	const stored = readStored(agentStorageKey, scope);
	return typeof stored === 'string' ? stored : '';
}

export function writeKeptAgent(externalID: string, scope: string): void {
	writeStored(agentStorageKey, scope, externalID);
}

export function forgetKeptPictures(): void {
	if (typeof window === 'undefined') return;
	try {
		const { localStorage } = window;
		const keys = Array.from({ length: localStorage.length }, (_, index) => localStorage.key(index) ?? '');
		for (const key of keys.filter((stored) => stored.startsWith(storagePrefix))) localStorage.removeItem(key);
	} catch {
		return;
	}
}

function readStored(key: string, scope: string): unknown {
	if (!scope || typeof window === 'undefined') return null;
	try {
		const raw = window.localStorage.getItem(`${key}:${scope}`);
		const parsed: unknown = raw ? JSON.parse(raw) : null;
		return parsed;
	} catch {
		return null;
	}
}

function writeStored(key: string, scope: string, value: unknown): void {
	if (!scope || typeof window === 'undefined') return;
	try {
		window.localStorage.setItem(`${key}:${scope}`, JSON.stringify(value));
	} catch {
		return;
	}
}
