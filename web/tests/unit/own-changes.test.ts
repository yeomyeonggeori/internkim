import { describe, expect, test } from 'bun:test';
import { OwnChanges, type Change } from '../../src/lib/own-changes';

type Note = { id: string; isRead: boolean };

const read: Change<Note> = (note) => (note.isRead ? note : { ...note, isRead: true });
const gone: Change<Note> = () => undefined;

function notes(...entries: [string, boolean][]): Note[] {
	return entries.map(([id, isRead]) => ({ id, isRead }));
}

function deferred(): { promise: Promise<void>; resolve: () => void; reject: (failure: Error) => void } {
	let resolve = () => {};
	let reject: (failure: Error) => void = () => {};
	const promise = new Promise<void>((settle, refuse) => {
		resolve = settle;
		reject = refuse;
	});
	return { promise, resolve, reject };
}

describe('a change this device made', () => {
	test('stands in an answer asked before it settled, and names what it changed', async () => {
		const changes = new OwnChanges<Note>((note) => note.id);
		const answer = deferred();
		const asking = changes.asking(() => answer.promise.then(() => notes(['first', false], ['second', false])), (items) => items);
		await changes.make('first', read);
		answer.resolve();
		expect(await asking).toMatchObject({ items: notes(['first', true], ['second', false]), changedKeys: ['first'] });
	});

	test('gives way to an answer asked after it settled', async () => {
		const changes = new OwnChanges<Note>((note) => note.id);
		await changes.make('first', read);
		const asked = await changes.asking(async () => notes(['first', false]), (items) => items);
		expect(asked.items).toEqual(notes(['first', false]));
		expect(asked.changedKeys).toEqual([]);
	});

	test('stands in every answer while it is still being written, and is withdrawn when the write fails', async () => {
		const changes = new OwnChanges<Note>((note) => note.id);
		const writing = deferred();
		const made = changes.make('first', read, writing.promise);
		const whileWriting = await changes.asking(async () => notes(['first', false]), (items) => items);
		writing.reject(new Error('the server refused'));
		await expect(made).rejects.toThrow('the server refused');
		const afterFailure = await changes.asking(async () => notes(['first', false]), (items) => items);
		expect(whileWriting.items).toEqual(notes(['first', true]));
		expect(afterFailure.items).toEqual(notes(['first', false]));
	});

	test('applies in the order it was made, and a change that removes an item keeps it out', async () => {
		const changes = new OwnChanges<Note>((note) => note.id);
		const answer = deferred();
		const asking = changes.asking(() => answer.promise.then(() => notes(['first', false], ['second', false])), (items) => items);
		await changes.make('first', read);
		await changes.make('second', gone);
		answer.resolve();
		expect(await asking).toMatchObject({ items: notes(['first', true]), changedKeys: ['first', 'second'] });
	});

	test('waits for the writes of the keys it is asked about', async () => {
		const changes = new OwnChanges<Note>((note) => note.id);
		const writing = deferred();
		void changes.make('first', read, writing.promise);
		let isSettled = false;
		const settling = changes.settled(['first']).then(() => (isSettled = true));
		await Promise.resolve();
		expect(isSettled).toBe(false);
		writing.resolve();
		await settling;
		expect(isSettled).toBe(true);
	});

	test('changes a shown list in place, and hands back the same list when nothing changes', () => {
		const changes = new OwnChanges<Note>((note) => note.id);
		const shown = notes(['first', false], ['second', true]);
		expect(changes.applyTo(shown, 'first', read)).toEqual(notes(['first', true], ['second', true]));
		expect(changes.applyTo(shown, 'second', read)).toBe(shown);
		expect(changes.applyTo(shown, 'second', gone)).toEqual(notes(['first', false]));
	});
});
