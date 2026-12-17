import { describe, expect, test } from 'bun:test';
import { labelOfNewVoice, relabelled, type HeardVoice } from './meeting-voices';

const north = [1, 0, 0];
const nearlyNorth = [0.95, 0.3, 0];
const east = [0, 1, 0];
const up = [0, 0, 1];

function heard(key: string, print: number[], label: string, seconds = 3): HeardVoice {
	return { key, print, seconds, label };
}

describe('a voice is placed among the voices already heard', () => {
	test('the first voice is A', () => {
		expect(labelOfNewVoice([], north, 3)).toBe('A');
	});

	test('a voice close to one already heard takes its label', () => {
		expect(labelOfNewVoice([heard('1', north, 'A'), heard('2', east, 'B')], nearlyNorth, 3)).toBe('A');
	});

	test('a voice unlike every other one is a new speaker', () => {
		expect(labelOfNewVoice([heard('1', north, 'A'), heard('2', east, 'B')], up, 3)).toBe('C');
	});

	test('a voice too short to tell goes to the nearest speaker instead of starting one', () => {
		expect(labelOfNewVoice([heard('1', north, 'A'), heard('2', east, 'B')], up, 0.5)).toBe('A');
	});
});

describe('the voices are clustered again as more of them are heard', () => {
	test('a voice first taken for a new speaker joins the speaker it turns out to be', () => {
		const voices = [heard('1', north, 'A'), heard('2', north, 'A'), heard('3', nearlyNorth, 'B'), heard('4', east, 'C')];
		expect(relabelled(voices)).toEqual(new Map([['3', 'A']]));
	});

	test('labels people have already seen are kept', () => {
		const voices = [heard('1', north, 'A'), heard('2', east, 'B'), heard('3', east, 'B')];
		expect(relabelled(voices)).toEqual(new Map());
	});
});
