import { describe, expect, test } from 'bun:test';
import {
	roomSettingsOf,
	segmentFrameOf,
	segmentOfFrame,
	spokenSentenceFrameOf,
	spokenSentenceOfFrame,
	toRoomOf
} from '../../../src/lib/meetings/meeting-room-protocol';

describe('what a device and its meeting room send each other', () => {
	test('a heard segment survives its frame', () => {
		const segment = { sequence: 3, spokenAt: '2026-12-17T10:00:00.000Z', seconds: 2.5, voicePrint: [0.5, -0.25, 0.125], wav: new Uint8Array([1, 2, 3, 4]) };
		expect(segmentOfFrame(segmentFrameOf(segment))).toEqual(segment);
	});

	test('a spoken sentence survives its frame', () => {
		const sentence = { utteranceKey: 'u1', sentenceIndex: 1, sampleRate: 24_000, pcm: new Uint8Array([9, 8, 7]) };
		expect(spokenSentenceOfFrame(spokenSentenceFrameOf(sentence))).toEqual(sentence);
	});

	test('a truncated frame is no segment', () => {
		expect(segmentOfFrame(new Uint8Array([0, 0, 0, 200, 1]))).toBeNull();
	});

	test('settings kept before notes could be turned off still take notes', () => {
		expect(roomSettingsOf({ mode: 'consecutive', languages: ['ko', 'en'], tone: 'casual', exchangeRate: null })?.isTranscribing).toBe(true);
		expect(roomSettingsOf({ isTranscribing: false, mode: 'off', languages: ['ko', 'en'], tone: 'casual', exchangeRate: null })?.isTranscribing).toBe(false);
	});

	test('settings a room cannot hold are refused', () => {
		expect(roomSettingsOf({ mode: 'simultaneous', languages: ['ko', 'en'], tone: 'casual', exchangeRate: null })).toBeNull();
		expect(toRoomOf(JSON.stringify({ type: 'settings', settings: { mode: 'consecutive', languages: ['ko'], tone: 'casual', exchangeRate: null } }))).toBeNull();
	});
});
