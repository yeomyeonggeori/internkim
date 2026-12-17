import { describe, expect, test } from 'bun:test';
import {
	heardFrameOf,
	interpretedAudioFrameOf,
	interpretedAudioOfFrame,
	roomSettingsOf,
	segmentFrameOf,
	speechFrameOf,
	toRoomOf
} from '../../../src/lib/meetings/meeting-room-protocol';

describe('what a device and its meeting room send each other', () => {
	test('a heard segment survives its frame', () => {
		const segment = { sequence: 3, spokenAt: '2026-12-17T10:00:00.000Z', seconds: 2.5, voicePrint: [0.5, -0.25, 0.125], wav: new Uint8Array([1, 2, 3, 4]) };
		expect(heardFrameOf(segmentFrameOf(segment))).toEqual({ kind: 'segment', segment });
	});

	test('speech streamed while someone talks survives its frame', () => {
		const speech = { sequence: 4, pcm: new Uint8Array([1, 0, 255, 127]) };
		expect(heardFrameOf(speechFrameOf(speech))).toEqual({ kind: 'speech', speech });
	});

	test('interpreted audio survives its frame', () => {
		const audio = { utteranceKey: 'u1', language: 'en', sampleRate: 24_000, pcm: new Uint8Array([9, 8, 7]) };
		expect(interpretedAudioOfFrame(interpretedAudioFrameOf(audio))).toEqual(audio);
	});

	test('a truncated frame is nothing heard', () => {
		expect(heardFrameOf(new Uint8Array([0, 0, 0, 200, 1]))).toBeNull();
	});

	test('settings kept before notes could be turned off still take notes', () => {
		expect(roomSettingsOf({ mode: 'consecutive', languages: ['ko', 'en'], tone: 'casual', exchangeRate: null })?.isTranscribing).toBe(true);
		expect(roomSettingsOf({ isTranscribing: false, mode: 'off', languages: ['ko', 'en'], tone: 'casual', exchangeRate: null })?.isTranscribing).toBe(false);
	});

	test('settings a room cannot hold are refused', () => {
		expect(roomSettingsOf({ mode: 'whispered', languages: ['ko', 'en'], tone: 'casual', exchangeRate: null })).toBeNull();
		expect(toRoomOf(JSON.stringify({ type: 'settings', settings: { mode: 'consecutive', languages: ['ko'], tone: 'casual', exchangeRate: null } }))).toBeNull();
	});
});
