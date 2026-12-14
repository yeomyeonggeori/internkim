import { agentPicture } from '$lib/agent-picture';
import { adoptRememberedMessengerScope, messengerCacheKey, onMessengerCacheReset } from '$lib/messenger/cache-scope';
import { fetchMessengerAccounts } from '$lib/messenger/messenger-accounts';
import { fetchMessengerDirectory, forgetMessengerDirectory } from '$lib/messenger/messenger-directory';
import { canonicalPersonSeed, createAvatarIdentityIndex, type AvatarIdentityIndex } from '$lib/person-avatar-seed';
import { isSupabaseConfigured } from '$lib/supabase';
import { signedPathsForReading } from '$lib/transfer/company-transfer';
import { readKeptAgent, readKeptPeople, writeKeptAgent, writeKeptPeople, type KnownPeople } from './person-picture-cache';
import { keepPictureFile, keptPictureFiles } from './person-picture-files';

export type PersonIdentity = { memberID?: string; email?: string; externalID?: string };

const readAgainAfterMilliseconds = 15_000;

class PersonPictureStore {
	private people = $state<KnownPeople | null>(null);
	private identityIndex = $state<AvatarIdentityIndex | null>(null);
	private agentExternalID = $state('');
	private shownOfPath = $state<Map<string, string>>(new Map());
	private isSettled = $state(false);
	private generation = $state(0);
	private startedGeneration = -1;

	constructor() {
		onMessengerCacheReset(() => {
			this.know(null);
			this.agentExternalID = '';
			this.shownOfPath = new Map();
			this.isSettled = false;
			this.generation += 1;
		});
	}

	pictureOf(person: PersonIdentity): string {
		if (this.isTheAgent(person)) return agentPicture;
		return this.shownOfPath.get(this.pathOf(person)) ?? '';
	}

	isAwaited(person: PersonIdentity): boolean {
		if (this.isSettled || this.isTheAgent(person)) return false;
		return this.people === null || (this.pathOf(person) !== '' && this.pictureOf(person) === '');
	}

	seedOf(person: PersonIdentity): string {
		return canonicalPersonSeed(person, this.identityIndex);
	}

	start(): void {
		const generation = this.generation;
		if (this.startedGeneration === generation) return;
		this.startedGeneration = generation;
		void this.readEverything(generation);
	}

	async readAgain(): Promise<void> {
		forgetMessengerDirectory();
		await this.readPeople(this.generation);
	}

	private async readEverything(generation: number): Promise<void> {
		if (!isSupabaseConfigured()) {
			this.isSettled = true;
			return;
		}
		await this.restore(generation).catch((failure) =>
			console.warn('the pictures kept on this device could not be read back', failure)
		);
		await Promise.all([
			this.untilRead(generation, () => this.readPeople(generation)),
			this.untilRead(generation, () => this.readAgent(generation))
		]);
	}

	private async untilRead(generation: number, read: () => Promise<void>): Promise<void> {
		while (generation === this.generation) {
			try {
				return await read();
			} catch (failure) {
				console.warn('the pictures of people are read again shortly', failure);
			}
			if (generation === this.generation) this.isSettled = true;
			await new Promise((resolve) => setTimeout(resolve, readAgainAfterMilliseconds));
		}
	}

	private async restore(generation: number): Promise<void> {
		const scope = messengerCacheKey() || (await adoptRememberedMessengerScope())?.key || '';
		const people = readKeptPeople(scope);
		const shown = await keptPictureFiles([...(people?.pictureOfMember.values() ?? [])]);
		if (generation !== this.generation) return;
		this.agentExternalID = readKeptAgent(scope);
		this.shownOfPath = shown;
		this.know(people);
	}

	private async readPeople(generation: number): Promise<void> {
		const people = await fetchMessengerDirectory();
		if (generation !== this.generation) return;
		this.know(people);
		writeKeptPeople(people, messengerCacheKey());
		await this.showPictures(generation, [...people.pictureOfMember.values()]);
		if (generation === this.generation) this.isSettled = true;
	}

	private async readAgent(generation: number): Promise<void> {
		const { agentExternalID } = await fetchMessengerAccounts();
		if (generation !== this.generation) return;
		this.agentExternalID = agentExternalID;
		writeKeptAgent(agentExternalID, messengerCacheKey());
	}

	private know(people: KnownPeople | null): void {
		this.people = people;
		this.identityIndex = createAvatarIdentityIndex(people);
	}

	private async showPictures(generation: number, paths: string[]): Promise<void> {
		const unshown = paths.filter((path) => !this.shownOfPath.has(path));
		if (unshown.length === 0) return;
		const signed = await signedPathsForReading(unshown);
		await Promise.all([...signed].map(([path, signedURL]) => this.showPicture(generation, path, signedURL)));
	}

	private async showPicture(generation: number, path: string, signedURL: string): Promise<void> {
		const shown = await keepPictureFile(path, signedURL).catch((failure) => {
			console.warn('a person picture could not be kept on this device', { path, failure });
			return signedURL;
		});
		if (generation !== this.generation) return;
		this.shownOfPath = new Map([...this.shownOfPath, [path, shown]]);
	}

	private isTheAgent(person: PersonIdentity): boolean {
		return this.agentExternalID !== '' && person.externalID === this.agentExternalID;
	}

	private pathOf(person: PersonIdentity): string {
		return this.people?.pictureOfMember.get(this.memberIDOf(person)) ?? '';
	}

	private memberIDOf(person: PersonIdentity): string {
		return (
			person.memberID ||
			this.people?.memberOfExternal.get(person.externalID ?? '') ||
			this.people?.memberOfEmail.get((person.email ?? '').trim().toLowerCase()) ||
			''
		);
	}
}

export const personPicture = new PersonPictureStore();