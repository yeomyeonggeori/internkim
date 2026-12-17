import { Database } from 'bun:sqlite';
import { describe, expect, test } from 'bun:test';
import { KeptEvents, isKeptEvent } from './kept-events';

function keptEventsOver(now: () => number, limit = 3): KeptEvents {
	const database = new Database(':memory:');
	const sql = {
		exec: (query: string, ...bindings: (string | number | null)[]) => {
			const rows = database.query(query).all(...bindings);
			return { toArray: () => rows };
		}
	};
	return new KeptEvents(sql as unknown as Pick<SqlStorage, 'exec'>, now, limit, 60_000);
}

function arrival(messageID: string): string {
	return JSON.stringify({ kind: 'message.arrived', conversationID: 'conversation-1', messageID });
}

describe('events kept for a member who comes back', () => {
	test('are the ones a screen must not miss, never someone typing or a picture of a screen', () => {
		expect(isKeptEvent({ kind: 'message.arrived' })).toBe(true);
		expect(isKeptEvent({ kind: 'agent.said' })).toBe(true);
		expect(isKeptEvent({ kind: 'typing.started' })).toBe(false);
		expect(isKeptEvent({ kind: 'browser.screen.frame' })).toBe(false);
		expect(isKeptEvent(null)).toBe(false);
	});

	test('are numbered in the order they were delivered and replayed after the number asked for', () => {
		const kept = keptEventsOver(() => 0);
		expect([kept.keep(arrival('a')), kept.keep(arrival('b'), ['member-1'])]).toEqual([1, 2]);
		const replay = kept.replayAfter(0, 'member-1');
		expect(replay.isGap).toBe(false);
		expect(replay.sequence).toBe(2);
		expect(replay.documents.map((document) => JSON.parse(document))).toEqual([
			{ kind: 'deliver', sequence: 1, event: JSON.parse(arrival('a')) },
			{ kind: 'deliver', sequence: 2, event: JSON.parse(arrival('b')) }
		]);
	});

	test('leave out what was meant for someone else', () => {
		const kept = keptEventsOver(() => 0);
		kept.keep(arrival('theirs'), ['member-2']);
		expect(kept.replayAfter(0, 'member-1')).toEqual({ sequence: 1, isGap: false, documents: [] });
	});

	test('are a gap once more came after the number asked for than are kept', () => {
		const kept = keptEventsOver(() => 0);
		for (const messageID of ['a', 'b', 'c', 'd']) kept.keep(arrival(messageID));
		expect(kept.replayAfter(0, 'member-1')).toEqual({ sequence: 4, isGap: true, documents: [] });
		expect(kept.replayAfter(1, 'member-1').documents).toHaveLength(3);
	});

	test('are a gap once the ones after the number asked for are too old', () => {
		let now = 0;
		const kept = keptEventsOver(() => now);
		kept.keep(arrival('a'));
		kept.keep(arrival('b'));
		now = 60_001;
		expect(kept.replayAfter(1, 'member-1')).toEqual({ sequence: 2, isGap: true, documents: [] });
		expect(kept.replayAfter(2, 'member-1')).toEqual({ sequence: 2, isGap: false, documents: [] });
	});

	test('call a number the company never reached a gap', () => {
		const kept = keptEventsOver(() => 0);
		expect(kept.replayAfter(7, 'member-1').isGap).toBe(true);
	});
});
