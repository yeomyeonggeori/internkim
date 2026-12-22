import { SvelteSet } from 'svelte/reactivity';
import { deleteChannelMessage } from '$lib/components/channel/channel-api';
import { stopSessionWork, type SessionWorkTarget } from './session-work';

const storageKey = 'agent-temporary-sessions';
const lockPrefix = 'agent-temporary-session:';

function isSession(value: unknown): value is SessionWorkTarget {
	if (typeof value !== 'object' || value === null) return false;
	return (
		'conversationID' in value &&
		typeof value.conversationID === 'string' &&
		'threadRootID' in value &&
		typeof value.threadRootID === 'string'
	);
}

function readRecordedSessions(): SessionWorkTarget[] {
	try {
		if (typeof localStorage === 'undefined') return [];
		const stored: unknown = JSON.parse(localStorage.getItem(storageKey) ?? '[]');
		return Array.isArray(stored) ? stored.filter(isSession) : [];
	} catch (refusal) {
		console.warn('this device could not read the temporary sessions it left open', refusal);
		return [];
	}
}

function writeRecordedSessions(sessions: SessionWorkTarget[]): void {
	try {
		if (typeof localStorage === 'undefined') return;
		if (sessions.length === 0) localStorage.removeItem(storageKey);
		else localStorage.setItem(storageKey, JSON.stringify(sessions));
	} catch (refusal) {
		console.warn('this device could not keep the temporary sessions it has open', refusal);
	}
}

function withoutSession(sessions: SessionWorkTarget[], threadRootID: string): SessionWorkTarget[] {
	return sessions.filter((session) => session.threadRootID !== threadRootID);
}

function hasLocks(): boolean {
	return typeof navigator !== 'undefined' && 'locks' in navigator;
}

function holdLock(name: string): () => void {
	if (!hasLocks()) return () => {};
	let release = (): void => {};
	const held = new Promise<void>((resolve) => (release = resolve));
	void navigator.locks.request(name, () => held);
	return release;
}

async function unlessHeldElsewhere(name: string, work: () => Promise<void>): Promise<void> {
	if (!hasLocks()) return work();
	await navigator.locks.request(name, { ifAvailable: true }, (lock) => (lock ? work() : undefined));
}

function warnAboutFailures(outcomes: PromiseSettledResult<void>[]): void {
	for (const outcome of outcomes) {
		if (outcome.status === 'rejected') console.warn('a temporary session could not be deleted', outcome.reason);
	}
}

class TemporarySessions {
	readonly rootIDs = new SvelteSet<string>(readRecordedSessions().map((session) => session.threadRootID));
	#releases = new Map<string, () => void>();

	begin = (session: SessionWorkTarget): void => {
		if (this.#releases.has(session.threadRootID)) return;
		writeRecordedSessions([...withoutSession(readRecordedSessions(), session.threadRootID), session]);
		this.rootIDs.add(session.threadRootID);
		this.#releases.set(session.threadRootID, holdLock(lockPrefix + session.threadRootID));
	};

	endEveryOpen = async (): Promise<void> => {
		const open = readRecordedSessions().filter((session) => this.#releases.has(session.threadRootID));
		warnAboutFailures(await Promise.allSettled(open.map(this.end)));
	};

	endLeftOvers = async (conversationID: string): Promise<void> => {
		const leftOver = readRecordedSessions().filter(
			(session) => session.conversationID === conversationID && !this.#releases.has(session.threadRootID)
		);
		const ending = leftOver.map((session) => unlessHeldElsewhere(lockPrefix + session.threadRootID, () => this.end(session)));
		warnAboutFailures(await Promise.allSettled(ending));
	};

	private end = async (session: SessionWorkTarget): Promise<void> => {
		this.#releases.get(session.threadRootID)?.();
		this.#releases.delete(session.threadRootID);
		await deleteChannelMessage(session.threadRootID, session.conversationID);
		await stopSessionWork(session).catch((failure) => console.warn('a temporary session may still be working', failure));
		writeRecordedSessions(withoutSession(readRecordedSessions(), session.threadRootID));
		this.rootIDs.delete(session.threadRootID);
	};
}

export const temporarySessions = new TemporarySessions();
