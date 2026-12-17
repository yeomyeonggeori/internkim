import {
	channelChangedEventKind,
	messageArrivedEventKind,
	messageChangedEventKind,
	recordChangedEventKind
} from '../../../web/src/lib/company-event';
import { mailChangedEventKind } from '../../../web/src/lib/mail/mail-changed-signal';
import { saidEventKind, workingEventKind } from '../../../web/src/lib/messenger/agent-work';

export type KeptEventStorage = Pick<SqlStorage, 'exec'>;

export type Replay = { sequence: number; isGap: boolean; documents: string[] };

export const keptEventsLimit = 2048;
export const keptEventsMilliseconds = 30 * 60_000;

const keptKinds = new Set([
	messageArrivedEventKind,
	messageChangedEventKind,
	channelChangedEventKind,
	recordChangedEventKind,
	workingEventKind,
	saidEventKind,
	mailChangedEventKind
]);

type KeptRow = { sequence: number; audience: string | null; event: string };

export function isKeptEvent(event: unknown): boolean {
	if (typeof event !== 'object' || event === null || !('kind' in event)) return false;
	return typeof event.kind === 'string' && keptKinds.has(event.kind);
}

export function deliveryOf(eventJSON: string, sequence?: number): string {
	const numbered = sequence === undefined ? '' : `"sequence":${sequence},`;
	return `{"kind":"deliver",${numbered}"event":${eventJSON}}`;
}

export class KeptEvents {
	constructor(
		private readonly sql: KeptEventStorage,
		private readonly now: () => number = Date.now,
		private readonly limit = keptEventsLimit,
		private readonly lifetimeMilliseconds = keptEventsMilliseconds
	) {
		sql.exec('CREATE TABLE IF NOT EXISTS kept_event (sequence INTEGER PRIMARY KEY, audience TEXT, event TEXT NOT NULL, kept_at INTEGER NOT NULL)');
		sql.exec('CREATE TABLE IF NOT EXISTS kept_event_sequence (only INTEGER PRIMARY KEY CHECK (only = 1), latest INTEGER NOT NULL)');
		sql.exec('INSERT OR IGNORE INTO kept_event_sequence (only, latest) VALUES (1, 0)');
	}

	keep(eventJSON: string, audienceMemberIDs?: string[]): number {
		const [{ latest }] = this.sql
			.exec<{ latest: number }>('UPDATE kept_event_sequence SET latest = latest + 1 RETURNING latest')
			.toArray();
		const audience = audienceMemberIDs ? JSON.stringify(audienceMemberIDs) : null;
		this.sql.exec('INSERT INTO kept_event (sequence, audience, event, kept_at) VALUES (?, ?, ?, ?)', latest, audience, eventJSON, this.now());
		this.sql.exec('DELETE FROM kept_event WHERE sequence <= ?', latest - this.limit);
		return latest;
	}

	latest(): number {
		const [row] = this.sql.exec<{ latest: number }>('SELECT latest FROM kept_event_sequence').toArray();
		return row?.latest ?? 0;
	}

	replayAfter(after: number, memberID: string): Replay {
		this.forgetExpired();
		const sequence = this.latest();
		if (after > sequence || after < this.oldestKept() - 1) return { sequence, isGap: true, documents: [] };
		const rows = this.sql
			.exec<KeptRow>('SELECT sequence, audience, event FROM kept_event WHERE sequence > ? ORDER BY sequence', after)
			.toArray();
		const documents = rows.filter((row) => isAddressedTo(row, memberID)).map((row) => deliveryOf(row.event, row.sequence));
		return { sequence, isGap: false, documents };
	}

	private forgetExpired(): void {
		this.sql.exec('DELETE FROM kept_event WHERE kept_at < ?', this.now() - this.lifetimeMilliseconds);
	}

	private oldestKept(): number {
		const [row] = this.sql.exec<{ oldest: number | null }>('SELECT MIN(sequence) AS oldest FROM kept_event').toArray();
		return row?.oldest ?? this.latest() + 1;
	}
}

function isAddressedTo(row: KeptRow, memberID: string): boolean {
	if (row.audience === null) return true;
	const audience: unknown = JSON.parse(row.audience);
	return Array.isArray(audience) && audience.includes(memberID);
}
