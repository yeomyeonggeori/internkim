import { describe, expect, test } from 'bun:test';
import {
	CONNECT_SEARCH_TIMEOUT_MS,
	resolveConnectModalStep,
	SETUP_WIFI_PASSWORD,
	SETUP_WIFI_PREFIX
} from '../../src/routes/settings/setup/box-connect-modal';

describe('box connect modal constants', () => {
	test('uses the expected setup Wi-Fi defaults and timeout', () => {
		expect(CONNECT_SEARCH_TIMEOUT_MS).toBe(15_000);
		expect(SETUP_WIFI_PASSWORD).toBe('intern-kim');
		expect(SETUP_WIFI_PREFIX).toBe('kimmini-…');
	});
});

describe('resolveConnectModalStep', () => {
	test('stays on guide while not searching', () => {
		expect(
			resolveConnectModalStep({
				currentStep: 'guide',
				waitingCount: 0,
				hasVerified: false,
				searchTimedOut: false
			})
		).toBe('guide');
		expect(
			resolveConnectModalStep({
				currentStep: 'guide',
				waitingCount: 2,
				hasVerified: false,
				searchTimedOut: true
			})
		).toBe('guide');
	});

	test('transitions from searching to found when waiting boxes appear', () => {
		expect(
			resolveConnectModalStep({
				currentStep: 'searching',
				waitingCount: 1,
				hasVerified: false,
				searchTimedOut: false
			})
		).toBe('found');
		expect(
			resolveConnectModalStep({
				currentStep: 'searching',
				waitingCount: 1,
				hasVerified: false,
				searchTimedOut: true
			})
		).toBe('found');
	});

	test('transitions from searching to not-found after timeout with no waiting boxes', () => {
		expect(
			resolveConnectModalStep({
				currentStep: 'searching',
				waitingCount: 0,
				hasVerified: false,
				searchTimedOut: true
			})
		).toBe('not-found');
	});

	test('keeps searching before timeout when no waiting boxes are found yet', () => {
		expect(
			resolveConnectModalStep({
				currentStep: 'searching',
				waitingCount: 0,
				hasVerified: false,
				searchTimedOut: false
			})
		).toBe('searching');
	});

	test('forces found when a box verification is active', () => {
		for (const currentStep of ['guide', 'searching', 'found', 'not-found'] as const) {
			expect(
				resolveConnectModalStep({
					currentStep,
					waitingCount: 0,
					hasVerified: true,
					searchTimedOut: true
				})
			).toBe('found');
		}
	});
});
