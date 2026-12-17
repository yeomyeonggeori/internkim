import { afterEach, beforeEach, describe, expect, jest, test } from 'bun:test';
import { followLookingAway, lookingAwayMilliseconds } from '$lib/looking-away';

class Sight {
	visibilityState: DocumentVisibilityState = 'visible';
	private listeners: (() => void)[] = [];
	addEventListener(_name: string, listener: () => void) {
		this.listeners.push(listener);
	}
	turn(visibility: DocumentVisibilityState) {
		this.visibilityState = visibility;
		for (const listener of this.listeners) listener();
	}
}

function followed(sight: Sight, now: () => number) {
	const heard: string[] = [];
	followLookingAway({ away: () => heard.push('away'), back: () => heard.push('back') }, sight, now);
	return heard;
}

describe('looking away', () => {
	let clock = 0;
	const now = () => clock;

	beforeEach(() => {
		clock = 0;
		jest.useFakeTimers();
	});

	afterEach(() => {
		jest.useRealTimers();
	});

	test('a glance at another app is not looking away', () => {
		const sight = new Sight();
		const heard = followed(sight, now);
		sight.turn('hidden');
		clock += lookingAwayMilliseconds - 1;
		jest.advanceTimersByTime(lookingAwayMilliseconds - 1);
		sight.turn('visible');
		jest.advanceTimersByTime(lookingAwayMilliseconds);
		expect(heard).toEqual([]);
	});

	test('staying hidden for the whole while is looking away, and showing again is coming back', () => {
		const sight = new Sight();
		const heard = followed(sight, now);
		sight.turn('hidden');
		clock += lookingAwayMilliseconds;
		jest.advanceTimersByTime(lookingAwayMilliseconds);
		expect(heard).toEqual(['away']);
		sight.turn('visible');
		expect(heard).toEqual(['away', 'back']);
	});

	test('a page whose timers were frozen while hidden still goes away and comes back when it shows again', () => {
		const sight = new Sight();
		const heard = followed(sight, now);
		sight.turn('hidden');
		clock += lookingAwayMilliseconds * 10;
		sight.turn('visible');
		expect(heard).toEqual(['away', 'back']);
	});

	test('a page that starts hidden counts from its start', () => {
		const sight = new Sight();
		sight.visibilityState = 'hidden';
		const heard = followed(sight, now);
		clock += lookingAwayMilliseconds;
		jest.advanceTimersByTime(lookingAwayMilliseconds);
		expect(heard).toEqual(['away']);
	});
});
