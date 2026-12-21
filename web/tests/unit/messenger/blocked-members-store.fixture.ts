import { mock } from 'bun:test';
import { readFileSync } from 'node:fs';
import { compileModule } from 'svelte/compiler';
import type { BlockedMember } from '../../../src/lib/messenger/report-and-block-contract';

Bun.plugin({
	name: 'svelte',
	setup(build) {
		build.onLoad({ filter: /\.svelte\.(js|ts)$/ }, ({ path }) => ({
			contents: compileModule(new Bun.Transpiler({ loader: path.endsWith('.ts') ? 'ts' : 'js' }).transformSync(readFileSync(path, 'utf8')), { filename: path, generate: 'client' }).js.code,
			loader: 'js'
		}));
	}
});

mock.module('../../../src/lib/messenger/cache-scope', () => ({ onMessengerCacheReset: () => () => {} }));
mock.module('../../../src/lib/messenger/member-blocks', () => ({
	blockMember: async () => {},
	unblockMember: async () => {},
	listBlockedMembers: async () => []
}));

const { BlockedMembers } = await import('../../../src/lib/messenger/blocked-members.svelte');

type Answer<Value> = { promise: Promise<Value>; resolve: (value: Value) => void; reject: (reason: Error) => void };

function answerLater<Value>(): Answer<Value> {
	let resolve: (value: Value) => void = () => {};
	let reject: (reason: Error) => void = () => {};
	const promise = new Promise<Value>((onResolve, onReject) => {
		resolve = onResolve;
		reject = onReject;
	});
	return { promise, resolve, reject };
}

const park: BlockedMember = { memberID: 'member-park', name: '박예시', blockedAt: '2026-12-01T01:00:00.000Z' };
const choi: BlockedMember = { memberID: 'member-choi', name: '최견본', blockedAt: '2026-12-02T01:00:00.000Z' };

class ScriptedSource {
	readonly lists: Answer<BlockedMember[]>[] = [];
	readonly changes: Answer<void>[] = [];
	startOver: () => void = () => {};

	list = (): Promise<BlockedMember[]> => {
		const answer = answerLater<BlockedMember[]>();
		this.lists.push(answer);
		return answer.promise;
	};

	change = (): Promise<void> => {
		const answer = answerLater<void>();
		this.changes.push(answer);
		return answer.promise;
	};

	onScopeChange = (startOver: () => void): (() => void) => {
		this.startOver = startOver;
		return () => {};
	};
}

function storeWith(source: ScriptedSource): InstanceType<typeof BlockedMembers> {
	return new BlockedMembers({ list: source.list, block: source.change, unblock: source.change, onScopeChange: source.onScopeChange });
}

async function settle(): Promise<void> {
	for (let turn = 0; turn < 5; turn += 1) await new Promise((resolve) => setTimeout(resolve, 0));
}

function blockedIDs(store: InstanceType<typeof BlockedMembers>): string[] {
	return [...store.memberIDs].toSorted();
}

async function failedLoad(): Promise<unknown> {
	const source = new ScriptedSource();
	const store = storeWith(source);
	void store.load();
	source.lists[0].resolve([park]);
	await settle();
	void store.load();
	source.lists[1].reject(new Error('the list did not arrive'));
	await settle();
	const afterFailure = { blocked: blockedIDs(store), hasLoadFailed: store.hasLoadFailed };
	void store.load();
	source.lists[2].resolve([park, choi]);
	await settle();
	return { afterFailure, afterRetry: { blocked: blockedIDs(store), hasLoadFailed: store.hasLoadFailed } };
}

async function anotherAccount(): Promise<unknown> {
	const source = new ScriptedSource();
	const store = storeWith(source);
	void store.load();
	source.lists[0].resolve([park]);
	await settle();
	source.startOver();
	const whileReading = { blocked: blockedIDs(store), isListed: store.members !== undefined, reads: source.lists.length };
	source.lists[1].resolve([choi]);
	await settle();
	return { whileReading, afterReading: blockedIDs(store) };
}

async function blockDuringLoad(): Promise<unknown> {
	const source = new ScriptedSource();
	const store = storeWith(source);
	void store.load();
	const blocking = store.block({ memberID: choi.memberID, name: choi.name });
	source.changes[0].resolve();
	await blocking;
	source.lists[0].resolve([]);
	await settle();
	const afterStaleList = { blocked: blockedIDs(store), reads: source.lists.length };
	source.lists[1].resolve([choi]);
	await settle();
	return { afterStaleList, afterFreshList: blockedIDs(store) };
}

async function unblockDuringLoad(): Promise<unknown> {
	const source = new ScriptedSource();
	const store = storeWith(source);
	void store.load();
	source.lists[0].resolve([park]);
	await settle();
	void store.load();
	const unblocking = store.unblock(park.memberID);
	source.changes[0].resolve();
	await unblocking;
	source.lists[1].resolve([park]);
	await settle();
	const afterStaleList = blockedIDs(store);
	source.lists[2].resolve([]);
	await settle();
	return { afterStaleList, afterFreshList: blockedIDs(store) };
}

async function blockAcrossAccounts(): Promise<unknown> {
	const source = new ScriptedSource();
	const store = storeWith(source);
	void store.load();
	source.lists[0].resolve([]);
	await settle();
	const blocking = store.block({ memberID: park.memberID, name: park.name });
	source.startOver();
	source.changes[0].resolve();
	await blocking;
	source.lists[1].resolve([choi]);
	await settle();
	return blockedIDs(store);
}

async function twoBlocksAtOnce(): Promise<unknown> {
	const source = new ScriptedSource();
	const store = storeWith(source);
	void store.load();
	source.lists[0].resolve([]);
	await settle();
	const first = store.block({ memberID: park.memberID, name: park.name });
	const second = store.block({ memberID: choi.memberID, name: choi.name });
	source.changes[0].resolve();
	source.changes[1].resolve();
	await Promise.all([first, second]);
	return blockedIDs(store);
}

const scenarios: Record<string, () => Promise<unknown>> = {
	'failed-load': failedLoad,
	'another-account': anotherAccount,
	'block-during-load': blockDuringLoad,
	'unblock-during-load': unblockDuringLoad,
	'block-across-accounts': blockAcrossAccounts,
	'two-blocks-at-once': twoBlocksAtOnce
};

const scenario = scenarios[process.argv[2] ?? ''];
if (!scenario) throw new Error(`no scenario named ${process.argv[2]}`);
console.log(JSON.stringify(await scenario()));
