import type { BlockablePartner } from './blocked-direct-messages';
import { onMessengerCacheReset } from './cache-scope';
import { blockMember, listBlockedMembers, unblockMember, type BlockedMember } from './member-blocks';

export type BlockedMemberSource = {
	list: () => Promise<BlockedMember[]>;
	block: (memberID: string) => Promise<void>;
	unblock: (memberID: string) => Promise<void>;
	onScopeChange: (startOver: () => void) => () => void;
};

const remoteSource: BlockedMemberSource = {
	list: listBlockedMembers,
	block: blockMember,
	unblock: unblockMember,
	onScopeChange: onMessengerCacheReset
};

export class BlockedMembers {
	members = $state.raw<readonly BlockedMember[] | undefined>(undefined);
	hasLoadFailed = $state(false);
	readonly memberIDs: ReadonlySet<string> = $derived(new Set((this.members ?? []).map((member) => member.memberID)));
	readonly #source: BlockedMemberSource;
	#scope = 0;
	#changes = 0;
	#loading: Promise<void> | null = null;
	#isLoadWanted = false;
	#isFollowingScope = false;

	constructor(source: BlockedMemberSource) {
		this.#source = source;
	}

	has = (memberID: string | undefined): boolean => memberID !== undefined && this.memberIDs.has(memberID);

	load = (): Promise<void> => {
		this.#followScope();
		if (this.#loading) {
			this.#isLoadWanted = true;
			return this.#loading;
		}
		this.#loading = this.#loadUntilSettled().finally(() => {
			this.#loading = null;
		});
		return this.#loading;
	};

	block = async (partner: BlockablePartner): Promise<void> => {
		const scope = this.#scope;
		await this.#source.block(partner.memberID);
		if (scope !== this.#scope) return;
		this.#changes += 1;
		const others = (this.members ?? []).filter((member) => member.memberID !== partner.memberID);
		this.members = [{ memberID: partner.memberID, name: partner.name, blockedAt: new Date().toISOString() }, ...others];
	};

	unblock = async (memberID: string): Promise<void> => {
		const scope = this.#scope;
		await this.#source.unblock(memberID);
		if (scope !== this.#scope) return;
		this.#changes += 1;
		if (this.members) this.members = this.members.filter((member) => member.memberID !== memberID);
	};

	#followScope(): void {
		if (this.#isFollowingScope) return;
		this.#isFollowingScope = true;
		this.#source.onScopeChange(this.#startOver);
	}

	#startOver = (): void => {
		this.#scope += 1;
		this.#changes += 1;
		this.members = undefined;
		this.hasLoadFailed = false;
		void this.load();
	};

	async #loadUntilSettled(): Promise<void> {
		do {
			this.#isLoadWanted = false;
			await this.#loadOnce();
		} while (this.#isLoadWanted);
	}

	async #loadOnce(): Promise<void> {
		const changes = this.#changes;
		try {
			const listed = await this.#source.list();
			if (changes !== this.#changes) {
				this.#isLoadWanted = true;
				return;
			}
			this.members = listed;
			this.hasLoadFailed = false;
		} catch (failure) {
			console.error('the members this person blocked were not read', { failure });
			this.hasLoadFailed = true;
		}
	}
}

export const blockedMembers = new BlockedMembers(remoteSource);
