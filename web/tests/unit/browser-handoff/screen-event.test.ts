import { describe, expect, test } from 'bun:test';
import { screenEventOf } from '$lib/browser-handoff/screen-event';

describe('what a watched screen is told', () => {
	test('a step keeps where it happens, or says it happens nowhere in particular', () => {
		const box = { x: 420, y: 130, width: 100, height: 40 };

		expect(screenEventOf({ kind: 'browser.screen.step', command: 'fill', box, isDone: false })).toEqual({ kind: 'step', step: { command: 'fill', box, isDone: false } });
		expect(screenEventOf({ kind: 'browser.screen.step', command: 'snapshot', isDone: true })).toEqual({ kind: 'step', step: { command: 'snapshot', box: null, isDone: true } });
	});

	test('a picture without a size, and an event of something else, are left alone', () => {
		expect(screenEventOf({ kind: 'browser.screen.frame', image: 'picture', width: 0, height: 800 })).toBeNull();
		expect(screenEventOf({ kind: 'browser.handoff.frame', handoffID: 'handoff-1', image: 'picture', width: 1280, height: 800 })).toBeNull();
	});
});
