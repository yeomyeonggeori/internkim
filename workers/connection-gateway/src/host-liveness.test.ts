import { describe, expect, test } from 'bun:test';
import { hasHostGoneSilent, hostSilenceLapseMilliseconds } from './host-liveness';

const lastHeardAt = 1_000_000;

describe('a host that has not been heard from', () => {
	test('lapses after two missed pings and some slack', () => {
		expect(hostSilenceLapseMilliseconds).toBe(45_000);
	});

	test('is still there just under the lapse', () => {
		expect(hasHostGoneSilent(lastHeardAt, lastHeardAt + hostSilenceLapseMilliseconds - 1)).toBe(false);
	});

	test('is still there exactly at the lapse', () => {
		expect(hasHostGoneSilent(lastHeardAt, lastHeardAt + hostSilenceLapseMilliseconds)).toBe(false);
	});

	test('has gone silent past the lapse', () => {
		expect(hasHostGoneSilent(lastHeardAt, lastHeardAt + hostSilenceLapseMilliseconds + 1)).toBe(true);
	});
});
